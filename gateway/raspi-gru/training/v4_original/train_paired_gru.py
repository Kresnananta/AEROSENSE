"""Fine-tuning per node dengan pasangan pengukuran SPS30/SHT45 yang sinkron."""

import argparse
import json
import sys
import time
import copy
import hashlib
from pathlib import Path
import numpy as np
import pandas as pd
import torch
from torch import nn
from torch.utils.data import TensorDataset, DataLoader

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from aerosense.common import (
    CHANNELS,
    WINDOW,
    timestamp,
    writejson,
    output_directory,
    utcnow,
)
from aerosense.preprocessing import fit_scaler, prepare
from aerosense.gru_network import AerosenseGRU, export_weights
from aerosense.gru_numpy import NumpyGRU

TARGETS = ["ref_pm25_ugm3", "ref_temperature_c", "ref_humidity_rh"]
OUTPUTS = ["pm25_ugm3", "temperature_c", "humidity_rh"]


def make_windows(frame):
    """Bentuk history tanpa melintasi restart/gap; target adalah pembanding pada waktu akhir."""
    xs = []
    ys = []
    times = []
    a = frame[CHANNELS].to_numpy(dtype=float)
    y = frame[TARGETS].to_numpy(dtype=float)
    ts = frame.timestamp_utc.map(timestamp).to_numpy()
    boots = (
        frame.boot_id.astype(str).to_numpy()
        if "boot_id" in frame
        else np.repeat("unknown", len(frame))
    )
    for end in range(WINDOW - 1, len(frame)):
        lo = end - WINDOW + 1
        delta = np.diff(ts[lo : end + 1])
        if np.any((delta < 55) | (delta > 65)) or len(set(boots[lo : end + 1])) != 1:
            continue
        if not np.isfinite(y[end]).all():
            continue
        if "uptime_s" in frame and (
            pd.isna(frame.uptime_s.iloc[end]) or frame.uptime_s.iloc[end] < 1200
        ):
            continue
        xs.append(a[lo : end + 1])
        ys.append(y[end])
        times.append(ts[end])
    return (np.array(xs), np.array(ys), np.array(times))


