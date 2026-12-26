import { useEffect, useMemo, useState } from "react";
import {
  ChevronRight,
  CloudSnow,
  Droplets,
  MapPin,
  Sun,
  Umbrella,
  Wind,
} from "@/components/ui/aeroIcons";
import { AnimatedNumber } from "@/components/shared/AnimatedNumber";
import { conditionArtUrl } from "@/lib/conditionArt";
import {
  dayPeriodFromHour,
  normalizeWeatherLabel,
  weatherSceneForPeriod,
  wibHour,
  type DayPeriod,
} from "@/lib/timeOfDay";
import type {
  WeatherDay,
  WeatherHour,
  WeatherOutlook as Outlook,
} from "@/types/weather.types";

const cardArtScale: Record<string, number> = {
  sunny: 1.21,
  "sunny-night": 0.81,
  "warm-night": 0.88,
  cloudy: 0.91,
  "cloudy-night": 0.87,
  "drizzle-night": 0.83,
  "light-rain": 1.04,
  "light-rain-night": 0.83,
  "steady-rain": 0.93,
  "rain-night": 0.83,
  storm: 0.84,
  "storm-night": 0.83,
  fog: 0.8,
  "fog-night": 0.83,
};

function weatherPeriod(
  weather: WeatherDay | WeatherHour | Outlook["current"],
  fallback: DayPeriod,
): DayPeriod {
  const period = "time" in weather ? dayPeriodFromHour(wibHour(weather.time)) : fallback;
  const isDay = "is_day" in weather ? weather.is_day : null;
  if (isDay === false) return "night";
  return isDay === true && period === "night" ? "day" : period;
}

export function WeatherArt({
  weather,
  size,
  period = "day",
  card = false,
}: {
  weather: WeatherDay | WeatherHour | Outlook["current"];
  size: number;
  period?: DayPeriod;
  card?: boolean;
}) {
  const { icon, code } = weather;
  if (code != null && [71, 73, 75, 77, 85, 86].includes(code)) {
    return <CloudSnow className="wx-art wx-snow" width={size} height={size} aria-hidden="true" />;
  }
  const resolvedPeriod = weatherPeriod(weather, period);
  const isDay = "is_day" in weather ? weather.is_day : null;
  const label = "label" in weather ? weather.label : null;
  const scene = weatherSceneForPeriod({ icon, code, label, period: resolvedPeriod, isDay });
  return (
    <img
      className="wx-art"
      style={card ? { scale: cardArtScale[scene] ?? 1 } : undefined}
      src={conditionArtUrl(scene)}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
    />
  );
}

const toUnit = (c: number, unitMode: "C" | "F") => (unitMode === "C" ? c : c * 1.8 + 32);
const fmtTemp = (c: number | null | undefined, unitMode: "C" | "F") => {
  if (c == null || !Number.isFinite(c)) return "–";
  return `${Math.round(toUnit(c, unitMode))}°`;
};
const clock = (time: string) => time.slice(11, 16).replace(":", ".");
const dateLabel = (date: string) =>
  new Date(date.slice(0, 10) + "T12:00:00+07:00").toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Asia/Jakarta",
  });
const dayName = (date: string, i: number) =>
  i === 0
    ? "Hari ini"
    : i === 1
      ? "Besok"
      : new Date(date + "T12:00:00+07:00").toLocaleDateString("id-ID", {
          weekday: "short",
          timeZone: "Asia/Jakarta",
        });
const uvLabel = (uv: number | null) =>
  uv == null
    ? "–"
    : uv >= 11
      ? `${Math.round(uv)} ekstrem`
      : uv >= 8
        ? `${Math.round(uv)} sangat tinggi`
        : uv >= 6
          ? `${Math.round(uv)} tinggi`
          : uv >= 3
            ? `${Math.round(uv)} sedang`
            : `${Math.round(uv)} rendah`;

