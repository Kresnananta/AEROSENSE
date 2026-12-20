"""Paket LoRa receiver -> preprocessing/GRU -> pilihan nilai -> log JSONL."""
import argparse
import hashlib
import json
import signal
import sys
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
import numpy as np
from model import ROOT, CHANNELS, LIMITS, WINDOW, number, timestamp, prepare, inverse, NumpyGRU, safejson, UNITS

ALIASES = dict(zip(CHANNELS, ["dv", "voc", "e", "t", "rh"]))
CADENCE_S = 60
CADENCE_TOLERANCE_S = 10
MAX_GAP_SLOTS = 3  # paket LoRa hilang berturut-turut yang diisi NaN; lebih dari ini history direset
CLOCK_SKEW_S = 5  # jam node boleh lebih cepat dari jam Pi sebesar ini
# Kanal yang kosong sepanjang window diisi konstan (missing mask 0) hanya untuk input GRU, agar
# kanal lain tetap diproses; GRU belum dilatih dengan sensor yang hilang total. Estimasinya dibuang.
GRU_PLACEHOLDER = {"dust_v": 0.30}


def dust_proxy(voltage, config):
    """Konversi sensitivitas Sharp menjadi proxy debu dalam ug/m3."""
    if voltage is None or not 0 <= voltage <= 5:
        return None
    return max(0., 100 / config["sensitivity_v_per_0_1mgm3"] * (voltage - config["zero_dust_v"]))


