import { resolveBmkgAdm4 as resolveBmkgAdm4Async } from "./bmkgAdm4.mjs";
import { normalizeBmkgCondition } from "./weather.mjs";

const BMKG_QUAKE_CACHE = { until: 0, records: [] };

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeSourceUrl(rawUrl, provider, adm4Fallback = "") {
  const url = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (
    provider === "bmkg_weather" ||
    /api\.bmkg\.go\.id\/publik\/prakiraan-cuaca/i.test(url) ||
    /bmkg\.go\.id\/publik\/cuaca/i.test(url)
  ) {
    const m = url.match(/(\d{2}\.\d{2}\.\d{2}\.\d{4})/);
    const code = m ? m[1] : adm4Fallback;
    return code
      ? `https://www.bmkg.go.id/cuaca/prakiraan-cuaca/${code}`
      : "https://www.bmkg.go.id/cuaca/prakiraan-cuaca";
  }
  if (provider === "bmkg_quake" || /data\.bmkg\.go\.id\/DataMKG/i.test(url)) {
    return "https://www.bmkg.go.id/gempabumi/gempabumi-m5";
  }
  if (provider === "firms" || /firms\.modaps\.eosdis\.nasa\.gov\/api/i.test(url)) {
    return "https://firms.modaps.eosdis.nasa.gov/map/";
  }
  if (
    provider === "openmeteo_weather" ||
    /api\.open-meteo\.com/i.test(url) ||
    /open-meteo\.com\/en\/docs/i.test(url)
  ) {
    return "https://open-meteo.com/en/licence";
  }
  return url;
}

