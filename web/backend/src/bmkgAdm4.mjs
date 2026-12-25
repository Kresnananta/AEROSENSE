import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.resolve(__dirname, "../data/indonesia-adm4.json");
const CACHE_TTL = 24 * 60 * 60 * 1000;
const resolveCache = new Map();

let byVillage = null;

function norm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/^(kelurahan|desa|kecamatan|kota administrasi|kota adm\.?|kota|kabupaten|kab\.?)\s+/i, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function loadIndex() {
  if (byVillage) return byVillage;
  byVillage = new Map();
  if (!fs.existsSync(DATA_PATH)) return byVillage;
  const rows = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
  for (const r of rows) {
    const v = norm(r.v);
    if (!v) continue;
    let list = byVillage.get(v);
    if (!list) {
      list = [];
      byVillage.set(v, list);
    }
    list.push({ c: r.c, v, d: norm(r.d), k: norm(r.k) });
  }
  return byVillage;
}

function matchEntry(village, district, city) {
  const index = loadIndex();
  const v = norm(village);
  const d = norm(district);
  const k = norm(city);
  const candidates = index.get(v);
  if (!candidates?.length) return null;
  if (candidates.length === 1) return candidates[0];
  if (d && k) {
    const exact = candidates.find((c) => c.d === d && c.k.includes(k));
    if (exact) return exact;
  }
  if (k) {
    const byCity = candidates.find((c) => c.k.includes(k) || k.includes(c.k));
    if (byCity) return byCity;
  }
  if (d) {
    const byDist = candidates.find((c) => c.d === d);
    if (byDist) return byDist;
  }
  return null;
}

export async function resolveBmkgAdm4(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -11 || lat > 6 || lng < 95 || lng > 141) return null;

  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  const hit = resolveCache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;

  let value = null;
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16&accept-language=id`;
    const res = await fetch(url, {
      headers: { "User-Agent": "AEROSENSE-Weather/1.0 (https://aerosense.me)" },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const json = await res.json();
      const addr = json?.address || {};
      if (addr.country_code === "id") {
        const village = addr.village || addr.suburb || addr.quarter || addr.neighbourhood;
        const district = addr.city_district || addr.municipality || addr.suburb;
        const city = addr.city || addr.county || addr.regency || addr.state_district;
        const match = matchEntry(village, district, city);
        if (match) value = match.c;
      }
    }
  } catch {
    value = null;
  }

  if (resolveCache.size >= 1000) resolveCache.delete(resolveCache.keys().next().value);
  resolveCache.set(key, { value, until: Date.now() + (value ? CACHE_TTL : 10 * 60 * 1000) });
  return value;
}
