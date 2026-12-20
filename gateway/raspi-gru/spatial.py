"""Haversine + IDW. Hanya gabungkan node, satuan, konteks, dan sumber yang sesuai."""
import math
from model import LIMITS, number, timestamp, UNITS


def coordinates(point):
    lat, lon = number(point.get("latitude")), number(point.get("longitude"))
    if lat is None or lon is None or not -90 <= lat <= 90 or not -180 <= lon <= 180:
        raise ValueError("Koordinat latitude/longitude tidak valid")
    return lat, lon


def distance_m(a, b):
    lat1, lon1 = map(math.radians, coordinates(a))
    lat2, lon2 = map(math.radians, coordinates(b))
    h = math.sin((lat2-lat1)/2)**2 + math.cos(lat1)*math.cos(lat2)*math.sin((lon2-lon1)/2)**2
    return 6371000 * 2 * math.asin(math.sqrt(min(1., max(0., h))))


def estimate(user, nodes, rows, now, settings=None, mode="selected"):
    coordinates(user)
    cfg = {"radius_m":1500, "max_nodes":5, "max_age_s":180, "time_spread_s":60,
           "min_distance_m":50, "power":3, "clock_skew_s":5, **(settings or {})}
    if mode not in ("raw", "gru", "selected"):
        raise ValueError("Sumber harus raw, gru, atau selected")
    if any(number(v) is None or v <= 0 for v in cfg.values()) or not 1 <= cfg["power"] <= 4:
        raise ValueError("Pengaturan IDW harus positif; power 1..4")
    if type(cfg["max_nodes"]) is not int:
        raise ValueError("max_nodes harus integer")
    if not user.get("site_group"):
        raise ValueError("site_group pengguna wajib")
    registry = {}
    for node in nodes:
        coordinates(node)
        if not node.get("node_id") or node["node_id"] in registry:
            raise ValueError("Identitas registry kosong/duplikat")
        registry[node["node_id"]] = node
    latest = {}
    for row in rows:
        ts = timestamp(row["timestamp_utc"])
        if "future_duplicate_or_out_of_order" in row.get("flags", []) or ts > now + cfg["clock_skew_s"]:
            continue
        node_id = row["node_id"]
        if node_id not in latest or ts > timestamp(latest[node_id]["timestamp_utc"]):
            latest[node_id] = row
    output = {"channels":{}, "simulation":user.get("simulation") is True, "publish_allowed":False}
    for channel in UNITS:
        result = {"value":None, "unit":UNITS[channel], "contributors":[], "excluded":[]}
        output["channels"][channel] = result
        group = user.get("comparison_groups", {}).get(channel)
        if not group:
            result["status"] = "not_configured"
            continue
        candidates = []
        for node_id, node in registry.items():
            row = latest.get(node_id)
            if not row:
                result["excluded"].append({"node_id":node_id, "reason":"no_reading"})
                continue
            ts = timestamp(row["timestamp_utc"])
            distance = distance_m(user, node)
            value = number(row.get(mode, {}).get(channel))
            reason = None
            if node.get("enabled", True) is not True or node.get("site_group") != user["site_group"]:
                reason = "different_context_or_disabled"
            elif node.get("simulation") is True and not row.get("simulation"):
                reason = "simulated_coordinates_not_for_live_readings"
            elif node.get("comparison_groups", {}).get(channel) != group:
                reason = "different_comparison_group"
            elif now-ts > cfg["max_age_s"] or distance > cfg["radius_m"]:
                reason = "stale_or_outside_radius"
            elif row.get("quality", {}).get(channel, {}).get("flag") == "startup":
                reason = "sensor_startup"
            elif row.get("drift", {}).get(channel, {}).get("status") == "drift_suspected":
                reason = "drift_suspected"
            elif not row.get("simulation") and mode == "gru":
                reason = "live_gru_is_shadow"
            elif channel == "pm25_ugm3" and (mode != "selected" or not row.get("particulate", {}).get("spatial_eligible")):
                reason = "pm25_proxy_is_not_a_comparable_measurement"
            elif not row.get("simulation") and mode == "selected" and channel != "pm25_ugm3" and row.get("source", {}).get(channel) != "raw":
                reason = "unapproved_live_source"
            limits = LIMITS.get(channel, (0, float("inf")))
            if not reason and (value is None or not limits[0] <= value <= limits[1]):
                reason = "invalid_or_missing"
            if reason:
                result["excluded"].append({"node_id":node_id, "reason":reason})
                continue
            candidates.append({"node_id":node_id, "distance_m":distance, "value":value, "ts":ts,
                "simulation":row.get("simulation", False), "source":row.get("source", {}).get(channel),
                "reference_id":row.get("particulate", {}).get("reference_id") if channel == "pm25_ugm3" else None})
        references = {v["reference_id"] for v in candidates if v["reference_id"]}
        if len(references) > 1:
            result["status"] = "different_pm25_references"
            continue
        if not candidates:
            result["status"] = "no_data"
            continue
        newest = max(v["ts"] for v in candidates)
        candidates = sorted([v for v in candidates if newest-v["ts"] <= cfg["time_spread_s"]], key=lambda v:v["distance_m"])
        selected = candidates[:cfg["max_nodes"]]
        distances = [max(v["distance_m"], cfg["min_distance_m"]) for v in selected]
        weights = [(min(distances)/d)**cfg["power"] for d in distances]
        total = sum(weights)
        for item, weight in zip(selected, weights):
            item["weight"] = weight/total
        value = sum(v["weight"]*v["value"] for v in selected)
        result.update(value=value, contributors=selected, node_count=len(selected),
            status="nearest_only" if len(selected)==1 else "limited_two_nodes" if len(selected)==2 else "spatial_estimate",
            nearby_min=min(v["value"] for v in candidates), nearby_max=max(v["value"] for v in candidates),
            spread_not_accuracy=math.sqrt(sum(v["weight"]*(v["value"]-value)**2 for v in selected)))
        output["simulation"] |= any(v["simulation"] for v in selected)
    output["publish_allowed"] = not output["simulation"] and any(v["value"] is not None for v in output["channels"].values())
    return output
