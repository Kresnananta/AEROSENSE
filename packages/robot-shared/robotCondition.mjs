const BAND_RANK = { calm: 0, warning: 1, danger: 2 };
const METRIC_PRIORITY = [
  "pm25_ug_m3",
  "dust_ug_m3",
  "eco2_ppm",
  "tvoc_ppb",
  "temperature_c",
  "humidity_pct",
];

export function robotCondition({ latest, rules = [], pm25Validated, now = Date.now() }) {
  const age = now - Date.parse(latest?.observed_at ?? "");
  if (!Number.isFinite(age) || age > 600_000 || latest.stale || latest.quality?.invalid === true) {
    return null;
  }

  const metrics = latest.metrics || {};
  const enabledRules = (rules || []).filter((r) => {
    if (!r?.enabled || !Number.isFinite(r.high)) return false;
    if (r.metric === "pm25_ug_m3" && !pm25Validated) return false;
    const val = metrics[r.metric];
    if (typeof val !== "number" || !Number.isFinite(val)) return false;
    return r.metric === "temperature_c" || val >= 0;
  });

  if (enabledRules.length) {
    let best = null;
    for (const rule of enabledRules) {
      const value = metrics[rule.metric];
      const band =
        Number.isFinite(rule.danger_high) && rule.danger_high > rule.high && value >= rule.danger_high
          ? "danger"
          : value >= rule.high || (rule.active && Number.isFinite(rule.clear_below) && value > rule.clear_below)
            ? "warning"
            : "calm";
      const category =
        band === "danger" ? "bahaya" : band === "warning" ? "waspada" : "baik";
      const prio = METRIC_PRIORITY.indexOf(rule.metric);
      const rank = BAND_RANK[band];
      if (
        !best ||
        rank > best.rank ||
        (rank === best.rank && (prio === -1 ? 99 : prio) < best.prio)
      ) {
        best = {
          band,
          metric: rule.metric,
          value,
          category,
          threshold: band === "danger" ? rule.danger_high : rule.high,
          unit: rule.unit || "",
          rank,
          prio: prio === -1 ? 99 : prio,
        };
      }
    }
    if (best) {
      return {
        band: best.band,
        metric: best.metric,
        value: best.value,
        category: best.category,
      };
    }
  }

  const metric =
    pm25Validated && Number.isFinite(metrics.pm25_ug_m3) ? "pm25_ug_m3" : "dust_ug_m3";
  const value = metrics[metric];
  if (!Number.isFinite(value) || value < 0) return null;
  const [category, band] =
    value <= 15.5
      ? ["baik", "calm"]
      : value <= 55.4
        ? ["sedang", "calm"]
        : value <= 150.4
          ? ["tidak sehat", "warning"]
          : value <= 250.4
            ? ["sangat tidak sehat", "danger"]
            : ["berbahaya", "danger"];
  return { band, metric, value, category };
}
