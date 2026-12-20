"""Buat replay SIMULASI tiga node dengan drift offset pada satu node untuk demo drift.py.

python examples/make_drift_demo.py
python run.py --input examples/demo-drift.jsonl --settings settings.demo-3.json
"""
import argparse
import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path
import numpy as np


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--days", type=float, default=4)
    parser.add_argument("--drift-node", default="A06")
    parser.add_argument("--drift-start-day", type=float, default=2.5)
    parser.add_argument("--drift-c", type=float, default=2.0, help="Offset suhu akhir, naik linear selama 24 jam")
    parser.add_argument("--loss", type=float, default=0.03, help="Peluang paket LoRa hilang")
    parser.add_argument("--output", default=str(Path(__file__).resolve().parent/"demo-drift.jsonl"))
    args = parser.parse_args()
    rng = np.random.default_rng(20261027)
    nodes = {"A05": (0.0, 1.0), "A06": (0.4, 1.3), "A08": (-0.3, 0.8)}  # offset lokasi, paparan matahari
    start = datetime(2026, 10, 14, tzinfo=timezone.utc)
    minutes = int(args.days*1440)
    drift_start = int(args.drift_start_day*1440)
    weather = np.cumsum(rng.standard_normal(minutes)) * 0.01
    count = 0
    with open(args.output, "w", encoding="utf-8") as stream:
        for k in range(minutes):
            daily = math.sin(2*math.pi*((k/1440+7/24) % 1 - 0.3))  # waktu lokal WIB
            for slot, (node_id, (offset, sun)) in enumerate(nodes.items()):
                if rng.random() < args.loss:
                    continue
                temperature = 29 + 3.5*sun*daily + weather[k] + offset + 0.15*rng.standard_normal()
                humidity = 70 - 12*sun*daily - 3*weather[k] + 2*offset + 0.8*rng.standard_normal()
                if node_id == args.drift_node and k >= drift_start:
                    temperature += args.drift_c * min(1, (k-drift_start)/1440)
                packet = {"node_id": node_id, "timestamp_utc": (start+timedelta(minutes=k, seconds=7*slot)).isoformat(),
                          "simulation": True, "boot_id": "SIMULATED-drift", "seq": k, "uptime_s": 3600+60*k,
                          "dust_v": round(0.3+0.002*rng.standard_normal(), 4), "tvoc_ppb": round(50+rng.standard_normal(), 1),
                          "eco2_ppm": round(500+rng.standard_normal(), 1), "temperature_c": round(temperature, 4),
                          "humidity_rh": round(min(100, humidity), 4)}
                stream.write(json.dumps(packet)+"\n")
                count += 1
    print(f"{count} paket SIMULASI -> {args.output}; drift +{args.drift_c} C pada {args.drift_node} mulai hari {args.drift_start_day}")


if __name__ == "__main__":
    main()
