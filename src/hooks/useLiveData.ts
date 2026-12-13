import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/services/api";

type CacheEntry = { data: unknown; at: number };
const CACHE_PREFIX = "ae_live_v1:";
const MAX_CACHE_ENTRIES = 40;
const memoryCache = new Map<string, CacheEntry>();

function cacheKey(path: string, authenticated: boolean) {
  return `${authenticated ? "auth" : "pub"}:${path}`;
}

function readCache(key: string): CacheEntry | null {
  const hit = memoryCache.get(key);
  if (hit) return hit;
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry;
    if (parsed && typeof parsed.at === "number" && "data" in parsed) {
      memoryCache.set(key, parsed);
      return parsed;
    }
  } catch {}
  return null;
}

function writeCache(key: string, data: unknown) {
  const entry: CacheEntry = { data, at: Date.now() };
  memoryCache.delete(key);
  memoryCache.set(key, entry);
  while (memoryCache.size > MAX_CACHE_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest) {
      memoryCache.delete(oldest);
      try {
        sessionStorage.removeItem(CACHE_PREFIX + oldest);
      } catch {}
    }
  }
  try {
    sessionStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
  } catch {}
}

export function clearLiveDataCache() {
  memoryCache.clear();
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k?.startsWith(CACHE_PREFIX)) sessionStorage.removeItem(k);
    }
  } catch {}
}

export function useLiveData<T>(path: string | null, interval = 30000, authenticated = true) {
  const key = path ? cacheKey(path, authenticated) : null;
  const cachedInitial = key ? (readCache(key)?.data as T | null) : null;
  const [data, setData] = useState<T | null>(cachedInitial);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!!path && cachedInitial === null);
  const [revision, setRevision] = useState(0);
  const [jalurTermuat, setJalurTermuat] = useState<string | null>(
    cachedInitial !== null ? path : null,
  );
  const generasiPermintaan = useRef(0);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);

  useEffect(() => {
    const generasiSaatIni = ++generasiPermintaan.current;
    if (!path || !key) {
      setData(null);
      setLoading(false);
      setError("");
      setJalurTermuat(null);
      return;
    }

    const entry = readCache(key);
    const hasCached = entry !== null;
    if (hasCached) {
      setData(entry.data as T);
      setJalurTermuat(path);
      setError("");
      setLoading(false);
    } else {
      setData(null);
      setError("");
      setLoading(true);
    }

    const pengendaliPermintaan = new AbortController();
    let pengaturWaktu: ReturnType<typeof setTimeout>;
    async function muatData() {
      try {
        const hasil = await apiRequest<T>(
          path!,
          {
            signal: AbortSignal.any([
              pengendaliPermintaan.signal,
              AbortSignal.timeout(20000),
            ]),
          },
          authenticated,
        );
        if (
          generasiPermintaan.current === generasiSaatIni &&
          !pengendaliPermintaan.signal.aborted
        ) {
          writeCache(key!, hasil);
          setData(hasil);
          setError("");
          setJalurTermuat(path);
        }
      } catch (galat) {
        if (
          !pengendaliPermintaan.signal.aborted &&
          generasiPermintaan.current === generasiSaatIni &&
          !readCache(key!)
        ) {
          setError(galat instanceof Error ? galat.message : "Data belum tersedia.");
          setJalurTermuat(path);
        }
      } finally {
        if (!pengendaliPermintaan.signal.aborted) {
          setLoading(false);
          pengaturWaktu = setTimeout(() => {
            if (!document.hidden) void muatData();
            else pengaturWaktu = setTimeout(muatData, interval);
          }, interval);
        }
      }
    }

    const isFresh =
      revision === 0 && hasCached && Date.now() - entry.at < Math.min(interval, 30000);
    if (isFresh) {
      const delay = Math.max(1000, interval - (Date.now() - entry.at));
      pengaturWaktu = setTimeout(() => {
        if (!document.hidden) void muatData();
        else pengaturWaktu = setTimeout(muatData, interval);
      }, delay);
    } else {
      void muatData();
    }

    return () => {
      pengendaliPermintaan.abort();
      clearTimeout(pengaturWaktu);
    };
  }, [path, key, interval, authenticated, revision]);

  return {
    data: jalurTermuat === path ? data : null,
    error,
    loading: loading || (!!path && jalurTermuat !== path),
    refresh,
  };
}
