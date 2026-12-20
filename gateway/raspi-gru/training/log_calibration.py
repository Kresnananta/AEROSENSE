"""Catat data kalibrasi manual dari Hti HT-9600/9601 (PM2.5/PM10) & UNI-T UT333 (Suhu/RH).

Dirancang agar 100% kompatibel dengan training/prepare_pairs.py dan training/fit_pm25.py
sekaligus menyimpan data pembanding suhu & kelembapan (DHT22 vs UT333).

Contoh penggunaan (di Raspberry Pi atau PC yang jamnya sinkron NTP):
  python training/log_calibration.py --node-id node-01 --reference-id HT9600_LAB --temp-ref-id UT333_LAB
  python training/log_calibration.py --node-id node-01 --reference-id HT9600_LAB --logs logs

Format input cepat (dipisah spasi, koma/titik desimal bebas):
  PM2.5                     -> contoh: 24.5           (hanya PM2.5)
  PM2.5 SUHU RH             -> contoh: 24.5 29.3 68.2 (PM2.5 + UT333)
  PM2.5 PM10 SUHU RH        -> contoh: 24.5 31.0 29.3 68.2
  - SUHU RH                 -> contoh: - 29.3 68.2    (hanya suhu & RH)

Perintah khusus:
  loc <nama>   : ubah label kondisi/lokasi (mis. loc indoor_bersih, loc outdoor_parkir)
  note <teks>  : tambah catatan untuk baris berikutnya
  s / stats    : tampilkan ringkasan jumlah data & rentang min-max sejauh ini
  u / undo     : batalkan 1 baris terakhir bila salah ketik
  q / quit     : selesai

Analisa cepat bias suhu/RH setelah selesai (memasangkan CSV dengan logs/processed.jsonl):
  python training/log_calibration.py --analyze calibration_node-01.csv --log-dir logs/20261203*
"""
import argparse
import csv
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from model import number, timestamp

FIELDS = [
    "timestamp_utc",
    "node_id",
    "reference_id",
    "pm25_ugm3",
    "pm10_ugm3",
    "ref_temp_c",
    "ref_rh_pct",
    "temp_reference_id",
    "location",
    "note",
    "simulation",
]


def parse_opt_float(token, lo=None, hi=None, label="nilai"):
    if token in ("-", "_", "none", "null", ""):
        return None
    val = float(token.replace(",", "."))
    if not math.isfinite(val):
        raise ValueError(f"{label} tidak valid")
    if lo is not None and val < lo:
        raise ValueError(f"{label} harus >= {lo}")
    if hi is not None and val > hi:
        raise ValueError(f"{label} harus <= {hi}")
    return val


def parse_entry(line):
    """Parse satu baris input menjadi (pm25, pm10, temp_c, rh_pct)."""
    parts = line.strip().split()
    if len(parts) == 1:
        pm25 = parse_opt_float(parts[0], 0, 5000, "PM2.5")
        pm10, temp_c, rh_pct = None, None, None
    elif len(parts) == 3:
        pm25 = parse_opt_float(parts[0], 0, 5000, "PM2.5")
        pm10 = None
        temp_c = parse_opt_float(parts[1], -40, 80, "Suhu")
        rh_pct = parse_opt_float(parts[2], 0, 100, "RH")
    elif len(parts) == 4:
        pm25 = parse_opt_float(parts[0], 0, 5000, "PM2.5")
        pm10 = parse_opt_float(parts[1], 0, 5000, "PM10")
        temp_c = parse_opt_float(parts[2], -40, 80, "Suhu")
        rh_pct = parse_opt_float(parts[3], 0, 100, "RH")
    else:
        raise ValueError("Gunakan 1 angka (PM2.5), 3 angka (PM2.5 SUHU RH), atau 4 angka (PM2.5 PM10 SUHU RH)")
    if pm25 is None and temp_c is None and rh_pct is None:
        raise ValueError("Minimal satu nilai (PM2.5 atau Suhu/RH) harus diisi")
    return pm25, pm10, temp_c, rh_pct


def latest_node_reading(logs_root, node_id):
    """Ambil paket terbaru node_id dari folder log gateway aktif (opsional, untuk tampilan referensi)."""
    if not logs_root or not logs_root.exists():
        return None
    folders = sorted(p.parent for p in logs_root.glob("*/processed.jsonl"))
    if not folders:
        return None
    processed = folders[-1] / "processed.jsonl"
    try:
        with processed.open("rb") as f:
            f.seek(0, 2)
            size = f.tell()
            f.seek(max(0, size - 65536))
            lines = f.read().decode("utf-8", errors="replace").splitlines()
    except OSError:
        return None
    for raw_line in reversed(lines):
        try:
            row = json.loads(raw_line)
        except ValueError:
            continue
        if row.get("node_id") == node_id and row.get("simulation") is False:
            return row
    return None


def load_rows(path):
    if not path.exists() or path.stat().st_size == 0:
        return []
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def write_all_rows(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)


