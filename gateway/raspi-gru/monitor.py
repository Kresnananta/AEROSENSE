"""Pantau gateway dari log: python monitor.py. Hanya membaca log; aman saat service berjalan.

Menampilkan per node: paket terakhir, paket hilang, raw/GRU/skor fault/flag tiap kanal, status
drift, IDW terakhir, dan event terbaru. Ctrl+C untuk keluar.
"""
import argparse
import json
import sqlite3
import subprocess
import time
from collections import deque
from datetime import datetime
from pathlib import Path
from model import ROOT, CHANNELS, timestamp

LABELS = {"dust_v": "dust V", "tvoc_ppb": "TVOC ppb", "eco2_ppm": "eCO2 ppm",
          "temperature_c": "suhu C", "humidity_rh": "RH %"}
STALE_S = 180
START_BYTES = 2_000_000  # saat monitor dibuka, baca hanya ekor log sebesar ini
RED, YELLOW, GREEN, DIM, BOLD, RESET = "\033[31m", "\033[33m", "\033[32m", "\033[2m", "\033[1m", "\033[0m"


class Tail:
    """Baca baris JSONL baru dari sebuah file, mulai dari ekornya."""
    def __init__(self, path):
        self.path, self.offset = path, None

    def lines(self):
        if not self.path.exists():
            return []
        size = self.path.stat().st_size
        with self.path.open("rb") as stream:
            if self.offset is None:
                self.offset = max(0, size-START_BYTES)
                stream.seek(self.offset)
                if self.offset:
                    self.offset += len(stream.readline())  # buang baris terpotong
            stream.seek(self.offset)
            data = stream.read()
        end = data.rfind(b"\n") + 1  # baris terakhir yang belum selesai ditulis dibaca nanti
        self.offset += end
        result = []
        for line in data[:end].splitlines():
            try:
                result.append(json.loads(line, strict=False))  # payload mentah bisa memuat byte nol
            except ValueError:
                pass
        return result


def is_finished_replay(folder):
    try:
        return json.loads((folder/"summary.json").read_text()).get("input_mode") == "file-replay"
    except (OSError, ValueError):
        return False  # run yang masih berjalan belum menulis summary


class Monitor:
    def __init__(self, log_root, include_replay=False, settings_path=ROOT/"settings.live.json"):
        self.log_root, self.include_replay, self.folder = Path(log_root), include_replay, None
        self.upload_enabled, self.outbox_path = False, ROOT/"state/outbox.sqlite"
        try:
            upload = json.loads(Path(settings_path).read_text(encoding="utf-8-sig")).get("upload") or {}
            self.upload_enabled = bool(upload.get("enabled"))
            if upload.get("outbox"):
                self.outbox_path = ROOT / upload["outbox"]
        except (OSError, ValueError):
            pass
        self.reset()

    def reset(self):
        self.nodes, self.events, self.spatial = {}, deque(maxlen=6), None
        self.rejected = self.junk = 0

    def refresh(self):
        folders = sorted(p.parent for p in self.log_root.glob("*/manifest.json"))
        if not self.include_replay:
            folders = [f for f in folders if not is_finished_replay(f)]
        if not folders:
            return
        if folders[-1] != self.folder:  # run baru atau rollover harian
            self.folder = folders[-1]
            self.reset()
            self.tails = {name: Tail(self.folder/(name+".jsonl")) for name in ("processed", "events", "rejected", "received", "spatial")}
        for row in self.tails["processed"].lines():
            if "future_duplicate_or_out_of_order" in row.get("flags", []):
                continue
            node = self.nodes.setdefault(row["node_id"], {"seqs": deque(maxlen=60)})
            node["row"] = row
            node["seqs"].append((row.get("boot_id"), row.get("seq")))
        self.events.extend(self.tails["events"].lines())
        self.rejected += len(self.tails["rejected"].lines())
        self.junk += sum(1 for r in self.tails["received"].lines() if r.get("junk_chars_dropped"))
        spatial = self.tails["spatial"].lines()
        if spatial:
            self.spatial = spatial[-1]

    def render(self):
        now = time.time()
        out = [f"{BOLD}AEROSENSE monitor{RESET}  {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}  "
               f"service: {service_status('aerosense')}  uploader: {service_status('aerosense-uploader')}  "
               f"log: {self.folder.name if self.folder else '-'}"]
        if not self.nodes:
            hint = "" if self.include_replay else " (folder hasil replay file dilewati; pakai --replay untuk melihatnya)"
            out.append(f"{YELLOW}Belum ada paket live di {self.log_root}{hint}{RESET}")
        if any(n["row"].get("simulation") for n in self.nodes.values()):
            out.append(f"{YELLOW}{BOLD}PERHATIAN: folder ini berisi data SIMULASI, bukan dari node asli.{RESET}")
        for node_id in sorted(self.nodes):
            node, row = self.nodes[node_id], self.nodes[node_id]["row"]
            age = now - timestamp(row.get("received_utc", row["timestamp_utc"]))
            seen = f"{RED}{age:.0f} dtk lalu - TIDAK ADA PAKET BARU{RESET}" if age > STALE_S else f"{age:.0f} dtk lalu"
            mode = f"{YELLOW}SIMULASI{RESET}" if row.get("simulation") else f"{GREEN}ASLI{RESET}"
            out.append(f"\n{BOLD}{node_id}{RESET} {mode}  terakhir {seen}  seq {row.get('seq')}  "
                       f"hilang {lost_pct(node['seqs']):.1f}% (60 paket terakhir)  "
                       f"history {row.get('history_samples', 0)}/12  flags {','.join(row['flags']) or '-'}")
            out.append(f"{DIM}  {'kanal':10s}{'raw':>10s}{'GRU':>10s}{'skor':>7s}  {'flag':20s}{'dipakai':9s}drift{RESET}")
            for c in CHANNELS:
                q, drift = row["quality"][c], row.get("drift", {}).get(c, {})
                flag = q["flag"]
                color = RED if flag == "suspect" else YELLOW if flag in ("warmup", "startup", "invalid_or_missing") else GREEN
                status = drift.get("status", "")
                if drift.get("deviation") is not None:
                    status += f" ({drift['deviation']:+.2f}/{drift['threshold']:.2f})"
                elif status == "learning_baseline":
                    status += f" {100*drift.get('baseline_progress', 0):.0f}%"
                drift_color = RED if status.startswith("drift_suspected") else ""
                out.append(f"  {LABELS[c]:10s}{fmt(row['raw'][c]):>10s}{fmt(row['gru'][c]):>10s}{fmt(q['fault_score'], 2):>7s}  "
                           f"{color}{flag:20s}{RESET}{row['source'][c]:9s}{drift_color}{status}{RESET}")
            pm = row.get("particulate") or {}
            if pm:
                kind = "kalibrasi" if pm.get("calibrated") else "estimasi datasheet"
                if not pm.get("publish"):
                    sent = "tidak dikirim"
                elif self.upload_enabled:
                    sent = "dikirim ke Supabase"
                else:
                    sent = "siap dikirim (upload nonaktif)"
                out.append(f"  {'PM2.5':10s}{fmt(pm.get('value')):>10s} ug/m3  {DIM}{kind}, {sent}{RESET}")
        if self.spatial:
            item = self.spatial["channels"]["temperature_c"]
            out.append(f"\nIDW suhu: {fmt(item['value'])} C ({item['status']}, {item.get('node_count', 0)} node)")
        out.append(f"\nDitolak: {self.rejected}  |  baris dengan sampah UART: {self.junk}  |  upload Supabase: {outbox_status(self.outbox_path)}")
        out.append(f"{BOLD}Event terakhir:{RESET}")
        for event in list(self.events)[-6:] or [{"event": "-"}]:
            color = RED if event["event"] in ("drift_suspected", "serial_unavailable", "drift_error") else ""
            detail = " ".join(f"{k}={v}" for k, v in event.items() if k in ("node_id", "channel", "reason", "at_utc", "timestamp_utc"))
            out.append(f"  {color}{event['event']}{RESET} {detail}")
        return "\n".join(out)