class Processor:
    def __init__(self):
        self.meta = json.loads((ROOT / "models/model.json").read_text())
        self.policy = json.loads((ROOT / "models/selection.json").read_text())["channels"]
        self.pm = json.loads((ROOT / "models/pm25.json").read_text())
        nominal = self.pm["nominal"]
        if number(nominal["sensitivity_v_per_0_1mgm3"]) is None or nominal["sensitivity_v_per_0_1mgm3"] <= 0:
            raise ValueError("Sensitivitas Sharp harus positif")
        self.pm.setdefault("mode", "calibrated")
        if self.pm["mode"] not in ("estimate", "calibrated"):
            raise ValueError("pm25.json mode harus 'estimate' atau 'calibrated'")
        for node_id, item in self.pm.setdefault("nominal_nodes", {}).items():
            zero = number(item.get("zero_dust_v", nominal["zero_dust_v"]))
            if zero is None or not 0 <= zero <= 5:
                raise ValueError(f"zero_dust_v {node_id} harus 0-5 V")
        self.gru = NumpyGRU(
            ROOT / "models/weights.npz",
            self.meta["architecture"]["hidden_size"],
            self.meta["architecture"].get("residual_regression", True),
        )
        self.placeholders = self.meta.get("preprocessing", {}).get("placeholder", GRU_PLACEHOLDER)
        self.states = {}

    def nominal_for(self, node):
        """Parameter datasheet, dengan tegangan udara bersih per node bila sudah diukur (nominal_nodes)."""
        nominal = self.pm["nominal"]
        override = self.pm["nominal_nodes"].get(node, {})
        return {**nominal, **{k: v for k, v in override.items() if k in nominal}}

    def process(self, packet, received=None):
        if not isinstance(packet, dict):
            raise ValueError("Paket harus JSON object")
        node = packet.get("node_id", packet.get("n"))
        if node is None or isinstance(node, bool) or not str(node).strip():
            raise ValueError("node_id wajib")
        node = str(node).strip()
        sim = packet.get("simulation", packet.get("sim", False))
        if type(sim) is not bool:
            raise ValueError("simulation harus boolean")
        ts = timestamp(packet.get("timestamp_utc", packet.get("ts", received)))
        raw = {c: number(packet.get(c, packet.get(ALIASES[c]))) for c in CHANNELS}
        boot = str(packet.get("boot_id", packet.get("b", "unknown")))
        seq = packet.get("seq", packet.get("s"))
        if seq is not None and (type(seq) is not int or seq < 0):
            raise ValueError("seq harus integer nonnegative")
        row = {"node_id": node, "timestamp_utc": datetime.fromtimestamp(ts, timezone.utc).isoformat(),
               "simulation": sim, "boot_id": boot, "seq": seq, "raw": raw, "gru": {},
               "selected": {}, "source": {}, "quality": {}, "flags": [], "raw_replaced": False,
               "firmware_pm25_ugm3": number(packet.get("pm25_ugm3", packet.get("pm25"))),
               "model_id": self.meta["model_id"], "units": UNITS,
               "uptime_s": number(packet.get("uptime_s", packet.get("u")))}
        state = self.states.get(node)
        if (received is not None and ts > received + CLOCK_SKEW_S) or state and ts <= state["ts"]:
            row["flags"].append("future_duplicate_or_out_of_order")
            return row
        missed = 0
        if state:
            slots = round((ts-state["ts"]) / CADENCE_S)
            missed = slots - 1
            if (boot != state["boot"] or sim != state["simulation"] or slots < 1 or missed > MAX_GAP_SLOTS
                    or abs(ts-state["ts"]-CADENCE_S*slots) > CADENCE_TOLERANCE_S):
                state, missed = None, 0
                row["flags"].append("history_reset_boot_gap_or_cadence")
        if state is None:
            state = {"history": deque(maxlen=WINDOW), "ts": ts, "seq": None, "boot": boot, "simulation": sim}
        if state["seq"] is not None and seq is not None and seq != state["seq"]+1:
            row["flags"].append("sequence_gap")
        if missed:
            # Slot paket yang hilang masuk sebagai missing mask, bukan alasan warmup ulang.
            row["flags"].append("packet_gap_filled")
            row["missed_packets"] = missed
            state["history"].extend([[np.nan]*len(CHANNELS)]*missed)
        state["history"].append([raw[c] if raw[c] is not None else np.nan for c in CHANNELS])
        row["history_samples"] = len(state["history"])
        estimates = scores = filled = None
        placeholder = []
        if len(state["history"]) == WINDOW:
            window = np.array(state["history"], dtype=float)
            for c, constant in self.placeholders.items():
                if not np.isfinite(window[:, CHANNELS.index(c)]).any():
                    window[:, CHANNELS.index(c)] = constant
                    placeholder.append(c)
            if placeholder:
                row["gru_placeholder"] = placeholder
            try:
                features, filled, _ = prepare(window, self.meta["scaler"], self.meta.get("preprocessing", {}).get("diff"))
                if self.meta.get("preprocessing", {}).get("placeholder_mask"):
                    # Model yang dilatih dengan channel dropout: kanal pengganti ditandai hilang.
                    for c in placeholder:
                        features[:, 10 + CHANNELS.index(c)] = 1.0
                if np.any((features[:, :5] < 0) | (features[:, :5] > 1)):
                    row["flags"].append("outside_training_scale")
                norm, scores = self.gru.predict(features)
                estimates = inverse(norm.copy(), self.meta["scaler"])
            except ValueError:
                row["flags"].append("insufficient_channel_history")
        uptime = number(packet.get("uptime_s", packet.get("u")))
        for i, c in enumerate(CHANNELS):
            value = raw[c]
            valid = value is not None and LIMITS[c][0] <= value <= LIMITS[c][1]
            startup = c in ("tvoc_ppb", "eco2_ppm") and (uptime is None or uptime < 1200)
            estimate = None if estimates is None or startup or c in placeholder else float(estimates[i])
            score = None if scores is None or startup or c in placeholder else float(scores[i])
            setting = self.policy[c]
            eco2_floor = (
                c == "eco2_ppm"
                and valid
                and value <= 400.5
                and (estimate is None or abs(estimate - value) <= 20.0)
            )
            flagged = score is not None and score >= setting["threshold"] and not eco2_floor
            chosen, source = (value, "raw") if valid and not startup else (None, "none")
            if sim and estimate is not None and not startup:
                if not valid:
                    source = setting["missing_source"]
                    chosen = estimate if source == "gru" else float(filled[i])
                elif flagged:
                    chosen, source = estimate, "gru"
            row["gru"][c] = estimate
            row["selected"][c], row["source"][c] = chosen, source
            row["quality"][c] = {"fault_score": score, "flag": "startup" if startup else
                "invalid_or_missing" if not valid else "suspect" if flagged else
                "warmup" if scores is None else "unflagged"}
        nominal = self.nominal_for(node)
        proxy = dust_proxy(raw["dust_v"], nominal)
        # publish: dikirim ke Supabase sebagai pm25_ug_m3. Mode estimate mengirim proxy datasheet
        # (calibrated=false); mode calibrated hanya profil kalibrasi yang lolos evaluasi.
        row["particulate"] = {"value": proxy, "unit": "ug/m3", "source": "sharp_nominal_proxy",
                              "label": "Estimasi PM2.5 / proxy debu", "spatial_eligible": False,
                              "calibrated": False, "zero_dust_v": nominal["zero_dust_v"],
                              "publish": self.pm["mode"] == "estimate" and proxy is not None}
        pm_model = self.pm["nodes"].get(node)
        if pm_model and not sim and pm_model.get("simulation") is False and pm_model.get("evaluation_passed") is True and proxy is not None:
            v = raw["dust_v"]
            inside = pm_model["input_min_v"] <= v <= pm_model["input_max_v"]
            row["particulate"].update(value=max(0, pm_model["slope"]*v+pm_model["intercept"]),
                source="paired_linear_pm25", label="Estimasi PM2.5", reference_id=pm_model["reference_id"],
                spatial_eligible=inside and pm_model.get("evaluation_passed") is True, extrapolated=not inside,
                calibrated=True, publish=True)
        row["selected"]["pm25_ugm3"] = row["particulate"]["value"]
        row["source"]["pm25_ugm3"] = row["particulate"]["source"]
        state.update(ts=ts, seq=seq)
        self.states[node] = state
        return safejson(row)


