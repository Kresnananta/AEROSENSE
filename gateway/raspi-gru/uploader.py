"""Kirim hasil gateway ke Supabase lewat Edge Function gateway-ingest.

run.py menaruh setiap bacaan live dan event ke antrean SQLite (state/outbox.sqlite); proses ini
(python uploader.py) mengirimnya bertahap. Saat internet/DNS putus, data menunggu di antrean dan
dikirim ulang; urutan dan duplikat aman karena ae_ingest unik per (node_id, boot_id, sequence).
"""
import argparse
import hashlib
import json
import signal
import sqlite3
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from model import ROOT, CHANNELS

# Nama metrik gateway -> nama metrik database (ae_rules, ae_training_snapshot).
DB_NAMES = {"tvoc_ppb": "tvoc_ppb", "eco2_ppm": "eco2_ppm", "temperature_c": "temperature_c", "humidity_rh": "humidity_pct"}
GRU_NAMES = {**DB_NAMES, "dust_v": "dust_v"}
FORWARDED_EVENTS = {"drift_suspected", "drift_cleared", "drift_baseline_reset", "drift_error",
                    "serial_unavailable", "serial_reconnected"}
BATCH = 50
RETRY_S = (5, 15, 60, 300, 900)
KEEP_SENT_S = 7 * 86400


def gru_summary(row, meta, thresholds, weights_sha256):
    """Ringkasan GRU fault detection untuk kolom gru (nowcast, horizon 0). None bila GRU belum berjalan."""
    channels = [c for c in GRU_NAMES if row["gru"].get(c) is not None or row["quality"][c].get("fault_score") is not None]
    if not channels:
        return None
    return {
        "model_version": meta["model_id"],
        "artifact_sha256": weights_sha256,
        "task": "fault_detection",
        "horizon_seconds": 0,
        "mode": "shadow",
        "input_features": {"names": [GRU_NAMES[c] for c in channels], "window": meta["window"],
                           "cadence_seconds": meta["cadence_seconds"]},
        "estimates": {GRU_NAMES[c]: row["gru"][c] for c in channels},
        "fault_scores": {GRU_NAMES[c]: row["quality"][c]["fault_score"] for c in channels},
        "thresholds": {GRU_NAMES[c]: thresholds[c] for c in channels},
        "suspect": [GRU_NAMES[c] for c in channels if row["quality"][c]["flag"] == "suspect"],
        "processed_at": datetime.now(timezone.utc).isoformat(),
    }


def to_ingest(row, packet, line, gateway_id, gru):
    """Baris processed.jsonl -> payload ae_ingest. metrics berisi nilai selected (live: raw) dengan nama DB."""
    metrics = {DB_NAMES[c]: row["selected"][c] for c in DB_NAMES if row["selected"].get(c) is not None}
    particulate = row.get("particulate", {})
    # Mode calibrated: hanya hasil kalibrasi. Mode estimate (pm25.json): proxy datasheet juga dikirim,
    # ditandai quality.pm25.calibrated=false. Supabase memperlakukan pm25 sebagai tervalidasi hanya bila
    # ae_nodes.pm25_validated (alert, training).
    if particulate.get("value") is not None and (particulate.get("source") == "paired_linear_pm25" or particulate.get("publish")):
        metrics["pm25_ug_m3"] = particulate["value"]
    channels = {DB_NAMES.get(c, c): {"flag": row["quality"][c]["flag"], "fault_score": row["quality"][c]["fault_score"]}
                for c in CHANNELS}
    drift = {DB_NAMES.get(c, c): {k: v for k, v in item.items() if k in ("status", "deviation", "threshold", "suggested_offset")}
             for c, item in row.get("drift", {}).items()}
    return {
        "node_id": row["node_id"],
        "boot_id": row["boot_id"],
        "sequence": row["seq"],
        "observed_at": row["timestamp_utc"],
        "metrics": metrics,
        "gru": gru,
        "quality": {"invalid": not metrics, "simulation": row["simulation"], "flags": row["flags"],
                    "channels": channels, "drift": drift,
                    "pm25": {"source": particulate.get("source"), "calibrated": bool(particulate.get("calibrated")),
                             "sent": "pm25_ug_m3" in metrics, "zero_dust_v": particulate.get("zero_dust_v"),
                             "reference_id": particulate.get("reference_id")}},
        "raw_metrics": row["raw"],
        "raw_payload": packet,
        "raw_sha256": hashlib.sha256(line.encode("utf-8")).hexdigest(),
        "processing": {"gateway_id": gateway_id, "pipeline": "aerosense-raspi", "source": row["source"],
                       "received_utc": row.get("received_utc"), "missed_packets": row.get("missed_packets", 0),
                       "gru_placeholder": row.get("gru_placeholder", []), "exclude_from_training": row["simulation"]},
    }


def to_event(event):
    """Event events.jsonl -> payload ae_ingest_event (dedupe dari isi event)."""
    observed = event.get("timestamp_utc") or event.get("at_utc") or datetime.now(timezone.utc).isoformat()
    detail = {k: v for k, v in event.items() if k not in ("event", "node_id", "channel", "timestamp_utc", "at_utc")}
    return {"dedupe_key": hashlib.sha256(json.dumps(event, sort_keys=True).encode()).hexdigest(),
            "node_id": event.get("node_id"), "event": event["event"], "channel": DB_NAMES.get(event.get("channel"), event.get("channel")),
            "observed_at": observed, "detail": detail}


