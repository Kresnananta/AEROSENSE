import { lazy, Suspense } from "react";
import { ChevronDown, Download } from "@/components/ui/aeroIcons";
import { DataState } from "@/components/shared/DataState";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";
import { downloadCsv, readingsCsv } from "@/lib/csvExport";
import { gruChartValue, gruEstimates } from "@/lib/gru";
import { dateLabel, metricLabels, type LiveNode, type Reading } from "@/types/live.types";

const ReadingChart = lazy(() => import("./ReadingChart"));

type HistoryData = {
  readings: Reading[];
  detail?: "simple" | "model";
};

type SensorHistoryPanelProps = {
  node: LiveNode;
  history: {
    data: HistoryData | null;
    error: string;
    loading: boolean;
    refresh: () => void;
  };
  metric: string;
  onMetricChange: (metric: string) => void;
  canExport: boolean;
  onExportJson: () => void;
};

function formatModelValue(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toLocaleString("id-ID", { maximumFractionDigits: 3 })
    : "—";
}

export function SensorHistoryPanel({
  node,
  history,
  metric,
  onMetricChange,
  canExport,
  onExportJson,
}: SensorHistoryPanelProps) {
  const readings = history.data?.readings || [];
  const isModelView = history.data?.detail === "model";
  const chartData = [...readings].reverse().map((reading) => ({
    time: dateLabel(reading.observed_at),
    reading: reading.metrics[metric] ?? null,
    raw: reading.raw_metrics?.[metric] ?? null,
    gru: gruChartValue(reading.gru, metric),
  }));
  const gru = node.latest?.gru;

  return (
    <section className="live-panel">
      <div className="live-heading">
        <div>
          <h2>{isModelView ? "Pembacaan & model" : "Riwayat 24 jam"}</h2>
        </div>
        {isModelView && (
          <details className="history-export">
            <summary>
              Ekspor data <ChevronDown size={15} aria-hidden="true" />
            </summary>
            <div className="history-export-actions">
              <button
                className="live-button secondary"
                onClick={() =>
                  downloadCsv(
                    readingsCsv(node, readings, true),
                    `aerosense-pembacaan-${node.id}.csv`,
                  )
                }
                disabled={!canExport || !readings.length || history.loading || !!history.error}
              >
                <Download size={15} />
                Unduh CSV
              </button>
              <button
                className="live-button secondary"
                onClick={onExportJson}
                disabled={!canExport || !readings.length || history.loading || !!history.error}
                title={!canExport ? "Masuk untuk mengekspor data" : undefined}
              >
                <Download size={15} />
                Ekspor JSON
              </button>
            </div>
          </details>
        )}
      </div>

      {history.error ? (
        <DataState error={history.error} retry={history.refresh} />
      ) : history.loading && !history.data ? (
        <DataState loading />
      ) : !readings.length ? (
        <DataState empty="Belum ada historis pembacaan sensor." />
      ) : (
        <>
          <label className="metric-picker">
            Parameter
            <MonitoringSelect
              label="Pilih parameter"
              searchable={false}
              value={metric}
              onValueChange={onMetricChange}
              options={Object.entries(metricLabels).map(([value, [label]]) => ({ value, label }))}
            />
          </label>
          {!isModelView && <HistorySummary readings={readings} metric={metric} />}
          <Suspense fallback={<DataState loading />}>
            <ReadingChart data={chartData} simple={!isModelView} />
          </Suspense>
          <p className="hub-footnote">
            {isModelView
              ? "Pembacaan sensor dan prediksi model ditampilkan terpisah."
              : "Detail model dan ekspor data tersedia untuk operator, admin, dan auditor lokasi."}
          </p>
        </>
      )}

      {isModelView && gru ? (
        <details className="insight-disclosure model-disclosure">
          <summary>
            <span>Rincian model GRU</span>
            <ChevronDown size={16} aria-hidden="true" />
          </summary>
          <dl className="model-details">
            <div>
              <dt>Model</dt>
              <dd>{gru.model_version}</dd>
            </div>
            <div>
              <dt>Tugas</dt>
              <dd>
                {gru.task === "fault_detection"
                  ? "Pemeriksaan gangguan sensor"
                  : "Estimasi parameter"}
              </dd>
            </div>
            <div>
              <dt>Mode</dt>
              <dd>
                {gru.mode === "shadow"
                  ? "Pembanding · tidak mengganti pembacaan"
                  : gru.mode || "Estimasi terpisah"}
              </dd>
            </div>
            <div>
              <dt>Horizon</dt>
              <dd>{gru.horizon_seconds} detik</dd>
            </div>
          </dl>
          <div className="live-table-wrap">
            <table className="live-table">
              <thead>
                <tr>
                  <th>Parameter</th>
                  <th>Pembacaan sensor</th>
                  <th>Estimasi GRU</th>
                  <th>Skor gangguan</th>
                  <th>Ambang skor</th>
                  <th>Pemeriksaan</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(gruEstimates(gru))
                  .map(([key, value]) => (
                    <tr key={key}>
                      <td>{metricLabels[key]?.[0] || key}</td>
                      <td>
                        {formatModelValue(node.latest?.metrics[key])} {metricLabels[key]?.[1]}
                      </td>
                      <td>
                        {formatModelValue(value)} {metricLabels[key]?.[1]}
                      </td>
                      <td>{formatModelValue(gru.fault_scores?.[key])}</td>
                      <td>{formatModelValue(gru.thresholds?.[key])}</td>
                      <td>
                        {gru.task === "fault_detection"
                          ? gru.suspect?.includes(key)
                            ? "Perlu diperiksa"
                            : "Tidak ditandai"
                          : "—"}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <p className="hub-footnote">
            <time dateTime={gru.processed_at}>{dateLabel(gru.processed_at)}</time>
          </p>
        </details>
      ) : isModelView ? (
        <p className="live-notice">Belum ada hasil GRU untuk pembacaan terbaru.</p>
      ) : null}
    </section>
  );
}

function HistorySummary({ readings, metric }: { readings: Reading[]; metric: string }) {
  const points = readings.flatMap((reading) => {
    const value = reading.metrics[metric];
    return reading.quality?.invalid !== true && typeof value === "number"
      ? [{ at: reading.observed_at, value }]
      : [];
  });
  if (!points.length) return null;

  const [label, unit] = metricLabels[metric] || [metric, ""];
  const average = points.reduce((sum, point) => sum + point.value, 0) / points.length;
  const highest = points.reduce((current, point) =>
    point.value > current.value ? point : current,
  );
  const lowest = points.reduce((current, point) =>
    point.value < current.value ? point : current,
  );
  const format = (value: number) => value.toLocaleString("id-ID", { maximumFractionDigits: 1 });

  return (
    <dl className="history-summary">
      <div>
        <dt>Rata-rata {label.toLowerCase()}</dt>
        <dd>
          {format(average)} <span className="history-unit">{unit}</span>
        </dd>
      </div>
      <div>
        <dt>Tertinggi</dt>
        <dd>
          {format(highest.value)} <span className="history-unit">{unit}</span>
          <small>{dateLabel(highest.at)}</small>
        </dd>
      </div>
      <div>
        <dt>Terendah</dt>
        <dd>
          {format(lowest.value)} <span className="history-unit">{unit}</span>
          <small>{dateLabel(lowest.at)}</small>
        </dd>
      </div>
    </dl>
  );
}
