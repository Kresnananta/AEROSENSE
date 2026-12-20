"""Training GRU: train untuk optimisasi, validation untuk checkpoint, test untuk evaluasi."""

import argparse
import json
import hashlib
import sys
import time
import platform
import copy
from pathlib import Path
import numpy as np
import torch
from torch import nn
from torch.utils.data import TensorDataset, DataLoader
from sklearn.metrics import precision_score, recall_score, f1_score

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from aerosense.common import CHANNELS, WINDOW, writejson, output_directory, utcnow
from aerosense.preprocessing import fit_scaler, prepare, normalize, inverse
from aerosense.gru_network import AerosenseGRU, export_weights
from aerosense.gru_numpy import NumpyGRU


def prepare_data(split_data, scaler):
    """Terapkan preprocessing yang sama pada seluruh windows dalam satu split."""
    prepared = [prepare(w, scaler) for w in split_data["observed"]]
    return (
        np.asarray([p[0] for p in prepared], dtype="f4"),
        np.asarray([p[1] for p in prepared]),
        np.asarray([p[2] for p in prepared]),
    )


def predict(model, features, batch=512):
    """Inference dalam batch, tanpa gradient, untuk validation/test."""
    estimates = []
    scores = []
    model.eval()
    with torch.no_grad():
        for i in range(0, len(features), batch):
            e, f = model(torch.from_numpy(features[i : i + batch]))
            estimates.append(e.numpy())
            scores.append(torch.sigmoid(f).numpy())
    return (np.concatenate(estimates), np.concatenate(scores))


def loss_fn(estimate, logits, target, flags):
    """SmoothL1 untuk estimasi + BCE untuk fault head.

    Kanal dengan fault diberi bobot 3x; loss total = regression + 0.03 * BCE."""
    regression = nn.functional.smooth_l1_loss(
        estimate, target, beta=0.02, reduction="none"
    )
    regression = (regression * (1 + 2 * flags)).mean()
    classification = nn.functional.binary_cross_entropy_with_logits(logits, flags)
    return (regression + 0.03 * classification, regression, classification)


def errors(targets, p):
    """Hitung MAE/RMSE hanya pada pasangan nilai finite."""
    good = np.isfinite(targets) & np.isfinite(p)
    if not good.any():
        return {"n": 0, "mae": None, "rmse": None}
    e = p[good] - targets[good]
    return {
        "n": int(good.sum()),
        "mae": float(np.mean(abs(e))),
        "rmse": float(np.sqrt(np.mean(e * e))),
    }


def evaluate(split_data, pred, prob, filled, thresholds):
    """Evaluasi tiap kanal dan jenis fault; bandingkan raw/GRU pada baris yang sama."""
    report = {}
    truth = split_data["clean"][:, -1, :]
    for channel_index, channel_name in enumerate(CHANNELS):
        labels = split_data["flags"][:, channel_index].astype(int)
        flags = prob[:, channel_index] >= thresholds[channel_index]
        normal = labels == 0
        groups = {}
        for kind in np.unique(split_data["faults"][:, channel_index]):
            ix = split_data["faults"][:, channel_index] == kind
            groups[str(kind)] = {
                "raw": errors(
                    truth[ix, channel_index],
                    split_data["observed"][ix, -1, channel_index],
                ),
                "interpolation": errors(
                    truth[ix, channel_index], filled[ix, channel_index]
                ),
                "gru": errors(truth[ix, channel_index], pred[ix, channel_index]),
            }
        common = np.isfinite(split_data["observed"][:, -1, channel_index])
        report[channel_name] = {
            "common_finite_raw_comparison": {
                "raw": errors(
                    truth[common, channel_index],
                    split_data["observed"][common, -1, channel_index],
                ),
                "gru": errors(
                    truth[common, channel_index], pred[common, channel_index]
                ),
            },
            "raw": errors(
                truth[:, channel_index], split_data["observed"][:, -1, channel_index]
            ),
            "interpolation": errors(truth[:, channel_index], filled[:, channel_index]),
            "gru": errors(truth[:, channel_index], pred[:, channel_index]),
            "per_fault": groups,
            "fault_detection": {
                "precision": float(precision_score(labels, flags, zero_division=0)),
                "recall": float(recall_score(labels, flags, zero_division=0)),
                "f1": float(f1_score(labels, flags, zero_division=0)),
                "false_positive_rate": float(flags[normal].mean()),
                "threshold": float(thresholds[channel_index]),
            },
        }
    return report


