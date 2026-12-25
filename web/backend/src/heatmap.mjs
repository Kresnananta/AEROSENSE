import { pm25ToIspu } from "./ispu.mjs";

const fail = (message, status = 400) => Object.assign(new Error(message), { status, publicMessage: message });

export const LAYERS = {
  temperature: {
    url: "https://api.open-meteo.com/v1/forecast",
    field: "temperature_2m",
    unit: "°C",
    source: "Open-Meteo (model cuaca)",
    minStep: 0.1,
  },
  pm25: {
    url: "https://air-quality-api.open-meteo.com/v1/air-quality",
    field: "pm2_5",
    unit: "µg/m³",
    source: "Open-Meteo (CAMS PM2.5 · fallback)",
    minStep: 0.2,
  },
  aqi: {
    url: "https://air-quality-api.open-meteo.com/v1/air-quality",
    field: "pm2_5",
    unit: "AQI",
    source: "Open-Meteo (CAMS ISPU · fallback)",
    minStep: 0.2,
  },
  rain: {
    url: "https://api.open-meteo.com/v1/forecast",
    field: "precipitation",
    unit: "mm/jam",
    source: "Open-Meteo (model cuaca, curah hujan)",
    minStep: 0.1,
  },
  cloud: {
    url: "https://api.open-meteo.com/v1/forecast",
    field: "cloud_cover",
    windSpeed: "wind_speed_10m",
    direction: "wind_direction_10m",
    unit: "%",
    source: "Open-Meteo (tutupan awan & angin 10 m)",
    minStep: 0.1,
  },
  thunder: {
    url: "https://api.open-meteo.com/v1/forecast",
    field: "cape",
    unit: "J/kg",
    source: "Open-Meteo (model cuaca, energi badai CAPE)",
    minStep: 0.1,
  },
  wind: {
    url: "https://api.open-meteo.com/v1/forecast",
    field: "wind_speed_10m",
    direction: "wind_direction_10m",
    unit: "km/jam",
    source: "Open-Meteo (model cuaca, angin 10 m)",
    minStep: 0.1,
  },
};

const WEATHER_FIELDS = "temperature_2m,precipitation,cloud_cover,cape,wind_speed_10m,wind_direction_10m";
const AIR_FIELDS = "pm2_5";
const TARGET_POINTS = 81;
const POINT_TTL = 10 * 60_000;
const POINT_MAX_AGE = 6 * 60 * 60_000;
const MAP_BUDGETS = [[60_000, 900], [3_600_000, 4_500], [86_400_000, 12_000]];
const MAX_AXIS = 32;
const MAX_SPAN = 60;

export function heatGrid(south, west, north, east, minStep = 0.1) {
  if (![south, west, north, east].every(Number.isFinite)) throw fail("Area peta tidak valid.");
  if (south >= north || west >= east || south < -85 || north > 85 || west < -180 || east > 180)
    throw fail("Area peta tidak valid.");
  const latSpan = north - south,
    lngSpan = east - west;
  if (Math.max(latSpan, lngSpan) > MAX_SPAN) throw fail("Perbesar peta untuk melihat heatmap.");

  const maxSpan = Math.max(latSpan, lngSpan);
  const baseStep = Math.max(minStep, 0.2);
  const scale =
    maxSpan <= 3.0
      ? 0
      : Math.max(
          0,
          Math.ceil(
            Math.log2(
              Math.max(
                Math.sqrt((latSpan * lngSpan) / TARGET_POINTS),
                maxSpan / (MAX_AXIS - 2),
              ) / baseStep,
            ),
          ),
        );
  const step = baseStep * 2 ** scale;
  const firstRow = Math.floor(south / step + 1e-9);
  const firstCol = Math.floor(west / step + 1e-9);
  const rows = Math.ceil(north / step - 1e-9) - firstRow + 1;
  const cols = Math.ceil(east / step - 1e-9) - firstCol + 1;
  const r = (v) => Math.round(v * 1000) / 1000;
  return { south: r(firstRow * step), west: r(firstCol * step), step: r(step), rows, cols };
}

