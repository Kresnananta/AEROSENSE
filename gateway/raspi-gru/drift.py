"""Deteksi drift per node dari konsistensi dengan node sebanding. Shadow: raw tidak diubah.

Untuk setiap pasangan node (i, j) dengan site_group dan comparison group sama, selisih
raw_i - raw_j dipelajari per jam UTC saat commissioning, ketika sensor dianggap sehat.
Baseline per jam menyerap selisih lokasi yang berulang (naungan, matahari pagi, ketinggian).
Setelah itu EWMA (~6 jam) dari selisih dikurangi baseline jam itu adalah deviasi pasangan.
Node dinyatakan drift bila mayoritas pasangannya menyimpang melewati ambang ke arah yang
sama selama ~2 jam beruntun: node yang drift menyimpang terhadap semua tetangga, node sehat hanya
terhadap tetangga yang drift. Butuh minimal tiga node; dengan dua node arah kesalahan tidak
bisa ditentukan. Hanya offset yang diestimasi, bukan perubahan gain.
"""
import json
import math
import os
from pathlib import Path
from model import LIMITS, number, timestamp

DEFAULTS = {
    "min_nodes": 3,
    "baseline_per_hour": 100,
    "ewma_samples": 360,
    "persist_samples": 120,
    "z": 3.0,
    "time_spread_s": 90,
    "tolerance": {"temperature_c": 0.6, "humidity_rh": 4.0},
}


def median(values):
    v = sorted(values)
    mid = len(v) // 2
    return v[mid] if len(v) % 2 else (v[mid-1]+v[mid]) / 2


