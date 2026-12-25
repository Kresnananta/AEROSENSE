import net from "node:net";
if (typeof net.setDefaultAutoSelectFamily === "function") net.setDefaultAutoSelectFamily(false);

const FIRMS_SEA_URL =
  "https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-21-viirs-c2/csv/J2_VIIRS_C2_SouthEast_Asia_24h.csv";
const ID_BBOX = { minLat: -11.2, maxLat: 6.5, minLng: 94.0, maxLng: 141.5 };
const MAX_AGE_MS = 24 * 3600 * 1000;
const REFRESH_MS = 60 * 60 * 1000;
const RETRY_MS = 15 * 60 * 1000;
const TICK_MS = 20 * 60 * 1000;

const clean = (v) =>
  String(v ?? "").replace(/[<>\r\n\u0000-\u001f]/g, " ").trim().slice(0, 120);
const num = (v) =>
  v == null || String(v).trim() === "" ? NaN : Number(String(v).trim().replace(",", "."));

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (ch === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" && !quoted) {
      row.push(cell.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const header = rows.shift() || [];
  if (!header.includes("latitude") || !header.includes("acq_date")) {
    throw new Error("Skema CSV FIRMS tidak sesuai");
  }
  return rows
    .filter((r) => r.length === header.length)
    .map((r) => Object.fromEntries(header.map((k, idx) => [k, r[idx]])));
}

export function createFirmsNationalService({
  supabaseUrl = process.env.SUPABASE_URL,
  serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY,
  logger = console,
} = {}) {
  let memSnapshot = null;
  let inFlight = null;
  let timer = null;

  const hasDb = Boolean(supabaseUrl && serviceRoleKey);
  const dbHeaders = () => ({
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    "Content-Type": "application/json",
  });

  async function readDbSnapshot() {
    if (!hasDb) return null;
    const url =
      `${supabaseUrl}/rest/v1/ae_environment_national_events` +
      `?provider=eq.firms_national&scope_key=eq.indonesia_viirs_24h&select=*&limit=1`;
    const r = await fetch(url, { headers: dbHeaders(), signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const rows = await r.json();
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  }

  async function writeDbSnapshot(snap) {
    if (!hasDb) return;
    const url =
      `${supabaseUrl}/rest/v1/ae_environment_national_events?on_conflict=provider,scope_key`;
    const body = [{
      provider: "firms_national",
      scope_key: "indonesia_viirs_24h",
      bbox: snap.bbox,
      fetched_at: snap.fetched_at,
      fresh_until: snap.fresh_until,
      refresh_after: snap.refresh_after,
      matched_count: snap.matched_count,
      returned_count: snap.returned_count,
      events: snap.events,
      last_error: snap.last_error,
    }];
    const r = await fetch(url, {
      method: "POST",
      headers: { ...dbHeaders(), Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) {
      const txt = await r.text().catch(() => "");
      throw new Error(`Supabase upsert gagal (${r.status}): ${txt.slice(0, 200)}`);
    }
  }

  async function fetchAndBuildSnapshot(now = Date.now()) {
    const res = await fetch(FIRMS_SEA_URL, { signal: AbortSignal.timeout(25000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const csvText = await res.text();
    const rows = parseCsv(csvText);

    const confMap = { l: "low", n: "nominal", h: "high", low: "low", nominal: "nominal", high: "high" };
    const byId = new Map();

    for (const row of rows) {
      const lat = num(row.latitude);
      const lng = num(row.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      if (lat < ID_BBOX.minLat || lat > ID_BBOX.maxLat || lng < ID_BBOX.minLng || lng > ID_BBOX.maxLng) continue;

      const clock = String(row.acq_time ?? "").padStart(4, "0");
      const observed = /^\d{4}$/.test(clock)
        ? `${row.acq_date}T${clock.slice(0, 2)}:${clock.slice(2)}:00Z`
        : "";
      const ts = Date.parse(observed);
      if (!Number.isFinite(ts) || ts > now || ts < now - MAX_AGE_MS) continue;

      const observed_at = new Date(ts).toISOString();
      const satellite = clean(row.satellite);
      const id = `firms_id:${observed_at}:${lat}:${lng}:${satellite}`;

      byId.set(id, {
        id,
        provider: "firms",
        category: "fire",
        latitude: lat,
        longitude: lng,
        observed_at,
        satellite,
        confidence: confMap[String(row.confidence ?? "").toLowerCase()] || null,
        frp: Number.isFinite(num(row.frp)) ? num(row.frp) : null,
        source: "NASA FIRMS / VIIRS",
        source_url: "https://firms.modaps.eosdis.nasa.gov/map/",
      });
    }

    const events = [...byId.values()]
      .sort((a, b) => Date.parse(b.observed_at) - Date.parse(a.observed_at))
      .slice(0, 1500);

    return {
      provider: "firms_national",
      scope_key: "indonesia_viirs_24h",
      bbox: ID_BBOX,
      fetched_at: new Date(now).toISOString(),
      fresh_until: new Date(now + 2 * REFRESH_MS).toISOString(),
      refresh_after: new Date(now + REFRESH_MS).toISOString(),
      matched_count: byId.size,
      returned_count: events.length,
      events,
      last_error: null,
    };
  }

  async function refreshNow({ force = false } = {}) {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const now = Date.now();
      const current = memSnapshot || (await readDbSnapshot().catch(() => null));
      if (!force && current?.refresh_after && Date.parse(current.refresh_after) > now) {
        memSnapshot = current;
        return current;
      }
      try {
        const snap = await fetchAndBuildSnapshot(now);
        memSnapshot = snap;
        await writeDbSnapshot(snap).catch((err) =>
          logger.warn?.("[firmsNational] upsert warning:", err.message),
        );
        return snap;
      } catch (err) {
        const fallbackEvents = Array.isArray(current?.events) ? current.events : [];
        const failed = {
          provider: "firms_national",
          scope_key: "indonesia_viirs_24h",
          bbox: ID_BBOX,
          fetched_at: current?.fetched_at || new Date(now).toISOString(),
          fresh_until: current?.fresh_until || new Date(now).toISOString(),
          refresh_after: new Date(now + RETRY_MS).toISOString(),
          matched_count: current?.matched_count ?? fallbackEvents.length,
          returned_count: fallbackEvents.length,
          events: fallbackEvents,
          last_error: String(err?.message || err).slice(0, 200),
        };
        memSnapshot = failed;
        await writeDbSnapshot(failed).catch(() => {});
        return failed;
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }

  function startBackgroundLoop() {
    if (timer) return;
    refreshNow().catch((err) => logger.warn?.("[firmsNational] initial refresh:", err.message));
    timer = setInterval(() => {
      refreshNow().catch((err) => logger.warn?.("[firmsNational] tick refresh:", err.message));
    }, TICK_MS);
    timer.unref?.();
  }

  function stopBackgroundLoop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  async function getSnapshot({ minLat, maxLat, minLng, maxLng, zoom } = {}) {
    if (!memSnapshot) {
      memSnapshot = await readDbSnapshot().catch(() => null);
    }
    const now = Date.now();
    const stale = !memSnapshot || !memSnapshot.fresh_until || Date.parse(memSnapshot.fresh_until) <= now;
    const snap = memSnapshot || {
      bbox: ID_BBOX,
      fetched_at: null,
      fresh_until: null,
      matched_count: 0,
      returned_count: 0,
      events: [],
      last_error: "snapshot_not_ready",
    };

    const hasBbox = [minLat, maxLat, minLng, maxLng].every((v) => Number.isFinite(v));
    const filtered = hasBbox
      ? (snap.events || []).filter(
          (e) => e.latitude >= minLat && e.latitude <= maxLat && e.longitude >= minLng && e.longitude <= maxLng,
        )
      : snap.events || [];

    return {
      scope: hasBbox ? "bbox" : "national",
      zoom: Number.isFinite(zoom) ? zoom : null,
      stale,
      fetched_at: snap.fetched_at,
      fresh_until: snap.fresh_until,
      last_error: snap.last_error,
      national_total: snap.matched_count ?? (snap.events || []).length,
      matched_count: filtered.length,
      events: filtered.slice(0, 1000),
    };
  }

  return { refreshNow, startBackgroundLoop, stopBackgroundLoop, getSnapshot };
}