export function WeatherWidget({
  outlook,
  place,
  dayPeriod,
  hours,
  compact = false,
  onOpenDetail,
}: {
  outlook: Outlook;
  place?: string;
  dayPeriod: DayPeriod;
  hours: WeatherHour[];
  compact?: boolean;
  onOpenDetail: (time: string, button: HTMLButtonElement) => void;
}) {
  const [unitMode, setUnitMode] = useState<"C" | "F">("C");
  const [hourIndex, setHourIndex] = useState(-1);
  useEffect(() => {
    setHourIndex(-1);
  }, [place, outlook.valid_at]);

  const today = outlook.daily[0];
  const current = outlook.stale ? undefined : outlook.current;
  const selectedHour = hourIndex >= 0 ? hours[hourIndex] : undefined;
  const activeWeather = selectedHour ?? current ?? today;
  const activePeriod = activeWeather ? weatherPeriod(activeWeather, dayPeriod) : dayPeriod;
  const activeTempC =
    selectedHour?.temperature ??
    current?.temperature ??
    today?.max ??
    null;

  const isWet = (h: WeatherHour) => ["drizzle", "rain", "heavy-rain", "thunder"].includes(h.icon);
  const firstWet = hours.slice(0, 24).find(isWet);
  const firstWetDay = firstWet?.time.slice(0, 10);

  const weekRange = useMemo(() => {
    const mins = outlook.daily.map((d) => d.min).filter((v): v is number => v != null && Number.isFinite(v));
    const maxs = outlook.daily.map((d) => d.max).filter((v): v is number => v != null && Number.isFinite(v));
    if (!mins.length || !maxs.length) return { min: 20, max: 35, span: 15 };
    const min = Math.min(...mins);
    const max = Math.max(...maxs);
    return { min, max, span: Math.max(max - min, 1) };
  }, [outlook.daily]);

  if (!today || !activeWeather) return null;

  const windKmh = selectedHour?.wind ?? current?.wind ?? today.gust;
  const windLabel =
    windKmh == null
      ? "–"
      : unitMode === "C"
        ? `${Math.round(windKmh)} km/jam`
        : `${Math.round(windKmh * 0.621)} mph`;

  const activeHumidity = selectedHour?.humidity ?? (!selectedHour ? current?.humidity : null);
  const rainChance = selectedHour?.rain_chance ?? today.rain_chance;
  const rainMm = selectedHour?.rain ?? current?.rain ?? today.rain;
  const activeIsWet = ["drizzle", "rain", "heavy-rain", "thunder"].includes(activeWeather.icon);
  const rainDisplay =
    rainMm == null
      ? activeIsWet
        ? "Gerimis / ringan"
        : "–"
      : rainMm <= 0 && activeIsWet
        ? "< 0,5 mm"
        : `${String(Math.round(rainMm * 10) / 10).replace(".", ",")} mm`;

  const activeSource = selectedHour
    ? selectedHour.source || outlook.field_sources?.hourly || "BMKG"
    : outlook.field_sources?.current ||
      (/bmkg/i.test(outlook.source || "") ? "BMKG" : "Open-Meteo");
  const isBmkg3h = outlook.hourly_step === "3h" || outlook.field_sources?.hourly === "BMKG";
  const bmkgDailyCount = outlook.daily.filter((d) => d.source === "BMKG").length;
  const hasMixedDaily = bmkgDailyCount > 0 && bmkgDailyCount < outlook.daily.length;

  return (
    <div className="wx-widget">
      <div className="wx-widget-bar">
        <div className="wx-widget-place">
          <MapPin size={14} aria-hidden="true" />
          <span>{place || "Lokasi Anda"}</span>
          <span className="wx-widget-time">
            · {selectedHour ? `${clock(selectedHour.time)} WIB` : "Sekarang"} · Sumber: {activeSource}
          </span>
        </div>
        <div className="wx-unit-toggle" role="group" aria-label="Satuan suhu">
          {(["C", "F"] as const).map((u) => (
            <button
              key={u}
              type="button"
              aria-pressed={unitMode === u}
              className={unitMode === u ? "is-active" : undefined}
              onClick={() => setUnitMode(u)}
            >
              °{u}
            </button>
          ))}
        </div>
      </div>

      <article
        className={`wx-sky tone-${activeWeather.icon}`}
        data-day-period={activePeriod}
      >
        <div className="wx-sky-glow" aria-hidden="true" />
        <div className="wx-sky-main">
          <div className="wx-sky-copy">
            <div className="wx-sky-temp">
              {activeTempC != null ? (
                <AnimatedNumber value={Math.round(toUnit(activeTempC, unitMode))} decimals={0} />
              ) : (
                "–"
              )}
              <span>°{unitMode}</span>
            </div>
            <h3 className="wx-sky-label">{normalizeWeatherLabel(activeWeather.label)}</h3>
            <p className="wx-sky-range">
              T {fmtTemp(today.max, unitMode)} · R {fmtTemp(today.min, unitMode)}
              {activeHumidity != null && ` · Kelembapan ${Math.round(activeHumidity)}%`}
            </p>
            {!selectedHour && firstWet && (
              <p className="wx-sky-rain">
                <Umbrella size={14} aria-hidden="true" />
                <span>
                  {normalizeWeatherLabel(firstWet.label)} mulai{" "}
                  <strong>
                    {firstWetDay !== today.date &&
                      `${firstWetDay === outlook.daily[1]?.date ? "besok" : dateLabel(firstWet.time)}, `}
                    {clock(firstWet.time)} WIB
                  </strong>
                </span>
              </p>
            )}
            <button
              type="button"
              className="wx-sky-detail-btn"
              aria-haspopup="dialog"
              onClick={(e) => onOpenDetail(selectedHour ? selectedHour.time : today.date, e.currentTarget)}
            >
              {selectedHour ? `Rincian pukul ${clock(selectedHour.time)} WIB` : "Rincian hari ini"}
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>
          <div className="wx-sky-art">
            <WeatherArt weather={activeWeather} period={activePeriod} size={compact ? 140 : 210} />
          </div>
        </div>

        <div className="wx-sky-pills">
          <div className="wx-sky-pill">
            <Umbrella size={14} aria-hidden="true" />
            <div>
              <span>Peluang hujan</span>
              <strong>{rainChance != null ? `${Math.round(rainChance)}%` : "–"}</strong>
            </div>
          </div>
          <div className="wx-sky-pill">
            <Droplets size={14} aria-hidden="true" />
            <div>
              <span>Curah hujan</span>
              <strong>{rainDisplay}</strong>
            </div>
          </div>
          <div className="wx-sky-pill">
            <Sun size={14} aria-hidden="true" />
            <div>
              <span>UV maks hari ini</span>
              <strong>{uvLabel(today.uv)}</strong>
            </div>
          </div>
          <div className="wx-sky-pill">
            <Wind size={14} aria-hidden="true" />
            <div>
              <span>Angin</span>
              <strong>{windLabel}</strong>
            </div>
          </div>
        </div>
      </article>

      {hours.length > 0 && (
        <div className="wx-panel">
          <div className="wx-panel-heading">
            <h3>
              {isBmkg3h
                ? compact
                  ? "Prakiraan per 3 jam (BMKG)"
                  : "Prakiraan per 3 jam · 3 hari (BMKG)"
                : compact
                  ? "12 jam ke depan"
                  : "24 jam ke depan"}
            </h3>
            <span>Ketuk jam untuk pratinjau · WIB</span>
          </div>
          <div className="wx-strip" role="listbox" aria-label={isBmkg3h ? "Prakiraan per 3 jam BMKG" : "Prakiraan per jam"}>
            <button
              type="button"
              role="option"
              aria-selected={hourIndex === -1}
              className={`wx-strip-item ${hourIndex === -1 ? "is-active" : ""}`}
              onClick={() => setHourIndex(-1)}
            >
              <span className="wx-strip-time">Sekarang</span>
              <WeatherArt weather={current ?? today} period={dayPeriod} size={34} />
              <span className="wx-strip-temp">{fmtTemp(current?.temperature ?? today.max, unitMode)}</span>
            </button>
            {hours.map((h, i) => {
              const active = i === hourIndex;
              const slotDate = h.time.slice(0, 10);
              const prevDate = i === 0 ? today.date : hours[i - 1].time.slice(0, 10);
              const showDayTag = slotDate !== prevDate;
              const shortDay =
                slotDate === outlook.daily[1]?.date
                  ? "Besok"
                  : new Date(slotDate + "T12:00:00+07:00").toLocaleDateString("id-ID", {
                      weekday: "short",
                      timeZone: "Asia/Jakarta",
                    });
              return (
                <button
                  key={h.time}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`wx-strip-item ${active ? "is-active" : ""}`}
                  onClick={(e) => {
                    if (active) {
                      onOpenDetail(h.time, e.currentTarget);
                    } else {
                      setHourIndex(i);
                    }
                  }}
                >
                  {showDayTag && <span className="wx-strip-day">{shortDay}</span>}
                  <span className="wx-strip-time">{clock(h.time)}</span>
                  <WeatherArt weather={h} size={34} />
                  <span className="wx-strip-temp">{fmtTemp(h.temperature, unitMode)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!compact && outlook.daily.length > 0 && (
        <div className="wx-panel">
          <div className="wx-panel-heading">
            <h3>7 hari ke depan</h3>
            <span>
              {hasMixedDaily
                ? `Hari 1–${bmkgDailyCount} BMKG · Hari ${bmkgDailyCount + 1}–${outlook.daily.length} Open-Meteo`
                : bmkgDailyCount > 0
                  ? "Rentang suhu harian · BMKG"
                  : "Rentang suhu harian · Open-Meteo"}
            </span>
          </div>
          <ul className="wx-daily-bars" aria-label="Prakiraan tujuh hari">
            {outlook.daily.map((d, i) => {
              const low = d.min ?? weekRange.min;
              const high = d.max ?? weekRange.max;
              const left = ((low - weekRange.min) / weekRange.span) * 100;
              const width = Math.max(8, ((high - low) / weekRange.span) * 100);
              const isRainChip =
                (d.rain ?? 0) > 0 ||
                ["drizzle", "rain", "heavy-rain", "thunder"].includes(d.icon) ||
                (d.rain_chance ?? 0) >= 50;
              return (
                <li key={d.date}>
                  <button
                    type="button"
                    className="wx-daily-row"
                    aria-haspopup="dialog"
                    aria-label={`Rincian ${dayName(d.date, i)}, ${normalizeWeatherLabel(d.label)}`}
                    onClick={(e) => onOpenDetail(d.date, e.currentTarget)}
                  >
                    <span className="wx-daily-name">{dayName(d.date, i)}</span>
                    <WeatherArt weather={d} size={30} />
                    <span className="wx-daily-low">{fmtTemp(d.min, unitMode)}</span>
                    <span className="wx-daily-track" aria-hidden="true">
                      <span
                        className="wx-daily-fill"
                        style={{ left: `${left}%`, width: `${width}%` }}
                      />
                    </span>
                    <span className="wx-daily-high">{fmtTemp(d.max, unitMode)}</span>
                    <span className={`wx-chip ${isRainChip ? "is-wet" : ""}`}>
                      <Droplets size={12} aria-hidden="true" />
                      {d.rain_chance != null ? `${Math.round(d.rain_chance)}%` : "–"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