class Log:
    """Folder log per run; daily=True membuka folder baru (dengan manifest sendiri) tiap hari UTC."""
    def __init__(self, output="logs", settings=None, daily=False, listener=None):
        self.output, self.settings, self.daily, self.listener = Path(output), settings, daily, listener
        self.open()

    def open(self):
        now = datetime.now(timezone.utc)
        self.day = now.date()
        stamp = now.strftime("%Y%m%dT%H%M%S%fZ")
        self.path = self.output / stamp
        self.path.mkdir(parents=True, exist_ok=False)
        manifest = {"created_utc": stamp, "weights_sha256": hashlib.sha256((ROOT/"models/weights.npz").read_bytes()).hexdigest(),
                    "raw_policy": "raw packets retained; processed estimates separate", "schema_version": 2}
        manifest["runtime_versions"] = {"python":sys.version.split()[0], "numpy":np.__version__}
        manifest["source_sha256"] = {name:hashlib.sha256((ROOT/name).read_bytes()).hexdigest() for name in ("model.py", "run.py", "spatial.py", "drift.py")}
        manifest["configuration"] = {name: json.loads((ROOT/name).read_text()) for name in ("settings.json", "models/model.json", "models/selection.json", "models/pm25.json")}
        if self.settings is not None:
            manifest["configuration"]["settings.json"] = self.settings
        (self.path/"manifest.json").write_text(json.dumps(manifest, indent=2))

    def append(self, name, record):
        if self.daily and datetime.now(timezone.utc).date() != self.day:
            self.open()
            print(f"Log harian baru: {self.path}", flush=True)
        with (self.path/(name+".jsonl")).open("a", encoding="utf-8") as stream:
            stream.write(json.dumps(safejson(record), ensure_ascii=False, allow_nan=False)+"\n")
        if self.listener:
            self.listener(name, safejson(record))


def clean_line(text):
    """Buang sampah UART sebelum paket: byte nol (RX tertahan LOW saat E220 boot) dan karakter
    sebelum '{"' pertama (mis. '{' berulang). Return (teks bersih, jumlah karakter dibuang)."""
    cleaned = text.replace("\x00", "")
    start = cleaned.find('{"')
    if start > 0:
        cleaned = cleaned[start:]
    return cleaned, len(text) - len(cleaned)