def fmt(value, digits=3):
    return "null" if value is None else f"{value:.{digits}f}"


def lost_pct(seqs):
    """Persentase paket hilang dari nomor seq (per boot_id) dalam jendela terakhir."""
    by_boot = {}
    for boot, seq in seqs:
        if isinstance(seq, int):
            by_boot.setdefault(boot, []).append(seq)
    expected = sum(max(v)-min(v)+1 for v in by_boot.values())
    received = sum(len(set(v)) for v in by_boot.values())
    return 100 * (1 - received/expected) if expected else 0.0


def outbox_status(path=ROOT/"state/outbox.sqlite"):
    """Ringkas antrean upload (hanya baca); '-' bila upload belum pernah aktif."""
    if not path.exists():
        return "-"
    try:
        db = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=2)
        pending, dead, oldest = db.execute("select sum(sent_at is null and dead = 0), sum(dead), "
                                           "min(case when sent_at is null and dead = 0 then created_at end) from outbox").fetchone()
        db.close()
    except sqlite3.Error as exc:
        return f"{YELLOW}tidak terbaca ({exc}){RESET}"
    age = "" if oldest is None else f", tertua {(time.time()-oldest)/60:.0f} mnt"
    color = RED if dead or (oldest and time.time()-oldest > 900) else GREEN
    return f"{color}menunggu {pending or 0}{age}, gagal {dead or 0}{RESET}"


def service_status(name="aerosense"):
    try:
        state = subprocess.run(["systemctl", "is-active", name], capture_output=True, text=True, timeout=2).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return f"{DIM}tidak diketahui{RESET}"
    return f"{GREEN}{state}{RESET}" if state == "active" else f"{YELLOW}{state or 'tidak terpasang'}{RESET}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--logs", default=str(ROOT/"logs"), help="Folder induk log gateway")
    parser.add_argument("--interval", type=float, default=5, help="Detik antar pembaruan layar")
    parser.add_argument("--once", action="store_true", help="Tampilkan sekali lalu keluar")
    parser.add_argument("--replay", action="store_true", help="Ikutkan folder hasil replay file (demo)")
    args = parser.parse_args()
    monitor = Monitor(args.logs, args.replay)
    try:
        while True:
            monitor.refresh()
            screen = monitor.render()
            print(screen if args.once else "\033[H\033[2J" + screen, flush=True)
            if args.once:
                break
            time.sleep(args.interval)
    except KeyboardInterrupt:
        print()


if __name__ == "__main__":
    main()
