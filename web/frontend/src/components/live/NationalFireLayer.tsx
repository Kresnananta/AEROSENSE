import { useEffect, useRef, useState } from "react";
import { Marker, Popup, Tooltip, useMap } from "react-leaflet";
import { ArrowUpRight } from "@/components/ui/aeroIcons";
import { safeExternalUrl } from "@/lib/safeUrl";
import { fireGroupIcon, fireIcon } from "./mapIcons";

type NationalFireEvent = {
  id: string;
  latitude: number;
  longitude: number;
  observed_at: string;
  satellite?: string;
  confidence?: string | null;
  frp?: number | null;
  source?: string;
  source_url?: string;
};

type NationalFireResponse = {
  stale?: boolean;
  fetched_at?: string | null;
  national_total?: number;
  matched_count?: number;
  events?: NationalFireEvent[];
};

const CONF_LABEL: Record<string, string> = {
  low: "Rendah",
  nominal: "Nominal",
  high: "Tinggi",
};

function formatFireTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return (
    d.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }) + " WIB"
  );
}

export function NationalFireLayer() {
  const map = useMap();
  const [events, setEvents] = useState<NationalFireEvent[]>([]);
  const [stale, setStale] = useState(false);
  const [zoom, setZoom] = useState(() => map.getZoom());
  const timerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const hasAutoFitRef = useRef(false);

  useEffect(() => {
    const apiBase = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "");

    const load = (useBounds: boolean) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const z = map.getZoom();
      setZoom(z);

      const params = new URLSearchParams({ category: "fire" });
      if (useBounds) {
        const b = map.getBounds();
        params.set("minLat", b.getSouth().toFixed(4));
        params.set("maxLat", b.getNorth().toFixed(4));
        params.set("minLng", b.getWest().toFixed(4));
        params.set("maxLng", b.getEast().toFixed(4));
        params.set("zoom", String(z));
      }

      fetch(`${apiBase}/v1/environment/events?${params.toString()}`, {
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) return null;
          return (await res.json()) as NationalFireResponse;
        })
        .then((json) => {
          if (!json) return;
          const nextEvents = Array.isArray(json.events) ? json.events : [];
          setEvents(nextEvents);
          setStale(Boolean(json.stale));

          if (!hasAutoFitRef.current && nextEvents.length > 0) {
            hasAutoFitRef.current = true;
            const points = nextEvents
              .filter((e) => Number.isFinite(e.latitude) && Number.isFinite(e.longitude))
              .map((e) => [e.latitude, e.longitude] as [number, number]);
            if (points.length > 0) {
              map.fitBounds(points, {
                paddingTopLeft: [44, 56],
                paddingBottomRight: [44, 26],
                maxZoom: 6,
                animate: true,
              });
            }
          }
        })
        .catch((err) => {
          if (err?.name !== "AbortError") {
            // Biarkan titik sebelumnya tetap tampil agar peta tidak berkedip
          }
        });
    };

    const schedule = () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => load(true), 400);
    };

    // Pemuatan pertama tanpa bbox agar langsung zoom out menampilkan semua titik panas nasional
    load(false);
    map.on("moveend", schedule);
    map.on("zoomend", schedule);
    return () => {
      map.off("moveend", schedule);
      map.off("zoomend", schedule);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      abortRef.current?.abort();
    };
  }, [map]);

  const groups: { items: NationalFireEvent[]; x: number; y: number }[] = [];
  for (const e of events) {
    if (!Number.isFinite(e.latitude) || !Number.isFinite(e.longitude)) continue;
    const { x, y } = map.project([e.latitude, e.longitude], zoom);
    const group = groups.find((spot) => Math.abs(spot.x - x) < 36 && Math.abs(spot.y - y) < 42);
    if (group) group.items.push(e);
    else groups.push({ items: [e], x, y });
  }

  return (
    <>
      {groups.map(({ items }) => {
        const first = items[0];
        const position: [number, number] = [first.latitude, first.longitude];

        if (items.length === 1) {
          const sourceUrl = safeExternalUrl(first.source_url);
          return (
            <Marker
              key={first.id}
              position={position}
              icon={fireIcon(first.confidence)}
              title="Titik panas satelit"
              alt="Titik panas satelit"
              opacity={1}
            >
              <Tooltip direction="top">
                Titik panas satelit · {formatFireTime(first.observed_at)}
              </Tooltip>
              <Popup minWidth={230} maxWidth={280} className="event-popup">
                <strong>Titik panas satelit (Indonesia)</strong>
                <p>Deteksi anomali termal; belum konfirmasi kebakaran.</p>
                <dl>
                  <dt>Keyakinan</dt>
                  <dd>{CONF_LABEL[first.confidence || ""] || "Tidak tersedia"}</dd>
                  <dt>Waktu deteksi</dt>
                  <dd>{formatFireTime(first.observed_at)}</dd>
                  {first.frp != null && (
                    <>
                      <dt>FRP</dt>
                      <dd>{first.frp} MW</dd>
                    </>
                  )}
                  {first.satellite && (
                    <>
                      <dt>Satelit</dt>
                      <dd>{first.satellite}</dd>
                    </>
                  )}
                  <dt>Koordinat</dt>
                  <dd>
                    {first.latitude.toFixed(4)}, {first.longitude.toFixed(4)}
                  </dd>
                </dl>
                {stale && <p className="event-stale">Pembaruan tertunda; periksa waktu data.</p>}
                {sourceUrl ? (
                  <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
                    {first.source || "NASA FIRMS / VIIRS"} <ArrowUpRight size={12} />
                  </a>
                ) : (
                  <span>{first.source || "NASA FIRMS / VIIRS"}</span>
                )}
              </Popup>
            </Marker>
          );
        }

        const title = `${items.length} titik panas berdekatan`;
        return (
          <Marker
            key={`${first.id}-fire-group-${items.length}`}
            position={position}
            icon={fireGroupIcon(items.length)}
            title={title}
            alt={title}
            opacity={1}
          >
            <Tooltip direction="top">{title}</Tooltip>
            <Popup minWidth={250} maxWidth={310} className="event-popup">
              <strong>{title}</strong>
              <p>Deteksi anomali termal; belum konfirmasi kebakaran.</p>
              <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0", maxHeight: "200px", overflowY: "auto", display: "grid", gap: "8px" }}>
                {items.map((e) => (
                  <li key={e.id} style={{ borderTop: "1px solid rgba(15,23,42,0.1)", paddingTop: "6px", fontSize: "0.85rem" }}>
                    <strong>
                      {e.latitude.toFixed(3)}, {e.longitude.toFixed(3)}
                    </strong>
                    <div>
                      {formatFireTime(e.observed_at)} · {CONF_LABEL[e.confidence || ""] || "Tidak tersedia"}
                      {e.frp != null ? ` · FRP ${e.frp} MW` : ""}
                    </div>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => map.setView(position, Math.min(map.getZoom() + 2, 14), { animate: true })}
                style={{
                  marginTop: "10px",
                  padding: "6px 10px",
                  borderRadius: "8px",
                  border: "1px solid #ea580c",
                  background: "#fff",
                  color: "#ea580c",
                  fontWeight: 600,
                  cursor: "pointer",
                  width: "100%",
                }}
              >
                Perbesar area ini
              </button>
            </Popup>
          </Marker>
        );
      })}
    </>
  );
}