def is_rssi_byte(line):
    """E220 dengan 'RSSI byte' aktif (REG3 bit 7) mengirim 1 byte kekuatan sinyal setelah tiap paket, tanpa
    newline; readline() (timeout 1 s) lalu mengembalikannya sendirian. Byte tunggal tidak pernah paket valid."""
    return isinstance(line, bytes) and len(line) == 1


def serial_lines(open_port, log, sleep=time.sleep, retry_s=(1, 2, 5, 10, 30)):
    """Baca baris dari receiver; bila USB terlepas/port belum ada, catat event dan sambung ulang."""
    failures = 0
    while True:
        try:
            with open_port() as stream:
                stream.reset_input_buffer()  # sisa byte sebelum port dibuka biasanya sampah saat modul boot
                if failures:
                    log.append("events", {"event":"serial_reconnected", "at_utc":datetime.now(timezone.utc).isoformat()})
                    print("Serial tersambung kembali.", flush=True)
                failures = 0
                while True:
                    yield stream.readline()
        except OSError as exc:  # serial.SerialException turunan OSError
            wait = retry_s[min(failures, len(retry_s)-1)]
            failures += 1
            log.append("events", {"event":"serial_unavailable", "reason":str(exc), "retry_in_s":wait, "attempt":failures,
                                  "at_utc":datetime.now(timezone.utc).isoformat()})
            print(f"Serial tidak tersedia ({exc}); coba lagi {wait} detik.", flush=True)
            sleep(wait)



