import { NodeStatus } from "./NodeStatus";
import "@/styles/eventMap.css";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { RefreshCw, MapPin, ArrowUpRight } from "@/components/ui/aeroIcons";
import { useLiveData } from "@/hooks/useLiveData";
import type { WatersensePoint } from "./LiveMap";
import type { Hazards } from "@/types/weather.types";
import { HEAT_LAYERS, type HeatLayerKey } from "./heatLayers";
import { useAuth } from "@/hooks/useAuth";
import { DataState } from "@/components/shared/DataState";
import { api } from "@/services/api";
import { useAccess } from "@/hooks/useAccess";
import {
  dateLabel,
  metricLabels,
  type LiveNode,
  type Reading,
  type Alert,
  type EnvironmentResponse,
} from "@/types/live.types";
import { MonitoringScope } from "./MonitoringScope";
import { EsgReportPanel } from "./EsgReportPanel";
import { NodeRegistration } from "./NodeRegistration";
import { ThresholdRulesPanel } from "./ThresholdRulesPanel";
import { SensorHistoryPanel } from "./SensorHistoryPanel";
import { SensorMapControls, type EventType } from "./SensorMapControls";

const LiveMap = lazy(() => import("./LiveMap").then((module) => ({ default: module.LiveMap })));

type SensorWorkspaceMode =
  | "overview"
  | "map"
  | "nodes"
  | "detail"
  | "analytics"
  | "alerts"
  | "report";

const HEAT_ALIASES: Record<string, HeatLayerKey> = {
  aqi: "pm25",
  thunder: "rain",
  wind: "cloud",
};

function isHeatLayerKey(value: string): value is HeatLayerKey {
  return Object.prototype.hasOwnProperty.call(HEAT_LAYERS, value);
}

function getEventType(selected: string | null, legacyLayer: string | null): EventType {
  if (
    selected === "none" ||
    selected === "fire" ||
    selected === "earthquake" ||
    selected === "all"
  ) {
    return selected;
  }
  return legacyLayer === "mixed" || legacyLayer === "events" ? "all" : "none";
}

function getHeatLayer(value: string): HeatLayerKey | "off" {
  const normalized = HEAT_ALIASES[value] || value;
  return isHeatLayerKey(normalized) ? normalized : "off";
}

function getEventWarning(
  error: string,
  loading: boolean,
  data: EnvironmentResponse | null,
  hasBmkgFeed: boolean,
) {
  if (
    !hasBmkgFeed &&
    (error || (!loading && !data?.event_layers?.length))
  ) {
    return "Lokasi kejadian dari sumber publik belum tersedia.";
  }
  if (
    data?.event_layers?.some(
      (layer) =>
        !(hasBmkgFeed && layer.category === "earthquake") &&
        (layer.last_error || !layer.available),
    )
  ) {
    return "Sebagian sumber belum berhasil diperbarui.";
  }
  return "";
}

