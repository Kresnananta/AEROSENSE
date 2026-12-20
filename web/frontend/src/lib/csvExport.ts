import { dateLabel, metricLabels, type LiveNode, type Reading } from "../types/live.types.ts";
import { gruEstimates } from "./gru.ts";

type Cell = string | number | boolean | null | undefined;

export function csvCell(value: Cell): string {
  if (value == null || (typeof value === "number" && !Number.isFinite(value))) return '""';
  let teks = String(value);
  if (typeof value === "string" && /^[\s\x00-\x1f]*[=+@\-|\t\r\n]/.test(value)) teks = "'" + teks;
  return '"' + teks.replace(/"/g, '""') + '"';
}

export function csvDocument(rows: Cell[][]): string {
  return "\uFEFF" + rows.map((baris) => baris.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function readingsCsv(node: LiveNode, readings: Reading[], includeModel = false): string {
  const kunciMetrik = Object.keys(metricLabels);
  const judulKolom = [
    "Waktu pengamatan UTC",
    "Waktu pengamatan WIB",
    "Perangkat",
    "Lokasi",
    "Lintang",
    "Bujur",
    ...kunciMetrik.map((kunci) => metricLabels[kunci].join(" (") + ")"),
    "Mutu pembacaan",
    "Asal data",
  ];
  if (includeModel)
    judulKolom.push(
      ...kunciMetrik.map((kunci) => "Input mentah — " + metricLabels[kunci].join(" (") + ")"),
      "Parameter model",
      "Estimasi model",
      "Horizon model (detik)",
      "Versi model",
      "Hash data mentah",
      "Tugas model",
      "Mode model",
      ...kunciMetrik.map((kunci) => "Estimasi GRU — " + metricLabels[kunci].join(" (") + ")"),
      ...kunciMetrik.map((kunci) => "Skor gangguan — " + metricLabels[kunci][0]),
      ...kunciMetrik.map((kunci) => "Ambang skor gangguan — " + metricLabels[kunci][0]),
      "Parameter perlu diperiksa",
    );
  return csvDocument([
    judulKolom,
    ...readings.map((pembacaan) => {
      const asalData = pembacaan.processing?.data_origin;
      const baris: Cell[] = [
        pembacaan.observed_at,
        pembacaan.observed_at ? dateLabel(pembacaan.observed_at) : "",
        node.name,
        node.location_id,
        node.latitude,
        node.longitude,
        ...kunciMetrik.map((kunci) =>
          kunci === "pm25_ug_m3" && !node.pm25_validated ? null : pembacaan.metrics[kunci],
        ),
        pembacaan.quality?.invalid === true ? "Tidak valid" : "Tidak ditandai invalid",
        typeof asalData === "string" ? asalData : "Tidak dicantumkan",
      ];
      if (includeModel)
        baris.push(
          ...kunciMetrik.map((kunci) =>
            kunci === "pm25_ug_m3" && !node.pm25_validated ? null : pembacaan.raw_metrics?.[kunci],
          ),
          pembacaan.gru?.target,
          pembacaan.gru?.value,
          pembacaan.gru?.horizon_seconds,
          pembacaan.gru?.model_version,
          pembacaan.raw_sha256,
          pembacaan.gru?.task,
          pembacaan.gru?.mode,
          ...kunciMetrik.map((kunci) =>
            kunci === "pm25_ug_m3" && !node.pm25_validated
              ? null
              : gruEstimates(pembacaan.gru)[kunci],
          ),
          ...kunciMetrik.map((kunci) => pembacaan.gru?.fault_scores?.[kunci]),
          ...kunciMetrik.map((kunci) => pembacaan.gru?.thresholds?.[kunci]),
          pembacaan.gru?.suspect?.map((kunci) => metricLabels[kunci]?.[0] || kunci).join("; "),
        );
      return baris;
    }),
  ]);
}

export interface ExportRule {
  metric: string;
  high: number;
  danger_high?: number | null;
  clear_below: number;
  unit: string;
  cooldown_seconds: number;
  enabled: boolean;
}

export function rulesCsv(
  node: LiveNode,
  rules: ExportRule[],
  exportedAt = new Date().toISOString(),
): string {
  return csvDocument([
    [
      "Waktu ekspor UTC",
      "Perangkat",
      "Lokasi",
      "Parameter",
      "Satuan",
      "Ambang waspada",
      "Ambang bahaya",
      "Pulih di bawah",
      "Jeda notifikasi (detik)",
      "Aktif",
      "Lingkup",
    ],
    ...rules.map((aturan) => [
      exportedAt,
      node.name,
      node.location_id,
      metricLabels[aturan.metric]?.[0] || aturan.metric,
      aturan.unit,
      aturan.high,
      aturan.danger_high,
      aturan.clear_below,
      aturan.cooldown_seconds,
      aturan.enabled ? "Ya" : "Tidak",
      "Konfigurasi operasional saat ekspor",
    ]),
  ]);
}

export function downloadCsv(content: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.replace(/[^a-zA-Z0-9._-]/g, "-").replace(/^\.+/, "") || "export.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