def print_stats(rows, target_n=120):
    pm = [float(r["pm25_ugm3"]) for r in rows if r.get("pm25_ugm3")]
    tc = [float(r["ref_temp_c"]) for r in rows if r.get("ref_temp_c")]
    rh = [float(r["ref_rh_pct"]) for r in rows if r.get("ref_rh_pct")]
    locs = sorted({r.get("location", "") for r in rows if r.get("location")})
    print(f"\n--- Ringkasan ({len(rows)} total baris; target fit_pm25.py >= {target_n} PM2.5) ---")
    if pm:
        print(f"  PM2.5 : n={len(pm):3d} | min={min(pm):.1f} | max={max(pm):.1f} | rata2={sum(pm)/len(pm):.1f} ug/m3")
    else:
        print("  PM2.5 : belum ada data")
    if tc:
        print(f"  Suhu  : n={len(tc):3d} | min={min(tc):.1f} | max={max(tc):.1f} | rata2={sum(tc)/len(tc):.1f} C")
    if rh:
        print(f"  RH    : n={len(rh):3d} | min={min(rh):.1f} | max={max(rh):.1f} | rata2={sum(rh)/len(rh):.1f} %")
    if locs:
        print(f"  Lokasi: {', '.join(locs)}")
    print()


def analyze_temp_rh(csv_path, log_dirs, tolerance_s=30):
    """Hitung offset, MAE, dan RMSE suhu/RH DHT22 terhadap UT333 dari hasil pencatatan."""
    refs = load_rows(Path(csv_path))
    readings = []
    for d in log_dirs:
        p = Path(d) / "processed.jsonl"
        if p.exists():
            readings.extend(json.loads(line) for line in p.read_text(encoding="utf-8").splitlines() if line.strip())
    if not readings:
        print("Tidak ada processed.jsonl pada --log-dir yang diberikan.")
        return

    readings = [
        r for r in readings
        if r.get("simulation") is False and "future_duplicate_or_out_of_order" not in r.get("flags", [])
    ]
    by_node = {}
    for r in readings:
        by_node.setdefault(r["node_id"], []).append((timestamp(r["timestamp_utc"]), r))

    temp_pairs, rh_pairs = [], []
    used = set()
    for ref in refs:
        nid = ref.get("node_id")
        if nid not in by_node:
            continue
        rt = timestamp(ref["timestamp_utc"])
        cands = [(abs(t - rt), t, row) for t, row in by_node[nid] if (nid, t) not in used]
        if not cands:
            continue
        gap, t, row = min(cands, key=lambda x: x[0])
        if gap > tolerance_s:
            continue
        used.add((nid, t))
        raw = row.get("raw", {})
        ref_t, node_t = number(ref.get("ref_temp_c")), number(raw.get("temperature_c"))
        ref_h, node_h = number(ref.get("ref_rh_pct")), number(raw.get("humidity_rh"))
        if ref_t is not None and node_t is not None:
            temp_pairs.append((node_t, ref_t))
        if ref_h is not None and node_h is not None:
            rh_pairs.append((node_h, ref_h))

    def summarize(name, unit, pairs):
        if not pairs:
            print(f"{name}: tidak ada pasangan dalam toleransi {tolerance_s} detik.")
            return
        diffs = [n - r for n, r in pairs]  # positif = node lebih tinggi dari referensi
        bias = sum(diffs) / len(diffs)
        mae = sum(abs(d) for d in diffs) / len(diffs)
        rmse = math.sqrt(sum(d * d for d in diffs) / len(diffs))
        corrected_mae = sum(abs(d - bias) for d in diffs) / len(diffs)
        r_vals = [r for _, r in pairs]
        print(
            f"{name} (n={len(pairs)}, rentang ref {min(r_vals):.1f}..{max(r_vals):.1f} {unit}):\n"
            f"  Bias (node - ref) = {bias:+.2f} {unit}  (koreksi offset disarankan: {-bias:+.2f} {unit})\n"
            f"  MAE = {mae:.2f} {unit} | RMSE = {rmse:.2f} {unit} | MAE setelah koreksi offset = {corrected_mae:.2f} {unit}"
        )

    print(f"\n=== Analisa Kalibrasi Suhu & RH ({csv_path}) ===")
    summarize("Suhu (DHT22 vs UT333)", "C", temp_pairs)
    summarize("Kelembapan (DHT22 vs UT333)", "%RH", rh_pairs)
    print("\nUntuk kalibrasi Sharp PM2.5, lanjutkan dengan:")
    print(f"  python training/prepare_pairs.py --log-dir {' '.join(log_dirs)} --reference-csv {csv_path}")
    print("  python training/fit_pm25.py --pairs <paired_pm25.csv> --node-id <node-id>\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--node-id", help="ID node yang dikalibrasi, mis. node-01")
    parser.add_argument("--reference-id", default="HT9600_LAB", help="Nama alat pembanding PM2.5, mis. HT9600_LAB")
    parser.add_argument("--temp-ref-id", default="UT333_LAB", help="Nama alat pembanding suhu/RH, mis. UT333_LAB")
    parser.add_argument("--location", default="indoor", help="Label awal lokasi/kondisi, mis. indoor_bersih / outdoor")
    parser.add_argument("--output", help="File CSV output (default: calibration_<node-id>.csv)")
    parser.add_argument("--logs", help="Folder logs/ gateway (opsional: tampilkan bacaan terakhir node)")
    parser.add_argument("--analyze", metavar="CSV", help="Mode analisa: hitung bias/MAE/RMSE suhu & RH dari CSV")
    parser.add_argument("--log-dir", nargs="+", help="Folder log gateway (wajib bersama --analyze)")
    parser.add_argument("--tolerance-s", type=float, default=30.0)
    args = parser.parse_args()

    if args.analyze:
        if not args.log_dir:
            parser.error("--analyze memerlukan --log-dir")
        analyze_temp_rh(args.analyze, args.log_dir, args.tolerance_s)
        return

    if not args.node_id:
        parser.error("--node-id wajib diisi untuk mode pencatatan")

    path = Path(args.output or f"calibration_{args.node_id}.csv")
    logs_root = Path(args.logs) if args.logs else None
    rows = load_rows(path)
    location = args.location
    pending_note = ""
    last_time = None

    print(f"=== Pencatat Kalibrasi AEROSENSE ({args.node_id}) ===")
    print(f"Output      : {path} (sudah ada {len(rows)} baris sebelumnya)")
    print(f"Ref PM2.5   : {args.reference_id} | Ref Suhu/RH: {args.temp_ref_id}")
    print(f"Lokasi awal : {location}")
    print("Input cepat : 'PM2.5 SUHU RH' (mis. 24.5 29.3 68.2) atau 'PM2.5' atau 'PM2.5 PM10 SUHU RH'")
    print("Perintah    : loc <nama> | note <teks> | s (stats) | u (undo) | q (keluar)\n")

    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists() or path.stat().st_size == 0:
        write_all_rows(path, rows)

    while True:
        if logs_root:
            latest = latest_node_reading(logs_root, args.node_id)
            if latest:
                raw = latest.get("raw", {})
                age = (datetime.now(timezone.utc).timestamp() - timestamp(latest.get("received_utc", latest["timestamp_utc"])))
                print(
                    f"  [Node {args.node_id} {age:.0f}s lalu] "
                    f"dv={raw.get('dust_v')} V | T={raw.get('temperature_c')} C | RH={raw.get('humidity_rh')} %"
                )
        try:
            text = input(f"[{location} #{len(rows) + 1}] > ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            break
        if not text:
            continue
        low = text.lower()
        if low in ("q", "quit", "exit"):
            break
        if low in ("s", "stats"):
            print_stats(rows)
            continue
        if low in ("u", "undo"):
            if not rows:
                print("  Belum ada baris untuk dibatalkan.")
                continue
            removed = rows.pop()
            write_all_rows(path, rows)
            print(f"  Dibatalkan: {removed['timestamp_utc']} PM2.5={removed['pm25_ugm3']} T={removed['ref_temp_c']} RH={removed['ref_rh_pct']}")
            continue
        if low.startswith("loc "):
            location = text[4:].strip() or location
            print(f"  Lokasi diubah ke: {location}")
            continue
        if low.startswith("note "):
            pending_note = text[5:].strip()
            print(f"  Catatan untuk entri berikutnya: {pending_note}")
            continue

        try:
            pm25, pm10, temp_c, rh_pct = parse_entry(text)
        except ValueError as exc:
            print(f"  [!] {exc}")
            continue

        now = datetime.now(timezone.utc)
        entry = {
            "timestamp_utc": now.isoformat(),
            "node_id": args.node_id,
            "reference_id": args.reference_id,
            "pm25_ugm3": "" if pm25 is None else f"{pm25:g}",
            "pm10_ugm3": "" if pm10 is None else f"{pm10:g}",
            "ref_temp_c": "" if temp_c is None else f"{temp_c:g}",
            "ref_rh_pct": "" if rh_pct is None else f"{rh_pct:g}",
            "temp_reference_id": args.temp_ref_id if (temp_c is not None or rh_pct is not None) else "",
            "location": location,
            "note": pending_note,
            "simulation": "false",
        }
        pending_note = ""
        rows.append(entry)
        with path.open("a", encoding="utf-8", newline="") as f:
            csv.DictWriter(f, fieldnames=FIELDS).writerow(entry)

        gap = "" if last_time is None else f" (+{(now - last_time).total_seconds():.0f}s)"
        last_time = now
        parts_str = []
        if pm25 is not None:
            parts_str.append(f"PM2.5={pm25:g}")
        if pm10 is not None:
            parts_str.append(f"PM10={pm10:g}")
        if temp_c is not None:
            parts_str.append(f"T={temp_c:g}C")
        if rh_pct is not None:
            parts_str.append(f"RH={rh_pct:g}%")
        print(f"  OK #{len(rows)} @ {now.strftime('%H:%M:%S')} UTC{gap} -> {', '.join(parts_str)}")

    print_stats(rows)
    print(f"Tersimpan di: {path}")


if __name__ == "__main__":
    main()
