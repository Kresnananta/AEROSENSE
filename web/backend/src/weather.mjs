import { resolveBmkgAdm4 as resolveBmkgAdm4Async } from "./bmkgAdm4.mjs";
const fail = (message, status = 400) =>
  Object.assign(new Error(message), { status, publicMessage: message });

const WMO = [
  [[0], 0, "Cerah", "clear"],
  [[1], 1, "Cerah berawan", "partly"],
  [[2], 2, "Berawan sebagian", "partly"],
  [[3], 3, "Berawan", "cloudy"],
  [[45, 48], 45, "Berkabut", "fog"],
  [[51, 53, 55, 56, 57], 51, "Gerimis", "drizzle"],
  [[61, 66, 80], 61, "Hujan ringan", "rain"],
  [[63, 81], 63, "Hujan sedang", "rain"],
  [[65, 67, 82], 65, "Hujan lebat", "heavy-rain"],
  [[71, 73, 75, 77, 85, 86], 71, "Salju", "cloudy"],
  [[95], 95, "Hujan petir", "thunder"],
  [[96, 99], 96, "Hujan petir disertai es", "thunder"],
];
const RAIN_WMO_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82]);
export function weatherLabel(code) {
  const hit = WMO.find(([codes]) => codes.includes(code));
  if (!hit) return { code: code ?? null, label: "Tidak diketahui", icon: "cloudy" };
  return { code: hit[1], label: hit[2], icon: hit[3] };
}
export function weatherLabelFor(code, rainMm) {
  if ([51, 53, 55, 56, 57].includes(code)) return { code: 51, label: "Gerimis", icon: "drizzle" };
  if (RAIN_WMO_CODES.has(code) && Number.isFinite(rainMm) && rainMm > 0) {
    if (rainMm < 0.5) return { code: 51, label: "Gerimis", icon: "drizzle" };
    if (rainMm < 5) return { code: 61, label: "Hujan ringan", icon: "rain" };
    if (rainMm < 10) return { code: 63, label: "Hujan sedang", icon: "rain" };
    return { code: 65, label: "Hujan lebat", icon: "heavy-rain" };
  }
  return weatherLabel(code);
}
const round = (v, d = 0) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
const hourLabel = (t) => String(t).slice(11, 16).replace(":", ".") + " WIB";

export function weatherAlerts(hourly, daily) {
  const alerts = [];
  const span = (list) => {
    if (!list.length) return "";
    const first = list[0].time;
    const last = list[list.length - 1].time;
    if (first === last) return hourLabel(first);
    const nextDay = String(last).slice(0, 10) > String(first).slice(0, 10);
    return `${hourLabel(first)}–${hourLabel(last)}${nextDay ? " besok" : ""}`;
  };
  const thunder = hourly.filter(
    (h) =>
      h.code >= 95 ||
      (h.cape >= 2500 && (h.rain_chance ?? 0) >= 75 && (h.rain ?? 0) >= 2),
  );
  if (thunder.length)
    alerts.push({
      type: "thunder",
      level: "warning",
      title: "Potensi hujan petir",
      text: `Sekitar ${span(thunder)}. Hindari berteduh di bawah pohon atau di lapangan terbuka, cabut perangkat listrik yang tidak perlu.`,
    });
  const heavy = hourly.filter((h) => h.rain >= 10);
  const heavyDay = daily.slice(0, 2).find((d) => d.rain >= 20);
  if (heavy.length || heavyDay)
    alerts.push({
      type: "heavy_rain",
      level: heavy.some((h) => h.rain >= 20) || heavyDay?.rain >= 50 ? "danger" : "warning",
      title: "Hujan lebat",
      text: heavy.length
        ? `Intensitas tinggi sekitar ${span(heavy)}. Waspadai genangan dan banjir lokal, hindari berkendara melewati air yang dalam.`
        : `Akumulasi sekitar ${round(heavyDay.rain)} mm pada ${heavyDay.date}. Bersihkan saluran air dan siapkan jas hujan.`,
    });
  const gust = Math.max(0, ...hourly.map((h) => h.gust ?? 0));
  if (gust >= 50)
    alerts.push({
      type: "wind",
      level: gust >= 70 ? "danger" : "warning",
      title: "Angin kencang",
      text: `Hembusan hingga ${round(gust)} km/jam. Amankan benda yang mudah terbang dan jauhi baliho atau pohon rapuh.`,
    });
  const hot = Math.max(-99, ...hourly.map((h) => h.temperature ?? -99));
  if (hot >= 35)
    alerts.push({
      type: "heat",
      level: hot >= 37 ? "danger" : "warning",
      title: "Cuaca sangat panas",
      text: `Suhu hingga ${round(hot)} °C. Minum air putih yang cukup dan kurangi aktivitas berat pukul 11.00–15.00.`,
    });
  const uv = daily[0]?.uv;
  if (uv >= 8)
    alerts.push({
      type: "uv",
      level: uv >= 11 ? "danger" : "warning",
      title: "UV sangat tinggi",
      text: `Indeks UV hingga ${round(uv)}. Pakai topi, tabir surya, dan berteduh saat siang.`,
    });
  return alerts;
}

function forecastParts(data) {
  const c = data?.current,
    h = data?.hourly,
    d = data?.daily;
  if (!c || !Array.isArray(h?.time) || !Array.isArray(d?.time)) throw fail("Format prakiraan berubah.", 502);

  return { c, h, d };
}