export function SensorWorkspace({
  mode = "overview",
}: {
  mode?: SensorWorkspaceMode;
}) {
  const { user, isLoading } = useAuth();
  const { canManage } = useAccess();
  const { id } = useParams();
  const [mapParams, setMapParams] = useSearchParams();
  const eventType = getEventType(mapParams.get("event_type"), mapParams.get("layer"));
  const heat = getHeatLayer(mapParams.get("overlay") || "");
  const accountId = user?.id || "guest";
  const showToolbar = mode !== "map" && mode !== "nodes";
  const loadHistory =
    mode === "analytics" || mode === "detail" || mode === "report";
  const loadAlerts = mode === "overview" || mode === "alerts" || mode === "report";
  const showHistory = mode === "analytics" || mode === "detail";
  const showAlerts = mode === "overview" || mode === "alerts";
  const dashboard = useLiveData<{
    nodes: LiveNode[];
    refreshed_at: string;
    report_scope?: Record<string, unknown>;
  }>(
    mode === "report"
      ? user
        ? "/v1/esg/report"
        : null
      : `/v1/dashboard?account=${encodeURIComponent(accountId)}`,
  );
  const [selected, setSelected] = useState("");
  const [previewNode, setPreviewNode] = useState<string | null>(null);
  const [metric, setMetric] = useState("pm25_ug_m3");
  const [notice, setNotice] = useState("");
  const [ackBusy, setAckBusy] = useState(false);
  useEffect(() => {
    setSelected(id || "");
  }, [id]);
  const nodes = dashboard.data?.nodes || [];
  const selectedNodeId = id || selected || (mode === "map" ? mapParams.get("node_id") : null);
  const node =
    nodes.find((item) => item.id === selectedNodeId) || (!id ? nodes[0] : undefined);
  const canAcknowledgeAlerts = ["super_admin", "admin", "operator"].includes(node?.role || "");
  const preferredMetric = Object.keys(metricLabels).find(
    (key) => typeof node?.latest?.metrics[key] === "number",
  );
  const hasLatestReading = Boolean(node?.latest?.reading_id);
  useEffect(() => {
    setMetric(preferredMetric || "pm25_ug_m3");
  }, [node?.id, hasLatestReading, preferredMetric]);
  const nodeQuery = node ? `?node_id=${encodeURIComponent(node.id)}` : "";
  const history = useLiveData<{ readings: Reading[]; detail?: "simple" | "model" }>(
    node && loadHistory
      ? `${mode === "report" ? "/v1/esg/report" : "/v1/history"}${nodeQuery}&account=${encodeURIComponent(accountId)}`
      : null,
    60000,
  );
  const alerts = useLiveData<{ alerts: Alert[] }>(
    node && loadAlerts
      ? `/v1/alerts${nodeQuery}&account=${encodeURIComponent(accountId)}`
      : null,
  );
  const readings = history.data?.readings || [];

  const environment = useLiveData<EnvironmentResponse>(
    node && mode === "map" && eventType !== "none"
      ? `/v1/environment?node_id=${encodeURIComponent(node.id)}&account=${encodeURIComponent(accountId)}`
      : null,
    60000,
  );
  const showHazards =
    mode === "map" && (eventType === "all" || eventType === "earthquake");
  const hazards = useLiveData<Hazards>(showHazards ? "/v1/hazards" : null, 600000, false);
  const hazardData = showHazards ? hazards.data : null;
  const mapQuakes = hazardData?.national_quakes ?? hazardData?.quakes;
  const hasBmkgFeed = Array.isArray(mapQuakes);
  const showNationalFire =
    mode === "map" && (eventType === "all" || eventType === "fire");
  const nationalFire = useLiveData<{ national_total?: number; events?: unknown[] }>(
    showNationalFire ? "/v1/environment/events?category=fire" : null,
    120000,
    false,
  );
  const nationalFireData = showNationalFire ? nationalFire.data : null;
  const hasNationalFireFeed = typeof nationalFireData?.national_total === "number";
  const nationalFireCount = hasNationalFireFeed
    ? nationalFireData.national_total ?? 0
    : 0;
  const events = (environment.data?.events || []).filter(
    (event) =>
      (eventType === "all" || event.category === eventType) &&
      !(hasBmkgFeed && event.category === "earthquake") &&
      !(hasNationalFireFeed && event.category === "fire"),
  );
  const totalEventCount =
    events.length + (mapQuakes?.length ?? 0) + nationalFireCount;
  const isLoadingEvents =
    (environment.loading && !environment.data) ||
    ((eventType === "all" || eventType === "earthquake") &&
      hazards.loading &&
      !hazards.data) ||
    (showNationalFire && nationalFire.loading && !nationalFire.data);
  const eventCountLabel =
    eventType === "none"
      ? ""
      : isLoadingEvents
        ? " · Memuat kejadian…"
        : ` · ${totalEventCount} kejadian`;
  const watersense = useLiveData<{ actuators: WatersensePoint[] }>(
    user && mode === "map" ? `/v1/actuators/map?account=${encodeURIComponent(user.id)}` : null,
  );
  function changeMapParam(key: "event_type" | "overlay", value: string) {
    const next = new URLSearchParams(mapParams);
    next.set(key, value);
    setMapParams(next);
  }
  async function acknowledgeAlert(alertId: string) {
    setAckBusy(true);
    try {
      await api.post("/v1/alerts/ack", { id: alertId });
      alerts.refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Gagal menyimpan.");
    } finally {
      setAckBusy(false);
    }
  }
  const eventWarning = getEventWarning(
    environment.error,
    environment.loading,
    environment.data,
    hasBmkgFeed,
  );
  const title = {
    overview: "Kondisi sensor",
    map: "Peta lingkungan",
    nodes: "Perangkat sensor",
    detail: node?.name || "Detail node",
    analytics: "Riwayat udara",
    alerts: "Peringatan",
    report: "Laporan lingkungan",
  }[mode];
  function exportReadings() {
    if (!node) return;

    const blob = new Blob(
      [
        JSON.stringify(
          {
            report_type: "ambient_monitoring",
            node,
            readings,
            report_scope: dashboard.data?.report_scope,
            coverage: {
              reading_count: readings.length,
              from: readings.at(-1)?.observed_at ?? null,
              to: readings[0]?.observed_at ?? null,
              limit: 288,
            },
            limitations: [
              "Pembacaan asli dan hasil model harus ditafsirkan terpisah.",
              "Tidak menetapkan sumber pencemar, kepatuhan, skor ESG, atau jumlah emisi.",
              "Belum mendapat assurance independen.",
            ],
            exported_at: new Date().toISOString(),
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob),
      link = document.createElement("a");
    link.href = url;
    link.download = `aerosense-${node.id}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }
  if (mode === "overview") {
    const fresh = nodes.filter((sensor) => sensor.latest?.reading_id && !sensor.latest.stale);
    const older = nodes.filter((sensor) => !sensor.latest?.reading_id || sensor.latest.stale);
    return (
      <section className="sensor-workspace insights-hub">
        <header className="live-heading">
          <div>
            <h2>Sensor di lokasi Anda</h2>
            <p>Pembacaan langsung dari perangkat AEROSENSE.</p>
          </div>
          <Link to="/nodes" className="insight-text-link">
            Lihat perangkat <ArrowUpRight size={16} />
          </Link>
        </header>
        {isLoading || (dashboard.loading && !dashboard.data) ? (
          <DataState loading />
        ) : dashboard.error ? (
          <DataState error={dashboard.error} retry={dashboard.refresh} />
        ) : (
          <>
            {fresh.length ? (
              <div className="sensor-summary-list">
                {fresh.map((sensor) => (
                  <div className="sensor-summary-row" key={sensor.id}>
                    <MapPin size={20} />
                    <div>
                      <strong>{sensor.name}</strong>
                      <NodeStatus node={sensor} />
                      <p>Pembacaan terbaru tersedia · {dateLabel(sensor.latest?.observed_at)}</p>
                    </div>
                    <Link to={`/nodes/${encodeURIComponent(sensor.id)}`} className="insight-text-link">
                      Detail <ArrowUpRight size={15} />
                    </Link>
                  </div>
                ))}
              </div>
            ) : (
              <DataState empty="Belum ada pembacaan sensor yang cukup baru. Informasi wilayah di atas tetap bisa Anda gunakan." />
            )}
            {older.length > 0 && (
              <details className="insight-disclosure">
                <summary>
                  <span>Perangkat yang menunggu pembaruan</span>
                  <span>{older.length}</span>
                </summary>
                <div className="sensor-summary-list">
                  {older.map((sensor) => (
                    <div className="sensor-summary-row" key={sensor.id}>
                      <MapPin size={18} />
                      <div>
                        <strong>{sensor.name}</strong>
                        <NodeStatus node={sensor} />
                        <p>
                          {sensor.latest?.reading_id
                            ? `Pembacaan terakhir ${dateLabel(sensor.latest.observed_at)}. Data ini sudah lama.`
                            : "Belum ada pembacaan dari perangkat."}
                        </p>
                      </div>
                      <Link
                        to={`/nodes/${encodeURIComponent(sensor.id)}`}
                        className="insight-text-link"
                      >
                        Detail <ArrowUpRight size={15} />
                      </Link>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </>
        )}
      </section>
    );
  }
  return (
    <section className="sensor-workspace">
      <header className="live-heading">
        <div>
          <h1>{title}</h1>
        </div>
        <button
          aria-label="Perbarui data sensor"
          className="live-icon-button"
          onClick={() => {
            dashboard.refresh();
            history.refresh();
            alerts.refresh();
            environment.refresh();
            hazards.refresh();
          }}
        >
          <RefreshCw size={17} />
        </button>
      </header>
      {mode === "nodes" && canManage && (
        <NodeRegistration
          onCreated={(id) => {
            setSelected(id);
            dashboard.refresh();
          }}
        />
      )}
      {isLoading ? (
        <DataState loading />
      ) : dashboard.error ? (
        <DataState error={dashboard.error} retry={dashboard.refresh} />
      ) : dashboard.loading && !dashboard.data ? (
        <DataState loading />
      ) : !nodes.length ? (
        <DataState empty="Belum ada node yang tersedia." />
      ) : (
        <>
          {showToolbar && (
            <div className="sensor-toolbar">
              <label>
                Node
                <MonitoringSelect
                  label="Pilih node"
                  value={node?.id || ""}
                  disabled={!!id}
                  onValueChange={setSelected}
                  options={nodes.map((sensor) => ({
                    value: sensor.id,
                    label: sensor.name,
                  }))}
                />
              </label>
              <span>Diperiksa {dateLabel(dashboard.data?.refreshed_at)}</span>
            </div>
          )}
          {node ? (
            <>
              {showToolbar && (
                <div className="sensor-location">
                  <MapPin size={16} />
                  <span>
                    {node.name} · {node.latitude}, {node.longitude}
                  </span>
                  <NodeStatus node={node} />
                </div>
              )}
              {mode === "map" && (
                <>
                  <SensorMapControls
                    nodes={nodes}
                    node={node}
                    eventType={eventType}
                    heat={heat}
                    eventCountLabel={eventCountLabel}
                    checkedAt={dashboard.data?.refreshed_at}
                    eventWarning={eventWarning}
                    hasWatersense={!!watersense.data?.actuators.length}
                    hazardData={hazardData}
                    onNodeChange={setSelected}
                    onNodePreview={setPreviewNode}
                    onEventTypeChange={(value) => changeMapParam("event_type", value)}
                    onHeatChange={(value) => changeMapParam("overlay", value)}
                  />
                  <Suspense fallback={<DataState loading />}>
                    <LiveMap
                      nodes={nodes}
                      selected={node.id}
                      previewed={previewNode}
                      locateUser
                      autoLocate={eventType === "none" && !mapParams.has("node_id")}
                      onSelect={setSelected}
                      events={mode === "map" && eventType !== "none" ? events : []}
                      showFire={mode === "map" && (eventType === "all" || eventType === "fire")}
                      watersense={user ? watersense.data?.actuators : undefined}
                      focusedWatersense={mapParams.get("watersense")}
                      heat={heat}
                      hazards={hazardData}
                      showCyclones={eventType === "all"}
                    />
                  </Suspense>
                </>
              )}
              {mode === "detail" && (
                <>
                  <div className="sensor-values">
                    {Object.entries(metricLabels)
                      .filter(([k]) => k !== "pm25_ug_m3" || node.pm25_validated)
                      .map(([key, [label, unit]]) => (
                        <article key={key}>
                          <h2>{label}</h2>
                          <p>
                            {typeof node.latest?.metrics[key] === "number"
                              ? node.latest.metrics[key]!.toLocaleString("id-ID", {
                                maximumFractionDigits: 2,
                              })
                              : "—"}{" "}
                            <small>{unit}</small>
                          </p>
                        </article>
                      ))}
                  </div>
                  <p className="hub-footnote">
                    Pembacaan: {dateLabel(node.latest?.observed_at)}. Debu optik tidak otomatis menjadi PM2.5 tervalidasi.{" "}
                    <Link
                      className="insight-text-link"
                      to={`/alerts?node_id=${encodeURIComponent(node.id)}`}
                    >
                      Lihat riwayat peringatan node ini <ArrowUpRight size={14} aria-hidden="true" />
                    </Link>
                  </p>
                </>
              )}
              {mode === "nodes" && (
                <>
                  <div className="live-table-wrap">
                    <table className="live-table">
                      <caption>Perangkat yang dapat Anda akses</caption>
                      <thead>
                        <tr>
                          <th>Node</th>
                          <th>Lokasi</th>
                          <th>Pembacaan terakhir</th>
                          <th>Detail</th>
                        </tr>
                      </thead>
                      <tbody>
                        {nodes.map((sensor) => (
                          <tr key={sensor.id}>
                            <td>
                              <strong>{sensor.name}</strong>
                              <NodeStatus node={sensor} />
                              <small>{sensor.id}</small>
                            </td>
                            <td>
                              {sensor.latitude}, {sensor.longitude}
                            </td>
                            <td>{dateLabel(sensor.latest?.observed_at)}</td>
                            <td>
                              <Link
                                to={`/nodes/${encodeURIComponent(sensor.id)}`}
                                aria-label={`Detail ${sensor.name}`}
                              >
                                <span>Lihat sensor</span>
                                <ArrowUpRight size={15} aria-hidden="true" />
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <ThresholdRulesPanel nodes={nodes} onChanged={dashboard.refresh} />
                </>
              )}
              {mode === "report" && (
                <>
                  <EsgReportPanel
                    node={node}
                    readings={readings}
                    alerts={alerts.data?.alerts || []}
                    scope={dashboard.data?.report_scope}
                    userEmail={user?.email}
                    loading={(history.loading && !history.data) || (alerts.loading && !alerts.data)}
                  />
                  <MonitoringScope />
                </>
              )}
              {showHistory && (
                <SensorHistoryPanel
                  node={node}
                  history={history}
                  metric={metric}
                  onMetricChange={setMetric}
                  canExport={!!user}
                  onExportJson={exportReadings}
                />
              )}
              {showAlerts && (
                <section className="live-panel">
                  <h2>Peringatan · {node.name}</h2>
                  {alerts.error ? (
                    <DataState error={alerts.error} retry={alerts.refresh} />
                  ) : alerts.loading && !alerts.data ? (
                    <DataState loading />
                  ) : !alerts.data?.alerts.length ? (
                    <p>Belum ada peringatan tersimpan untuk node ini.</p>
                  ) : (
                    <ul className="live-alerts">
                      {alerts.data.alerts.map((alert) => (
                        <li key={alert.id}>
                          <div>
                            <strong>
                              {metricLabels[alert.metric]?.[0] || alert.metric}:{" "}
                              {alert.value.toLocaleString("id-ID", { maximumFractionDigits: 2 })}{" "}
                              {alert.unit}
                            </strong>
                            <p>
                              Ambang{" "}
                              {alert.threshold.toLocaleString("id-ID", {
                                maximumFractionDigits: 2,
                              })}{" "}
                              {alert.unit} · {dateLabel(alert.created_at)}
                            </p>
                          </div>
                          {alert.acknowledged_at ? (
                            <span className="live-tag">Sudah ditinjau</span>
                          ) : (
                            canAcknowledgeAlerts && (
                              <button
                                className="live-button secondary"
                                disabled={ackBusy}
                                onClick={() => acknowledgeAlert(alert.id)}
                              >
                                Tandai ditinjau
                              </button>
                            )
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {notice && <p role="alert">{notice}</p>}
                </section>
              )}
              {mode === "report" && (
                <p className="live-notice">
                  Ekspor menyertakan cakupan waktu dan batas penggunaan data. Penilaian ESG
                  memerlukan bukti lain serta pemeriksaan sesuai metodologi yang digunakan.
                </p>
              )}
            </>
          ) : (
            <DataState empty="Node tidak ditemukan atau aksesnya sudah dicabut." />
          )}
        </>
      )}
    </section>
  );
}