async function fetchBmkgQuakes() {
  const now = Date.now();
  if (BMKG_QUAKE_CACHE.until > now) return BMKG_QUAKE_CACHE.records;
  const res = await fetch("https://data.bmkg.go.id/DataMKG/TEWS/gempaterkini.json", {
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`BMKG Quake HTTP ${res.status}`);
  const json = await res.json();
  const list = json?.Infogempa?.gempa;
  const items = Array.isArray(list) ? list : list ? [list] : [];
  const records = items
    .map((q) => {
      const [latStr, lngStr] = String(q.Coordinates || "").split(",");
      const latitude = Number(latStr);
      const longitude = Number(lngStr);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
      return {
        latitude,
        longitude,
        magnitude: q.Magnitude,
        depth: q.Kedalaman,
        region: q.Wilayah,
        potential: q.Potensi,
        time: q.DateTime || null,
      };
    })
    .filter(Boolean);
  BMKG_QUAKE_CACHE.records = records;
  BMKG_QUAKE_CACHE.until = now + 10 * 60_000;
  return records;
}

const BMKG_WEATHER_CACHE = new Map();
const BMKG_WEATHER_TTL = 15 * 60_000;

const BMKG_ADM4_POINTS = [
  { adm4: "35.78.09.1001", name: "Keputih, Sukolilo", lat: -7.2897274689, lng: 112.8194771976 },
];
const BMKG_MAX_KM = 4;

function resolveBmkgAdm4(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let best = null;
  let bestDist = Infinity;
  for (const item of BMKG_ADM4_POINTS) {
    const dist = haversineKm(lat, lng, item.lat, item.lng);
    if (dist <= BMKG_MAX_KM && dist < bestDist) {
      best = item.adm4;
      bestDist = dist;
    }
  }
  return best;
}

async function fetchBmkgWeather(adm4) {
  const now = Date.now();
  const hit = BMKG_WEATHER_CACHE.get(adm4);
  if (hit && hit.until > now) return hit.value;

  const res = await fetch(`https://www.bmkg.go.id/publik/cuaca/${encodeURIComponent(adm4)}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`BMKG HTTP ${res.status}`);
  const json = await res.json();
  const slots = (json?.data?.[0]?.cuaca || []).flat().filter(Boolean);
  if (!slots.length) throw new Error("Data cuaca BMKG kosong");

  const current =
    slots.find((item) => Date.parse(item.datetime) >= now - 90 * 60_000) || slots[0];
  const value = {
    adm4,
    lokasi: json?.data?.[0]?.lokasi || null,
    current,
  };
  BMKG_WEATHER_CACHE.set(adm4, { value, until: now + BMKG_WEATHER_TTL });
  return value;
}

import { readEventLayers } from "./environmentEvents.mjs";
import { summarizeEnvironment, orderEnvironmentFacts } from "./environmentInsights.mjs";
import { indonesianAqi, pm25ToIspu } from "./ispu.mjs";
import { publicMonitoring } from "./publicMonitoring.mjs";
import {
  canAuditEsg,
  canManage,
  canUseRobotScreen,
  canViewModel,
  highestRole,
  PUBLIC_NODE_FIELDS,
} from "./access.mjs";
const reportScope = {
  type: "ambient_monitoring",
  assurance_status: "not_assured",
  source_attribution: "not_determined",
  max_readings_per_node: 288,
  excludes: ["esg_rating", "regulatory_compliance", "corporate_emissions_inventory"],
};

export function webRoutes({ db, one, user, member, reader = member, send, filter, env, openMeteo, rate, clientIp }) {
  return async (req, res, url) => {
    const path = url.pathname;
    if (
      await publicMonitoring(
        { db, one, send, filter, readEnvironment, readEnvironmentForPoint, openMeteo, rate, clientIp },
        req,
        res,
        url,
      )
    )
      return true;
    if (req.method !== "GET") return false;
    if (path === "/v1/config") {
      send(res, 200, {
        supabase_url: env.SUPABASE_URL,
        supabase_publishable_key: env.SUPABASE_ANON_KEY,
        robot_id: env.WEB_ROBOT_ID || null,
      });
      return true;
    }
    if (path === "/v1/environment") {
      const latParam = url.searchParams.get("lat");
      const lngParam = url.searchParams.get("lng");
      if (latParam !== null && lngParam !== null) {
        const lat = Number(latParam);
        const lng = Number(lngParam);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -85 || lat > 85 || lng < -180 || lng > 180) {
          send(res, 400, { error: "Koordinat lokasi tidak valid" });
          return true;
        }
        await user(req);
        send(res, 200, await readEnvironmentForPoint({ lat, lng, openMeteo, db }));
        return true;
      }
      const nodeId = url.searchParams.get("node_id");
      if (!nodeId || !/^[a-zA-Z0-9_-]{1,40}$/.test(nodeId)) {
        send(res, 400, { error: "Pilih titik robot atau aktifkan lokasi Anda" });
        return true;
      }
      const account = await user(req);
      const node = await reader(account, nodeId);
      send(res, 200, await readEnvironment({ db, one, node }));
      return true;
    }
    if (
      ![
        "/v1/dashboard",
        "/v1/rules",
        "/v1/subscriptions",
        "/v1/robots",
        "/v1/access",
        "/v1/esg/report",
      ].includes(path)
    )
      return false;
    const u = await user(req),
      memberships = await db("ae_members", "user_id=eq." + filter(u.id)),
      nodes = [];
    const auditors = memberships.filter((m) => canAuditEsg(m.role));
    const isSuperAdmin = memberships.some((m) => m.role === "super_admin");
    if (path === "/v1/access") {
      const role = highestRole(memberships);
      send(res, 200, {
        role,
        can_audit_esg: auditors.length > 0,
        can_view_model: memberships.some((m) => canViewModel(m.role)),
        can_manage: memberships.some((m) => canManage(m.role)),
        can_use_robot_screen: memberships.some((m) => canUseRobotScreen(m.role)),
      });
      return true;
    }
    if (path === "/v1/esg/report" && !auditors.length)
      throw Object.assign(new Error("Laporan lingkungan hanya tersedia untuk admin dan auditor."), {
        status: 403,
      });
    if (isSuperAdmin) {
      const allEnabled = await db("ae_nodes", "enabled=eq.true");
      nodes.push(...allEnabled.map((n) => ({ ...n, role: "super_admin" })));
    } else {
      for (const m of path === "/v1/esg/report" ? auditors : memberships) {
        const found = await db(
          "ae_nodes",
          "location_id=eq." + filter(m.location_id) + "&enabled=eq.true",
        );
        nodes.push(...found.map((n) => ({ ...n, role: m.role })));
      }
    }

    if (path !== "/v1/esg/report") {
      const own = new Set(nodes.map((n) => n.id));
      for (const n of await db("ae_nodes", "public_read=eq.true&enabled=eq.true"))
        if (!own.has(n.id) && n.public_read === true && n.enabled === true) {
          own.add(n.id);
          nodes.push({
            ...Object.fromEntries(PUBLIC_NODE_FIELDS.map((k) => [k, n[k]])),
            enabled: true,
            role: "viewer",
            public_access: true,
          });
        }
    }
    if (path === "/v1/dashboard" || path === "/v1/esg/report") {
      const requested = url.searchParams.get("node_id");
      if (path === "/v1/esg/report" && requested) {
        if (!nodes.some((n) => n.id === requested))
          throw Object.assign(new Error("Anda bukan admin atau auditor untuk lokasi node ini."), {
            status: 403,
          });
        const readings = await db(
          "ae_readings",
          "node_id=eq." + filter(requested) + "&order=observed_at.desc&limit=288",
        );
        send(res, 200, { readings, report_scope: reportScope });
        return true;
      }
      const allRules = nodes.length
        ? await db(
            "ae_rules",
            "node_id=in.(" +
              nodes.map((n) => filter(n.id)).join(",") +
              ")&select=node_id,metric,high,danger_high,clear_below,enabled,active,unit",
          )
        : [];
      const data = await Promise.all(
        nodes.map(async (n) => ({
          ...n,
          rules: allRules.filter((r) => r.node_id === n.id),
          latest: await (async () => {
            const latest = (await one("ae_sensor_context", "node_id=eq." + filter(n.id))) ?? null;

            return latest && !canViewModel(n.role) ? { ...latest, gru: null } : latest;
          })(),
        })),
      );
      data.sort(
        (a, b) =>
          Number(!!a.latest?.stale || !a.latest?.reading_id) -
            Number(!!b.latest?.stale || !b.latest?.reading_id) ||
          (Date.parse(b.latest?.observed_at) || 0) - (Date.parse(a.latest?.observed_at) || 0),
      );
      send(res, 200, {
        nodes: data,
        refreshed_at: new Date().toISOString(),
        ...(path === "/v1/esg/report" ? { report_scope: reportScope } : {}),
      });
      return true;
    }
    if (path === "/v1/robots") {
      const robots = [];
      for (const n of nodes)
        robots.push(...(await db("ae_robots", "node_id=eq." + filter(n.id) + "&enabled=eq.true")));
      send(res, 200, { robots });
      return true;
    }
    if (path === "/v1/subscriptions") {
      const rows = await db("ae_subscriptions", "user_id=eq." + filter(u.id) + "&active=eq.true"),
        ids = new Set(nodes.map((n) => n.id));
      send(res, 200, {
        subscriptions: rows
          .filter((r) => ids.has(r.node_id))
          .map((r) => ({
            node_id: r.node_id,
            phone: r.phone,
            opted_in_at: r.opted_in_at,
          })),
      });
      return true;
    }
    const nodeId = url.searchParams.get("node_id");
    await reader(u, nodeId);
    send(res, 200, {
      rules: await db("ae_rules", "node_id=eq." + filter(nodeId)),
    });
    return true;
  };
}

export async function readEnvironment({ db, one, node }, now = Date.now()) {
  if (!node?.enabled || !Number.isFinite(node.latitude) || !Number.isFinite(node.longitude))
    throw Object.assign(new Error("Titik node belum memiliki koordinat valid"), { status: 503 });
  const area = await one(
    "ae_environment_areas",
    "source_node_id=eq." + encodeURIComponent(node.id) + "&enabled=eq.true",
  );
  if (!area || area.latitude !== node.latitude || area.longitude !== node.longitude)
    throw Object.assign(
      new Error("Cache lokasi node belum siap; tunggu pembaruan hub berikutnya"),
      { status: 503 },
    );
  const providersAllowed = new Set([
    "openmeteo_weather",
    "openmeteo_air",
    "openmeteo_flood",
    "soilgrids",
    "firms",
    "bmkg_quake",
    "bmkg_weather",
    "iqair",
  ]);
  const categoriesAllowed = new Set([
    "weather",
    "air_quality",
    "soil",
    "soil_profile",
    "fire",
    "earthquake",
    "flood",
  ]);
  const rows = await db("ae_environment_area_cache", "area_id=eq." + encodeURIComponent(area.id));
  const areaAdm4 = (await resolveBmkgAdm4Async(area.latitude, area.longitude)) || "";
  const providers = rows
    .filter((c) => providersAllowed.has(c.provider))
    .map((c) => ({
      provider: c.provider,
      last_attempt_at: c.last_attempt_at,
      refresh_after: c.refresh_after,
      last_error: c.last_error ? "Pembaruan sumber belum berhasil" : null,
      request_latitude: c.request_latitude,
      request_longitude: c.request_longitude,
      facts: orderEnvironmentFacts(
        c.request_latitude === area.latitude && c.request_longitude === area.longitude
          ? (Array.isArray(c.payload?.facts) ? c.payload.facts : [])
              .filter(
                (f) =>
                  categoriesAllowed.has(f.category) &&
                  f.area_id === area.id &&
                  f.reference?.latitude === area.latitude &&
                  f.reference?.longitude === area.longitude,
              )
              .map((f) => ({
                ...f,
                source_url: normalizeSourceUrl(
                  f.source_url,
                  c.provider,
                  areaAdm4,
                ),
                stale:
                  !Number.isFinite(Date.parse(f.fresh_until)) || Date.parse(f.fresh_until) < now,
              }))
          : [],
        now,
      ),
    }));
  const facts = orderEnvironmentFacts(
    providers.flatMap((p) => p.facts),
    now,
  );
  return {
    area,
    node: { id: node.id, name: node.name },
    providers,
    facts,
    ...readEventLayers(rows, area, now),
    insights: summarizeEnvironment(facts, now),
    summary_method: "rules-v1",
    fetched_at: new Date(now).toISOString(),
  };
}

const pointEnvCache = new Map();
const pointEnvPending = new Map();

export async function readEnvironmentForPoint({ lat, lng, openMeteo, db = null }, now = Date.now()) {
  if (!openMeteo) throw Object.assign(new Error("Layanan cuaca wilayah belum aktif"), { status: 503 });
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = pointEnvCache.get(cacheKey);
  if (cached && cached.until > now) return cached.value;
  if (pointEnvPending.has(cacheKey)) return pointEnvPending.get(cacheKey);
  const task = loadEnvironmentForPoint({ lat, lng, openMeteo, db }, cacheKey, now).finally(() => {
    pointEnvPending.delete(cacheKey);
  });
  pointEnvPending.set(cacheKey, task);
  return task;
}

async function loadEnvironmentForPoint({ lat, lng, openMeteo, db = null }, cacheKey, now) {
  const areaId = "user-location";
  const area = {
    id: areaId,
    name: "Lokasi Anda",
    latitude: Math.round(lat * 10000) / 10000,
    longitude: Math.round(lng * 10000) / 10000,
    coordinate_source: "device",
  };
  const freshUntil = new Date(now + 45 * 60000).toISOString();
  const isoWib = (t) => (typeof t === "string" ? (t.includes("+") || t.endsWith("Z") ? t : `${t}:00+07:00`) : null);
  const fact = (id, category, label, value, unit, provider, source, sourceUrl, validAt, kind = "current", spatialContext = null, reference = null) => ({
    id,
    area_id: areaId,
    category,
    label,
    value,
    unit,
    provider,
    source,
    source_url: normalizeSourceUrl(sourceUrl, provider),
    valid_at: validAt,
    fresh_until: freshUntil,
    kind,
    stale: false,
    reference: reference || { latitude: area.latitude, longitude: area.longitude },
    ...(spatialContext ? { spatial_context: spatialContext } : {}),
  });

  const providers = [];
  const nextRefresh = new Date(now + 15 * 60000).toISOString();
  const attempted = new Date(now).toISOString();
  const adm4 = await resolveBmkgAdm4Async(area.latitude, area.longitude);
  const FIRMS_REUSE_MAX_KM = 5;

  const nearestFirmsTask = async () => {
    if (!db) return { firmsRows: [], nearestArea: null, distKm: Infinity };
    const areas = await db("ae_environment_areas", "enabled=eq.true");
    if (!Array.isArray(areas) || !areas.length) {
      return { firmsRows: [], nearestArea: null, distKm: Infinity };
    }
    let best = null;
    let bestDist = Infinity;
    for (const a of areas) {
      if (!Number.isFinite(a.latitude) || !Number.isFinite(a.longitude)) continue;
      const d = haversineKm(area.latitude, area.longitude, a.latitude, a.longitude);
      if (d < bestDist) {
        bestDist = d;
        best = a;
      }
    }
    if (!best || bestDist > FIRMS_REUSE_MAX_KM) {
      return { firmsRows: [], nearestArea: best, distKm: bestDist };
    }
    const rows = await db(
      "ae_environment_area_cache",
      `area_id=eq.${encodeURIComponent(best.id)}&provider=eq.firms`,
    );
    return {
      nearestArea: best,
      distKm: bestDist,
      firmsRows: Array.isArray(rows) ? rows : [],
    };
  };

  const [bmkgRes, wxRes, firmsRes, quakeRes] = await Promise.allSettled([
    adm4 ? fetchBmkgWeather(adm4) : Promise.resolve(null),
    openMeteo(
      `https://api.open-meteo.com/v1/forecast?latitude=${area.latitude}&longitude=${area.longitude}&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m&hourly=precipitation_probability&daily=uv_index_max,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=3&timezone=Asia%2FJakarta`,
      { timeout: 10000 },
    ),
    nearestFirmsTask(),
    fetchBmkgQuakes(),
  ]);

  let bmkgLoaded = false;
  if (adm4 && bmkgRes.status === "fulfilled" && bmkgRes.value?.current) {
    const loc = bmkgRes.value?.lokasi ?? bmkgRes.value?.location ?? null;
    const bLat = Number(loc?.lat);
    const bLon = Number(loc?.lon);
    const distKm =
      Number.isFinite(bLat) && Number.isFinite(bLon)
        ? haversineKm(area.latitude, area.longitude, bLat, bLon)
        : null;
    if (distKm === null || distKm <= BMKG_MAX_KM) {
      const cur = bmkgRes.value.current;
      const validAt = cur.datetime ? new Date(cur.datetime).toISOString() : attempted;
      const srcUrl = `https://www.bmkg.go.id/cuaca/prakiraan-cuaca/${adm4}`;
      const ctx = distKm !== null
        ? `Rujukan kelurahan BMKG ${adm4} (${distKm.toFixed(1)} km dari koordinat Anda).`
        : null;
      const wxFacts = [];
      if (typeof cur.t === "number")
        wxFacts.push(fact("wx-temp", "weather", "Suhu udara", cur.t, "°C", "bmkg_weather", "BMKG (prakiraan resmi)", srcUrl, validAt, "current", ctx));
      if (typeof cur.hu === "number")
        wxFacts.push(fact("wx-hum", "weather", "Kelembapan udara", cur.hu, "%", "bmkg_weather", "BMKG (prakiraan resmi)", srcUrl, validAt, "current", ctx));
      if (typeof cur.ws === "number")
        wxFacts.push(fact("wx-wind", "weather", "Kecepatan angin", cur.ws, "km/jam", "bmkg_weather", "BMKG (prakiraan resmi)", srcUrl, validAt, "current", ctx));
      if (typeof cur.tp === "number")
        wxFacts.push(fact("wx-rain", "weather", "Presipitasi interval", cur.tp, "mm", "bmkg_weather", "BMKG (prakiraan resmi)", srcUrl, validAt, "current", ctx));
      const bmkgCond = normalizeBmkgCondition(cur.weather, cur.weather_desc);
      if (bmkgCond.label)
        wxFacts.push(fact("wx-desc", "weather", "Kondisi cuaca", bmkgCond.label, "", "bmkg_weather", "BMKG (prakiraan resmi)", srcUrl, validAt, "current", ctx));
      if (typeof bmkgCond.code === "number" && Number.isFinite(bmkgCond.code))
        wxFacts.push(fact("wx-code", "weather", "Kode kondisi cuaca (WMO)", bmkgCond.code, "", "bmkg_weather", "BMKG (prakiraan resmi)", srcUrl, validAt, "current", ctx));
      if (wxFacts.length) {
        providers.push({ provider: "bmkg_weather", last_attempt_at: attempted, refresh_after: nextRefresh, last_error: null, facts: wxFacts });
        bmkgLoaded = true;
      }
    }
  }

  if (wxRes.status === "fulfilled" && wxRes.value?.current) {
    const c = wxRes.value.current;
    const validAt = isoWib(c.time) || attempted;
    const omLabel = bmkgLoaded ? "Open-Meteo (pelengkap · CC BY 4.0)" : "Open-Meteo (model cuaca · CC BY 4.0)";
    const omUrl = "https://open-meteo.com/en/licence";
    const omFacts = [];
    if (!bmkgLoaded) {
      if (typeof c.temperature_2m === "number")
        omFacts.push(fact("wx-temp", "weather", "Suhu udara", c.temperature_2m, "°C", "openmeteo_weather", omLabel, omUrl, validAt));
      if (typeof c.relative_humidity_2m === "number")
        omFacts.push(fact("wx-hum", "weather", "Kelembapan udara", c.relative_humidity_2m, "%", "openmeteo_weather", omLabel, omUrl, validAt));
      if (typeof c.wind_speed_10m === "number")
        omFacts.push(fact("wx-wind", "weather", "Kecepatan angin", c.wind_speed_10m, "km/jam", "openmeteo_weather", omLabel, omUrl, validAt));
      if (typeof c.precipitation === "number")
        omFacts.push(fact("wx-rain", "weather", "Presipitasi interval", c.precipitation, "mm", "openmeteo_weather", omLabel, omUrl, validAt));
    }
    const chances = wxRes.value.hourly?.precipitation_probability || [];
    const times = wxRes.value.hourly?.time || [];
    const validChances = chances.filter((v) => typeof v === "number" && Number.isFinite(v));
    const maxChance = validChances.length ? Math.max(...validChances) : wxRes.value.daily?.precipitation_probability_max?.[0];
    if (typeof maxChance === "number" && Number.isFinite(maxChance))
      omFacts.push(fact("wx-chance", "weather", "Peluang hujan tertinggi hari ini", maxChance, "%", "openmeteo_weather", omLabel, omUrl, isoWib(times[0]) || validAt, "forecast"));
    const uvMax = wxRes.value.daily?.uv_index_max?.[0];
    if (typeof uvMax === "number" && Number.isFinite(uvMax))
      omFacts.push(fact("wx-uv-max", "weather", "Indeks UV tertinggi hari ini", uvMax, "indeks UV", "openmeteo_weather", omLabel, omUrl, validAt, "forecast"));
    const tMax = wxRes.value.daily?.temperature_2m_max?.[0];
    if (typeof tMax === "number" && Number.isFinite(tMax))
      omFacts.push(fact("wx-tmax", "weather", "Prakiraan suhu maksimum hari ini", tMax, "°C", "openmeteo_weather", omLabel, omUrl, validAt, "forecast"));
    const tMin = wxRes.value.daily?.temperature_2m_min?.[0];
    if (typeof tMin === "number" && Number.isFinite(tMin))
      omFacts.push(fact("wx-tmin", "weather", "Prakiraan suhu minimum hari ini", tMin, "°C", "openmeteo_weather", omLabel, omUrl, validAt, "forecast"));
    if (omFacts.length) {
      providers.push({ provider: "openmeteo_weather", last_attempt_at: attempted, refresh_after: nextRefresh, last_error: null, facts: omFacts });
    }
  }

  let eventLayers = [];
  if (firmsRes.status === "fulfilled" && firmsRes.value?.firmsRows?.length) {
    const { firmsRows, nearestArea, distKm } = firmsRes.value;
    const distNote = `Radius 50 km berpusat di ${nearestArea.name || "titik pantau"} (${distKm.toFixed(1)} km dari lokasi Anda).`;
    for (const row of firmsRows) {
      const rawFacts = Array.isArray(row.payload?.facts) ? row.payload.facts : [];
      const adaptedFacts = rawFacts
        .filter((f) => f && f.category === "fire")
        .map((f) => ({
          ...f,
          area_id: areaId,
          reference: { latitude: nearestArea.latitude, longitude: nearestArea.longitude },
          source_url: normalizeSourceUrl(f.source_url, "firms"),
          spatial_context: f.spatial_context ? `${f.spatial_context} ${distNote}` : distNote,
          stale: !Number.isFinite(Date.parse(f.fresh_until)) || Date.parse(f.fresh_until) < now,
        }));
      providers.push({
        provider: "firms",
        last_attempt_at: row.last_attempt_at || attempted,
        refresh_after: row.refresh_after || nextRefresh,
        last_error: row.last_error ? "Pembaruan sumber belum berhasil" : null,
        facts: orderEnvironmentFacts(adaptedFacts, now),
      });
    }
    try {
      const layersOut = readEventLayers(firmsRows, nearestArea, now);
      eventLayers = Array.isArray(layersOut?.event_layers) ? layersOut.event_layers : [];
    } catch {
      eventLayers = [];
    }
  }

  if (quakeRes.status === "fulfilled" && Array.isArray(quakeRes.value)) {
    const matches = quakeRes.value
      .map((q) => ({
        ...q,
        distanceKm: haversineKm(area.latitude, area.longitude, q.latitude, q.longitude),
      }))
      .filter((q) => {
        const ts = q.time ? Date.parse(q.time) : 0;
        const within7d = !ts || now - ts <= 7 * 86400_000;
        return within7d && q.distanceKm <= 500;
      })
      .sort((a, b) => a.distanceKm - b.distanceKm);

    const nearestQuake = matches[0] || null;
    const text = nearestQuake
      ? `Gempa M${nearestQuake.magnitude} ${nearestQuake.region}, kedalaman ${nearestQuake.depth}, sekitar ${Math.round(nearestQuake.distanceKm)} km dari lokasi Anda. ${nearestQuake.potential}`
      : "Daftar BMKG tidak mencatat gempa M5+ dalam 500 km dari lokasi Anda selama 7 hari terakhir.";

    providers.push({
      provider: "bmkg_quake",
      last_attempt_at: attempted,
      refresh_after: nextRefresh,
      last_error: null,
      facts: [
        fact(
          "bmkg-quakes",
          "earthquake",
          "Gempa M5+ dari BMKG",
          text,
          "",
          "bmkg_quake",
          "BMKG (Gempa Bumi M5+)",
          "https://www.bmkg.go.id/gempabumi/gempabumi-m5",
          nearestQuake?.time || attempted,
          "event",
          "Jarak dihitung langsung dari koordinat yang diminta (radius 500 km, 7 hari terakhir).",
        ),
      ],
    });
  }

  const facts = orderEnvironmentFacts(providers.flatMap((p) => p.facts), now);
  const value = {
    area,
    node: null,
    providers,
    facts,
    event_layers: eventLayers,
    insights: summarizeEnvironment(facts, now),
    summary_method: "rules-v1",
    fetched_at: attempted,
  };
  if (pointEnvCache.size >= 100) pointEnvCache.delete(pointEnvCache.keys().next().value);
  pointEnvCache.set(cacheKey, { value, until: now + 5 * 60000 });
  return value;
}
