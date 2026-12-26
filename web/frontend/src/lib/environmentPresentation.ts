import {
  currentDayPeriod,
  dayPeriodFromHour,
  weatherSceneForPeriod,
  wibHour,
} from "./timeOfDay.ts";
import type {
  EnvironmentFact,
  EnvironmentInsight,
  LiveNode,
  SensorRule,
} from "../types/live.types";
export type { SensorRule } from "../types/live.types";

export type Scene =
  | "sunny"
  | "sunny-morning"
  | "sunny-dusk"
  | "sunny-night"
  | "warm-night"
  | "partly-cloudy"
  | "cloudy"
  | "cloudy-night"
  | "fog"
  | "fog-night"
  | "drizzle"
  | "drizzle-night"
  | "light-rain"
  | "light-rain-night"
  | "steady-rain"
  | "rain-night"
  | "storm"
  | "storm-night"
  | "air"
  | "air-night"
  | "haze"
  | "haze-night"
  | "soil"
  | "fire"
  | "fire-night"
  | "flood"
  | "marine"
  | "earthquake"
  | "sensor";
export type Highlight = { label: string; value: string; unit: string };

const number = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 2 });
const riverDay = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
export const riverDayLabel = (at: string) =>
  Number.isFinite(Date.parse(at)) ? riverDay.format(new Date(at)) : "—";

const REGION_EXPAND: Record<string, string> = {
  NTT: "NTT",
  NTB: "NTB",
  DIY: "DIY",
  DKI: "DKI Jakarta",
  NAD: "Aceh",
  SUMUT: "Sumatera Utara",
  SUMBAR: "Sumatera Barat",
  SUMSEL: "Sumatera Selatan",
  JABAR: "Jawa Barat",
  JATENG: "Jawa Tengah",
  JATIM: "Jawa Timur",
  KALBAR: "Kalimantan Barat",
  KALTENG: "Kalimantan Tengah",
  KALSEL: "Kalimantan Selatan",
  KALTIM: "Kalimantan Timur",
  KALTARA: "Kalimantan Utara",
  SULUT: "Sulawesi Utara",
  SULTENG: "Sulawesi Tengah",
  SULSEL: "Sulawesi Selatan",
  SULTRA: "Sulawesi Tenggara",
  SULBAR: "Sulawesi Barat",
  MALUT: "Maluku Utara",
  MALUKUBRTDAYA: "Maluku Barat Daya",
  PAPUABRT: "Papua Barat",
  PAPUAPGNGN: "Papua Pegunungan",
  KEPSERIBU: "Kepulauan Seribu",
  LABUANBAJO: "Labuan Bajo",
  LOMBOKBARAT: "Lombok Barat",
  BABEL: "Bangka Belitung",
  KEPRI: "Kepulauan Riau",
};

export function formatQuakeRegion(raw: string): string {
  return raw
    .replace(/\bKAB[.\s-]+(?=[A-Za-z])/gi, "Kab. ")
    .replace(/\bKEP\.\s*(?=[A-Za-z])/gi, "Kep. ")
    .replace(/\bSERAMBAGIANTIMUR\b/gi, "Seram Bagian Timur")
    .replace(/\bSERAMBAGIANBARAT\b/gi, "Seram Bagian Barat")
    .replace(/\bKEBARMANOKWARI\b/gi, "Kebar, Manokwari")
    .replace(/\bPAPUABRT\b/gi, "Papua Barat")
    .replace(/(Barat|Timur|Utara|Selatan)(Laut|Daya|Timur|Barat)\b/gi, "$1 $2")
    .replace(/(?<=[A-Za-z]{3})(Utara|Selatan|Timur|Barat|Tengah|Tenggara)\b/gi, " $1")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s*-\s*/g, " · ")
    .replace(/\b[A-Za-z]{2,}\b/g, (word) => {
      const upper = word.toUpperCase();
      if (REGION_EXPAND[upper]) return REGION_EXPAND[upper];
      if (word.length >= 3 && word === upper) {
        return word[0] + word.slice(1).toLowerCase();
      }
      return word;
    })
    .replace(/\s{2,}/g, " ")
    .trim();
}

const quakeNumber = new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const quakeDate = new Intl.DateTimeFormat("id-ID", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta",
});

export function formatQuakeMagnitude(value: number | null | undefined) {
  return value != null && Number.isFinite(value) ? quakeNumber.format(value) : "";
}

export function formatQuakeTime(at: string | null | undefined) {
  return at && Number.isFinite(Date.parse(at)) ? quakeDate.format(new Date(at)) + " WIB" : "";
}

export function currentFacts(facts: EnvironmentFact[], now = Date.now()) {
  return facts
    .filter(
      (fakta) =>
        !fakta.stale &&
        Date.parse(fakta.fresh_until) > now &&
        !["forecast", "event", "historical", "static_model"].includes(fakta.kind) &&
        (fakta.valid_at
          ? Date.parse(fakta.valid_at) > 0 && Date.parse(fakta.valid_at) <= now + 1800000
          : fakta.kind === "satellite"),
    )
    .sort(
      (faktaA, faktaB) =>
        (Date.parse(faktaB.valid_at || "") || 0) - (Date.parse(faktaA.valid_at || "") || 0),
    );
}

