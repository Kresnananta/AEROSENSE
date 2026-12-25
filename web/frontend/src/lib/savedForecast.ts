import type { EnvironmentFact } from "../types/live.types.ts";

const kolomPrakiraan = [
  ["suhu maksimum", "Suhu tertinggi"],
  ["suhu minimum", "Suhu terendah"],
  ["peluang presipitasi maksimum", "Peluang hujan tertinggi"],
  ["total presipitasi", "Curah hujan"],
  ["indeks UV maksimum", "UV tertinggi"],
] as const;

export function savedForecast(facts: EnvironmentFact[], now = Date.now()) {
  const tanggalHariIni = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
  const prakiraanPerHari = new Map<string, Map<string, EnvironmentFact>>();
  for (const fakta of facts) {
    if (
      fakta.category !== "weather" || fakta.kind !== "forecast" || fakta.stale ||
      !(Date.parse(fakta.fresh_until) > now) || !(fakta.source.startsWith("BMKG") || fakta.source.startsWith("Open-Meteo")) ||
      typeof fakta.value !== "number" || !Number.isFinite(fakta.value)
    ) continue;
    const kecocokan = /^Prakiraan (.+) \(hari WIB (\d{4}-\d{2}-\d{2})\)$/.exec(fakta.label);
    if (
      !kecocokan ||
      kecocokan[2] < tanggalHariIni ||
      !kolomPrakiraan.some(([kunci]) => kunci === kecocokan[1])
    )
      continue;
    const [, kunci, tanggal] = kecocokan;
    const faktaPerTanggal = prakiraanPerHari.get(tanggal) ?? new Map<string, EnvironmentFact>();
    if (!faktaPerTanggal.has(kunci)) faktaPerTanggal.set(kunci, fakta);
    prakiraanPerHari.set(tanggal, faktaPerTanggal);
  }
  return [...prakiraanPerHari]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, 2)
    .map(([tanggal, faktaPerTanggal]) => ({
      date: tanggal,
      metrics: kolomPrakiraan.flatMap(([kunci, label]) => {
        const fakta = faktaPerTanggal.get(kunci);
        return fakta ? [{ label, value: fakta.value as number, unit: fakta.unit }] : [];
      }),
    }));
}
