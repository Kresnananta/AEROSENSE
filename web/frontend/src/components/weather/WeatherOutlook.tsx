import { useRef, useState, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowUpRight,
  CloudLightning,
  CloudRainWind,
  CloudOff,
  Clock3,
  ChevronDown,
  Map as MapIcon,
  Sun,
  Thermometer,
  Tornado,
  Wind,
  X,
  type AeroIcon,
} from "@/components/ui/aeroIcons";
import { useLiveData } from "@/hooks/useLiveData";
import { useDayPeriod } from "@/hooks/useDayPeriod";
import { normalizeWeatherLabel } from "@/lib/timeOfDay";
import { BMKG_EARTHQUAKES_URL } from "@/lib/constants";
import { savedForecast } from "@/lib/savedForecast";
import type { EnvironmentFact } from "@/types/live.types";
import { formatQuakeMagnitude, formatQuakeRegion, formatQuakeTime } from "@/lib/environmentPresentation";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { WeatherOutlook as Outlook, Hazards, Quake, WeatherHour } from "@/types/weather.types";
import "@/styles/weather.css";

import { WeatherArt, WeatherWidget } from "@/components/weather/WeatherWidget";
const ALERT_ICON: Record<string, AeroIcon> = {
  thunder: CloudLightning,
  heavy_rain: CloudRainWind,
  wind: Wind,
  heat: Thermometer,
  uv: Sun,
};
const num = (v: number | null | undefined) =>
  v == null ? "–" : String(Math.round(v * 10) / 10).replace(".", ",");
const unit = (value: number | null, suffix: string) => value == null ? "–" : num(value) + suffix;
const clock = (time: string) => {
  if (/Z$|[+-]\d{2}:\d{2}$/.test(time)) {
    const parsed = new Date(time);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed
        .toLocaleTimeString("id-ID", {
          timeZone: "Asia/Jakarta",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })
        .replace(":", ".");
    }
  }
  return time.slice(11, 16).replace(":", ".");
};
const dateLabel = (date: string) =>
  new Date(date.slice(0, 10) + "T12:00:00+07:00").toLocaleDateString("id-ID", {
    weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Jakarta",
  });
const isWet = (h: WeatherHour) => ["drizzle", "rain", "heavy-rain", "thunder"].includes(h.icon);

