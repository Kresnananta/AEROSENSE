import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/services/api";
export function useLiveData<T>(path: string | null, interval = 30000, authenticated = true) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!!path);
  const [revision, setRevision] = useState(0);
  const [jalurTermuat, setJalurTermuat] = useState<string | null>(null);
  const generasiPermintaan = useRef(0);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    const generasiSaatIni = ++generasiPermintaan.current;
    if (!path) {
      setData(null);
      setLoading(false);
      setError("");
      return;
    }
    const pengendaliPermintaan = new AbortController();
    let pengaturWaktu: ReturnType<typeof setTimeout>;
    setData(null);
    setError("");
    setLoading(true);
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
          setData(hasil);
          setError("");
          setJalurTermuat(path);
        }
      } catch (galat) {
        if (
          !pengendaliPermintaan.signal.aborted &&
          generasiPermintaan.current === generasiSaatIni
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
    void muatData();
    return () => {
      pengendaliPermintaan.abort();
      clearTimeout(pengaturWaktu);
    };
  }, [path, interval, authenticated, revision]);
  return {
    data: jalurTermuat === path ? data : null,
    error,
    loading: loading || (!!path && jalurTermuat !== path),
    refresh,
  };
}
