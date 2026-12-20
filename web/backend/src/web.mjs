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
        send(res, 200, await readEnvironmentForPoint({ lat, lng, openMeteo }));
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
    for (const m of path === "/v1/esg/report" ? auditors : memberships) {
      const found = await db(
        "ae_nodes",
        "location_id=eq." + filter(m.location_id) + "&enabled=eq.true",
      );
      nodes.push(...found.map((n) => ({ ...n, role: m.role })));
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

export async function readEnvironmentForPoint({ lat, lng, openMeteo }, now = Date.now()) {
  if (!openMeteo) throw Object.assign(new Error("Layanan cuaca wilayah belum aktif"), { status: 503 });
  const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = pointEnvCache.get(cacheKey);
  if (cached && cached.until > now) return cached.value;
  if (pointEnvPending.has(cacheKey)) return pointEnvPending.get(cacheKey);
  const task = loadEnvironmentForPoint({ lat, lng, openMeteo }, cacheKey, now).finally(() => {
    pointEnvPending.delete(cacheKey);
  });
  pointEnvPending.set(cacheKey, task);
  return task;
}

async function loadEnvironmentForPoint({ lat, lng, openMeteo }, cacheKey, now) {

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
  const fact = (id, category, label, value, unit, provider, source, sourceUrl, validAt, kind = "current") => ({
    id,
    area_id: areaId,
    category,
    label,
    value,
    unit,
    provider,
    source,
    source_url: sourceUrl,
    valid_at: validAt,
    fresh_until: freshUntil,
    kind,
    stale: false,
    reference: { latitude: area.latitude, longitude: area.longitude },
  });

  const [wxRes, airRes, floodRes] = await Promise.allSettled([
    openMeteo(
      `https://api.open-meteo.com/v1/forecast?latitude=${area.latitude}&longitude=${area.longitude}&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,soil_moisture_0_to_1cm,soil_temperature_0cm&hourly=precipitation_probability&forecast_days=1&timezone=Asia%2FJakarta`,
      { timeout: 10000 },
    ),
    openMeteo(
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${area.latitude}&longitude=${area.longitude}&current=pm2_5,pm10&hourly=pm2_5&past_days=1&forecast_days=1&timezone=Asia%2FJakarta`,
      { timeout: 10000 },
    ),
    openMeteo(
      `https://flood-api.open-meteo.com/v1/flood?latitude=${area.latitude}&longitude=${area.longitude}&daily=river_discharge&forecast_days=3`,
      { timeout: 10000 },
    ),
  ]);

  const providers = [];
  const nextRefresh = new Date(now + 15 * 60000).toISOString();
  const attempted = new Date(now).toISOString();

  if (wxRes.status === "fulfilled" && wxRes.value?.current) {
    const c = wxRes.value.current;
    const validAt = isoWib(c.time) || attempted;
    const wxFacts = [];
    if (typeof c.temperature_2m === "number")
      wxFacts.push(fact("wx-temp", "weather", "Suhu udara", c.temperature_2m, "°C", "openmeteo_weather", "Open-Meteo (model cuaca)", "https://open-meteo.com/en/docs", validAt));
    if (typeof c.relative_humidity_2m === "number")
      wxFacts.push(fact("wx-hum", "weather", "Kelembapan udara", c.relative_humidity_2m, "%", "openmeteo_weather", "Open-Meteo (model cuaca)", "https://open-meteo.com/en/docs", validAt));
    if (typeof c.wind_speed_10m === "number")
      wxFacts.push(fact("wx-wind", "weather", "Kecepatan angin", c.wind_speed_10m, "km/jam", "openmeteo_weather", "Open-Meteo (model cuaca)", "https://open-meteo.com/en/docs", validAt));
    if (typeof c.precipitation === "number")
      wxFacts.push(fact("wx-rain", "weather", "Presipitasi interval", c.precipitation, "mm", "openmeteo_weather", "Open-Meteo (model cuaca)", "https://open-meteo.com/en/docs", validAt));
    if (typeof c.weather_code === "number")
      wxFacts.push(fact("wx-code", "weather", "Kode kondisi cuaca (WMO)", c.weather_code, "kode WMO", "openmeteo_weather", "Open-Meteo (model cuaca)", "https://open-meteo.com/en/docs", validAt));
    const chances = wxRes.value.hourly?.precipitation_probability || [];
    const times = wxRes.value.hourly?.time || [];
    const maxChance = chances.length ? Math.max(...chances.filter((v) => typeof v === "number")) : null;
    if (typeof maxChance === "number" && Number.isFinite(maxChance))
      wxFacts.push(fact("wx-chance", "weather", "Peluang presipitasi maksimal hari ini", maxChance, "%", "openmeteo_weather", "Open-Meteo (model cuaca)", "https://open-meteo.com/en/docs", isoWib(times[0]) || validAt, "forecast"));
    if (typeof c.soil_moisture_0_to_1cm === "number")
      wxFacts.push(fact("soil-moist", "soil", "Kadar air tanah permukaan (0-1 cm)", c.soil_moisture_0_to_1cm, "m³/m³", "openmeteo_weather", "Open-Meteo (model tanah)", "https://open-meteo.com/en/docs", validAt));
    if (typeof c.soil_temperature_0cm === "number")
      wxFacts.push(fact("soil-temp", "soil", "Suhu tanah permukaan", c.soil_temperature_0cm, "°C", "openmeteo_weather", "Open-Meteo (model tanah)", "https://open-meteo.com/en/docs", validAt));
    providers.push({ provider: "openmeteo_weather", last_attempt_at: attempted, refresh_after: nextRefresh, last_error: null, facts: wxFacts });
  }

  if (airRes.status === "fulfilled" && airRes.value?.current) {
    const c = airRes.value.current;
    const validAt = isoWib(c.time) || attempted;
    const airFacts = [];
    const hourlyPm = (airRes.value.hourly?.pm2_5 || []).filter((v) => typeof v === "number" && Number.isFinite(v));
    const avg24 = hourlyPm.length >= 12 ? hourlyPm.slice(-24).reduce((s, v) => s + v, 0) / Math.min(24, hourlyPm.length) : null;
    const ispu24 = avg24 !== null ? pm25ToIspu(avg24) : null;
    if (ispu24 !== null)
      airFacts.push(fact("air-ispu", "air_quality", "Estimasi ISPU PM2.5 (24 jam)", ispu24, "indeks ISPU", "openmeteo_air", "Open-Meteo / CAMS (AQI Indonesia)", "https://peraturan.bpk.go.id/Details/163466/permen-lhk-no-14-tahun-2020", validAt));
    if (avg24 !== null)
      airFacts.push(fact("air-pm25-24h", "air_quality", "Estimasi rata-rata PM2.5 24 jam", Math.round(avg24 * 100) / 100, "µg/m³", "openmeteo_air", "Open-Meteo / CAMS", "https://open-meteo.com/en/docs/air-quality-api", validAt));
    if (typeof c.pm2_5 === "number") {
      airFacts.push(fact("air-pm25", "air_quality", "Estimasi PM2.5 wilayah", c.pm2_5, "µg/m³", "openmeteo_air", "Open-Meteo / CAMS", "https://open-meteo.com/en/docs/air-quality-api", validAt));
      const instantAqi = indonesianAqi(c.pm2_5, c.pm10);
      if (instantAqi)
        airFacts.push(fact("air-aqi-id", "air_quality", "AQI Indonesia (ISPU)", instantAqi.value, "indeks ISPU", "openmeteo_air", "Open-Meteo / CAMS (Permen LHK 14/2020)", "https://peraturan.bpk.go.id/Details/163466/permen-lhk-no-14-tahun-2020", validAt));
    }
    providers.push({ provider: "openmeteo_air", last_attempt_at: attempted, refresh_after: nextRefresh, last_error: null, facts: airFacts });
  }

  if (floodRes.status === "fulfilled" && floodRes.value?.daily?.time) {
    const times = floodRes.value.daily.time;
    const vals = floodRes.value.daily.river_discharge || [];
    const floodFacts = times
      .map((t, idx) =>
        typeof vals[idx] === "number"
          ? fact(`flood-${idx}`, "flood", "Prakiraan debit sungai", vals[idx], "m³/s", "openmeteo_flood", "Open-Meteo Flood", "https://open-meteo.com/en/docs/flood-api", `${t}T00:00:00Z`, "forecast")
          : null,
      )
      .filter(Boolean);
    providers.push({ provider: "openmeteo_flood", last_attempt_at: attempted, refresh_after: nextRefresh, last_error: null, facts: floodFacts });
  }

  const facts = orderEnvironmentFacts(providers.flatMap((p) => p.facts), now);
  const value = {
    area,
    node: null,
    providers,
    facts,
    event_layers: [],
    insights: summarizeEnvironment(facts, now),
    summary_method: "rules-v1",
    fetched_at: attempted,
  };
  if (pointEnvCache.size >= 100) pointEnvCache.delete(pointEnvCache.keys().next().value);
  pointEnvCache.set(cacheKey, { value, until: now + 5 * 60000 });
  return value;
}