export function parseForecast(data, now = Date.now()) {
  const { c, h, d } = forecastParts(data);
  const local = new Date(now + 7 * 3600000).toISOString().slice(0, 13);
  const start = h.time.findIndex((t) => t.slice(0, 13) >= local);
  const dayHours = start === -1 ? [] : h.time.slice(start).map((time, k) => {
    const i = start + k;
    return {
      time,
      temperature: round(h.temperature_2m?.[i], 1),
      humidity: null,
      wind: null,
      cloud: null,
      rain_chance: round(h.precipitation_probability?.[i]),
      rain: round(h.precipitation?.[i], 1),
      code: h.weather_code?.[i] ?? null,
      cape: round(h.cape?.[i]),
      gust: round(h.wind_gusts_10m?.[i]),
      is_day: h.is_day?.[i] === 1 ? true : h.is_day?.[i] === 0 ? false : null,
      source: "Open-Meteo",
      ...weatherLabelFor(h.weather_code?.[i], h.precipitation?.[i]),
    };
  });
  const hourly = dayHours.slice(0, 24);
  const daily = d.time.map((date, i) => ({
    date,
    code: d.weather_code?.[i] ?? null,
    ...weatherLabel(d.weather_code?.[i]),
    max: round(d.temperature_2m_max?.[i], 1),
    min: round(d.temperature_2m_min?.[i], 1),
    rain: round(d.precipitation_sum?.[i], 1),
    rain_chance: round(d.precipitation_probability_max?.[i]),
    gust: round(d.wind_gusts_10m_max?.[i]),
    uv: round(d.uv_index_max?.[i], 1),
    source: "Open-Meteo",
  })).filter(({ date }) => date >= local.slice(0, 10));
  return {
    latitude: data.latitude,
    longitude: data.longitude,
    source: "Open-Meteo (model cuaca)",
    hourly_step: "1h",
    field_sources: {
      current: "Open-Meteo",
      temperature: "Open-Meteo",
      condition: "Open-Meteo",
      humidity: "Open-Meteo",
      wind: "Open-Meteo",
      cloud: "Open-Meteo",
      rain: "Open-Meteo",
      rain_chance: "Open-Meteo",
      uv: "Open-Meteo",
      hourly: "Open-Meteo",
      daily: "Open-Meteo",
    },
    valid_at: c.time ? c.time + ":00+07:00" : null,
    current: {
      temperature: round(c.temperature_2m, 1),
      feels_like: round(c.apparent_temperature, 1),
      humidity: round(c.relative_humidity_2m),
      rain: round(c.precipitation, 1),
      cloud: round(c.cloud_cover),
      wind: round(c.wind_speed_10m),
      wind_direction: round(c.wind_direction_10m),
      gust: round(c.wind_gusts_10m),
      is_day: c.is_day === 1,
      code: c.weather_code ?? null,
      ...weatherLabelFor(c.weather_code, c.precipitation),
    },
    hourly,
    day_hours: dayHours,
    daily,
    alerts: weatherAlerts(hourly, daily),
  };
}

const REGION = { south: -20, north: 15, west: 85, east: 150 };
const inRegion = (lat, lng) =>
  lat >= REGION.south && lat <= REGION.north && lng >= REGION.west && lng <= REGION.east;

export function parseCyclones(geo, now = Date.now()) {
  if (geo == null || geo === "") return [];
  if (!Array.isArray(geo?.features)) throw fail("Format GDACS berubah.", 502);
  const out = [];
  for (const f of geo.features) {
    const p = f?.properties || {};
    const [lng, lat] = f?.geometry?.coordinates || [];
    if (p.eventtype !== "TC" || !Number.isFinite(lat) || !Number.isFinite(lng) || !inRegion(lat, lng)) continue;
    const to = Date.parse(p.todate);

    if (String(p.iscurrent) !== "true" && !(to > now - 2 * 86400000)) continue;
    out.push({
      id: "tc-" + p.eventid,
      name: String(p.name || p.eventname || "Siklon tropis").slice(0, 80),
      latitude: lat,
      longitude: lng,
      level: String(p.alertlevel || "Green").toLowerCase(),
      severity: String(p.severitydata?.severitytext || "").slice(0, 160),
      updated_at: Number.isFinite(to) ? new Date(to).toISOString() : null,
      url: typeof p.url?.report === "string" && p.url.report.startsWith("https://") ? p.url.report : null,
    });
  }
  return out;
}

const QUAKE_WINDOW = 7 * 86400000;

export function parseQuakes(data, now = Date.now(), earliest = now - QUAKE_WINDOW) {
  const rows = data?.Infogempa?.gempa;
  if (!Array.isArray(rows)) throw fail("Format BMKG berubah.", 502);
  return rows.flatMap((g) => {
    const [lat, lng] = String(g?.Coordinates ?? "").split(",").map((part) => part.trim() ? Number(part) : NaN);
    const time = Date.parse(g?.DateTime);
    const magnitude = Number(String(g?.Magnitude).replace(",", "."));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 ||
        !Number.isFinite(time) || time > now || time < earliest ||
        !Number.isFinite(magnitude) || magnitude < 5 || magnitude > 10.5) return [];
    return [{
      id: "eq-" + g.DateTime,
      latitude: lat,
      longitude: lng,
      magnitude,
      depth: String(g.Kedalaman || "").slice(0, 20),
      region: String(g.Wilayah || "").slice(0, 160),
      potential: String(g.Potensi || "").slice(0, 160),
      time: new Date(time).toISOString(),
    }];
  }).sort((a, b) => b.time.localeCompare(a.time)).slice(0, 30);
}