def main():
    """Load data → preprocessing → train/validate → pilih checkpoint → evaluasi test → export."""
    parser = argparse.ArgumentParser()
    parser.add_argument("--output")
    parser.add_argument("--epochs", type=int, default=45)
    parser.add_argument("--patience", type=int, default=8)
    parser.add_argument("--hidden", type=int, default=48)
    parser.add_argument("--batch", type=int, default=256)
    parser.add_argument("--seed", type=int, default=20261012)
    args = parser.parse_args()
    run_dir = output_directory(args.output, "stacked-gru")
    torch.set_num_threads(4)
    torch.manual_seed(args.seed)
    np.random.seed(args.seed)
    torch.use_deterministic_algorithms(True)
    # 1. Load tiga split; scaler hanya memakai clean training.
    data = {
        split: np.load(ROOT / f"data/gru/{split}.npz", allow_pickle=False)
        for split in ["train", "validation", "test"]
    }
    scaler = fit_scaler(data["train"]["clean"])
    start = time.perf_counter()
    prepared = {
        split: prepare_data(split_data, scaler) for split, split_data in data.items()
    }
    features = {split: v[0] for split, v in prepared.items()}
    targets = {
        split: normalize(split_data["clean"][:, -1, :], scaler).astype("f4")
        for split, split_data in data.items()
    }
    # 2. GRU + optimizer. DataLoader mengacak urutan windows, bukan isi window.
    model = AerosenseGRU(args.hidden)
    optimizer = torch.optim.Adam(model.parameters(), lr=0.001, weight_decay=1e-05)
    dataset = TensorDataset(
        torch.from_numpy(features["train"]),
        torch.from_numpy(targets["train"]),
        torch.from_numpy(data["train"]["flags"]),
    )
    loader = DataLoader(
        dataset,
        batch_size=args.batch,
        shuffle=True,
        generator=torch.Generator().manual_seed(args.seed),
    )
    history = []
    best_validation_loss = float("inf")
    best_state = None
    epochs_without_improvement = 0
    best_epoch = 0
    # 3. Forward → loss → backward → update weights; validation tanpa gradient.
    for epoch in range(1, args.epochs + 1):
        model.train()
        total = 0.0
        seen = 0
        for batch_inputs, batch_targets, batch_faults in loader:
            optimizer.zero_grad()
            estimates, fault_logits = model(batch_inputs)
            loss, _, _ = loss_fn(estimates, fault_logits, batch_targets, batch_faults)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            total += loss.item() * len(batch_inputs)
            seen += len(batch_inputs)
        model.eval()
        with torch.no_grad():
            validation_estimates, validation_logits = model(
                torch.from_numpy(features["validation"])
            )
            validation_loss, regression_loss, fault_loss = loss_fn(
                validation_estimates,
                validation_logits,
                torch.from_numpy(targets["validation"]),
                torch.from_numpy(data["validation"]["flags"]),
            )
        row = {
            "epoch": epoch,
            "train_loss": total / seen,
            "validation_loss": float(validation_loss),
            "validation_regression_loss": float(regression_loss),
            "validation_bce": float(fault_loss),
        }
        history.append(row)
        print(
            "epoch",
            epoch,
            "train",
            round(row["train_loss"], 5),
            "validation",
            round(float(validation_loss), 5),
            flush=True,
        )
        if float(validation_loss) < best_validation_loss - 1e-06:
            best_validation_loss = float(validation_loss)
            best_state = copy.deepcopy(model.state_dict())
            epochs_without_improvement = 0
            best_epoch = epoch
        else:
            epochs_without_improvement += 1
        if epochs_without_improvement >= args.patience:
            break
    # 4. Gunakan checkpoint terbaik untuk threshold validation dan evaluasi test.
    model.load_state_dict(best_state)
    model.eval()
    predictions = {
        split: predict(model, features[split]) for split in ["validation", "test"]
    }
    thresholds = []
    for channel_index, channel_name in enumerate(CHANNELS):
        prob = predictions["validation"][1][:, channel_index]
        flag = data["validation"]["flags"][:, channel_index].astype(bool)
        options = []
        for t in np.arange(0.1, 1.001, 0.01):
            p = prob >= t
            fpr = float(p[~flag].mean())
            recall = float(p[flag].mean())
            if fpr <= 0.03:
                options.append((recall, -t, t))
        thresholds.append(float(max(options)[2]) if options else 1.001)
    # 5. Export dan periksa parity sebelum menyimpan metadata/checkpoint.
    export_weights(model, run_dir / "weights.npz")
    portable = NumpyGRU(run_dir / "weights.npz", args.hidden)
    parity_inputs = features["test"][:100]
    torch_estimates, torch_fault_scores = predict(model, parity_inputs)
    numpy_predictions = [portable.predict(v) for v in parity_inputs]
    error = max(
        float(
            np.max(abs(np.array([v[0] for v in numpy_predictions]) - torch_estimates))
        ),
        float(
            np.max(
                abs(np.array([v[1] for v in numpy_predictions]) - torch_fault_scores)
            )
        ),
    )
    if error > 3e-06:
        raise ValueError("NumPy/PyTorch parity failed: " + str(error))
    meta = {
        "model_id": "aerosense-stacked-gru-v4",
        "kind": "synthetic_denoising_gru",
        "created_utc": utcnow(),
        "architecture": {
            "class": "torch.nn.GRU",
            "num_layers": 2,
            "hidden_size": args.hidden,
            "input_features": 15,
            "output_regression": 5,
            "auxiliary_fault_outputs": 5,
            "residual_regression": True,
        },
        "channels": CHANNELS,
        "window": WINDOW,
        "cadence_seconds": 60,
        "moving_average_window": 3,
        "scaler": scaler,
        "thresholds": thresholds,
        "input_features": "5 minmax(log1p gas) raw/interpolated + 5 minmax MA + 5 missing masks",
        "parameter_count": sum((p.numel() for p in model.parameters())),
        "best_epoch": best_epoch,
        "field_calibrated": False,
        "national_accuracy_validated": False,
        "mode": "shadow_estimates_raw_preserved",
        "weights": "weights.npz",
        "training_data_sha256": {
            split: hashlib.sha256(
                (ROOT / f"data/gru/{split}.npz").read_bytes()
            ).hexdigest()
            for split in data
        },
        "generation": json.loads((ROOT / "data/gru/generation.json").read_text()),
    }
    writejson(run_dir / "model.json", meta)
    torch.save(
        {"state_dict": model.state_dict(), "metadata": meta}, run_dir / "checkpoint.pt"
    )
    report = {
        "scope": "synthetic proxy regression and injected transient-fault classification, not physical accuracy",
        "best_epoch": best_epoch,
        "history": history,
        "portable_max_error": error,
        "total_train_prepare_export_seconds": time.perf_counter() - start,
        "environment": {
            "python": platform.python_version(),
            "torch": torch.__version__,
            "numpy": np.__version__,
        },
        "splits": {},
    }
    for split in ["validation", "test"]:
        pred = inverse(predictions[split][0], scaler)
        report["splits"][split] = evaluate(
            data[split], pred, predictions[split][1], prepared[split][1], thresholds
        )
        if split == "test":
            np.savez_compressed(
                run_dir / "test_predictions.npz",
                truth=data[split]["clean"][:, -1, :],
                prediction=pred,
                scores=predictions[split][1],
                flags=data[split]["flags"],
            )
    writejson(run_dir / "evaluation.json", report)
    for channel_name, r in report["splits"]["test"].items():
        print(
            channel_name,
            "MAE",
            r["gru"]["mae"],
            "raw MAE",
            r["raw"]["mae"],
            "F1",
            r["fault_detection"]["f1"],
            flush=True,
        )
    print("Saved", run_dir, flush=True)


if __name__ == "__main__":
    main()