def main():
    """Split waktu sebelum windowing, fit scaler di train, lalu fine-tune tiga target pembanding."""
    parser = argparse.ArgumentParser()
    parser.add_argument("--pairs", required=True)
    parser.add_argument("--node-id", required=True)
    parser.add_argument("--output")
    parser.add_argument("--epochs", type=int, default=35)
    parser.add_argument("--allow-simulated", action="store_true")
    args = parser.parse_args()
    df = pd.read_csv(args.pairs)
    for channel_name in ["timestamp_utc", "node_id", "simulation", *CHANNELS, *TARGETS]:
        if channel_name not in df:
            raise ValueError("Missing column " + channel_name)
    df = df[df.node_id.astype(str) == args.node_id].copy()
    if df.empty:
        raise ValueError("No rows for node " + args.node_id)
    simulation = df.simulation.astype(str).str.lower().isin(["true", "1", "1.0"]).any()
    if simulation and (not args.allow_simulated):
        raise ValueError(
            "SIMULATED pairs rejected; use only for software test with --allow-simulated"
        )
    if "reference_id" not in df or df.reference_id.dropna().nunique() != 1:
        raise ValueError("Exactly one recorded reference_id is required")
    df["_ts"] = df.timestamp_utc.map(timestamp)
    df = df.sort_values("_ts").drop_duplicates("_ts").reset_index(drop=True)
    n = len(df)
    splits = {
        "train": df.iloc[: int(n * 0.7)],
        "validation": df.iloc[int(n * 0.7) : int(n * 0.85)],
        "test": df.iloc[int(n * 0.85) :],
    }
    windows = {
        split: make_windows(split_frame) for split, split_frame in splits.items()
    }
    for split, (a, y, t) in windows.items():
        if len(a) < 24:
            raise ValueError(
                f"{split}: need >=24 contiguous windows; got {len(a)}. Collect more paired data."
            )
    scaler = fit_scaler(windows["train"][0])
    ymin = windows["train"][1].min(axis=0)
    yscale = np.maximum(windows["train"][1].max(axis=0) - ymin, 1e-06)
    prepared = {}
    for split, (a, y, t) in windows.items():
        valid_indices = []
        prepared_inputs = []
        for i, w in enumerate(a):
            try:
                x, _, _ = prepare(w, scaler)
            except ValueError:
                continue
            prepared_inputs.append(x)
            valid_indices.append(i)
        if len(prepared_inputs) < 24:
            raise ValueError("Insufficient valid history for " + split)
        prepared[split] = (
            np.asarray(prepared_inputs, dtype="f4"),
            ((y[valid_indices] - ymin) / yscale).astype("f4"),
            t[valid_indices],
        )
    run_dir = output_directory(args.output, "paired-gru")
    torch.set_num_threads(4)
    torch.manual_seed(20261012)
    hidden = 48
    model = AerosenseGRU(hidden, outputs=3, residual=False)
    public = ROOT / "models/public-gru/weights.npz"
    if public.exists():
        with np.load(public) as f:
            state = model.state_dict()
            for k in state:
                if (
                    k.startswith("gru.")
                    and k in f
                    and (tuple(state[k].shape) == f[k].shape)
                ):
                    state[k] = torch.from_numpy(f[k])
            model.load_state_dict(state)
    optimizer = torch.optim.Adam(model.parameters(), lr=0.001)
    a, y, _ = prepared["train"]
    loader = DataLoader(
        TensorDataset(torch.from_numpy(a), torch.from_numpy(y)),
        batch_size=128,
        shuffle=True,
        generator=torch.Generator().manual_seed(20261012),
    )
    best_validation_loss = float("inf")
    best_weights = None
    epochs_without_improvement = 0
    hist = []
    for epoch in range(1, args.epochs + 1):
        model.train()
        total = 0
        for x, y in loader:
            optimizer.zero_grad()
            pred, _ = model(x)
            loss = nn.functional.smooth_l1_loss(pred, y, beta=0.05)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1)
            optimizer.step()
            total += float(loss.detach()) * len(x)
        model.eval()
        with torch.no_grad():
            pred, _ = model(torch.from_numpy(prepared["validation"][0]))
            validation_loss = float(
                nn.functional.smooth_l1_loss(
                    pred, torch.from_numpy(prepared["validation"][1]), beta=0.05
                )
            )
        hist.append(
            {
                "epoch": epoch,
                "train_loss": total / len(a),
                "validation_loss": validation_loss,
            }
        )
        print("epoch", epoch, "validation", round(validation_loss, 5), flush=True)
        if validation_loss < best_validation_loss - 1e-06:
            best_validation_loss = validation_loss
            best_weights = copy.deepcopy(model.state_dict())
            epochs_without_improvement = 0
        else:
            epochs_without_improvement += 1
        if epochs_without_improvement >= 7:
            break
    model.load_state_dict(best_weights)
    model.eval()
    export_weights(model, run_dir / "weights.npz")
    portable = NumpyGRU(run_dir / "weights.npz", hidden, residual=False)
    x = prepared["test"][0]
    with torch.no_grad():
        pred, _ = model(torch.from_numpy(x))
        pred = pred.numpy()
    expected = pred * yscale + ymin
    truth = prepared["test"][1] * yscale + ymin
    parity = np.array([portable.predict(v)[0] for v in x[:30]])
    error = float(np.max(abs(parity - pred[:30])))
    if error > 3e-06:
        raise ValueError("Paired export parity failed")
    metrics = {}
    for i, channel_name in enumerate(OUTPUTS):
        e = expected[:, i] - truth[:, i]
        metrics[channel_name] = {
            "mae": float(abs(e).mean()),
            "rmse": float(np.sqrt((e * e).mean())),
        }
    meta = {
        "model_id": "aerosense-paired-gru-" + utcnow(),
        "kind": "paired_comparative_gru",
        "node_id": args.node_id,
        "simulation": bool(simulation),
        "architecture": {
            "num_layers": 2,
            "hidden_size": hidden,
            "input_features": 15,
            "output_regression": 3,
            "residual_regression": False,
        },
        "scaler": scaler,
        "target_scaler": {"minimum": ymin.tolist(), "scale": yscale.tolist()},
        "outputs": OUTPUTS,
        "weights": "weights.npz",
        "references": {
            "id": str(df.reference_id.dropna().iloc[0]),
            "PM": (
                str(df.pm_reference.dropna().iloc[0])
                if "pm_reference" in df
                else "recorded_PM_reference"
            ),
            "temperature_RH": (
                str(df.trh_reference.dropna().iloc[0])
                if "trh_reference" in df
                else "recorded_TRH_reference"
            ),
        },
        "paired_data_sha256": hashlib.sha256(Path(args.pairs).read_bytes()).hexdigest(),
        "gas_calibrated": False,
        "input_ranges": {
            "minimum": np.nanmin(windows["train"][0], axis=(0, 1)).tolist(),
            "maximum": np.nanmax(windows["train"][0], axis=(0, 1)).tolist(),
        },
    }
    writejson(run_dir / "model.json", meta)
    writejson(
        run_dir / "evaluation.json",
        {
            "simulation": bool(simulation),
            "split_rows": {
                split: len(split_frame) for split, split_frame in splits.items()
            },
            "split_windows": {split: len(v[0]) for split, v in prepared.items()},
            "metrics": metrics,
            "portable_max_error": error,
            "history": hist,
            "scope": "comparison to recorded references, not regulatory ground truth",
        },
    )
    print("Saved paired GRU", run_dir)


if __name__ == "__main__":
    main()
