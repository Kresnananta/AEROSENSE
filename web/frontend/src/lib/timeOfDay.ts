export type DayPeriod = "morning" | "day" | "afternoon" | "night";

const wibHourFormatter = new Intl.DateTimeFormat("id-ID", {
  hour: "numeric",
  hourCycle: "h23",
  timeZone: "Asia/Jakarta",
});

export function wibHour(at: number | string = Date.now()): number {
  if (typeof at === "string") {
    const cocokWaktuLokal = /^\d{4}-\d{2}-\d{2}T(\d{2}):\d{2}(?::\d{2})?$/.exec(at.trim());
    if (cocokWaktuLokal) {
      const jamLokal = Number(cocokWaktuLokal[1]);
      if (Number.isFinite(jamLokal) && jamLokal >= 0 && jamLokal <= 23) return jamLokal;
    }
    const waktuEpoch = Date.parse(at);
    if (!Number.isFinite(waktuEpoch)) return NaN;
    return Number(wibHourFormatter.format(waktuEpoch));
  }
  if (!Number.isFinite(at)) return NaN;
  return Number(wibHourFormatter.format(at));
}

export function dayPeriodFromHour(hour: number): DayPeriod {
  if (!Number.isFinite(hour)) return "day";
  if (hour < 5 || hour >= 18) return "night";
  if (hour < 11) return "morning";
  if (hour < 15) return "day";
  return "afternoon";
}

export function currentDayPeriod(now = Date.now()): DayPeriod {
  return dayPeriodFromHour(wibHour(now));
}

export function dayPeriodLabel(period: DayPeriod): string {
  switch (period) {
    case "morning":
      return "Pagi";
    case "day":
      return "Siang";
    case "afternoon":
      return "Sore";
    case "night":
      return "Malam";
  }
}

const CANONICAL_WEATHER_LABELS: [RegExp, string][] = [
  [/petir.*es/i, "Hujan petir disertai es"],
  [/petir|kilat|badai/i, "Hujan petir"],
  [/hujan\s*(?:sangat\s*)?lebat|hujan\s*deras/i, "Hujan lebat"],
  [/hujan\s*sedang/i, "Hujan sedang"],
  [/gerimis/i, "Gerimis"],
  [/hujan\s*(?:ringan|lokal)/i, "Hujan ringan"],
  [/kabut|kabur|asap/i, "Berkabut"],
  [/berawan\s*tebal/i, "Berawan tebal"],
  [/cerah\s*berawan/i, "Cerah berawan"],
  [/berawan\s*sebagian/i, "Berawan sebagian"],
  [/berawan/i, "Berawan"],
  [/cerah/i, "Cerah"],
];

export function normalizeWeatherLabel(raw: string | null | undefined): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return "Tidak diketahui";
  const matched = CANONICAL_WEATHER_LABELS.find(([pattern]) => pattern.test(text));
  if (matched) return matched[1];
  return text[0].toUpperCase() + text.slice(1).toLowerCase();
}

export function weatherSceneForPeriod({
  icon,
  code,
  label,
  period,
  isDay,
  warm = false,
  hot = false,
}: {
  icon?: string | null;
  code?: number | null;
  label?: string | null;
  period: DayPeriod;
  isDay?: boolean | null;
  warm?: boolean;
  hot?: boolean;
}): string {
  const malam = isDay === false || (isDay !== true && period === "night");
  const periodeEfektif: DayPeriod = malam
    ? "night"
    : period === "night"
      ? "day"
      : period;

  // 1. Canonical label match guarantees identical descriptions always share the exact same 3D asset.
  const desc = typeof label === "string" ? label.trim() : "";
  if (desc) {
    if (/petir|kilat|badai/i.test(desc)) return malam ? "storm-night" : "storm";
    if (/gerimis/i.test(desc)) return malam ? "drizzle-night" : "drizzle";
    if (/hujan\s*(?:ringan|lokal)/i.test(desc)) return malam ? "light-rain-night" : "light-rain";
    if (/hujan\s*(?:sedang|(?:sangat\s*)?lebat|deras)/i.test(desc)) return malam ? "rain-night" : "steady-rain";
    if (/kabut|kabur|asap/i.test(desc)) return malam ? "fog-night" : "fog";
    if (/cerah\s*berawan|berawan\s*sebagian/i.test(desc)) {
      if (malam) return "cloudy-night";
      if (periodeEfektif === "morning") return "sunny-morning";
      if (periodeEfektif === "afternoon") return "sunny-dusk";
      return "partly-cloudy";
    }
    if (/^berawan(?:\s*tebal)?$/i.test(desc)) return malam ? "cloudy-night" : "cloudy";
    if (/^cerah$/i.test(desc)) return malam ? "sunny-night" : "sunny";
  }

  // 2. Canonical WMO code fallback.
  if (typeof code === "number") {
    if ([95, 96, 97, 99].includes(code)) return malam ? "storm-night" : "storm";
    if ([51, 53, 55, 56, 57].includes(code)) return malam ? "drizzle-night" : "drizzle";
    if ([61, 66, 80].includes(code)) return malam ? "light-rain-night" : "light-rain";
    if ([63, 65, 67, 81, 82].includes(code)) return malam ? "rain-night" : "steady-rain";
    if (code === 45 || code === 48) return malam ? "fog-night" : "fog";
    if (code === 0) return malam ? "sunny-night" : "sunny";
    if (code === 3) return malam ? "cloudy-night" : "cloudy";
    if (code === 1 || code === 2) icon = "partly";
  }

  // 3. Icon group fallback.
  if (icon === "thunder") return malam ? "storm-night" : "storm";
  if (icon === "drizzle") return malam ? "drizzle-night" : "drizzle";
  if (icon === "heavy-rain") return malam ? "rain-night" : "steady-rain";
  if (icon === "rain") return malam ? "light-rain-night" : "light-rain";
  if (icon === "fog") return malam ? "fog-night" : "fog";

  if (icon === "clear") return malam ? "sunny-night" : "sunny";
  if (icon === "partly" || hot || warm) {
    if (malam) return warm ? "warm-night" : "cloudy-night";
    if (periodeEfektif === "morning") return "sunny-morning";
    if (periodeEfektif === "afternoon") return "sunny-dusk";
    return hot && icon !== "partly" ? "sunny" : "partly-cloudy";
  }
  return malam ? "cloudy-night" : "cloudy";
}