function readBmkgPage(html, now) {
  const embedded = typeof html === "string" &&
    html.match(/<script\b[^>]*\bid=["']__NUXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)?.[1];
  const values = embedded ? JSON.parse(embedded) : null;
  if (!Array.isArray(values)) throw fail("Format halaman BMKG berubah.", 502);
  const feed = values.find((item) =>
    typeof item?.identifier === "number" && Array.isArray(values[item.info]) &&
    values[item.info].every((index) => values[values[index]?.event] === "Gempabumi"),
  );
  const entries = values[feed?.info];
  if (!entries?.length || entries.length > 30) throw fail("Daftar nasional BMKG belum tersedia.", 502);

  const rows = entries.map((index) => {
    const row = values[index];
    const date = String(values[row.date]).match(/^(\d{2})-(\d{2})-(\d{2}|\d{4})$/);
    const clock = String(values[row.time]).match(/^(\d{2}:\d{2}:\d{2})\s+WIB$/);
    const [lng, lat] = String(values[values[row.point]?.coordinates] ?? "").split(",");
    if (!date || !clock || lat == null) throw fail("Format kejadian BMKG berubah.", 502);
    const [, day, month, year] = date;
    const timestamp = new Date(`${year.length === 2 ? "20" + year : year}-${month}-${day}T${clock[1]}+07:00`);
    return {
      Coordinates: `${lat},${lng}`,
      DateTime: timestamp.toISOString().replace(".000Z", "+00:00"),
      Magnitude: values[row.magnitude],
      Kedalaman: values[row.depth],
      Wilayah: values[row.area],
      Potensi: values[row.potential],
    };
  });
  const quakes = parseQuakes({ Infogempa: { gempa: rows } }, now, -Infinity);
  if (quakes.length !== rows.length) throw fail("Sebagian data BMKG belum bisa dibaca.", 502);
  return quakes;
}

const distanceKm = (a, b) => {
  const r = Math.PI / 180;
  const h =
    Math.sin(((b.latitude - a.latitude) * r) / 2) ** 2 +
    Math.cos(a.latitude * r) * Math.cos(b.latitude * r) * Math.sin(((b.longitude - a.longitude) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
};

export function weatherFacts(outlook, hazards, area, now = Date.now()) {
  const facts = [];
  const forecastSource = outlook?.field_sources?.hourly === "BMKG" ? "BMKG" : "Open-Meteo";
  const fact = (id, label, value, category = "weather") => ({
    id: "outlook-" + id,
    area_id: area.id || "node",
    fresh_until: new Date(now + 3600000).toISOString(),
    category,
    label,
    value,
    unit: "",
    valid_at: new Date(now).toISOString(),
    source: forecastSource,
    kind: "forecast",
    spatial_context: `Prakiraan ${forecastSource} di sekitar titik ${area.name || "node"}, terpisah dari sensor AEROSENSE.`,
    data_origin: "external_api",
    role: "supplementary",
  });
  if (outlook && !outlook.stale) {
    const h = outlook.hourly;
    const temps = h.map((x) => x.temperature).filter(Number.isFinite);
    const isWet = (x) =>
      (x.rain ?? 0) >= 0.2 ||
      (x.rain_chance ?? 0) >= 65 ||
      ((x.code ?? 0) >= 61 && (x.rain_chance ?? 100) >= 50);
    const todayDate = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
    const fmtClock = (t) => hourLabel(t) + (String(t).slice(0, 10) > todayDate ? " besok" : "");
    const windows = [];
    for (let i = 0; i < h.length; i++) {
      if (!isWet(h[i])) continue;
      let j = i;
      while (j + 1 < h.length && isWet(h[j + 1])) j++;
      const endSlot = h[j].time;
      const slice = h.slice(i, j + 1);
      windows.push({
        start: h[i].time,
        end: endSlot,
        label: slice.reduce((best, x) => ((x.code ?? 0) > (best.code ?? 0) ? x : best), slice[0]).label.toLowerCase(),
        maxChance: Math.max(0, ...slice.map((x) => x.rain_chance ?? 0)),
      });
      i = j;
    }
    const maxChance = Math.max(0, ...h.map((x) => x.rain_chance ?? 0));
    const gust = Math.max(0, ...h.map((x) => x.gust ?? 0));
    const curWet =
      (outlook.current?.precipitation ?? outlook.current?.rain ?? 0) >= 0.1 ||
      ((outlook.current?.code ?? 0) >= 61);
    const firstStartMs = windows.length ? Date.parse(windows[0].start + ":00+07:00") : Infinity;
    const noun = (w) => (w.label === "gerimis" ? "Gerimis" : "Hujan");
    const windowSpan = (w) =>
      w.start === w.end ? `sekitar ${fmtClock(w.start)}` : `${fmtClock(w.start)} hingga sekitar ${fmtClock(w.end)}`;
    const rainText = windows.length
      ? (curWet
          ? `Saat ini sedang ${outlook.current.label.toLowerCase()}, diprakirakan berlangsung hingga sekitar ${fmtClock(windows[0].end)}. `
          : firstStartMs <= now
            ? `Saat ini belum hujan, namun rentang jam ini hingga sekitar ${fmtClock(windows[0].end)} masih berpeluang ${windows[0].label} (peluang hingga ${windows[0].maxChance}%). `
            : `${noun(windows[0])} berpeluang turun mulai ${windowSpan(windows[0])} (${windows[0].label}, peluang hingga ${windows[0].maxChance}%). `) +
        (windows[1]
          ? `${noun(windows[1])} berikutnya sekitar ${windowSpan(windows[1])} (peluang hingga ${windows[1].maxChance}%). `
          : "")
      : `Saat ini belum hujan dan peluang hujan 24 jam ke depan kecil (maksimal ${maxChance}%). `;
    facts.push(
      fact(
        "24h",
        "Prakiraan 24 jam ke depan",
        rainText +
          (temps.length ? `Suhu ${Math.min(...temps)}–${Math.max(...temps)} °C, ` : "") +
          `hembusan angin hingga ${gust} km/jam.`,
      ),
    );
    const days = outlook.daily.slice(1, 4).map((d) => {
      const name = new Date(d.date + "T12:00:00+07:00").toLocaleDateString("id-ID", { weekday: "long", timeZone: "Asia/Jakarta" });
      return `${name}: ${d.label.toLowerCase()}, ${d.min}–${d.max} °C, peluang hujan ${d.rain_chance ?? 0}%`;
    });
    if (days.length) facts.push(fact("days", "Prakiraan 3 hari berikutnya", days.join("; ") + "."));
  }
  if (outlook && !outlook.stale) {
    const alerts = outlook.alerts.map((a) => a.title + ": " + a.text);
    facts.push(fact(
      "alerts",
      "Peringatan cuaca",
      alerts.join(" ") || "Prakiraan 24 jam ini tidak memuat peringatan cuaca ekstrem.",
      "weather_alert",
    ));
  }
  for (const cyclone of hazards?.cyclones ?? []) {
    facts.push({
      ...fact(cyclone.id, "Pantauan siklon tropis",
        `Siklon tropis ${cyclone.name} (status ${cyclone.level}), sekitar ${Math.round(distanceKm(area, cyclone))} km dari titik ini.`, "weather_alert"),
      source: "GDACS",
      source_url: cyclone.url || "https://www.gdacs.org/",
      spatial_context: "Siklon di sekitar Indonesia dalam pantauan GDACS.",
    });
  }
  if (Array.isArray(hazards?.quakes)) {
    const quake = hazards.quakes.find((q) => distanceKm(area, q) <= 500);
    facts.push({
      ...fact("bmkg-quakes", "Gempa M5+ dari BMKG", quake
        ? `Gempa M${quake.magnitude} ${quake.region}, kedalaman ${quake.depth}, sekitar ${Math.round(distanceKm(area, quake))} km dari titik ini. ${quake.potential}`
        : "Daftar BMKG tidak mencatat gempa M5+ dalam 500 km dari titik acuan selama 7 hari terakhir.", "earthquake"),
      source: "BMKG",
      source_url: "https://www.bmkg.go.id/gempabumi/gempabumi-m5",
      kind: "event",
      valid_at: quake?.time || new Date(now).toISOString(),
      spatial_context: "Daftar gempa M5+ BMKG dalam radius 500 km dari titik acuan.",
    });
  }
  return facts;
}

const BMKG_DESC_RULES = [
  [/petir|kilat|badai/i, { code: 95, icon: "thunder", label: "Hujan petir" }],
  [/hujan\s*(?:sangat\s*)?lebat|hujan\s*deras/i, { code: 65, icon: "heavy-rain", label: "Hujan lebat" }],
  [/hujan\s*sedang/i, { code: 63, icon: "rain", label: "Hujan sedang" }],
  [/gerimis/i, { code: 51, icon: "drizzle", label: "Gerimis" }],
  [/hujan\s*(?:ringan|lokal)|hujan/i, { code: 61, icon: "rain", label: "Hujan ringan" }],
  [/kabut|kabur|asap/i, { code: 45, icon: "fog", label: "Berkabut" }],
  [/berawan\s*tebal/i, { code: 3, icon: "cloudy", label: "Berawan tebal" }],
  [/cerah\s*berawan/i, { code: 1, icon: "partly", label: "Cerah berawan" }],
  [/berawan\s*sebagian/i, { code: 2, icon: "partly", label: "Berawan sebagian" }],
  [/berawan/i, { code: 3, icon: "cloudy", label: "Berawan" }],
  [/cerah/i, { code: 0, icon: "clear", label: "Cerah" }],
];

const BMKG_ICON_MAP = {
  0: { code: 0, icon: "clear", label: "Cerah" },
  1: { code: 1, icon: "partly", label: "Cerah berawan" },
  2: { code: 2, icon: "partly", label: "Berawan sebagian" },
  3: { code: 3, icon: "cloudy", label: "Berawan" },
  4: { code: 3, icon: "cloudy", label: "Berawan tebal" },
  5: { code: 45, icon: "fog", label: "Berkabut" },
  10: { code: 45, icon: "fog", label: "Berkabut" },
  45: { code: 45, icon: "fog", label: "Berkabut" },
  51: { code: 51, icon: "drizzle", label: "Gerimis" },
  53: { code: 51, icon: "drizzle", label: "Gerimis" },
  55: { code: 51, icon: "drizzle", label: "Gerimis" },
  60: { code: 61, icon: "rain", label: "Hujan ringan" },
  61: { code: 61, icon: "rain", label: "Hujan ringan" },
  63: { code: 63, icon: "rain", label: "Hujan sedang" },
  65: { code: 65, icon: "heavy-rain", label: "Hujan lebat" },
  80: { code: 61, icon: "rain", label: "Hujan ringan" },
  95: { code: 95, icon: "thunder", label: "Hujan petir" },
  97: { code: 95, icon: "thunder", label: "Hujan petir" },
};

export function normalizeBmkgCondition(weatherCode, weatherDesc) {
  const desc = typeof weatherDesc === "string" ? weatherDesc.trim() : "";
  if (desc) {
    const matched = BMKG_DESC_RULES.find(([pattern]) => pattern.test(desc));
    if (matched) return { ...matched[1] };
  }
  const code = Number(weatherCode);
  if (Number.isFinite(code) && BMKG_ICON_MAP[code]) {
    return { ...BMKG_ICON_MAP[code] };
  }
  const fallback = weatherLabel(code);
  const sentence = desc
    ? desc[0].toUpperCase() + desc.slice(1).toLowerCase()
    : fallback.label;
  return { code: fallback.code ?? 3, icon: fallback.icon, label: sentence };
}

const BMKG_ADM4_POINTS = [
  { adm4: "35.78.09.1001", name: "Keputih, Sukolilo", lat: -7.2897274689, lng: 112.8194771976 },
];
const BMKG_MAX_KM = 15;

function pointDistanceKm(lat1, lon1, lat2, lon2) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function resolveBmkgAdm4(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let best = null;
  let bestDist = Infinity;
  for (const item of BMKG_ADM4_POINTS) {
    const dist = pointDistanceKm(lat, lng, item.lat, item.lng);
    if (dist <= BMKG_MAX_KM && dist < bestDist) {
      best = item.adm4;
      bestDist = dist;
    }
  }
  return best;
}

function mapBmkgCondition(slot) {
  return normalizeBmkgCondition(slot?.weather, slot?.weather_desc);
}

export function parseBmkgForecast(raw, lat, lng, now = Date.now()) {
  const slots = (raw?.data?.[0]?.cuaca || []).flat().filter(Boolean);
  if (!slots.length) throw fail("Data prakiraan BMKG kosong.", 502);

  const normTime = (s) =>
    s?.local_datetime
      ? String(s.local_datetime).slice(0, 16).replace(" ", "T")
      : s?.datetime
        ? new Date(Date.parse(s.datetime) + 7 * 3600000).toISOString().slice(0, 16)
        : "";

  let startIdx = 0;
  let bestDiff = Infinity;
  slots.forEach((s, idx) => {
    const t = Date.parse(s.datetime);
    if (!Number.isFinite(t)) return;
    const diff = Math.abs(t - now);
    if (diff < bestDiff) {
      bestDiff = diff;
      startIdx = idx;
    }
  });
  const curSlot = slots[startIdx];
  const curHour = Number(normTime(curSlot).slice(11, 13));

  const dayHours = slots.slice(startIdx).map((s) => {
    const t = normTime(s);
    const hr = Number(t.slice(11, 13));
    return {
      time: t,
      temperature: round(Number(s.t), 1),
      humidity: round(Number(s.hu)),
      wind: round(Number(s.ws)),
      cloud: round(Number(s.tcc)),
      rain_chance: null,
      rain: typeof s.tp === "number" && Number.isFinite(s.tp) ? round(s.tp, 1) : null,
      cape: null,
      gust: null,
      is_day: hr >= 6 && hr < 18,
      source: "BMKG",
      ...mapBmkgCondition(s),
    };
  });

  // BMKG menyediakan slot per 3 jam; 9 slot pertama mencakup ~24 jam ke depan,
  // sedangkan day_hours menyimpan seluruh prakiraan 3 hari per 3 jam dari BMKG.
  const hourly = dayHours.slice(0, 9);
  const byDate = new Map();
  for (const s of slots) {
    const date = normTime(s).slice(0, 10);
    if (!date) continue;
    const list = byDate.get(date) || [];
    list.push(s);
    byDate.set(date, list);
  }

  const today = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
  const daily = [...byDate.entries()]
    .filter(([date]) => date >= today)
    .map(([date, list]) => {
      const temps = list.map((s) => Number(s.t)).filter(Number.isFinite);
      const midSlot = list[Math.floor(list.length / 2)] || list[0];
      const cond = mapBmkgCondition(midSlot);
      const rainSamples = list.map((s) => s.tp).filter((v) => typeof v === "number" && Number.isFinite(v));
      const totalRain = rainSamples.length ? rainSamples.reduce((acc, v) => acc + v, 0) : null;
      return {
        date,
        ...cond,
        max: temps.length ? round(Math.max(...temps), 1) : null,
        min: temps.length ? round(Math.min(...temps), 1) : null,
        rain: totalRain != null ? round(totalRain, 1) : null,
        rain_chance: null,
        gust: null,
        uv: null,
        source: "BMKG",
      };
    });

  return {
    latitude: raw?.lokasi?.lat ?? lat,
    longitude: raw?.lokasi?.lon ?? lng,
    source: "BMKG (prakiraan resmi per 3 jam)",
    hourly_step: "3h",
    field_sources: {
      current: "BMKG",
      temperature: "BMKG",
      condition: "BMKG",
      humidity: "BMKG",
      wind: "BMKG",
      cloud: "BMKG",
      rain: "BMKG",
      rain_chance: "BMKG",
      uv: "BMKG",
      hourly: "BMKG",
      daily: "BMKG",
    },
    valid_at: curSlot?.datetime || null,
    current: {
      temperature: round(Number(curSlot?.t), 1),
      feels_like: null,
      humidity: round(Number(curSlot?.hu)),
      rain: typeof curSlot?.tp === "number" && Number.isFinite(curSlot.tp) ? round(curSlot.tp, 1) : null,
      cloud: round(Number(curSlot?.tcc)),
      wind: round(Number(curSlot?.ws)),
      wind_direction: round(Number(curSlot?.wd_deg)),
      gust: null,
      is_day: curHour >= 6 && curHour < 18,
      ...mapBmkgCondition(curSlot),
    },
    hourly,
    day_hours: dayHours,
    daily,
    alerts: weatherAlerts(hourly, daily),
  };
}

export function mergeHybridForecast(bmkg, om, reqLat = null, reqLng = null, bmkgAttempted = true, bmkgMeta = null) {
  const latitude = Number.isFinite(reqLat) ? reqLat : (om?.latitude ?? bmkg?.latitude ?? null);
  const longitude = Number.isFinite(reqLng) ? reqLng : (om?.longitude ?? bmkg?.longitude ?? null);

  if (bmkg && !om) {
    return { ...bmkg, latitude, longitude, ...(bmkgMeta ? { bmkg_location: bmkgMeta } : {}) };
  }
  if (!bmkg && om) {
    return {
      ...om,
      latitude,
      longitude,
      source: bmkgAttempted
        ? "Open-Meteo (cadangan saat BMKG tidak tersedia)"
        : "Open-Meteo (model cuaca)",
    };
  }

  // Prioritize BMKG official data as primary for current, 3-hourly forecast (up to 3 days),
  // and daily forecast (days 1-3). Open-Meteo only supplements fields BMKG does not publish
  // (rain_chance, UV, gusts, feels_like) and days 4-7 beyond BMKG's 3-day horizon.
  const currentIsWet = ["drizzle", "rain", "heavy-rain", "thunder"].includes(bmkg.current.icon);
  const current = {
    ...om.current,
    ...bmkg.current,
    feels_like: bmkg.current.feels_like ?? om.current.feels_like,
    gust: bmkg.current.gust ?? om.current.gust,
    rain: bmkg.current.rain ?? (currentIsWet ? om.current.rain : 0),
  };

  const omByHour = new Map((om.day_hours || om.hourly || []).map((slot) => [slot.time.slice(0, 13), slot]));
  const useBmkgTimeline = Array.isArray(bmkg.day_hours) && bmkg.day_hours.length > 0;
  const day_hours = useBmkgTimeline
    ? bmkg.day_hours.map((slot) => {
        const ref = omByHour.get(slot.time.slice(0, 13));
        const slotIsWet = ["drizzle", "rain", "heavy-rain", "thunder"].includes(slot.icon);
        return {
          ...slot,
          rain_chance: slot.rain_chance ?? ref?.rain_chance ?? null,
          gust: slot.gust ?? ref?.gust ?? null,
          cape: slot.cape ?? ref?.cape ?? null,
          rain: slot.rain ?? (slotIsWet ? (ref?.rain ?? null) : 0),
          source: "BMKG",
        };
      })
    : om.day_hours || om.hourly || [];
  const hourly = useBmkgTimeline ? day_hours.slice(0, 9) : om.hourly;

  const bmkgByDate = new Map(bmkg.daily.map((d) => [d.date, d]));
  const daily = (om.daily.length ? om.daily : bmkg.daily).map((d) => {
    const b = bmkgByDate.get(d.date);
    if (!b) return { ...d, source: "Open-Meteo" };
    return {
      ...d,
      label: b.label || d.label,
      icon: b.icon || d.icon,
      code: b.code ?? d.code,
      max: b.max ?? d.max,
      min: b.min ?? d.min,
      rain: b.rain ?? d.rain,
      source: "BMKG",
    };
  });

  const field_sources = {
    current: "BMKG",
    temperature: bmkg.current.temperature != null ? "BMKG" : "Open-Meteo",
    condition: bmkg.current.label ? "BMKG" : "Open-Meteo",
    humidity: bmkg.current.humidity != null ? "BMKG" : "Open-Meteo",
    wind: bmkg.current.wind != null ? "BMKG" : "Open-Meteo",
    cloud: bmkg.current.cloud != null ? "BMKG" : "Open-Meteo",
    rain: bmkg.current.rain != null ? "BMKG" : "Open-Meteo",
    rain_chance: "Open-Meteo",
    uv: "Open-Meteo",
    hourly: useBmkgTimeline ? "BMKG" : "Open-Meteo",
    daily: "BMKG",
  };

  return {
    latitude,
    longitude,
    source: "BMKG (utama per 3 jam & 3 hari) + Open-Meteo (pelengkap)",
    hourly_step: useBmkgTimeline ? "3h" : "1h",
    field_sources,
    ...(bmkgMeta ? { bmkg_location: bmkgMeta } : {}),
    valid_at: bmkg.valid_at || om.valid_at,
    current,
    hourly,
    day_hours,
    daily,
    alerts: weatherAlerts(hourly, daily),
  };
}

const FORECAST =
  "https://api.open-meteo.com/v1/forecast?current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day" +
  "&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,cape,wind_gusts_10m,is_day" +
  "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max,uv_index_max" +
  "&cell_selection=nearest&timezone=Asia%2FJakarta&forecast_days=7";
const GDACS = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC";
const BMKG_NATIONAL = "https://www.bmkg.go.id/gempabumi/gempabumi-m5";
const BMKG_QUAKES = "https://www.bmkg.go.id/publik/gempa/m5";

const FORECAST_TTL = 10 * 60_000;
const FORECAST_MAX_AGE = 6 * 60 * 60_000;
const RATE_LIMIT_PAUSE = 5 * 60_000;

function forecastUnavailable() {
  return fail("Prakiraan cuaca belum dapat diperbarui. Coba lagi beberapa menit lagi.", 503);
}

export function openMeteoRequest({ request, now = Date.now }) {
  let retryAt = 0;
  return async (url, options) => {
    if (now() < retryAt) throw Object.assign(forecastUnavailable(), { code: "open_meteo_cooldown" });
    try {
      return await request(url, options);
    } catch (error) {
      if (error.status === 429) {
        const retryAfter = error.retryAfter;
        const delay = retryAfter && /^\d+$/.test(retryAfter)
          ? Number(retryAfter) * 1000
          : Date.parse(retryAfter) - now();
        const pause = Number.isFinite(delay) ? Math.max(60_000, delay) : RATE_LIMIT_PAUSE;
        retryAt = Math.max(retryAt, now() + pause);
      }
      throw error;
    }
  };
}

export function weatherService({ request, now = Date.now, openMeteo = openMeteoRequest({ request, now }) }) {
  const cache = new Map();
  const pending = new Map();

  async function cached(key, ttl, load) {
    const hit = cache.get(key);
    if (hit && hit.until > now()) return hit.value;
    if (pending.has(key)) return pending.get(key);

    const update = Promise.resolve().then(load).then((value) => {
      if (cache.size >= 500 && !cache.has(key)) cache.delete(cache.keys().next().value);
      cache.set(key, { value, until: now() + ttl });
      return value;
    }).finally(() => pending.delete(key));
    pending.set(key, update);
    return update;
  }

  const outlook = async (latitude, longitude) => {
    const lat = Math.round(latitude * 10000) / 10000;
    const lng = Math.round(longitude * 10000) / 10000;
    const adm4 = await resolveBmkgAdm4Async(lat, lng);
    const key = `wx:hybrid:${adm4 || "om"}:${lat}:${lng}`;

    const buildOutput = (bundle, stale = false) => {
      const bmkgRaw = bundle.bmkgRaw;
      const loc = bmkgRaw?.data?.[0]?.lokasi ?? bmkgRaw?.lokasi ?? null;
      const bLat = Number(loc?.lat);
      const bLon = Number(loc?.lon);
      const distKm =
        Number.isFinite(bLat) && Number.isFinite(bLon)
          ? Math.round(pointDistanceKm(lat, lng, bLat, bLon) * 100) / 100
          : null;
      const validBmkg = bmkgRaw && (distKm === null || distKm <= BMKG_MAX_KM);
      const bmkgParsed = validBmkg ? parseBmkgForecast(bmkgRaw, lat, lng, now()) : null;
      const omParsed = bundle.omRaw ? parseForecast(bundle.omRaw, now()) : null;
      const bmkgMeta = validBmkg
        ? {
            adm4,
            name: loc?.desa || null,
            latitude: Number.isFinite(bLat) ? bLat : null,
            longitude: Number.isFinite(bLon) ? bLon : null,
            distance_km: distKm,
          }
        : null;
      const merged = mergeHybridForecast(bmkgParsed, omParsed, lat, lng, Boolean(adm4), bmkgMeta);
      return stale ? { ...merged, stale: true } : merged;
    };

    try {
      const bundle = await cached(key, FORECAST_TTL, async () => {
        const [bmkgRes, omRes] = await Promise.allSettled([
          adm4
            ? request(`https://www.bmkg.go.id/publik/cuaca/${encodeURIComponent(adm4)}`, { timeout: 8000 })
            : Promise.resolve(null),
          openMeteo(`${FORECAST}&latitude=${lat}&longitude=${lng}`, { timeout: 8000 }),
        ]);

        const bmkgRaw =
          adm4 && bmkgRes.status === "fulfilled" && Array.isArray(bmkgRes.value?.data?.[0]?.cuaca)
            ? bmkgRes.value
            : null;
        let omRaw = null;
        if (omRes.status === "fulfilled") {
          try {
            forecastParts(omRes.value);
            omRaw = omRes.value;
          } catch {
            omRaw = null;
          }
        }

        if (!bmkgRaw && !omRaw) {
          throw fail("BMKG dan Open-Meteo tidak dapat dijangkau.", 502);
        }
        return { bmkgRaw, omRaw };
      });
      return buildOutput(bundle);
    } catch {
      const previous = cache.get(key);
      if (previous && now() < previous.until - FORECAST_TTL + FORECAST_MAX_AGE) {
        const out = buildOutput(previous.value, true);
        if (out.hourly.length && out.daily.length) return out;
      }
      throw forecastUnavailable();
    }
  };
  const nationalQuakes = async () => {
    try {
      const data = await request(BMKG_QUAKES, { timeout: 6000 });
      return { records: parseQuakes(data, now(), -Infinity), feed: "bmkg_json" };
    } catch {
      const html = await request(BMKG_NATIONAL, { timeout: 4500, format: "text" });
      return { records: readBmkgPage(html, now()), feed: "bmkg_web" };
    }
  };

  const BMKG_LATEST_URL = "https://www.bmkg.go.id/publik/gempa";
  const BMKG_FELT_URL = "https://www.bmkg.go.id/publik/gempa/dirasakan";
  const BMKG_MARITIME_PAGE = "https://maritim.bmkg.go.id/cuaca/peringatan/gelombang";
  const MARINE_POINTS = [
    { id: "laut_jawa_jatim", name: "Laut Jawa (Utara Jatim)", lat: -6.75, lng: 112.75 },
    { id: "selatan_jatim", name: "Perairan Selatan Jawa Timur", lat: -8.75, lng: 112.75 },
  ];
  const MARINE_URL =
    "https://marine-api.open-meteo.com/v1/marine" +
    "?latitude=" + MARINE_POINTS.map((p) => p.lat).join(",") +
    "&longitude=" + MARINE_POINTS.map((p) => p.lng).join(",") +
    "&current=wave_height,wave_direction,wave_period" +
    "&daily=wave_height_max,wave_direction_dominant" +
    "&timezone=Asia%2FJakarta&forecast_days=3";

  const compassId = (deg) => {
    if (!Number.isFinite(deg)) return null;
    const dirs = ["Utara", "Timur Laut", "Timur", "Tenggara", "Selatan", "Barat Daya", "Barat", "Barat Laut"];
    return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
  };

  const waveCategory = (h) => {
    if (!Number.isFinite(h)) return { label: "Tidak tersedia", tone: "unknown" };
    if (h < 0.5) return { label: "Tenang", tone: "calm" };
    if (h < 1.25) return { label: "Rendah", tone: "low" };
    if (h < 2.5) return { label: "Sedang", tone: "moderate" };
    if (h < 4.0) return { label: "Tinggi", tone: "high" };
    if (h < 6.0) return { label: "Sangat Tinggi", tone: "very_high" };
    return { label: "Ekstrem", tone: "extreme" };
  };

  const parseBmkgFeltItem = (row, idx) => {
    if (!row || typeof row !== "object") return null;
    const [latStr, lngStr] = String(row.Coordinates ?? "").split(",");
    const latitude = Number(latStr);
    const longitude = Number(lngStr);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
    const magnitude = Number(String(row.Magnitude ?? "").replace(",", "."));
    const parsedTime = Date.parse(String(row.DateTime ?? ""));
    const time = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : "";
    const shakemapRaw = typeof row.Shakemap === "string" ? row.Shakemap.trim() : "";
    const shakemap = /^[A-Za-z0-9._-]+\.(jpg|jpeg|png)$/i.test(shakemapRaw) ? shakemapRaw : null;
    return {
      id: `bmkg_felt:${time || idx}:${latitude}:${longitude}`,
      latitude,
      longitude,
      magnitude: Number.isFinite(magnitude) ? magnitude : 0,
      depth: typeof row.Kedalaman === "string" ? row.Kedalaman.trim() : "",
      region: typeof row.Wilayah === "string" ? row.Wilayah.trim() : "",
      potential: typeof row.Potensi === "string" ? row.Potensi.trim() : "",
      felt: typeof row.Dirasakan === "string" ? row.Dirasakan.trim() : "",
      time,
      date_label: typeof row.Tanggal === "string" ? row.Tanggal.trim() : null,
      time_label: typeof row.Jam === "string" ? row.Jam.trim() : null,
      shakemap,
      shakemap_url: shakemap ? `https://cdn.bmkg.go.id/${shakemap}` : null,
    };
  };

  const latestQuake = () =>
    cached("bmkg_latest_quake", 600000, async () => {
      const data = await request(BMKG_LATEST_URL, { timeout: 6000 });
      const raw = data?.Infogempa?.gempa;
      const item = Array.isArray(raw) ? raw[0] : raw;
      return parseBmkgFeltItem(item, 0);
    });

  const feltQuakes = () =>
    cached("bmkg_felt_quakes", 600000, async () => {
      const data = await request(BMKG_FELT_URL, { timeout: 6000 });
      const raw = data?.Infogempa?.gempa;
      const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
      return list.slice(0, 15).map(parseBmkgFeltItem).filter(Boolean);
    });

  const marineWaves = () =>
    cached("marine_waves", 3600000, async () => {
      const data = await openMeteo(MARINE_URL, { timeout: 10000 });
      const list = Array.isArray(data) ? data : [data];
      const points = MARINE_POINTS.map((meta, idx) => {
        const row = list[idx];
        const cur = row?.current ?? {};
        const height = typeof cur.wave_height === "number" && Number.isFinite(cur.wave_height) ? cur.wave_height : null;
        const direction = typeof cur.wave_direction === "number" && Number.isFinite(cur.wave_direction) ? cur.wave_direction : null;
        const period = typeof cur.wave_period === "number" && Number.isFinite(cur.wave_period) ? cur.wave_period : null;
        const cat = waveCategory(height);
        const dailyTimes = Array.isArray(row?.daily?.time) ? row.daily.time : [];
        const dailyMax = Array.isArray(row?.daily?.wave_height_max) ? row.daily.wave_height_max : [];
        const dailyDir = Array.isArray(row?.daily?.wave_direction_dominant) ? row.daily.wave_direction_dominant : [];
        return {
          id: meta.id,
          name: meta.name,
          latitude: typeof row?.latitude === "number" ? row.latitude : meta.lat,
          longitude: typeof row?.longitude === "number" ? row.longitude : meta.lng,
          time: typeof cur.time === "string" ? cur.time : null,
          wave_height: height,
          wave_direction: direction,
          wave_direction_label: compassId(direction),
          wave_period: period,
          category: cat.label,
          tone: cat.tone,
          daily: dailyTimes.slice(0, 3).map((date, dIdx) => {
            const mh = typeof dailyMax[dIdx] === "number" && Number.isFinite(dailyMax[dIdx]) ? dailyMax[dIdx] : null;
            const dd = typeof dailyDir[dIdx] === "number" && Number.isFinite(dailyDir[dIdx]) ? dailyDir[dIdx] : null;
            const dc = waveCategory(mh);
            return {
              date,
              max_height: mh,
              direction: dd,
              direction_label: compassId(dd),
              category: dc.label,
              tone: dc.tone,
            };
          }),
        };
      });
      return {
        source: "Open-Meteo Marine (CC BY 4.0)",
        source_url: "https://open-meteo.com/en/docs/marine-weather-api",
        official_warning_url: BMKG_MARITIME_PAGE,
        updated_at: new Date(now()).toISOString(),
        points,
      };
    });

  const hazards = () =>
    cached("hazards", 600000, async () => {
      const day = (ms) => new Date(ms).toISOString().slice(0, 10);
      const [tc, eq, latestEq, feltEq, marine] = await Promise.allSettled([
        request(`${GDACS}&fromdate=${day(now() - 7 * 86400000)}&todate=${day(now() + 86400000)}`, { timeout: 8000 }),
        nationalQuakes(),
        latestQuake(),
        feltQuakes(),
        marineWaves(),
      ]);
      const read = (r, parse) => {
        try {
          return r.status === "fulfilled" ? parse(r.value, now()) : null;
        } catch {
          return null;
        }
      };
      const national = eq.status === "fulfilled" ? eq.value : null;
      const earliest = now() - QUAKE_WINDOW;
      return {
        cyclones: read(tc, parseCyclones),
        quakes: national?.records.filter(({ time }) => Date.parse(time) >= earliest) ?? null,
        national_quakes: national?.records ?? null,
        quake_feed: national?.feed ?? null,
        latest_quake: latestEq.status === "fulfilled" ? latestEq.value : null,
        felt_quakes: feltEq.status === "fulfilled" ? feltEq.value : null,
        marine_waves: marine.status === "fulfilled" ? marine.value : null,
        sources: [
          "GDACS (siklon tropis)",
          "BMKG (gempa M5+, dirasakan & ShakeMap)",
          "Open-Meteo Marine (CC BY 4.0)",
        ],
        updated_at: new Date(now()).toISOString(),
      };
    });
  return { outlook, hazards };
}

export function weatherRoutes({ service, send, rate, clientIp }) {
  return async (req, res, url) => {
    const ip = clientIp
      ? clientIp(req)
      : String(req.headers["x-real-ip"] || req.socket?.remoteAddress || "unknown").trim();
    if (url.pathname === "/v1/weather" && req.method === "GET") {
      const lat = Number(url.searchParams.get("lat")),
        lng = Number(url.searchParams.get("lng"));
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
        throw fail("Lokasi tidak valid.");
      rate("wx:" + ip, 40);
      const data = await service.outlook(lat, lng);
      send(res, 200, data);
      return true;
    }
    if (url.pathname === "/v1/hazards" && req.method === "GET") {
      rate("hz:" + ip, 40);
      send(res, 200, await service.hazards());
      return true;
    }
    return false;
  };
}