def main():
    from spatial import coordinates, estimate
    from drift import DriftMonitor
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", help="File JSONL; default replay sembilan node")
    parser.add_argument("--port", help="COM5 di Windows, /dev/ttyUSB0 di Pi")
    parser.add_argument("--baud", type=int, default=9600)
    parser.add_argument("--settings", help="Registry node dan lokasi user")
    parser.add_argument("--output", default=str(ROOT/"logs"))
    parser.add_argument("--verbose", action="store_true", help="Tampilkan proses untuk rekaman terminal")
    parser.add_argument("--delay", type=float, default=0, help="Jeda replay per paket, detik; tidak mengubah timestamp")
    parser.add_argument("--drift-state", help="File baseline drift; default state/drift_state.json untuk serial, tidak disimpan untuk replay")
    parser.add_argument("--drift-reset", action="append", default=[], metavar="NODE_ID",
                        help="Buang baseline drift node ini (atau 'all'), mis. setelah kalibrasi ulang")
    args = parser.parse_args()
    if args.input and args.port:
        parser.error("Pilih input file atau port serial")
    if not 0 <= args.delay <= 10 or args.baud <= 0:
        parser.error("delay harus 0..10, baud harus positif")
    config_path = Path(args.settings) if args.settings else ROOT/("settings.live.json" if args.port else "settings.json")
    settings = json.loads(config_path.read_text(encoding="utf-8-sig"))
    upload, outbox = settings.get("upload") or {}, None
    if args.port and upload.get("enabled"):
        import sqlite3
        from uploader import FORWARDED_EVENTS, Outbox, gru_summary, to_event, to_ingest
        outbox = Outbox(ROOT/upload.get("outbox", "state/outbox.sqlite"))

    def queue(kind, payload):
        try:
            outbox.put(kind, payload)
        except sqlite3.Error as exc:  # antrean upload rusak/penuh tidak boleh menghentikan pencatatan lokal
            print(f"Antrean upload gagal: {exc}", flush=True)

    def forward(name, record):
        # serial_unavailable hanya percobaan pertama per gangguan, agar database tidak dibanjiri.
        if name == "events" and record.get("event") in FORWARDED_EVENTS and record.get("attempt", 1) == 1:
            queue("event", to_event(record))
    processor = Processor()
    log = Log(args.output, settings, daily=bool(args.port), listener=forward if outbox else None)
    weights_sha256 = hashlib.sha256((ROOT/"models/weights.npz").read_bytes()).hexdigest()
    thresholds = {c: processor.policy[c]["threshold"] for c in CHANNELS}
    drift_state = args.drift_state or (ROOT/"state/drift_state.json" if args.port else None)
    drift = DriftMonitor(settings["nodes"], settings.get("drift"), drift_state)
    for node_id in args.drift_reset:
        is_all = node_id == "all"
        drift.reset(None if is_all else node_id)
        log.append("events", {"event": "drift_baseline_reset", "node_id": None if is_all else node_id,
                              **({"scope": "all"} if is_all else {})})
    saved_at = time.monotonic()

    def stop(signum, frame):
        raise KeyboardInterrupt  # systemd stop: tutup log dan simpan baseline drift lewat finally
    signal.signal(signal.SIGTERM, stop)
    spatial_ready = True
    try:
        for point in [settings["user"], *settings["nodes"]]:
            coordinates(point)
    except ValueError:
        spatial_ready = False
        log.append("events", {"event":"spatial_configuration_required", "reason":"Isi koordinat nyata sebelum IDW live"})
    if args.port:
        import serial
        lines = serial_lines(lambda: serial.Serial(args.port, args.baud, timeout=1), log)
    else:
        lines = open(args.input or ROOT/"examples/demo.jsonl", encoding="utf-8-sig")
    count = rejected = references = gru_count = 0
    latest = {}
    modes = set()
    print(f"AEROSENSE | {'SERIAL LIVE' if args.port else 'FILE REPLAY'} | {processor.meta['model_id']}", flush=True)
    n_params = sum(int(v.size) for v in processor.gru.w.values())
    print(f"GRU 2 layer, H48, {n_params:,} parameter | window {WINDOW} per node | cadence 60 detik")
    print(f"Bobot SHA256: {weights_sha256}")
    print(f"Registry: {len(settings['nodes'])} node | IDW p={settings['spatial']['power']} | Log: {log.path}")
    if not spatial_ready:
        print("IDW: konfigurasi lokasi belum diisi; raw dan GRU tetap dicatat.", flush=True)
    try:
        for line in lines:
            if is_rssi_byte(line):
                continue
            original =line.decode("utf-8", errors="replace") if isinstance(line, bytes) else line
            text, dropped = clean_line(original)
            if not text.strip():
                continue
            received = datetime.now(timezone.utc).isoformat()
            entry = {"received_utc":received, "payload":original.rstrip()}
            if dropped:
                entry["junk_chars_dropped"] = dropped
            log.append("received", entry)
            try:
                packet = json.loads(text)
                log.append("raw", packet)
                if not isinstance(packet, dict):
                    raise ValueError("Paket harus JSON object")
                if packet.get("kind") == "reference":
                    if not packet.get("reference_id") or number(packet.get("pm25_ugm3")) is None or float(packet["pm25_ugm3"]) < 0:
                        raise ValueError("Paket reference memerlukan reference_id dan pm25_ugm3 valid")
                    timestamp(packet.get("timestamp_utc", packet.get("ts")))
                    if type(packet.get("simulation", False)) is not bool:
                        raise ValueError("simulation reference harus boolean")
                    log.append("reference", {**packet, "received_utc":received})
                    references += 1
                    continue
                if args.port and packet.get("simulation", packet.get("sim", False)) is not False:
                    raise ValueError("Jalur serial live menolak paket berlabel simulasi")
                row = processor.process(packet, time.time() if args.port else None)
                row["received_utc"] = received
                row["missing_metadata"] = [name for name, present in (
                    ("timestamp_utc", "timestamp_utc" in packet or "ts" in packet),
                    ("seq", row["seq"] is not None), ("boot_id", row["boot_id"] != "unknown"),
                    ("uptime_s", row["uptime_s"] is not None)) if not present]
                skipped = "future_duplicate_or_out_of_order" in row["flags"]
                if not skipped:
                    latest[row["node_id"]] = row
                    try:
                        row["drift"], drift_events = drift.update(row, latest)
                    except Exception as exc:  # drift shadow; jangan sampai menggugurkan row processed
                        row["drift"], drift_events = {}, []
                        log.append("events", {"event":"drift_error", "reason":repr(exc), "node_id":row["node_id"]})
                    for event in drift_events:
                        log.append("events", event)
                        print(f"DRIFT {event['event']} | {event['node_id']} {event['channel']} | "
                              f"deviasi {event['deviation']:+.3f}, ambang {event['threshold']:.3f}", flush=True)
                    if time.monotonic() - saved_at > 600:
                        drift.save()
                        saved_at = time.monotonic()
                log.append("processed", row)
                if outbox and not skipped and not row["simulation"] and row["seq"] is not None:
                    queue("reading", to_ingest(row, packet, text, settings["gateway_id"],
                                               gru_summary(row, processor.meta, thresholds, weights_sha256)))
                count += 1
                modes.add("simulation" if row["simulation"] else "real")
                if skipped:
                    if args.verbose:
                        print(f"[{count:03}] {row['node_id']} SKIP duplicate/future/out-of-order", flush=True)
                    continue
                ready = row["gru"].get("temperature_c") is not None
                gru_count += int(ready)
                if args.verbose:
                    def fmt(value):
                        return "null" if value is None else f"{value:.3f}"
                    print(f"[{count:03}] {row['timestamp_utc']} | {row['node_id']} | "
                          f"{'SIMULASI' if row['simulation'] else 'ASLI'} | history={row['history_samples']}/{WINDOW} | "
                          f"GRU={'RUN' if ready else 'WARMUP/MISSING'}", flush=True)
                    print(f"      T raw={fmt(row['raw']['temperature_c'])} | GRU={fmt(row['gru'].get('temperature_c'))} | "
                          f"selected={fmt(row['selected'].get('temperature_c'))} C ({row['source'].get('temperature_c')}) | "
                          f"PM proxy={fmt(row['particulate']['value'])} ug/m3")
                    item = row["drift"].get("temperature_c", {})
                    print(f"      Drift T: {item.get('status')} | deviasi={fmt(item.get('deviation'))} C | "
                          f"ambang={fmt(item.get('threshold'))} C")
                if spatial_ready:
                    now = time.time() if args.port else timestamp(row["timestamp_utc"])
                    spatial_result = estimate(settings["user"], settings["nodes"], latest.values(), now, settings["spatial"])
                    log.append("spatial", {"timestamp_utc":row["timestamp_utc"], "received_utc":received, **spatial_result})
                    if args.verbose:
                        item = spatial_result["channels"]["temperature_c"]
                        weights = ", ".join(f"{v['node_id']}:{100*v['weight']:.1f}%" for v in item["contributors"])
                        print(f"      IDW T={fmt(item['value'])} C | {item['status']} | {weights}", flush=True)
                if args.delay and not args.port:
                    time.sleep(args.delay)
            except (ValueError, TypeError, KeyError) as exc:
                rejected += 1
                log.append("rejected", {"received_utc":received, "reason":str(exc), "payload":text.rstrip()})
                print(f"REJECT: {exc}", flush=True)
    except KeyboardInterrupt:
        print("\nPengambilan dihentikan. Data yang sudah ditulis tetap tersimpan.")
    except OSError as exc:
        log.append("events", {"event":"io_error", "reason":str(exc)})
        raise
    finally:
        lines.close()
        drift.save()
        if outbox:
            outbox.close()
        summary = {"processed":count, "rejected":rejected, "references":references, "gru_rows":gru_count,
                   "node_ids":sorted(latest), "data_modes":sorted(modes), "spatial_configured":spatial_ready,
                   "input_mode":"serial-live" if args.port else "file-replay",
                   "drift_alarms":drift.alarms()}
        (log.path/"summary.json").write_text(json.dumps(summary, indent=2))
    print(f"SELESAI | {count} paket | {len(latest)} node | {gru_count} keluaran GRU | {references} reference | {rejected} ditolak")
    print(f"Raw, processed, spatial, manifest dan summary: {log.path}", flush=True)


if __name__ == "__main__":
    main()
