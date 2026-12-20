const fail = (message, status = 400) =>
  Object.assign(new Error(message), { status, publicMessage: message });

const WMO = [
  [[0], "Cerah", "clear"],
  [[1], "Cerah berawan", "partly"],
  [[2], "Berawan sebagian", "partly"],
  [[3], "Berawan", "cloudy"],
  [[45, 48], "Berkabut", "fog"],
  [[51, 53, 55, 56, 57], "Gerimis", "drizzle"],
  [[61, 66, 80], "Hujan ringan", "rain"],
  [[63, 81], "Hujan sedang", "rain"],
  [[65, 67, 82], "Hujan lebat", "heavy-rain"],
  [[71, 73, 75, 77, 85, 86], "Salju", "cloudy"],
  [[95], "Hujan petir", "thunder"],
  [[96, 99], "Hujan petir disertai es", "thunder"],
];
const RAIN_WMO_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82]);
export function weatherLabel(code) {
  const hit = WMO.find(([codes]) => codes.includes(code));
  return hit ? { label: hit[1], icon: hit[2] } : { label: "Tidak diketahui", icon: "cloudy" };
}
export function weatherLabelFor(code, rainMm) {
  if ([51, 53, 55, 56, 57].includes(code)) return { label: "Gerimis", icon: "drizzle" };
  if (RAIN_WMO_CODES.has(code) && Number.isFinite(rainMm) && rainMm > 0) {
    if (rainMm < 0.5) return { label: "Gerimis", icon: "drizzle" };
    if (rainMm < 5) return { label: "Hujan ringan", icon: "rain" };
    if (rainMm < 10) return { label: "Hujan sedang", icon: "rain" };
    return { label: "Hujan lebat", icon: "heavy-rain" };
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
    (h) => h.code >= 95 || (h.cape >= 1500 && (h.rain_chance ?? 0) >= 40),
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
      rain_chance: round(h.precipitation_probability?.[i]),
      rain: round(h.precipitation?.[i], 1),
      code: h.weather_code?.[i] ?? null,
      cape: round(h.cape?.[i]),
      gust: round(h.wind_gusts_10m?.[i]),
      is_day: h.is_day?.[i] === 1 ? true : h.is_day?.[i] === 0 ? false : null,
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
  })).filter(({ date }) => date >= local.slice(0, 10));
  return {
    latitude: data.latitude,
    longitude: data.longitude,
    source: "Open-Meteo (model cuaca)",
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
  const fact = (id, label, value, category = "weather") => ({
    id: "outlook-" + id,
    area_id: area.id || "node",
    fresh_until: new Date(now + 3600000).toISOString(),
    category,
    label,
    value,
    unit: "",
    valid_at: new Date(now).toISOString(),
    source: "Open-Meteo",
    kind: "forecast",
    spatial_context: `Model di sekitar titik ${area.name || "node"}, terpisah dari sensor AEROSENSE.`,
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

const FORECAST =
  "https://api.open-meteo.com/v1/forecast?current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day" +
  "&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,cape,wind_gusts_10m,is_day" +
  "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max,uv_index_max" +
  "&cell_selection=nearest&timezone=Asia%2FJakarta&forecast_days=7";
const GDACS = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC";
const BMKG_NATIONAL = "https://www.bmkg.go.id/gempabumi/gempabumi-m5";
const BMKG_QUAKES = "https://data.bmkg.go.id/DataMKG/TEWS/gempaterkini.json";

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
    const lat = Math.round(latitude * 100) / 100;
    const lng = Math.round(longitude * 100) / 100;
    const key = `wx:${lat}:${lng}`;
    try {
      const data = await cached(key, FORECAST_TTL, async () => {
        const raw = await openMeteo(`${FORECAST}&latitude=${lat}&longitude=${lng}`, { timeout: 8000 });
        forecastParts(raw);
        return raw;
      });
      return parseForecast(data, now());
    } catch {
      const previous = cache.get(key);
      if (previous && now() < previous.until - FORECAST_TTL + FORECAST_MAX_AGE) {
        const outlook = parseForecast(previous.value, now());
        if (outlook.hourly.length && outlook.daily.length) return { ...outlook, stale: true };
      }
      throw forecastUnavailable();
    }
  };
  const nationalQuakes = async () => {
    try {
      const html = await request(BMKG_NATIONAL, { timeout: 4500, format: "text" });
      return { records: readBmkgPage(html, now()), feed: "bmkg_web" };
    } catch {
      const data = await request(BMKG_QUAKES, { timeout: 3000 });
      return { records: parseQuakes(data, now(), -Infinity), feed: "bmkg_json" };
    }
  };

  const hazards = () =>
    cached("hazards", 600000, async () => {
      const day = (ms) => new Date(ms).toISOString().slice(0, 10);
      const [tc, eq] = await Promise.allSettled([
        request(`${GDACS}&fromdate=${day(now() - 7 * 86400000)}&todate=${day(now() + 86400000)}`, { timeout: 8000 }),
        nationalQuakes(),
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
        sources: ["GDACS (siklon tropis)", "BMKG (gempa M5+)"],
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
