import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, ChevronDown } from "@/components/ui/aeroIcons";
import { useLiveData } from "@/hooks/useLiveData";
import type { Hazards, MarineWaveBundle } from "@/types/weather.types";

const DAY_LABELS = ["Hari ini", "Besok", "Lusa"];

type ExtendedMarineBundle = MarineWaveBundle & {
  is_fallback?: boolean;
  bmkg_status?: string | null;
};

type MarineWavePanelProps = {
  defaultOpen?: boolean;
  variant?: "drawer" | "carousel";
  focusLat?: number | null;
  focusLng?: number | null;
};

function fmtMeters(v: number | null) {
  if (v == null || !Number.isFinite(v)) return "–";
  return v.toFixed(1).replace(".", ",") + " m";
}

function fmtPeriod(v: number | null) {
  if (v == null || !Number.isFinite(v)) return null;
  return v.toFixed(1).replace(".", ",") + " dtk";
}

function distKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function WaveIcon() {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="marine-wave-icon"
      aria-hidden="true"
    >
      <path d="M2 6c.6.5 1.2 1 2.5 1C7 7 7 5 9.5 5c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" />
      <path d="M2 12c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" />
      <path d="M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" />
    </svg>
  );
}

function NavArrow({ dir }: { dir: "left" | "right" }) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {dir === "left" ? <path d="M15 18l-6-6 6-6" /> : <path d="M9 18l6-6-6-6" />}
    </svg>
  );
}