class DriftMonitor:
    def __init__(self, nodes, settings=None, state_path=None):
        self.cfg = {**DEFAULTS, **(settings or {})}
        self.cfg["tolerance"] = {**DEFAULTS["tolerance"], **self.cfg["tolerance"]}
        for key in ("min_nodes", "baseline_per_hour", "ewma_samples", "persist_samples"):
            if type(self.cfg[key]) is not int or self.cfg[key] < 1:
                raise ValueError(f"drift.{key} harus integer positif")
        if self.cfg["min_nodes"] < 3:
            raise ValueError("drift.min_nodes minimal 3; dua node tidak dapat menunjuk node yang drift")
        if any(number(v) is None or v <= 0 for v in [self.cfg["z"], self.cfg["time_spread_s"], *self.cfg["tolerance"].values()]):
            raise ValueError("drift.z, time_spread_s dan tolerance harus positif")
        self.registry = {n["node_id"]: n for n in nodes if n.get("enabled", True) is True}
        self.alpha = 2 / (self.cfg["ewma_samples"]+1)
        self.state_path = Path(state_path) if state_path else None
        self.state = {"pairs": {}, "nodes": {}}
        if self.state_path and self.state_path.exists():
            try:
                saved = json.loads(self.state_path.read_text())
                if saved.get("schema_version") == 2:
                    self.state = saved["state"]
            except (OSError, ValueError, KeyError, TypeError) as exc:
                print(f"Peringatan: baseline drift rusak ({exc}); mulai ulang dari awal.", flush=True)

    def alarms(self):
        return sorted(k for k, v in self.state["nodes"].items() if v["alarm"])

    def reset(self, node_id=None):
        """Buang baseline (semua, atau semua pasangan yang memuat node ini), mis. setelah kalibrasi ulang."""
        if node_id is None:
            self.state = {"pairs": {}, "nodes": {}}
            return
        self.state["pairs"] = {k: v for k, v in self.state["pairs"].items() if node_id not in k.split("|")[:2]}
        self.state["nodes"] = {k: v for k, v in self.state["nodes"].items() if k.split("|")[0] != node_id}

    def save(self):
        if not self.state_path:
            return
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.state_path.with_suffix(".tmp")
        temporary.write_text(json.dumps({"schema_version": 2, "state": self.state}))
        os.replace(temporary, self.state_path)

    def _value(self, row, channel):
        value = number(row.get("raw", {}).get(channel))
        if value is None or not LIMITS[channel][0] <= value <= LIMITS[channel][1]:
            return None
        if row.get("quality", {}).get(channel, {}).get("flag") == "startup":
            return None
        return value

    @staticmethod
    def _held(result, track, value):
        """Alarm tetap berlaku walau update ini tidak dapat dievaluasi (tetangga hilang, raw invalid)."""
        if track and track["alarm"]:
            result.update(status="drift_suspected", evaluated=False, suggested_offset=track["offset"])
            if value is not None:
                result["corrected_shadow"] = value - track["offset"]
        return result

    def update(self, row, latest):
        """Perbarui track node pada row ini. latest: row terbaru per node_id. Return (hasil, events)."""
        results, events = {}, []
        node = self.registry.get(row["node_id"])
        ts = timestamp(row["timestamp_utc"])
        mode = "sim" if row.get("simulation") else "live"
        hour = int(ts // 3600) % 24
        for channel, tolerance in self.cfg["tolerance"].items():
            group = node.get("comparison_groups", {}).get(channel) if node else None
            if not group:
                results[channel] = {"status": "not_configured"}
                continue
            track_key = "|".join([row["node_id"], channel, group, mode])
            held = self.state["nodes"].get(track_key)
            value = self._value(row, channel)
            if value is None:
                results[channel] = self._held({"status": "invalid_or_missing"}, held, None)
                continue
            peers = {}
            for peer_id, peer_row in latest.items():
                peer = self.registry.get(peer_id)
                if (peer_id == row["node_id"] or peer is None or peer.get("site_group") != node.get("site_group")
                        or peer.get("comparison_groups", {}).get(channel) != group
                        or bool(peer_row.get("simulation")) != bool(row.get("simulation"))
                        or abs(timestamp(peer_row["timestamp_utc"])-ts) > self.cfg["time_spread_s"]):
                    continue
                peer_value = self._value(peer_row, channel)
                if peer_value is not None:
                    peers[peer_id] = peer_value
            if len(peers)+1 < self.cfg["min_nodes"]:
                results[channel] = self._held({"status": "insufficient_peers", "node_count": len(peers)+1}, held, value)
                continue
            deviations, thresholds, progress = [], [], []
            for peer_id, peer_value in peers.items():
                key = "|".join([row["node_id"], peer_id, channel, group, mode])
                pair = self.state["pairs"].setdefault(key, {"bins": [[0, 0.0, 0.0] for _ in range(24)],
                                                            "std": None, "ewma": 0.0})
                difference = value - peer_value
                count, mean, m2 = pair["bins"][hour]
                if pair["std"] is None:
                    count += 1
                    new_mean = mean + (difference-mean) / count
                    pair["bins"][hour] = [count, new_mean, m2 + (difference-new_mean)*(difference-mean)]
                    done = min(b[0] for b in pair["bins"]) / self.cfg["baseline_per_hour"]
                    if done >= 1:
                        total = sum(b[0] for b in pair["bins"])
                        pair["std"] = math.sqrt(sum(b[2] for b in pair["bins"]) / max(1, total-24))
                    progress.append(min(1, done))
                    continue
                pair["ewma"] += self.alpha * (difference-mean-pair["ewma"])
                deviations.append(pair["ewma"])
                thresholds.append(max(tolerance, self.cfg["z"]*pair["std"]))
            result = {"peer_count": len(peers), "ready_pairs": len(deviations)}
            if len(deviations)+1 < self.cfg["min_nodes"]:
                result.update(status="learning_baseline", baseline_progress=min(progress) if progress else 1.0)
                results[channel] = self._held(result, held, value)
                continue
            half = len(deviations) / 2
            above = sum(d > t for d, t in zip(deviations, thresholds))
            below = sum(d < -t for d, t in zip(deviations, thresholds))
            calm = sum(abs(d) < t/2 for d, t in zip(deviations, thresholds))
            track = self.state["nodes"].setdefault(track_key, {"over": 0, "under": 0, "dir": 0, "alarm": False, "offset": None})
            if above > half:
                track["over"] = track["over"] + 1 if track.get("dir") == 1 else 1
                track["dir"], track["under"] = 1, 0
            elif below > half:
                track["over"] = track["over"] + 1 if track.get("dir") == -1 else 1
                track["dir"], track["under"] = -1, 0
            elif calm > half:
                track["over"], track["dir"] = 0, 0
                track["under"] += 1
            else:
                track["over"], track["under"], track["dir"] = 0, 0, 0
            was = track["alarm"]
            if track["over"] >= self.cfg["persist_samples"]:
                track["alarm"] = True
            elif track["under"] >= self.cfg["persist_samples"]:
                track["alarm"] = False
            deviation, threshold = median(deviations), median(thresholds)
            if track["alarm"] != was:
                events.append({"event": "drift_suspected" if track["alarm"] else "drift_cleared",
                               "node_id": row["node_id"], "channel": channel, "timestamp_utc": row["timestamp_utc"],
                               "deviation": deviation, "threshold": threshold, "simulation": bool(row.get("simulation"))})
            result.update(status="drift_suspected" if track["alarm"] else "ok", deviation=deviation,
                          threshold=threshold, pairs_above=above, pairs_below=below)
            if track["alarm"]:
                # Usulan koreksi offset saja; tidak dipakai sebagai nilai selected.
                track["offset"] = deviation
                result.update(suggested_offset=deviation, corrected_shadow=value-deviation)
            results[channel] = result
        return results, events
