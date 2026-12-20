"""Ekspor pasangan raw node + reference PM2.5. Tidak mengubah atau melatih bobot."""
import argparse
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from model import CHANNELS, number, timestamp


def pair_rows(readings, references, tolerance=30):
    grouped = defaultdict(list)
    for ref in references:
        if str(ref.get("simulation", "false")).lower() != "false":
            continue
        raw_pm = ref.get("pm25_ugm3")
        if raw_pm is None or (isinstance(raw_pm, str) and not raw_pm.strip()):
            continue
        value = number(raw_pm)
        if not ref.get("node_id") or not ref.get("reference_id") or value is None or value < 0:
            raise ValueError("Reference wajib: node_id, reference_id, PM2.5 valid, timestamp UTC")
        grouped[ref["node_id"]].append((timestamp(ref["timestamp_utc"]), ref, value))
    used, seen, output = set(), set(), []
    for row in sorted(readings, key=lambda v:timestamp(v["timestamp_utc"])):
        key = row["node_id"], row["timestamp_utc"]
        if row.get("simulation") is not False or key in seen or "future_duplicate_or_out_of_order" in row.get("flags", []):
            continue
        seen.add(key)
        raw = row["raw"]
        if number(raw.get("dust_v")) is None or not 0 <= raw["dust_v"] <= 5:
            continue
        candidates = [(abs(t-timestamp(row["timestamp_utc"])), t, ref, value)
                      for t, ref, value in grouped[row["node_id"]] if (row["node_id"], t) not in used]
        if not candidates:
            continue
        gap, t, ref, value = min(candidates, key=lambda v:v[0])
        if gap > tolerance:
            continue
        used.add((row["node_id"], t))
        output.append({"timestamp_utc":row["timestamp_utc"], "node_id":row["node_id"], **raw,
                       "ref_timestamp_utc":ref["timestamp_utc"], "ref_pm25_ugm3":value,
                       "reference_id":ref["reference_id"], "time_delta_s":gap, "simulation":False,
                       "boot_id":row.get("boot_id"), "seq":row.get("seq"), "uptime_s":row.get("uptime_s")})
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--log-dir", required=True, nargs="+",
                        help="Satu atau lebih folder log (service membuat folder baru tiap restart/hari), mis. logs/20261111*")
    parser.add_argument("--reference-csv", help="Default reference.jsonl dalam log. CSV memakai kolom template.")
    parser.add_argument("--tolerance-s", type=float, default=30)
    parser.add_argument("--output", default=None)
    args = parser.parse_args()
    if not 0 <= args.tolerance_s <= 60:
        parser.error("tolerance-s harus 0..60")
    folders = [Path(v) for v in args.log_dir]
    readings, refs = [], []
    for folder in folders:
        processed = folder/"processed.jsonl"
        if not processed.exists():
            print(f"Lewati {folder}: belum ada processed.jsonl")
            continue
        rows = [json.loads(v) for v in processed.read_text().splitlines() if v.strip()]
        print(f"{folder}: {len(rows)} paket")
        readings += rows
        if not args.reference_csv and (folder/"reference.jsonl").exists():
            refs += [json.loads(v) for v in (folder/"reference.jsonl").read_text().splitlines() if v.strip()]
    if not readings:
        parser.error("Tidak ada processed.jsonl di folder log yang diberikan")
    if args.reference_csv:
        with open(args.reference_csv, encoding="utf-8-sig", newline="") as stream:
            refs = list(csv.DictReader(stream))
    else:
        for ref in refs:
            if "timestamp_utc" not in ref:
                from datetime import datetime, timezone
                ref["timestamp_utc"] = datetime.fromtimestamp(timestamp(ref["ts"]), timezone.utc).isoformat()
    rows = pair_rows(readings, refs, args.tolerance_s)
    output = Path(args.output) if args.output else (folders[0] if len(folders) == 1 else Path("."))/"paired_pm25.csv"
    fields = ["timestamp_utc", "node_id", *CHANNELS, "ref_timestamp_utc", "ref_pm25_ugm3",
              "reference_id", "time_delta_s", "simulation", "boot_id", "seq", "uptime_s"]
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)
    print(f"{len(rows)} pasangan data ASLI -> {output}")
    print("Reference wajib diukur bersamaan dan berdekatan secara fisik. Target hanya PM2.5, bukan lima target GRU.")


if __name__ == "__main__":
    main()
