"""Catat angka PM2.5 alat pembanding (mis. air purifier) yang dibaca manual dari layarnya.

Jalankan di Raspberry Pi (jam yang sama dengan gateway), lalu ketik angka di layar purifier
kira-kira sekali per menit dan tekan Enter. Waktu UTC dicatat otomatis. Hasilnya CSV yang
dibaca training/prepare_pairs.py --reference-csv. Ketik q untuk selesai.

  .venv/bin/python training/log_reference.py --node-id node-01 --reference-id PURIFIER_SHARP_RUANG1
"""
import argparse
import csv
from datetime import datetime, timezone
from pathlib import Path

FIELDS = ["timestamp_utc", "node_id", "reference_id", "pm25_ugm3", "simulation"]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--node-id", required=True)
    parser.add_argument("--reference-id", required=True, help="Nama tetap alat pembanding, mis. PURIFIER_SHARP_RUANG1")
    parser.add_argument("--output", default="reference_purifier.csv")
    args = parser.parse_args()
    path = Path(args.output)
    new = not path.exists() or path.stat().st_size == 0
    count, last = 0, None
    print(f"Mencatat ke {path}. Ketik angka purifier lalu Enter (sekitar 1x per menit). q = selesai.")
    with path.open("a", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=FIELDS)
        if new:
            writer.writeheader()
        while True:
            try:
                text = input("PM purifier: ").strip().replace(",", ".")
            except EOFError:
                break
            if text.lower() in ("q", "quit", "exit"):
                break
            try:
                value = float(text)
                if value < 0:
                    raise ValueError
            except ValueError:
                print("  Bukan angka >= 0, tidak dicatat.")
                continue
            now = datetime.now(timezone.utc)
            writer.writerow({"timestamp_utc": now.isoformat(), "node_id": args.node_id,
                             "reference_id": args.reference_id, "pm25_ugm3": value, "simulation": "false"})
            stream.flush()
            count += 1
            gap = "" if last is None else f", {(now - last).total_seconds():.0f} s sejak catatan sebelumnya"
            print(f"  #{count} {value:g} ug/m3 @ {now.strftime('%H:%M:%S')} UTC{gap}")
            last = now
    print(f"Selesai: {count} catatan baru di {path}. Butuh minimal 120 pasangan untuk fit_pm25.py.")


if __name__ == "__main__":
    main()