export function conditionScene(
  insight: EnvironmentInsight,
  facts: EnvironmentFact[],
  now = Date.now(),
  isDay: boolean | null = null,
): Scene {
  if (insight.category === "weather") {
    const periodeSekarang = currentDayPeriod(now);
    if (!insight.available)
      return isDay === false || (isDay !== true && periodeSekarang === "night")
        ? "cloudy-night"
        : "cloudy";
    const faktaCuaca = currentFacts(facts, now).find(
      (fakta) => fakta.category === "weather" && /WMO|weather.?code/i.test(fakta.label),
    );
    const waktuValid = Date.parse(faktaCuaca?.valid_at || insight.valid_at || "");
    const gunakanWaktuValid =
      Number.isFinite(waktuValid) && Math.abs(now - waktuValid) <= 90 * 60 * 1000;
    const periode = gunakanWaktuValid ? dayPeriodFromHour(wibHour(waktuValid)) : periodeSekarang;
    const kodeCuaca = typeof faktaCuaca?.value === "number" ? faktaCuaca.value : null;
    const judul = insight.title || "";
    const malam = isDay === false || (isDay !== true && (periode === "night" || periodeSekarang === "night"));

    const faktaDesc = currentFacts(facts, now).find(
      (fakta) => fakta.category === "weather" && /^Kondisi cuaca$/i.test(fakta.label) && typeof fakta.value === "string",
    );
    const labelCuaca = typeof faktaDesc?.value === "string" ? faktaDesc.value : null;

    if (labelCuaca || typeof kodeCuaca === "number") {
      return weatherSceneForPeriod({
        code: kodeCuaca,
        label: labelCuaca,
        period: periode,
        isDay,
        warm: /terasa hangat/i.test(judul),
        hot: /terasa panas/i.test(judul),
      }) as Scene;
    }
    if (/petir/i.test(judul)) return malam ? "storm-night" : "storm";
    if (/gerimis/i.test(judul)) return malam ? "drizzle-night" : "drizzle";
    if (/hujan\s*(?:ringan|lokal)/i.test(judul)) return malam ? "light-rain-night" : "light-rain";
    if (/hujan/i.test(judul)) return malam ? "rain-night" : "steady-rain";

    return weatherSceneForPeriod({
      code: kodeCuaca,
      period: periode,
      isDay,
      warm: /terasa hangat/i.test(judul),
      hot: /terasa panas/i.test(judul),
    }) as Scene;
  }
  const malam = isDay === false || (isDay !== true && currentDayPeriod(now) === "night");
  if (insight.category === "air_quality") {
    const berkabut = insight.available && ["notice", "warning", "danger"].includes(insight.tone);
    return berkabut ? (malam ? "haze-night" : "haze") : malam ? "air-night" : "air";
  }
  if (insight.category === "fire") {
    return malam ? "fire-night" : "fire";
  }
  return (
    ["soil", "flood", "earthquake"].includes(insight.category)
      ? insight.category
      : malam
        ? "cloudy-night"
        : "cloudy"
  ) as Scene;
}

export function environmentHighlights(
  insight: EnvironmentInsight,
  facts: EnvironmentFact[],
  now = Date.now(),
): Highlight[] {
  if (!insight.available) return [];
  const faktaTerkini = currentFacts(facts, now).filter(
    (fakta) => fakta.category === insight.category,
  );
  const pm24h = /^Estimasi rata-rata PM2\.5 24 jam$/;
  const byCategory: Record<string, [RegExp, string][]> = {
    weather: [
      [/^Suhu udara$/i, "Suhu wilayah"],
      [/Kelembapan udara/i, "Kelembapan"],
      [/Kecepatan angin/i, "Angin"],
    ],
    air_quality: [
      faktaTerkini.some((fakta) => /^Estimasi ISPU PM2\.5 \(24 jam\)$/i.test(fakta.label))
        ? [/^Estimasi ISPU PM2\.5 \(24 jam\)$/i, "AQI Indonesia (ISPU)"]
        : [/^AQI Indonesia|^Indeks AQI/i, "AQI Indonesia (ISPU)"],
      faktaTerkini.some((fakta) => pm24h.test(fakta.label))
        ? [pm24h, "PM2.5 rata-rata 24 jam"]
        : [/^Estimasi PM2\.5 wilayah$/i, "PM2.5 wilayah"],
      [/^Estimasi PM10 wilayah$/i, "PM10 wilayah"],
    ],
    soil: [
      [/kadar air tanah/i, "Kelembapan tanah (0–1 cm)"],
      [/suhu tanah/i, "Suhu tanah"],
    ],
    fire: [[/Jumlah (?:deteksi )?titik panas/i, "Titik panas di area sekitar (24 jam)"]],
  };
  const picks = byCategory[insight.category] || [];
  if (insight.category === "flood") {
    const prakiraanSungai = facts.filter(
      (fakta) =>
        insight.fact_ids.includes(fakta.id) &&
        fakta.kind === "forecast" &&
        !fakta.stale &&
        Date.parse(fakta.fresh_until) > now &&
        typeof fakta.value === "number",
    );
    return prakiraanSungai
      .sort(
        (faktaA, faktaB) =>
          Date.parse(faktaA.valid_at || "") - Date.parse(faktaB.valid_at || ""),
      )
      .map((fakta) => ({
        label: fakta.valid_at
          ? `Debit · ${riverDayLabel(fakta.valid_at)} (UTC)`
          : "Prakiraan debit sungai",
        value: number(fakta.value as number),
        unit: fakta.unit,
      }));
  }
  return picks.flatMap(([pola, label]) => {
    const fakta = faktaTerkini.find(
      (faktaItem) =>
        pola.test(faktaItem.label) &&
        typeof faktaItem.value === "number" &&
        Number.isFinite(faktaItem.value),
    );
    return fakta
      ? [
          {
            label,
            value: number((fakta.value as number) * (fakta.unit === "m³/m³" ? 100 : 1)),
            unit: fakta.unit === "m³/m³" ? "% volume" : fakta.unit,
          },
        ]
      : [];
  });
}

