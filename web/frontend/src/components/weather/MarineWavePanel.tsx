import { useState } from "react";
import { ArrowUpRight, ChevronDown } from "@/components/ui/aeroIcons";
import { useLiveData } from "@/hooks/useLiveData";
import type { Hazards } from "@/types/weather.types";

const DAY_LABELS = ["Hari ini", "Besok", "Lusa"];

function fmtMeters(v: number | null) {
  if (v == null || !Number.isFinite(v)) return "–";
  return v.toFixed(1).replace(".", ",") + " m";
}

function fmtPeriod(v: number | null) {
  if (v == null || !Number.isFinite(v)) return null;
  return v.toFixed(1).replace(".", ",") + " dtk";
}

function WaveIcon() {
  return (
    <svg
      width={22}
      height={22}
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

export function MarineWavePanel({ defaultOpen = false }: { defaultOpen?: boolean } = {}) {
  const hz = useLiveData<Hazards>("/v1/hazards", 600000, false);
  const marine = hz.data?.marine_waves ?? null;
  const [open, setOpen] = useState(defaultOpen);

  const points = marine?.points ?? [];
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

  const summary = highest
    ? `Tertinggi ${fmtMeters(highest.height)} (${highest.category})`
    : hz.loading
      ? "Memuat data gelombang…"
      : "Data belum tersedia";

  const officialUrl =
    marine?.official_warning_url || "https://maritim.bmkg.go.id/cuaca/peringatan/gelombang";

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
            <h3>Gelombang Laut Jawa Timur</h3>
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
              Data gelombang numerik sementara belum tersedia. Buka peringatan resmi BMKG di bawah untuk peta terbaru.
            </p>
          ) : (
            <div className="marine-grid">
              {points.map((pt) => {
                const period = fmtPeriod(pt.wave_period);
                return (
                  <article key={pt.id} className="marine-card">
                    <div className="marine-card-top">
                      <div>
                        <h4>{pt.name}</h4>
                        <small>
                          {pt.wave_direction_label ? `Dari ${pt.wave_direction_label}` : "Arah gelombang belum tersedia"}
                          {period ? ` · Periode ${period}` : ""}
                        </small>
                      </div>
                      <span className={`marine-badge marine-tone-${pt.tone}`}>
                        {pt.category}
                      </span>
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
              })}
            </div>
          )}

          <p className="wx-quake-summary">
            BMKG: Sedang 1,25–2,5 m · Tinggi 2,5–4 m · Ekstrem &gt; 6 m.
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