export function MarineWavePanel({
  defaultOpen = false,
  variant = "drawer",
  focusLat = null,
  focusLng = null,
}: MarineWavePanelProps = {}) {
  const hz = useLiveData<Hazards>("/v1/hazards", 600000, false);
  const marine = (hz.data?.marine_waves ?? null) as ExtendedMarineBundle | null;
  const [open, setOpen] = useState(defaultOpen);
  const trackRef = useRef<HTMLDivElement>(null);

  const hasFocus =
    typeof focusLat === "number" &&
    Number.isFinite(focusLat) &&
    typeof focusLng === "number" &&
    Number.isFinite(focusLng);

  const points = useMemo(() => {
    const list = marine?.points ?? [];
    if (!hasFocus || focusLat == null || focusLng == null) return list;
    return [...list].sort(
      (a, b) =>
        distKm(focusLat, focusLng, a.latitude, a.longitude) -
        distKm(focusLat, focusLng, b.latitude, b.longitude),
    );
  }, [marine?.points, hasFocus, focusLat, focusLng]);

  const nearest = points[0] ?? null;
  const highest = points.reduce<{ name: string; height: number; category: string } | null>(
    (acc, p) => {
      if (p.wave_height == null) return acc;
      if (!acc || p.wave_height > acc.height) {
        return { name: p.name, height: p.wave_height, category: p.category };
      }
      return acc;
    },
    null,
  );

  const sourceLabel = marine?.is_fallback
    ? "Cadangan · Open-Meteo"
    : marine?.source?.includes("BMKG")
      ? "BMKG Maritim"
      : "Open-Meteo Marine";

  const officialUrl =
    marine?.official_warning_url || "https://maritim.bmkg.go.id/cuaca/peringatan/gelombang";

  const scrollTrack = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(260, el.clientWidth * 0.72), behavior: "smooth" });
  };

  const renderCard = (pt: (typeof points)[number], isCarousel: boolean) => {
    const period = fmtPeriod(pt.wave_period);
    const metaParts = [
      pt.wave_direction_label ? `Dari ${pt.wave_direction_label}` : null,
      period ?? null,
    ].filter(Boolean);
    const km =
      hasFocus && focusLat != null && focusLng != null
        ? Math.round(distKm(focusLat, focusLng, pt.latitude, pt.longitude))
        : null;

    return (
      <article
        key={pt.id}
        className={isCarousel ? "marine-card marine-carousel-card" : "marine-card"}
      >
        <div className="marine-card-top">
          <div>
            <h4>{pt.name}</h4>
            <small>
              {metaParts.length ? metaParts.join(" · ") : "Arah tidak tersedia"}
              {km != null ? ` · ~${km} km` : ""}
            </small>
          </div>
          <span className={`marine-badge marine-tone-${pt.tone}`}>{pt.category}</span>
        </div>
        <div className="marine-height tabular-nums">
          <strong>{fmtMeters(pt.wave_height)}</strong>
          <span>tinggi saat ini</span>
        </div>
        {pt.daily.length > 0 && (
          <div className="marine-days" aria-label="Prakiraan tinggi maksimum 3 hari">
            {pt.daily.map((d, idx) => (
              <div key={d.date} className="marine-day-pill">
                <small>{DAY_LABELS[idx] || d.date}</small>
                <strong>{fmtMeters(d.max_height)}</strong>
                <span className={`marine-dot marine-dot-${d.tone}`} aria-hidden="true" />
              </div>
            ))}
          </div>
        )}
      </article>
    );
  };

  if (variant === "carousel") {
    return (
      <section className="marine-carousel-section" aria-label="Ringkasan gelombang perairan Indonesia">
        <div className="marine-carousel-head">
          <div className="marine-carousel-title">
            <WaveIcon />
            <div>
              <h3>Gelombang perairan</h3>
              <p>
                {nearest && nearest.wave_height != null
                  ? `Terdekat ${fmtMeters(nearest.wave_height)} (${nearest.category}) · ${sourceLabel}`
                  : hz.loading
                    ? "Memuat data…"
                    : "Belum tersedia"}
              </p>
            </div>
          </div>
          <div className="marine-carousel-actions">
            {points.length > 1 && (
              <div className="marine-nav-group">
                <button
                  type="button"
                  className="marine-nav-btn"
                  onClick={() => scrollTrack(-1)}
                  aria-label="Geser gelombang ke kiri"
                >
                  <NavArrow dir="left" />
                </button>
                <button
                  type="button"
                  className="marine-nav-btn"
                  onClick={() => scrollTrack(1)}
                  aria-label="Geser gelombang ke kanan"
                >
                  <NavArrow dir="right" />
                </button>
              </div>
            )}
            <Link className="insight-text-link" to="/environment?topic=marine">
              Detail <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>

        {points.length === 0 ? (
          <p className="marine-empty">
            Belum ada data numerik.{" "}
            <a href={officialUrl} target="_blank" rel="noopener noreferrer">
              Cek peringatan BMKG
            </a>
            .
          </p>
        ) : (
          <div ref={trackRef} className="marine-carousel-track" role="region" aria-label="Daftar perairan">
            {points.map((pt) => renderCard(pt, true))}
          </div>
        )}
      </section>
    );
  }

  const summary = highest
    ? `Tertinggi ${fmtMeters(highest.height)} (${highest.category}) · ${sourceLabel}`
    : hz.loading
      ? "Memuat data…"
      : "Belum tersedia";

  return (
    <section
      className="wx-panel wx-hazard-panel marine-wave-panel"
      aria-label="Peringatan gelombang tinggi maritim"
    >
      <button
        type="button"
        className="wx-quake-toggle"
        aria-expanded={open}
        aria-controls="wx-marine-wave-drawer"
        onClick={() => setOpen((prev) => !prev)}
      >
        <header className="wx-quake-heading">
          <WaveIcon />
          <div>
            <h3>Gelombang Perairan Indonesia</h3>
            <p>{summary}</p>
          </div>
        </header>
        <span className="wx-quake-toggle-action">
          {open ? "Tutup" : "Lihat rincian"}
          <ChevronDown size={16} className="wx-quake-chevron" aria-hidden="true" />
        </span>
      </button>

      <div
        id="wx-marine-wave-drawer"
        className={`wx-quake-drawer ${open ? "is-open" : ""}`}
        aria-hidden={!open}
        inert={!open || undefined}
      >
        <div className="wx-quake-drawer-inner">
          {points.length === 0 ? (
            <p className="wx-quake-summary">
              Belum ada data numerik. Buka peringatan resmi BMKG di bawah.
            </p>
          ) : (
            <div className="marine-grid">{points.map((pt) => renderCard(pt, false))}</div>
          )}

          <p className="wx-quake-summary">
            Sedang 1,25–2,5 m · Tinggi 2,5–4 m · Ekstrem &gt; 6 m
            {marine?.is_fallback ? " · Cadangan aktif karena BMKG Maritim membatasi akses server" : ""}
          </p>

          <div className="wx-foot marine-foot">
            <a
              className="insight-text-link"
              href={officialUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Peringatan BMKG <ArrowUpRight size={15} aria-hidden="true" />
            </a>
            <a
              className="insight-text-link"
              href={marine?.source_url || "https://open-meteo.com/en/docs/marine-weather-api"}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open-Meteo Marine <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