const SUMMARY_METRIC_NAME: Record<string, string> = {
  pm25_ug_m3: "PM2.5",
  dust_ug_m3: "Debu halus",
  eco2_ppm: "eCO₂",
  tvoc_ppb: "TVOC",
  temperature_c: "Suhu",
  humidity_pct: "Kelembapan",
};

export const TEMP_STATUS_PM25_ONLY = false;

export function sensorSummary(
  node: LiveNode | undefined,
  rules: SensorRule[] = node?.rules || [],
  pm25Only: boolean = TEMP_STATUS_PM25_ONLY,
) {
  const belumCukup = {
    label: "Data belum cukup",
    title: "Menunggu pembacaan.",
    body: "",
    tone: "pending",
  };
  const pembacaan = node?.latest;
  if (!pembacaan?.reading_id || pembacaan.stale || pembacaan.quality?.invalid === true)
    return belumCukup;
  const aturanAktif = rules.filter((r) => {
    if (!r.enabled) return false;
    if (r.metric === "pm25_ug_m3" && node?.pm25_validated === false) return false;
    return pm25Only
      ? r.metric === "pm25_ug_m3"
      : Object.prototype.hasOwnProperty.call(SUMMARY_METRIC_NAME, r.metric);
  });
  const suspectSet = new Set(
    pembacaan.gru?.task === "fault_detection" && Array.isArray(pembacaan.gru.suspect)
      ? pembacaan.gru.suspect
      : [],
  );
  const aturanTerpakai = aturanAktif.filter((r) => {
    if (suspectSet.has(r.metric)) return false;
    const val = pembacaan.metrics[r.metric];
    return (
      Number.isFinite(r.high) &&
      Number.isFinite(r.clear_below) &&
      r.clear_below < r.high &&
      typeof val === "number" &&
      Number.isFinite(val) &&
      (r.metric === "temperature_c" || val >= 0)
    );
  });
  const melewatiBatasBahaya = aturanTerpakai.find(
    (r) =>
      typeof r.danger_high === "number" &&
      Number.isFinite(r.danger_high) &&
      r.danger_high > r.high &&
      Number(pembacaan.metrics[r.metric]) >= r.danger_high,
  );
  if (melewatiBatasBahaya) {
    const nama = SUMMARY_METRIC_NAME[melewatiBatasBahaya.metric] || melewatiBatasBahaya.metric;
    return {
      label: "Bahaya",
      title: `${nama} melewati batas bahaya.`,
      body: `Kadar ${nama} di titik ini melewati ambang bahaya (${melewatiBatasBahaya.danger_high} ${melewatiBatasBahaya.unit}).`,
      tone: "danger",
    };
  }
  const melewatiBatasWaspada = aturanTerpakai.find(
    (r) =>
      Number(pembacaan.metrics[r.metric]) >= r.high ||
      (r.active && Number(pembacaan.metrics[r.metric]) > r.clear_below),
  );
  if (melewatiBatasWaspada) {
    const nama = SUMMARY_METRIC_NAME[melewatiBatasWaspada.metric] || melewatiBatasWaspada.metric;
    return {
      label: "Waspada",
      title: `${nama} melewati batas waspada.`,
      body: `Kadar ${nama} di titik ini melewati ambang waspada (${melewatiBatasWaspada.high} ${melewatiBatasWaspada.unit}).`,
      tone: "warning",
    };
  }
  if (suspectSet.size > 0) {
    const suspectNames = [...suspectSet]
      .map((m) => SUMMARY_METRIC_NAME[m] || m)
      .join(", ");
    return {
      label: "Anomali sensor",
      title: `Deteksi anomali GRU pada ${suspectNames}.`,
      body: "Pembacaan menyimpang dari pola fisik GRU sehingga dikecualikan dari overlay peta dan peringatan palsu.",
      tone: "pending",
    };
  }
  if (aturanTerpakai.length > 0)
    return {
      label: "Terpantau baik",
      title: "Kondisi dalam batas baik.",
      body: "",
      tone: "calm",
    };
  return belumCukup;
}