export function heatmapRoutes({ send, rate, request, now = Date.now, clientIp }) {
  const cache = new Map();
  const pending = new Map();
  const reservations = [];

  function reserve(count) {
    const timestamp = now();
    while (reservations.length && reservations[0].at <= timestamp - MAP_BUDGETS.at(-1)[0])
      reservations.shift();
    for (const [duration, limit] of MAP_BUDGETS) {
      const used = reservations.reduce((sum, entry) => entry.at > timestamp - duration ? sum + entry.count : sum, 0);
      if (used + count > limit) throw fail("Pembaruan peta sementara dibatasi.", 503);
    }
    const entry = { at: timestamp, count };
    reservations.push(entry);
    return entry;
  }

  async function load(url, points) {
    const reservation = reserve(points.length);
    const fields = url.includes("/air-quality") ? AIR_FIELDS : WEATHER_FIELDS;
    const MAX_BATCH = 81;
    const allItems = [];
    try {
      for (let offset = 0; offset < points.length; offset += MAX_BATCH) {
        const chunk = points.slice(offset, offset + MAX_BATCH);
        const latitudes = chunk.map((point) => point.lat).join(",");
        const longitudes = chunk.map((point) => point.lng).join(",");
        const data = await request(
          `${url}?latitude=${latitudes}&longitude=${longitudes}&current=${fields}&cell_selection=nearest&timezone=UTC`,
          { timeout: 12000 },
        );
        const list = Array.isArray(data) ? data : [data];
        if (list.length !== chunk.length || list.some((item) => !item?.current))
          throw fail("Data peta tidak lengkap.", 502);
        allItems.push(...list);
      }
    } catch (error) {
      const i = reservations.indexOf(reservation);
      if (error.code === "open_meteo_cooldown" && i !== -1) reservations.splice(i, 1);
      if (typeof error.publicMessage === "string" || error.status === 429) throw error;
      throw fail("Data model peta sementara belum tersedia. Coba lagi sesaat.", 503);
    }
    const receivedAt = now();
    points.forEach((point, i) => {
      cache.delete(point.key);
      cache.set(point.key, { current: allItems[i].current, receivedAt, url, lat: Number(point.lat), lng: Number(point.lng) });
    });
    while (cache.size > 12_000) cache.delete(cache.keys().next().value);
  }

  return async (req, res, url) => {
    if (url.pathname !== "/v1/heatmap" || req.method !== "GET") return false;
    const name = url.searchParams.get("layer");
    const layer = Object.hasOwn(LAYERS, name) ? LAYERS[name] : null;
    if (!layer) throw fail("Lapisan heatmap tidak dikenal.");
    const q = (k) => url.searchParams.has(k) ? Number(url.searchParams.get(k)) : NaN;
    const g = heatGrid(q("south"), q("west"), q("north"), q("east"), layer.minStep);
    const points = [];
    for (let i = 0; i < g.rows; i++) {
      for (let j = 0; j < g.cols; j++) {
        const lat = Math.max(-90, Math.min(90, g.south + i * g.step)).toFixed(3);
        const lng = Math.max(-180, Math.min(180, g.west + j * g.step)).toFixed(3);
        points.push({ lat, lng, key: `${layer.url}:${lat}:${lng}` });
      }
    }
    const missing = points.filter(({ key }) => (cache.get(key)?.receivedAt ?? -Infinity) <= now() - POINT_TTL);
    const freshCount = points.filter(({ key }) => (cache.get(key)?.receivedAt ?? -Infinity) > now() - POINT_MAX_AGE).length;
    const canServeCached = freshCount === points.length;
    const canServePartial = freshCount >= Math.ceil(points.length * 0.5);
    let fetchError = null;
    if (missing.length) {
      const ip = clientIp
        ? clientIp(req)
        : String(req.headers["x-real-ip"] || req.socket?.remoteAddress || "unknown").trim();
      const newPoints = [...new Map(missing.filter(({ key }) => !pending.has(key)).map((point) => [point.key, point])).values()];
      if (newPoints.length) {
        try {
          rate("heat:" + ip, 60);
          const update = load(layer.url, newPoints).finally(() => {
            for (const { key } of newPoints) pending.delete(key);
          });
          for (const { key } of newPoints) pending.set(key, update);
        } catch (error) {
          fetchError = error;
          if (!canServeCached && !canServePartial) throw error;
        }
      }
      const refresh = Promise.allSettled(new Set(missing.map(({ key }) => pending.get(key))));
      if (!canServeCached) {
        const results = await refresh;
        const rejected = results.find((r) => r.status === "rejected");
        if (rejected && !fetchError) fetchError = rejected.reason;
      }
    }
    const rawSamples = points.map(({ key }) => cache.get(key));
    const usableCount = rawSamples.filter((sample) => sample && sample.receivedAt > now() - POINT_MAX_AGE).length;
    if (usableCount < Math.ceil(points.length * 0.5)) {
      if (fetchError) throw fetchError;
      throw fail("Data model peta belum tersedia. Coba lagi nanti.", 503);
    }
    const samples = rawSamples.map((sample) =>
      sample && sample.receivedAt > now() - POINT_MAX_AGE
        ? sample
        : { current: {}, receivedAt: 0 },
    );
    const gridOf = (field, precision = 10, transform = null) => {
      const flat = samples.map(({ current }) => {
        const raw = current[field];
        const value = transform && Number.isFinite(raw) ? transform(raw) : raw;
        return Number.isFinite(value) ? Math.round(value * precision) / precision : null;
      });
      return Array.from({ length: g.rows }, (_, i) => flat.slice(i * g.cols, (i + 1) * g.cols));
    };
    const precision = name === "rain" ? 100 : name === "aqi" ? 1 : 10;
    const values = gridOf(
      layer.field,
      precision,
      name === "aqi" ? pm25ToIspu : null,
    );
    // Saat zoom out, jaga puncak hujan/badai dari sub-sel halus di cache agar tidak hilang
    if ((name === "rain" || name === "thunder") && g.step > layer.minStep + 1e-6) {
      const cutoff = now() - POINT_MAX_AGE;
      const half = g.step * 0.5 + 1e-6;
      const activeSubcells = [];
      for (const entry of cache.values()) {
        if (entry.url !== layer.url || entry.receivedAt <= cutoff) continue;
        const v = entry.current?.[layer.field];
        if (Number.isFinite(v) && v > 0) activeSubcells.push(entry);
      }
      if (activeSubcells.length) {
        for (let i = 0; i < g.rows; i++) {
          const pLat = g.south + i * g.step;
          for (let j = 0; j < g.cols; j++) {
            const pLng = g.west + j * g.step;
            let best = values[i][j] ?? 0;
            for (const sub of activeSubcells) {
              if (Math.abs(sub.lat - pLat) <= half && Math.abs(sub.lng - pLng) <= half) {
                const sv = sub.current[layer.field];
                if (sv > best) best = sv;
              }
            }
            if (best > (values[i][j] ?? -Infinity)) {
              values[i][j] = Math.round(best * precision) / precision;
            }
          }
        }
      }
    }
    if (!values.some((row) => row.some((value) => value !== null)))
      throw fail("Data model peta belum tersedia.", 503);
    const timeCounts = new Map();
    for (const s of samples) {
      const t = s?.current?.time;
      if (t) timeCounts.set(t, (timeCounts.get(t) || 0) + 1);
    }
    let firstTime = null;
    let maxTimeCount = -1;
    for (const [t, c] of timeCounts.entries()) {
      if (c > maxTimeCount || (c === maxTimeCount && (!firstTime || t > firstTime))) {
        maxTimeCount = c;
        firstTime = t;
      }
    }
    send(res, 200, {
      layer: name,
      ...g,
      values,
      ...(layer.windSpeed ? { wind_speed: gridOf(layer.windSpeed) } : {}),
      ...(layer.direction ? { direction: gridOf(layer.direction, 1) } : {}),
      unit: layer.unit,
      source: layer.source,
      valid_at: firstTime ? firstTime + "Z" : null,
      stale: samples.some(({ receivedAt }) => receivedAt <= now() - POINT_TTL),
    });
    return true;
  };
}