export function WeatherOutlook({
  point,
  place,
  fallbackFacts,
  compact = false,
}: {
  point?: { latitude: number; longitude: number };
  place?: string;
  fallbackFacts?: EnvironmentFact[];
  compact?: boolean;
}) {
  const path = point
    ? `/v1/weather?lat=${point.latitude.toFixed(4)}&lng=${point.longitude.toFixed(4)}`
    : null;
  const wx = useLiveData<Outlook>(path, 900000, false);
  const hz = useLiveData<Hazards>(compact ? null : "/v1/hazards", 600000, false);
  const dayPeriod = useDayPeriod();
  const [selection, setSelection] = useState<{ path: string | null; time: string } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const o = wx.data;
  const savedDays = wx.error && !o ? savedForecast(fallbackFacts ?? []) : [];
  if (!point) return null;
  const today = o?.daily[0];
  const current = o?.stale ? undefined : o?.current;
  const displayWeather = current ?? today;

  const allHours = (o?.day_hours ?? o?.hourly ?? []).slice(1);
  const isBmkg3h = o?.hourly_step === "3h" || o?.field_sources?.hourly === "BMKG";
  const hours = allHours.slice(0, compact ? (isBmkg3h ? 8 : 12) : 24);
  const selectedTime = selection?.path === path ? selection.time : null;
  const detailHour = allHours.find((h) => h.time === selectedTime);
  const detailDay = o?.daily.find((d) => d.date === selectedTime);
  const detail = detailHour || detailDay;
  const openDetail = (time: string, button: HTMLButtonElement) => {
    trigger.current = button;
    setSelection({ path, time });
  };
  return (
    <section
      id="cuaca"
      className={`disaster-section weather-outlook ${compact ? "is-compact" : ""}`}
      aria-labelledby="wx-title"
    >
      <header className="disaster-heading">
        <div>
          <h2 id="wx-title">Prakiraan cuaca</h2>
          <p>
            {place ? `Sekitar ${place}` : "Sekitar lokasi acuan"} ·{" "}
            {o?.field_sources?.current === "BMKG"
              ? `Sumber utama: BMKG${o.bmkg_location?.name ? ` (${o.bmkg_location.name})` : ""}`
              : o?.field_sources?.current === "Open-Meteo"
                ? "Sumber: Open-Meteo"
                : o?.source || "BMKG"}
            {o?.valid_at && !o.stale ? ` · ${clock(o.valid_at)} WIB` : ""}
          </p>
        </div>
        {compact && (
          <Link className="insight-text-link" to="/environment#cuaca">
            Prakiraan lengkap <ArrowUpRight size={15} />
          </Link>
        )}
      </header>
      {wx.error && !o && (
        <div className="wx-forecast-notice" role="status">
          <CloudOff size={18} aria-hidden="true" />
          <p>{savedDays.length
            ? "Prakiraan per jam belum bisa diperbarui. Prakiraan harian yang tersimpan ada di bawah."
            : "Prakiraan cuaca belum tersedia untuk lokasi ini."}</p>
          <button type="button" onClick={wx.refresh}>Coba lagi</button>
        </div>
      )}
      {o?.stale && (
        <div className="wx-forecast-notice" role="status">
          <Clock3 size={18} aria-hidden="true" />
          <p>Menampilkan prakiraan tersimpan{o.valid_at ? ` dari ${dateLabel(o.valid_at)}, ${clock(o.valid_at)} WIB` : ""}. Pembaruan belum tersedia.</p>
        </div>
      )}
      {savedDays.length > 0 && (
        <section className="wx-panel wx-saved" aria-labelledby="wx-saved-title">
          <h3 id="wx-saved-title">Prakiraan harian tersimpan</h3>
          <div>
            {savedDays.map(({ date, metrics }) => (
              <article key={date}>
                <h4>{dateLabel(date)}</h4>
                <dl>
                  {metrics.map(({ label, value, unit }) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{num(value)}{unit ? ` ${unit}` : ""}</dd>
                    </div>
                  ))}
                </dl>
              </article>
            ))}
          </div>
        </section>
      )}
      {!o && !wx.error && (
        <div className="aero-skeleton-panel" role="status" aria-label="Memuat prakiraan cuaca">
          <div className="aero-skeleton aero-skeleton-title" />
          <div className="aero-skeleton aero-skeleton-sub" />
          <div className="aero-skeleton-grid">
            <div className="aero-skeleton aero-skeleton-card" />
            <div className="aero-skeleton aero-skeleton-card" />
            <div className="aero-skeleton aero-skeleton-card" />
            <div className="aero-skeleton aero-skeleton-card" />
          </div>
        </div>
      )}
      {o && !today && <p className="live-notice">Prakiraan harian belum tersedia.</p>}
      {o && today && displayWeather && (
        <div className="wx-body">
          <WeatherWidget
            outlook={o}
            place={place}
            dayPeriod={dayPeriod}
            hours={hours}
            compact={compact}
            onOpenDetail={openDetail}
          />
          {o.alerts.length > 0 && (
            <ul className="wx-alerts" aria-label="Peringatan cuaca 24 jam">
              {o.alerts.slice(0, compact ? 2 : 5).map((a) => {
                const Icon = ALERT_ICON[a.type] || CloudLightning;
                return (
                  <li key={a.type} className={`is-${a.level}`}>
                    <Icon className="wx-alert-icon" size={18} aria-hidden="true" />
                    <div>
                      <strong>{a.title}</strong>
                      <p>{a.text}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {!compact && <CyclonePanel hazards={hz.data} />}
      <Dialog open={Boolean(detail)} onOpenChange={(open) => { if (!open) setSelection(null); }}>
        {detail && (
          <DialogContent className="wx-detail" showCloseButton={false} onCloseAutoFocus={(event) => {
            event.preventDefault();
            trigger.current?.focus();
          }}>
            <DialogClose className="wx-close" aria-label="Tutup rincian"><X size={20} /></DialogClose>
            <div className={`wx-detail-head tone-${detail.icon}`}>
              <WeatherArt weather={detail} size={96} />
              <div>
                <DialogDescription>
                  {dateLabel(selectedTime!)}
                  {detailHour && ` · ${clock(detailHour.time)} WIB`}
                </DialogDescription>
                <DialogTitle>{normalizeWeatherLabel(detail.label)}</DialogTitle>
              </div>
            </div>
            <dl className="wx-detail-stats">
              <div><dt>Suhu</dt><dd>{detailHour ? unit(detailHour.temperature, " °C") : `${unit(detailDay!.min, "°")} – ${unit(detailDay!.max, "°")}`}</dd></div>
              <div><dt>{detailDay ? "Peluang hujan tertinggi" : "Peluang hujan"}</dt><dd>{unit(detail.rain_chance, "%")}</dd></div>
              <div>
                <dt>{detailDay ? "Total curah hujan" : isBmkg3h ? "Curah hujan (per 3 jam)" : "Curah hujan satu jam terakhir"}</dt>
                <dd>{unit(detail.rain, " mm")}</dd>
              </div>
              <div>
                <dt>{detailHour?.wind != null ? "Kecepatan angin" : "Hembusan angin"}</dt>
                <dd>{unit(detailHour?.wind ?? detail.gust, " km/jam")}</dd>
              </div>
            </dl>
            {detailDay && <RainTimes hours={allHours.filter((h) => h.time.startsWith(detailDay.date))} />}
            <small className="wx-detail-source">
              {detailHour
                ? `Sumber prakiraan ${isBmkg3h ? "3 jam" : "jam"} ini: ${detailHour.source || o?.field_sources?.hourly || "BMKG"} · waktu WIB`
                : detailDay?.source === "Open-Meteo"
                  ? "Sumber prakiraan hari ini: Open-Meteo (di luar rentang 3 hari resmi BMKG) · waktu WIB"
                  : `Sumber prakiraan hari ini: ${detailDay?.source || o?.field_sources?.daily || "BMKG"} · peluang & UV: Open-Meteo · waktu WIB`}
            </small>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}

function RainTimes({ hours }: { hours: WeatherHour[] }) {
  const periods: { first: WeatherHour; last: WeatherHour }[] = [];
  const toMs = (t: string) => Date.parse(t.length <= 16 ? t + ":00+07:00" : t);
  for (const h of hours.filter(isWet)) {
    const last = periods.at(-1);
    const gapHours = last ? (toMs(h.time) - toMs(last.last.time)) / 3600000 : Infinity;
    if (last?.last.label === h.label && gapHours > 0 && gapHours <= 3.1) {
      last.last = h;
    } else {
      periods.push({ first: h, last: h });
    }
  }
  const peak = hours.reduce<WeatherHour | undefined>(
    (best, h) => h.rain_chance != null && h.rain_chance > (best?.rain_chance ?? 0) ? h : best,
    undefined,
  );
  return (
    <section className="wx-rain-times">
      <h3>Perkiraan waktu hujan</h3>
      {periods.length ? (
        <ul>
          {periods.map(({ first, last }) => (
            <li key={first.time}>
              <span>{normalizeWeatherLabel(first.label)}</span>
              <strong>{clock(first.time)}{last !== first && `–${clock(last.time)}`} WIB</strong>
            </li>
          ))}
        </ul>
      ) : (
        <p className="wx-muted">{hours.some((h) => h.code != null)
          ? "Model belum menunjukkan gerimis atau hujan pada jam yang tersedia."
          : "Rincian waktu hujan belum tersedia."}</p>
      )}
      {peak && <p className="wx-muted">Peluang tertinggi pada jam yang tersedia {unit(peak.rain_chance, "%")} sekitar pukul {clock(peak.time)} WIB.</p>}
    </section>
  );
}

function CyclonePanel({ hazards }: { hazards: Hazards | null }) {
  const cyclones = hazards?.cyclones ?? null;
  return (
    <div className="wx-panel wx-hazard-panel">
      <div className="wx-cyclone-section">
        <h4>Siklon tropis dari GDACS</h4>
        <ul className="wx-hazards">
          {cyclones === null ? (
            <li className="is-muted">
              <Tornado size={18} aria-hidden="true" /> <span>Data siklon belum tersedia.</span>
            </li>
          ) : cyclones.length === 0 ? (
            <li className="is-muted">
              <Tornado size={18} aria-hidden="true" /> <span>Tidak ada siklon aktif.</span>
            </li>
          ) : (
            cyclones.map((c) => (
              <li key={c.id} className={`wx-cyclone is-${c.level}`}>
                <Tornado size={18} aria-hidden="true" />
                <div>
                  <strong>Siklon tropis {c.name}</strong>
                  <p>
                    Status {c.level} · {Math.abs(c.latitude).toFixed(1)}°
                    {c.latitude < 0 ? "LS" : "LU"} {c.longitude.toFixed(1)}°BT
                    {c.severity ? ` · ${c.severity}` : ""}
                  </p>
                </div>
              </li>
            ))
          )}
        </ul>
        <Link className="insight-text-link" to="/sensor-map?overlay=rain&event_type=all">
          <MapIcon size={15} aria-hidden="true" /> Peta cuaca <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

export function QuakeHazardPanel() {
  const hz = useLiveData<Hazards>("/v1/hazards", 600000, false);
  const hazards = hz.data;
  const [quakesOpen, setQuakesOpen] = useState(false);
  const [feltOpen, setFeltOpen] = useState(false);
  const [shakemapFailed, setShakemapFailed] = useState(false);
  const latestQuake = hazards?.latest_quake ?? null;
  const feltQuakes = hazards?.felt_quakes ?? [];
  useEffect(() => {
    setShakemapFailed(false);
  }, [latestQuake?.shakemap_url]);
  const quakes = hazards?.national_quakes ?? hazards?.quakes ?? [];
  const hasQuakeData = Array.isArray(hazards?.national_quakes ?? hazards?.quakes);
  const scope = hazards?.quake_feed === "bmkg_web"
    ? "Daftar nasional"
    : hazards?.quake_feed === "bmkg_json"
      ? "Umpan cadangan BMKG"
      : "7 hari terakhir";
  const allQuakesWithoutTsunami = quakes.length > 0 && quakes.every(
    (q) => /^tidak berpotensi tsunami[.!]?$/i.test(q.potential?.trim() ?? ""),
  );
  const renderQuake = (quake: Quake) => {
    const location = formatQuakeRegion(quake.region || "");
    const when = formatQuakeTime(quake.time);
    const magnitude = formatQuakeMagnitude(quake.magnitude);
    return (
      <li key={quake.id} className="wx-quake">
        <div className="wx-quake-content">
          <strong>{location || "Lokasi belum tersedia"}</strong>
          <div className="wx-quake-meta">
            {when && <time dateTime={quake.time}>{when}</time>}
            {quake.depth && <span>Kedalaman {quake.depth}</span>}
          </div>
          {!allQuakesWithoutTsunami && quake.potential && <p>{quake.potential}</p>}
        </div>
        {magnitude && <span className="wx-magnitude">M {magnitude}</span>}
      </li>
    );
  };
  return (
    <div className="quake-panels-stack">
    <div className="wx-panel wx-hazard-panel">
      <button
        type="button"
        className="wx-quake-toggle"
        aria-expanded={quakesOpen}
        aria-controls="wx-quake-list-drawer"
        onClick={() => setQuakesOpen((open) => !open)}
      >
        <header className="wx-quake-heading">
          <Activity size={22} />
          <div>
            <h3>Gempa M5,0+ · BMKG</h3>
            {hasQuakeData ? (
              <p>{quakes.length} kejadian · {scope}</p>
            ) : (
              <p>Data gempa belum tersedia</p>
            )}
          </div>
        </header>
        <span className="wx-quake-toggle-action">
          {quakesOpen ? "Tutup" : "Lihat daftar"}
          <ChevronDown size={16} className="wx-quake-chevron" aria-hidden="true" />
        </span>
      </button>
      <div
        id="wx-quake-list-drawer"
        className={`wx-quake-drawer ${quakesOpen ? "is-open" : ""}`}
        aria-hidden={!quakesOpen}
        inert={!quakesOpen || undefined}
      >
        <div className="wx-quake-drawer-inner">
          <ul className="wx-hazards">
            {!hasQuakeData && <li className="is-muted">Data gempa belum tersedia.</li>}
            {hasQuakeData && quakes.length === 0 && <li className="is-muted">Belum ada gempa M5,0+ dalam daftar ini.</li>}
            {quakes.map(renderQuake)}
          </ul>
          {allQuakesWithoutTsunami && (
            <p className="wx-quake-summary">
              Menurut BMKG, seluruh kejadian dalam daftar ini tidak berpotensi tsunami.
            </p>
          )}
          <div className="wx-foot">
            <a className="insight-text-link" href={BMKG_EARTHQUAKES_URL} target="_blank" rel="noopener noreferrer">
              Data BMKG <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </div>
    <div className="wx-panel wx-hazard-panel quake-felt-panel">
      <button
        type="button"
        className="wx-quake-toggle"
        aria-expanded={feltOpen}
        aria-controls="wx-felt-quake-drawer"
        onClick={() => setFeltOpen((open) => !open)}
      >
        <header className="wx-quake-heading">
          <Activity size={22} />
          <div>
            <h3>Gempa Dirasakan &amp; ShakeMap · BMKG</h3>
            <p>
              {latestQuake
                ? `Terbaru M ${formatQuakeMagnitude(latestQuake.magnitude)}${latestQuake.felt ? ` · ${latestQuake.felt}` : ""}`
                : feltQuakes.length > 0
                  ? `${feltQuakes.length} kejadian dirasakan`
                  : "Data gempa dirasakan belum tersedia"}
            </p>
          </div>
        </header>
        <span className="wx-quake-toggle-action">
          {feltOpen ? "Tutup" : "Lihat daftar"}
          <ChevronDown size={16} className="wx-quake-chevron" aria-hidden="true" />
        </span>
      </button>
      <div
        id="wx-felt-quake-drawer"
        className={`wx-quake-drawer ${feltOpen ? "is-open" : ""}`}
        aria-hidden={!feltOpen}
        inert={!feltOpen || undefined}
      >
        <div className="wx-quake-drawer-inner">
          {latestQuake && (
            <div className="quake-latest-card">
              <div className="quake-latest-info">
                <div className="quake-latest-top">
                  <span className="wx-magnitude">M {formatQuakeMagnitude(latestQuake.magnitude)}</span>
                  <small>Gempa terbaru BMKG</small>
                </div>
                <strong>{latestQuake.region || "Lokasi belum tersedia"}</strong>
                <div className="wx-quake-meta">
                  {(latestQuake.date_label || latestQuake.time_label) ? (
                    <span>{[latestQuake.date_label, latestQuake.time_label].filter(Boolean).join(" · ")}</span>
                  ) : latestQuake.time ? (
                    <time dateTime={latestQuake.time}>{formatQuakeTime(latestQuake.time)}</time>
                  ) : null}
                  {latestQuake.depth && <span>Kedalaman {latestQuake.depth}</span>}
                </div>
                {latestQuake.felt && <p className="quake-felt-badge">Dirasakan: {latestQuake.felt}</p>}
                {latestQuake.potential && <p className="quake-latest-note">{latestQuake.potential}</p>}
              </div>
              {latestQuake.shakemap_url && !shakemapFailed ? (
                <a
                  href={latestQuake.shakemap_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="quake-shakemap-wrap"
                  title="Buka gambar ShakeMap BMKG ukuran penuh"
                >
                  <img
                    src={latestQuake.shakemap_url}
                    alt={`Peta guncangan ShakeMap BMKG ${latestQuake.region || ""}`}
                    className="quake-shakemap-img"
                    loading="lazy"
                    onError={() => setShakemapFailed(true)}
                  />
                  <span className="quake-shakemap-caption">
                    Buka ShakeMap <ArrowUpRight size={13} aria-hidden="true" />
                  </span>
                </a>
              ) : latestQuake.shakemap_url ? (
                <a
                  className="insight-text-link quake-shakemap-fallback"
                  href={latestQuake.shakemap_url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Buka ShakeMap resmi BMKG <ArrowUpRight size={15} aria-hidden="true" />
                </a>
              ) : null}
            </div>
          )}
          <ul className="wx-hazards">
            {feltQuakes.length === 0 ? (
              <li className="is-muted">Data gempa dirasakan belum tersedia.</li>
            ) : (
              feltQuakes.map((q) => (
                <li key={q.id} className="wx-quake">
                  <div className="wx-quake-content">
                    <strong>{q.region || "Lokasi belum tersedia"}</strong>
                    <div className="wx-quake-meta">
                      {(q.date_label || q.time_label) ? (
                        <span>{[q.date_label, q.time_label].filter(Boolean).join(" · ")}</span>
                      ) : q.time ? (
                        <time dateTime={q.time}>{formatQuakeTime(q.time)}</time>
                      ) : null}
                      {q.depth && <span>Kedalaman {q.depth}</span>}
                    </div>
                    {q.felt && <p className="quake-felt-badge">Dirasakan: {q.felt}</p>}
                  </div>
                  <span className="wx-magnitude">M {formatQuakeMagnitude(q.magnitude)}</span>
                </li>
              ))
            )}
          </ul>
          <div className="wx-foot">
            <a className="insight-text-link" href="https://www.bmkg.go.id/data/gempabumi" target="_blank" rel="noopener noreferrer">
              Data Gempa BMKG <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </div>
    </div>
  );
}
