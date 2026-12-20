"""Ukur waktu inferensi GRU di perangkat ini (mis. Raspberry Pi 4).

python benchmark.py                          # model aktif di models/
python benchmark.py --model-dir ~/v7/models  # model lain (hasil zip Colab) tanpa memasangnya
python benchmark.py --n 2000 --json hasil.json

Dua pengukuran:
  gru_only : NumpyGRU.predict pada satu window fitur (12 x 15/20).
  pipeline : Processor.process per paket (validasi, interpolasi, MA, normalisasi, fitur selisih,
             GRU, pemilihan nilai), sama dengan yang dijalankan gateway setiap paket datang.
"""
import argparse
import json
import platform
import statistics
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
import numpy as np
from model import ROOT, NumpyGRU, prepare
from run import Processor


def stats(samples_ms):
    s = sorted(samples_ms)
    pick = lambda q: s[min(len(s) - 1, int(q * len(s)))]
    return {"n": len(s), "mean_ms": statistics.fmean(s), "median_ms": pick(0.5), "p95_ms": pick(0.95),
            "p99_ms": pick(0.99), "max_ms": s[-1], "min_ms": s[0]}


def device_info():
    info = {"python": sys.version.split()[0], "numpy": np.__version__, "machine": platform.machine(),
            "platform": platform.platform()}
    for key, path in (("model", "/proc/device-tree/model"),):
        try:
            info[key] = Path(path).read_text().strip("\x00\n ")
        except OSError:
            pass
    try:
        info["cpu_temp_c"] = int(Path("/sys/class/thermal/thermal_zone0/temp").read_text()) / 1000
    except (OSError, ValueError):
        pass
    try:
        info["cpu_freq_mhz"] = int(Path("/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq").read_text()) / 1000
    except (OSError, ValueError):
        pass
    return info


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--model-dir", help="Folder berisi model.json, selection.json, weights.npz (default: models/)")
    parser.add_argument("--n", type=int, default=1000, help="Jumlah pengukuran per uji")
    parser.add_argument("--warmup", type=int, default=50)
    parser.add_argument("--json", help="Simpan hasil ke file JSON")
    args = parser.parse_args()

    processor = Processor()
    model_dir = Path(args.model_dir).expanduser() if args.model_dir else ROOT / "models"
    if args.model_dir:
        processor.meta = json.loads((model_dir / "model.json").read_text())
        processor.policy = json.loads((model_dir / "selection.json").read_text())["channels"]
        processor.gru = NumpyGRU(model_dir / "weights.npz", processor.meta["architecture"]["hidden_size"])
    meta = processor.meta
    diff = meta.get("preprocessing", {}).get("diff")
    print(f"Model: {meta['model_id']} | fitur: {meta['architecture']['input_features']} | dari {model_dir}")

    rng = np.random.default_rng(0)
    window = np.column_stack([1.0 + 0.01 * rng.standard_normal(12), 60 + rng.standard_normal(12),
                              450 + rng.standard_normal(12), 29 + 0.1 * rng.standard_normal(12),
                              70 + 0.3 * rng.standard_normal(12)])
    features, _, _ = prepare(window, meta["scaler"], diff)

    for _ in range(args.warmup):
        processor.gru.predict(features)
    gru_ms = []
    for _ in range(args.n):
        t0 = time.perf_counter_ns()
        processor.gru.predict(features)
        gru_ms.append((time.perf_counter_ns() - t0) / 1e6)

    # Pipeline: satu node virtual, paket tiap 60 detik; history penuh setelah 12 paket.
    base = {"n": "bench-01", "b": "bench", "u": 3600, "dv": 1.0, "voc": 60, "e": 450, "t": 29.0, "rh": 70.0}
    ts = 1_800_000_000
    for i in range(12 + args.warmup):
        processor.process({**base, "s": i, "ts": ts + 60 * i, "t": 29 + 0.1 * (i % 3)})
    pipe_ms, seq = [], 12 + args.warmup
    for i in range(args.n):
        packet = {**base, "s": seq + i, "ts": ts + 60 * (seq + i), "t": 29 + 0.1 * (i % 3), "voc": 60 + i % 5}
        t0 = time.perf_counter_ns()
        row = processor.process(packet)
        pipe_ms.append((time.perf_counter_ns() - t0) / 1e6)
    assert row["gru"]["temperature_c"] is not None, "GRU tidak berjalan pada pipeline"

    result = {"created_utc": datetime.now(timezone.utc).isoformat(), "model_id": meta["model_id"],
              "input_features": meta["architecture"]["input_features"], "device": device_info(),
              "gru_only": stats(gru_ms), "pipeline_per_packet": stats(pipe_ms)}
    print(f"Perangkat: {result['device'].get('model', result['device']['platform'])} | Python {result['device']['python']} "
          f"| NumPy {result['device']['numpy']}" + (f" | CPU {result['device']['cpu_temp_c']:.1f} C" if "cpu_temp_c" in result["device"] else ""))
    print(f"{'uji':22s}{'n':>6s}{'mean':>9s}{'median':>9s}{'p95':>9s}{'p99':>9s}{'max':>9s}  (ms)")
    for name in ("gru_only", "pipeline_per_packet"):
        s = result[name]
        print(f"{name:22s}{s['n']:6d}{s['mean_ms']:9.3f}{s['median_ms']:9.3f}{s['p95_ms']:9.3f}{s['p99_ms']:9.3f}{s['max_ms']:9.3f}")
    budget = 60_000 / result["pipeline_per_packet"]["mean_ms"]
    print(f"Paket per menit yang sanggup diproses (rata-rata): ~{budget:,.0f} (kebutuhan: 1 per node per menit)")
    if args.json:
        Path(args.json).write_text(json.dumps(result, indent=2))
        print("Disimpan:", args.json)


if __name__ == "__main__":
    main()
