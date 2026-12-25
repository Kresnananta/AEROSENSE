import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, ChevronDown, Flame } from "@/components/ui/aeroIcons";

type FireEvent = {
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

type FireNationalResponse = {
  scope: string;
  stale: boolean;
  fetched_at: string | null;
  fresh_until: string | null;
  last_error: string | null;
  national_total: number;
  matched_count: number;
  events: FireEvent[];
};

const CONF_LABEL: Record<string, string> = {
  low: "Rendah",
  nominal: "Nominal",
  high: "Tinggi",
};

const INITIAL_VISIBLE = 15;

function formatTime(iso: string | null | undefined) {
  if (!iso) return "Tidak tersedia";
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

export function FireHazardPanel() {
  const [data, setData] = useState<FireNationalResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const apiBase = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "");
    fetch(`${apiBase}/v1/environment/events?category=fire`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as FireNationalResponse;
      })
      .then((json) => {
        setData(json);
        setError(null);
      })
      .catch((err) => {
        if (err.name === "AbortError") return;
        setError("Data titik panas nasional belum tersedia.");
      })
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, []);

  const events = data?.events ?? [];
  const totalCount = data?.national_total ?? events.length;
  const highCount = events.filter((e) => e.confidence === "high").length;
  const nominalCount = events.filter((e) => e.confidence === "nominal").length;
  const lowCount = events.filter((e) => e.confidence === "low").length;
  const otherCount = Math.max(0, totalCount - highCount - nominalCount - lowCount);
  const visibleEvents = showAll ? events : events.slice(0, INITIAL_VISIBLE);

  const summaryText = loading
    ? "Memuat data titik panas nasional…"
    : error || !data
      ? error || "Data titik panas nasional belum tersedia."
      : `${totalCount} deteksi · NOAA-21 VIIRS · 24 jam${data.stale ? " · Data tertunda" : ""}`;

  return (
    <section
      className="wx-panel wx-hazard-panel fire-hazard-panel"
      aria-label="Titik panas nasional Indonesia"
    >
      <button
        type="button"
        className="wx-quake-toggle"
        aria-expanded={open}
        aria-controls="wx-fire-list-drawer"
        onClick={() => setOpen((prev) => !prev)}
      >
        <header className="wx-quake-heading">
          <Flame size={22} className="fire-hazard-icon" aria-hidden="true" />
          <div>
            <h3>Titik panas Indonesia · NASA FIRMS</h3>
            <p>{summaryText}</p>
          </div>
        </header>
        <span className="wx-quake-toggle-action">
          {open ? "Tutup" : "Lihat daftar"}
          <ChevronDown size={16} className="wx-quake-chevron" aria-hidden="true" />
        </span>
      </button>

      <div
        id="wx-fire-list-drawer"
        className={`wx-quake-drawer ${open ? "is-open" : ""}`}
        aria-hidden={!open}
        inert={!open || undefined}
      >
        <div className="wx-quake-drawer-inner">
          {loading && <p className="wx-quake-summary">Memuat data titik panas nasional…</p>}
          {!loading && error && <p className="wx-quake-summary">{error}</p>}

          {!loading && !error && data && (
            <>
              <div className="fire-stat-grid" aria-label="Ringkasan keyakinan deteksi">
                <div className="fire-stat-item">
                  <small>Total deteksi</small>
                  <strong>{totalCount}</strong>
                </div>
                <div className="fire-stat-item">
                  <small>Keyakinan tinggi</small>
                  <strong>{highCount}</strong>
                </div>
                <div className="fire-stat-item">
                  <small>Keyakinan nominal</small>
                  <strong>{nominalCount}</strong>
                </div>
                {lowCount > 0 && (
                  <div className="fire-stat-item">
                    <small>Keyakinan rendah</small>
                    <strong>{lowCount}</strong>
                  </div>
                )}
                {otherCount > 0 && (
                  <div className="fire-stat-item">
                    <small>Lainnya</small>
                    <strong>{otherCount}</strong>
                  </div>
                )}
              </div>

              <p className="wx-quake-summary">
                Deteksi anomali termal satelit belum otomatis berarti kebakaran. Diperbarui{" "}
                {formatTime(data.fetched_at)}
                {data.stale ? " · Data tertunda." : "."}
              </p>

              <ul className="wx-hazards">
                {visibleEvents.length === 0 ? (
                  <li className="is-muted">
                    Tidak ada deteksi titik panas di wilayah Indonesia dalam 24 jam terakhir.
                  </li>
                ) : (
                  visibleEvents.map((e) => (
                    <li key={e.id} className="wx-quake fire-event-row">
                      <div className="wx-quake-content">
                        <strong>
                          {e.latitude.toFixed(3)}, {e.longitude.toFixed(3)}
                        </strong>
                        <div className="wx-quake-meta">
                          <time dateTime={e.observed_at}>{formatTime(e.observed_at)}</time>
                          <span>
                            Keyakinan {CONF_LABEL[e.confidence || ""] || "Tidak tersedia"}
                          </span>
                          {e.satellite && <span>{e.satellite}</span>}
                        </div>
                      </div>
                      <div className="fire-event-actions">
                        {e.frp != null && (
                          <span className="fire-frp-badge">{e.frp} MW</span>
                        )}
                        <Link
                          className="insight-text-link"
                          to={`/sensor-map?layer=events&event_type=fire&lat=${e.latitude}&lng=${e.longitude}`}
                        >
                          Lihat
                          <ArrowUpRight size={14} aria-hidden="true" />
                        </Link>
                      </div>
                    </li>
                  ))
                )}
              </ul>

              {events.length > INITIAL_VISIBLE && (
                <button
                  type="button"
                  className="fire-show-more"
                  onClick={() => setShowAll((prev) => !prev)}
                >
                  {showAll
                    ? "Ringkas daftar"
                    : `Tampilkan semua (${events.length} deteksi)`}
                </button>
              )}
            </>
          )}

          <div className="wx-foot">
            <Link
              className="insight-text-link"
              to="/sensor-map?layer=events&event_type=fire"
            >
              <Flame size={15} aria-hidden="true" />
              Buka di peta
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
