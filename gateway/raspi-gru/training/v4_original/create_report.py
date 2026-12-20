"""Buat grafik dan tabel evaluasi dari satu training run."""

import argparse
import base64
import html
import json
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from aerosense.common import output_directory
from aerosense.runtime import Processor

LABELS = {
    "dust_v": "Sharp voltage (V)",
    "tvoc_ppb": "TVOC (ppb)",
    "eco2_ppm": "eCO2 (equiv. ppm)",
    "temperature_c": "Suhu (degC)",
    "humidity_rh": "Humidity (%RH)",
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--model", type=Path, default=ROOT / "models/public-gru/model.json"
    )
    parser.add_argument("--output")
    args = parser.parse_args()
    model = json.loads(args.model.read_text(encoding="utf-8"))
    evaluation = json.loads(
        (args.model.parent / "evaluation.json").read_text(encoding="utf-8")
    )
    output = output_directory(args.output, "gru-report")

    # Raw dan GRU dibandingkan pada baris yang sama; dropout tanpa raw dikeluarkan.
    rows = []
    for channel, result in evaluation["splits"]["test"].items():
        common = result["common_finite_raw_comparison"]
        rows.append(
            {
                "channel": channel,
                "raw_mae": common["raw"]["mae"],
                "gru_mae": common["gru"]["mae"],
                "raw_rmse": common["raw"]["rmse"],
                "gru_rmse": common["gru"]["rmse"],
                "samples": common["raw"]["n"],
                "fault_f1": result["fault_detection"]["f1"],
            }
        )
    metrics = pd.DataFrame(rows)
    metrics.to_csv(output / "test_metrics.csv", index=False)

    # Grafik memakai history epoch dari run ini, bukan angka contoh.
    history = pd.DataFrame(evaluation["history"])
    figure, axis = plt.subplots(figsize=(9, 3.5))
    axis.plot(history.epoch, history.train_loss, label="Training loss")
    axis.plot(history.epoch, history.validation_loss, label="Validation loss")
    axis.axvline(
        model["best_epoch"], color="gray", linestyle="--", label="Best checkpoint"
    )
    axis.set(xlabel="Epoch", ylabel="Loss", title="GRU training history")
    axis.legend(frameon=False)
    figure.tight_layout()
    figure.savefig(output / "training_curve.png", dpi=160)
    plt.close(figure)

    packets = [
        json.loads(line)
        for line in (ROOT / "examples/demo_node.jsonl").read_text().splitlines()
    ]
    processor = Processor(model_path=args.model)
    results = [processor.process(packet) for packet in packets]
    (output / "demo-results.jsonl").write_text(
        "\n".join(json.dumps(row, allow_nan=False) for row in results) + "\n",
        encoding="utf-8",
    )
    with np.load(ROOT / "examples/demo_truth.npz", allow_pickle=False) as demo:
        clean, observed = demo["clean"], demo["observed"]
    figure, axes = plt.subplots(3, 1, figsize=(10, 7), sharex=True)
    for channel_index, axis in zip([0, 1, 3], axes):
        channel = model["channels"][channel_index]
        estimates = [row["estimated_readings"].get(channel, np.nan) for row in results]
        axis.plot(clean[:, channel_index], label="Clean proxy")
        axis.plot(observed[:, channel_index], label="Observed", alpha=0.65)
        axis.plot(estimates, label="GRU estimate")
        axis.set_ylabel(LABELS[channel])
        axis.legend(frameon=False, fontsize=8)
    axes[-1].set_xlabel("Minute")
    figure.suptitle("Replay sintetis")
    figure.tight_layout()
    figure.savefig(output / "demo_gru.png", dpi=150)
    plt.close(figure)

    def image(name):
        return (
            "data:image/png;base64,"
            + base64.b64encode((output / name).read_bytes()).decode()
        )

    page = f"""<!doctype html><html lang="id"><meta charset="utf-8">
    <title>AEROSENSE - Evaluasi GRU</title>
    <style>body{{font:16px/1.6 system-ui;max-width:1050px;margin:36px auto;padding:0 22px;color:#20343a}}
    table{{width:100%;border-collapse:collapse;font-size:14px}}td,th{{padding:8px;border-bottom:1px solid #ddd;text-align:left}}img{{max-width:100%}}</style>
    <h1>AEROSENSE - Evaluasi GRU</h1>
    <p>Run: {html.escape(model['created_utc'])}<br>Model: {html.escape(str(args.model))}</p>
    <p>{model['parameter_count']:,} parameters; best epoch {model['best_epoch']}; {len(history)} epochs dijalankan.</p>
    <p>Dataset: komposit sintetis berbasis rekaman publik. Metrik mengukur pemulihan clean proxy; validasi sensor fisik merupakan tahap berikutnya.</p>
    <h2>Training history</h2><img src="{image('training_curve.png')}" alt="Training dan validation loss">
    <h2>Test metrics</h2>{metrics.to_html(index=False, border=0)}
    <p>Perbandingan raw/GRU menggunakan baris yang sama. Detail per fault tersimpan dalam evaluation.json.</p>
    <h2>Replay</h2><img src="{image('demo_gru.png')}" alt="Raw readings dan estimasi GRU pada replay sintetis">
    </html>"""
    (output / "hasil-gru.html").write_text(page, encoding="utf-8")
    print("Report:", output / "hasil-gru.html")


if __name__ == "__main__":
    main()