class Outbox:
    """Antrean SQLite bersama run.py (menulis) dan uploader.py (mengirim); mode WAL agar tidak saling kunci."""
    def __init__(self, path):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path, timeout=30, isolation_level=None)
        self.db.execute("pragma journal_mode=wal")
        self.db.execute("""create table if not exists outbox (id integer primary key, kind text not null,
            payload text not null, created_at real not null, attempts integer not null default 0,
            next_try real not null default 0, sent_at real, dead integer not null default 0, error text)""")
        self.db.execute("create index if not exists outbox_pending on outbox (dead, sent_at, next_try)")

    def put(self, kind, payload):
        self.db.execute("insert into outbox (kind, payload, created_at) values (?, ?, ?)",
                        (kind, json.dumps(payload, ensure_ascii=False), time.time()))

    def pending(self, limit=BATCH, now=None):
        return self.db.execute("select id, kind, payload, attempts from outbox where sent_at is null and dead = 0 "
                               "and next_try <= ? order by id limit ?", (now or time.time(), limit)).fetchall()

    def sent(self, ids):
        self.db.executemany("update outbox set sent_at = ?, error = null where id = ?", [(time.time(), i) for i in ids])

    def retry(self, item_id, attempts, error):
        wait = RETRY_S[min(attempts, len(RETRY_S)-1)]
        self.db.execute("update outbox set attempts = ?, next_try = ?, error = ? where id = ?",
                        (attempts+1, time.time()+wait, error[:500], item_id))

    def dead(self, item_id, error):
        self.db.execute("update outbox set dead = 1, error = ? where id = ?", (error[:500], item_id))

    def prune(self):
        self.db.execute("delete from outbox where sent_at < ?", (time.time()-KEEP_SENT_S,))
        self.db.execute("pragma wal_checkpoint(TRUNCATE)")

    def close(self):
        if self.db is not None:
            self.db.close()
            self.db = None

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def stats(self):
        row = self.db.execute("select sum(sent_at is null and dead = 0), sum(dead), sum(sent_at is not null), "
                              "min(case when sent_at is null and dead = 0 then created_at end) from outbox").fetchone()
        return {"pending": row[0] or 0, "dead": row[1] or 0, "sent_7d": row[2] or 0,
                "oldest_pending_s": None if row[3] is None else time.time()-row[3]}


def post(url, token, body, timeout=20):
    request = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                     headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read())


def send_batch(outbox, url, token, gateway_id, poster=post):
    """Kirim satu batch. Return jumlah item yang diproses (0 bila antrean kosong)."""
    items = outbox.pending()
    if not items:
        return 0
    readings = [i for i in items if i[1] == "reading"]
    events = [i for i in items if i[1] == "event"]
    body = {"gateway_id": gateway_id, "readings": [json.loads(i[2]) for i in readings], "events": [json.loads(i[2]) for i in events]}
    try:
        response = poster(url, token, body)
    except urllib.error.HTTPError as exc:
        error = f"HTTP {exc.code}"
        for item_id, _, _, attempts in items:
            outbox.retry(item_id, attempts, error)  # 401/413/5xx: konfigurasi atau server; data tetap disimpan
        raise
    except (urllib.error.URLError, OSError, ValueError) as exc:
        for item_id, _, _, attempts in items:
            outbox.retry(item_id, attempts, f"network: {exc}")
        raise
    for group, results in ((readings, response.get("readings", [])), (events, response.get("events", []))):
        ok = []
        for (item_id, _, _, attempts), result in zip(group, results):
            if result.get("ok"):
                ok.append(item_id)
            elif result.get("permanent"):
                outbox.dead(item_id, result.get("error", "permanent"))
            else:
                outbox.retry(item_id, attempts, result.get("error", "retry"))
        outbox.sent(ok)
        for item_id, _, _, attempts in group[len(results):]:
            outbox.retry(item_id, attempts, "missing result")
    return len(items)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--settings", default=str(ROOT/"settings.live.json"))
    parser.add_argument("--once", action="store_true", help="Kirim yang ada lalu keluar")
    parser.add_argument("--status", action="store_true", help="Tampilkan isi antrean lalu keluar")
    args = parser.parse_args()
    settings = json.loads(Path(args.settings).read_text(encoding="utf-8-sig"))
    upload = settings.get("upload") or {}
    outbox = Outbox(ROOT/upload.get("outbox", "state/outbox.sqlite"))

    def stop(signum, frame):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, stop)

    try:
        if args.status:
            print(json.dumps(outbox.stats(), indent=2))
            for item_id, kind, error in outbox.db.execute("select id, kind, error from outbox where dead = 1 order by id desc limit 5"):
                print(f"gagal permanen #{item_id} {kind}: {error}")
            return
        if not upload.get("enabled"):
            print("Upload dinonaktifkan di settings (upload.enabled=false).")
            return
        token = Path(upload["token_file"]).read_text().strip()
        print(f"Uploader {settings['gateway_id']} -> {upload['url']} | antrean {outbox.stats()}", flush=True)
        last_prune = 0
        while True:
            try:
                while send_batch(outbox, upload["url"], token, settings["gateway_id"]) == BATCH:
                    pass
            except (urllib.error.URLError, OSError, ValueError) as exc:
                print(f"Kirim gagal ({exc}); dicoba lagi. Antrean: {outbox.stats()['pending']}", flush=True)
            if args.once:
                print(json.dumps(outbox.stats()))
                return
            if time.time() - last_prune > 3600:
                outbox.prune()
                last_prune = time.time()
            time.sleep(5)
    except KeyboardInterrupt:
        print("\nUploader dihentikan.", flush=True)
    finally:
        outbox.close()


if __name__ == "__main__":
    main()
