import { NodeStatus } from "./NodeStatus";
import { AeroMascot } from "@/components/environment/AeroMascot";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";
import {useRef, useState, useMemo} from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  CloudSun,
  Flame,
  MapPin,
  Radio,
  RefreshCw,
  Wind,
} from "@/components/ui/aeroIcons";
import { useAuth } from "@/hooks/useAuth";
import { useLiveData } from "@/hooks/useLiveData";
import { useScrollEdges } from "@/hooks/useScrollEdges";
import { useDayPeriod } from "@/hooks/useDayPeriod";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { MarineWavePanel } from "@/components/weather/MarineWavePanel";
import { DataState } from "@/components/shared/DataState";
import { AnimatedNumber } from "@/components/shared/AnimatedNumber";
import { ConditionScene } from "@/components/environment/ConditionScene";
import { conditionArtUrl } from "@/lib/conditionArt";
import {
  environmentHighlights,
  sensorSummary,
  type SensorRule,
} from "@/lib/environmentPresentation";
import { weatherSceneForPeriod } from "@/lib/timeOfDay";
import type { WeatherOutlook as WeatherOutlookData } from "@/types/weather.types";
import {
  dateLabel,
  metricLabels,
  type EnvironmentResponse,
  type LiveNode,
} from "@/types/live.types";
import "@/styles/insights.css";

const PILLARS = [
  { id: "weather", label: "Cuaca", icon: CloudSun, art: "partly-cloudy" },
  { id: "air_quality", label: "Udara", icon: Wind, art: "air" },
  { id: "fire", label: "Titik panas", icon: Flame, art: "fire" },
  { id: "earthquake", label: "Gempa", icon: Activity, art: "earthquake" },
] as const;

const TONE_RANK: Record<string, number> = {
  calm: 0,
  notice: 1,
  warning: 2,
  danger: 3,
  pending: -1,
};

const TONE_BADGE: Record<string, string> = {
  calm: "Baik",
  notice: "Pantau",
  warning: "Waspada",
  danger: "Bahaya",
  pending: "Menunggu",
};


export function SensorOverview() {
  const { user, isLoading } = useAuth();
  const dayPeriod = useDayPeriod();
  const rootRef = useRef<HTMLElement>(null);
  const dashboard = useLiveData<{ nodes: LiveNode[] }>(
    `/v1/dashboard?account=${encodeURIComponent(user?.id || "guest")}`,
  );
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState("");
  const [nodeSearchQuery, setNodeSearchQuery] = useState("");
  const nodes = dashboard.data?.nodes || [];
  const { ref: nodeRail, edges: nodeEdges } = useScrollEdges(nodes.length);
  const node =
    nodes.find((n) => n.id === params.get("node_id")) ||
    nodes.find((n) => n.id === selected) ||
    nodes[0];

  const rules = useLiveData<{ rules: SensorRule[] }>(
    node ? `/v1/rules?node_id=${encodeURIComponent(node.id)}` : null,
    60000,
  );
  const environment = useLiveData<EnvironmentResponse>(
    node
      ? `/v1/environment?node_id=${encodeURIComponent(node.id)}&account=${encodeURIComponent(user?.id || "guest")}`
      : null,
    60000,
  );
  const wxUrl =
    node &&
    typeof node.latitude === "number" &&
    Number.isFinite(node.latitude) &&
    typeof node.longitude === "number" &&
    Number.isFinite(node.longitude)
      ? `/v1/weather?lat=${node.latitude.toFixed(4)}&lng=${node.longitude.toFixed(4)}`
      : null;
  const weather = useLiveData<WeatherOutlookData>(wxUrl, 600000, false);
  const liveWx = weather.data && !weather.data.stale ? weather.data.current : null;
  const isNightMode = dayPeriod === "night" || liveWx?.is_day === false;

  useGsapReveal(rootRef, [node?.id, Boolean(dashboard.data), Boolean(environment.data)]);

  const ringkasanSensor = sensorSummary(node, rules.data?.rules || node?.rules);
  const insights = environment.data?.insights || [];
  const facts =
    environment.data?.facts || environment.data?.providers.flatMap((p) => p.facts) || [];

  const availableInsights = insights.filter((i) => i.available && i.period !== "reference")
  const worstInsight = availableInsights.reduce<(typeof availableInsights)[number] | null>(
    (worst, item) => {
      if (!worst) return item;
      return (TONE_RANK[item.tone] ?? 0) > (TONE_RANK[worst.tone] ?? 0) ? item : worst;
    },
    null,
  );

  const sensorRank = TONE_RANK[ringkasanSensor.tone] ?? -1;
  const envRank = worstInsight ? (TONE_RANK[worstInsight.tone] ?? 0) : -1;
  const overallRank = Math.max(sensorRank, envRank);
  const overallTone =
    overallRank >= 3
      ? "danger"
      : overallRank === 2
        ? "warning"
        : overallRank === 1
          ? "notice"
          : overallRank === 0
            ? "calm"
            : "pending";

  const pembacaan = node?.latest;
  const adaPembacaan = !!pembacaan?.reading_id;
  const dataKedaluwarsa = adaPembacaan && pembacaan.stale;
  const pembacaanTidakValid = adaPembacaan && pembacaan.quality?.invalid === true;
  const dataTerkini = adaPembacaan && !dataKedaluwarsa && !pembacaanTidakValid;
  const waktuPembacaanTerakhir = pembacaan?.observed_at || pembacaan?.received_at;

  const pose =
    overallTone === "danger"
      ? "alert"
      : overallTone === "warning" || overallTone === "pending"
        ? "watch"
        : "calm";

  const judulUtama = !node
    ? "Node belum tersedia."
    : overallTone === "danger"
      ? "Lingkungan perlu kewaspadaan tinggi"
      : overallTone === "warning"
        ? "Sebagian kondisi perlu perhatian"
        : overallTone === "notice"
          ? "Lingkungan terpantau wajar"
          : overallTone === "calm"
            ? "Kondisi lingkungan terpantau baik"
            : !adaPembacaan
              ? "Menunggu data lingkungan"
              : "Data lingkungan sebagian tertunda";

  const saranTindakan =
    overallTone === "danger"
      ? worstInsight && (TONE_RANK[worstInsight.tone] ?? 0) > sensorRank
        ? worstInsight.action
        : "Tetap di dalam ruangan dan pakai masker KN95/N95 bila harus keluar."
      : overallTone === "warning"
        ? worstInsight && (TONE_RANK[worstInsight.tone] ?? 0) > sensorRank
          ? worstInsight.action
          : "Kurangi aktivitas berat di luar ruangan dan pantau pembaruan berkala."
        : worstInsight?.available
          ? worstInsight.action
          : "Pantau kualitas udara, cuaca, tanah, sungai, titik panas, dan gempa dari satu ringkasan.";

  const kunciMetrik = ["pm25_ug_m3", "temperature_c", "humidity_pct"] as const;

  const visibleNodes = useMemo<LiveNode[]>(() => {
    const q = nodeSearchQuery.trim().toLowerCase();
    const list = Array.isArray(nodes) ? nodes : [];
    const sorted = [...list].sort((a, b) => {
      const aLat = typeof a.latitude === "number" ? a.latitude : Number.POSITIVE_INFINITY;
      const bLat = typeof b.latitude === "number" ? b.latitude : Number.POSITIVE_INFINITY;
      return aLat - bLat;
    });
    if (!q) return sorted.slice(0, 10);
    return sorted.filter((n) =>
      [n.name, n.id]
        .filter((v): v is string => typeof v === "string")
        .some((v) => v.toLowerCase().includes(q))
    );
  }, [nodes, nodeSearchQuery]);
  return (
    <section
      ref={rootRef}
      className="insights-hub sensor-overview"
      aria-labelledby="sensor-heading"
    >
      <header className="insights-heading">
        <div>
          <h1 id="sensor-heading">Ringkasan kualitas lingkungan</h1>
        </div>
        <button
          type="button"
          className="live-icon-button"
          onClick={() => {
            dashboard.refresh();
            rules.refresh();
            environment.refresh();
            weather.refresh();
          }}
          aria-label="Perbarui ringkasan lingkungan"
        >
          <RefreshCw
            size={17}
            className={dashboard.loading || environment.loading ? "refreshing" : ""}
          />
        </button>
      </header>

      {isLoading || (dashboard.loading && !dashboard.data) ? (
        <DataState loading />
      ) : dashboard.error ? (
        <DataState error={dashboard.error} retry={dashboard.refresh} />
      ) : (
        <>
          <article
            data-reveal
            className={`sensor-hero tone-${overallTone}${dataTerkini ? "" : " sensor-hero--unavailable"}`}
            data-day-period={dayPeriod}
          >
            <div className="sensor-hero-copy">
              <span className={`insight-status ${overallTone === "pending" ? "status-pending" : ""}`}>
                {overallTone === "pending" ? (
                  "Status lingkungan"
                ) : (
                  <>
                    Status: <strong>{TONE_BADGE[overallTone]}</strong>
                  </>
                )}
              </span>
              <h2 className="sensor-status-title">{judulUtama}</h2>
              <p className="sensor-recommendation">
                <ArrowRight size={17} aria-hidden="true" />
                <span>{saranTindakan}</span>
              </p>
              {adaPembacaan && !dataTerkini && (
                <div className="sensor-reading-time">
                  Pembacaan sensor terakhir ·{" "}
                  <time dateTime={waktuPembacaanTerakhir || undefined}>
                    {dateLabel(waktuPembacaanTerakhir)}
                  </time>
                </div>
              )}
              <div className="sensor-node-controls">
                {nodes.length > 0 && (
                  <label className="sensor-select">
                    <MapPin size={15} aria-hidden="true" />
                    <span className="sr-only">Pilih node AEROSENSE</span>
                    <MonitoringSelect
                      label="Pilih node AEROSENSE"
                      value={node?.id || ""}
                      options={visibleNodes.map((n: LiveNode) => ({ value: n.id, label: n.name }))}
                      onValueChange={(value) => {
                        setSelected(value);
                        const next = new URLSearchParams(params);
                        next.set("node_id", value);
                        setParams(next);
                      }}
                    />
                  </label>
                )}
                <Link
                  className="panel-link"
                  to={node ? `/nodes/${encodeURIComponent(node.id)}` : "/environment"}
                >
                  {node ? "Lihat detail sensor" : "Lihat cuaca dan lingkungan"}
                  <ArrowUpRight size={16} />
                </Link>
              </div>
            </div>

            {dataTerkini && (
              <dl className="panel-metrics sensor-key-metrics">
                {kunciMetrik.map((kunci) => {
                  const value = pembacaan?.metrics[kunci];
                  return (
                    <div key={kunci}>
                      <dt>{metricLabels[kunci][0]}</dt>
                      <dd className="tabular-nums">
                        {typeof value === "number" &&
                        Number.isFinite(value) &&
                        (kunci === "temperature_c" || value >= 0) ? (
                          <AnimatedNumber value={value} decimals={1} />
                        ) : (
                          "—"
                        )}
                        <small>{metricLabels[kunci][1]}</small>
                      </dd>
                    </div>
                  );
                })}
              </dl>
            )}

            {dataTerkini && (
              <footer className="sensor-panel-footer">
                <span>
                  <Radio size={13} aria-hidden="true" />
                  <time dateTime={waktuPembacaanTerakhir || undefined}>
                    {dateLabel(waktuPembacaanTerakhir)}
                  </time>
                </span>
              </footer>
            )}
            <ConditionScene scene="sensor" />
          </article>

          <section data-reveal className="env-pillar-section" aria-labelledby="pillars-heading">
            <div className="env-pillar-head">
              <div>
                <h2 id="pillars-heading">Kondisi lingkungan menyeluruh</h2>
                <p>{node?.name || "Lokasi pantau"}</p>
              </div>
              <Link
                className="insight-text-link"
                to={node ? `/environment?node_id=${encodeURIComponent(node.id)}` : "/environment"}
              >
                Buka Cuaca &amp; lingkungan
                <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
            </div>

            <div className="env-pillar-grid" data-day-period={isNightMode ? "night" : "day"}>
              {PILLARS.map(({ id, label, icon: Icon, art }) => {
                const insight = insights.find((item) => item.category === id);
                let pillarTone = insight?.available ? insight.tone : "pending";
                let highlight = insight ? environmentHighlights(insight, facts)[0] : undefined;
                let noteText = insight?.available ? insight.title : undefined;
                let cardArt: string = art;

                if (id === "weather" && liveWx) {
                  const period = isNightMode ? "night" : liveWx.is_day === true ? "day" : dayPeriod;
                  cardArt = weatherSceneForPeriod({
                    icon: liveWx.icon,
                    code: liveWx.code,
                    period,
                    isDay: liveWx.is_day,
                  });
                  if (liveWx.temperature != null) {
                    highlight = {
                      label: "Suhu saat ini",
                      value: String(Math.round(liveWx.temperature)),
                      unit: "°C",
                    };
                  }
                  noteText = liveWx.label;
                  if (["heavy-rain", "thunder"].includes(liveWx.icon)) {
                    pillarTone = "warning";
                  } else if (["drizzle", "rain"].includes(liveWx.icon)) {
                    pillarTone = "notice";
                  } else {
                    pillarTone = "calm";
                  }
                } else if (id === "weather") {
                  if (isNightMode) cardArt = "cloudy-night";
                } else if (id === "air_quality" && isNightMode) {
                  cardArt = "air-night";
                } else if (id === "fire" && isNightMode) {
                  cardArt = "fire-night";
                }

                if (id === "fire") {
                  const cleanFireNote = noteText?.trim() || "";
                  if (
                    /^tidak ada titik panas (?:tercatat|terdekat|dalam cakupan)[.!]?$/i.test(
                      cleanFireNote,
                    )
                  ) {
                    noteText = "Tidak ada titik panas di area ini";
                  }
                }

                if (id === "earthquake" && insight?.available) {
                  const nowMs = Date.now();
                  const quakeEvents = facts.filter(
                    (f) =>
                      f.category === "earthquake" &&
                      f.kind === "event" &&
                      !f.stale &&
                      Date.parse(f.fresh_until) > nowMs &&
                      Boolean(f.valid_at),
                  );
                  const quakeCount = quakeEvents.length;
                  const magMatch =
                    typeof quakeEvents[0]?.value === "string"
                      ? quakeEvents[0].value.match(/magnitudo\s+([\d.,]+)/i)
                      : null;
                  highlight = {
                    label: "Gempa di area sekitar",
                    value: quakeCount.toLocaleString("id-ID"),
                    unit: "kejadian",
                  };
                  noteText =
                    quakeCount > 0
                      ? magMatch
                        ? `${quakeCount.toLocaleString("id-ID")} gempa · maks M${magMatch[1]}`
                        : `${quakeCount.toLocaleString("id-ID")} gempa di area ini`
                      : "Tidak ada gempa di area ini";
                }

                const fallbackTitle = insight?.available
                  ? noteText || insight.title
                  : environment.loading
                    ? "Memuat…"
                    : "Menunggu pembaruan";

                return (
                  <Link
                    key={id}
                    to={`/environment?topic=${id}${node ? `&node_id=${encodeURIComponent(node.id)}` : ""}`}
                    className={`env-pillar-card tone-${pillarTone}`}
                    data-day-period={isNightMode ? "night" : "day"}
                    data-pillar={id}
                  >
                    <img
                      className="env-pillar-bg"
                      src={conditionArtUrl(cardArt)}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      decoding="async"
                    />
                    <div className="env-pillar-top">
                      <span className="env-pillar-title">
                        <Icon size={16} aria-hidden="true" />
                        {label}
                      </span>
                      <span className={`env-pillar-state tone-${pillarTone}`}>
                        {TONE_BADGE[pillarTone] || "Pantau"}
                      </span>
                    </div>
                    {highlight ? (
                      <>
                        <span className="env-pillar-value tabular-nums">
                          {highlight.value}
                          {highlight.unit && <small>{highlight.unit}</small>}
                        </span>
                        {((id === "weather" && liveWx) || insight?.available) && noteText && (
                          <small className="env-pillar-note">{noteText}</small>
                        )}
                      </>
                    ) : (
                      <span className="env-pillar-value is-text">{fallbackTitle}</span>
                    )}
                  </Link>
                );
              })}
            </div>
          </section>

          <div data-reveal className="overview-marine-slot">
            <MarineWavePanel
              variant="carousel"
              focusLat={node?.latitude ?? null}
              focusLng={node?.longitude ?? null}
            />
          </div>

          {nodes.length > 0 && (
            <div className="node-strip-group">
              <div className="node-strip-toolbar" style={{ gap: 8 }}>
                <input
                  type="search"
                  className="sensor-node-search__input"
                  value={nodeSearchQuery}
                  onChange={(e) => setNodeSearchQuery(e.target.value)}
                  placeholder="Cari node lain…"
                  aria-label="Cari perangkat node"
                />
                {nodeSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setNodeSearchQuery("")}
                    aria-label="Hapus pencarian node"
                    style={{
                      height: 36,
                      padding: "0 12px",
                      borderRadius: 999,
                      border: "1px solid #cddff0",
                      background: "#ffffff",
                      color: "#0b2342",
                      fontSize: "0.82rem",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    Hapus ×
                  </button>
                )}
              </div>
              {nodes.length > 1 && (
                <div data-reveal className="scroll-vignette" {...nodeEdges}>
                  <div ref={nodeRail} className="node-strip" aria-label="Status perangkat">
                    {visibleNodes.map((n: LiveNode) => (
                      <button
                        key={n.id}
                        type="button"
                        aria-pressed={n.id === node?.id}
                        onClick={() => {
                          setSelected(n.id);
                          const next = new URLSearchParams(params);
                          next.set("node_id", n.id);
                          setParams(next);
                        }}
                      >
                        <strong>{n.name}</strong>
                        <NodeStatus node={n} />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <aside data-reveal className={`aero-assist-bar assist-${overallTone}`}>
            <div className="aero-assist-bar-main">
              <div className="aero-assist-bar-visual">
                <AeroMascot pose={pose === "calm" ? "welcome" : pose} />
              </div>
              <div className="assist-copy">
                <h2>Butuh penjelasan cepat?</h2>
                <p>Tanyakan kondisi udara, cuaca, lingkungan, atau langkah aman di sekitar {node?.name || "sini"}.</p>
              </div>
            </div>
            <Link to="/aerobot" className="assist-link">
              Tanya AERO-BOT
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </aside>

          {node?.rules && node.rules.length > 0 && (
            <details className="insight-disclosure status-method">
              <summary>
                <span>Ambang status perangkat</span>
                <ChevronDown size={17} />
              </summary>
              <div className="insight-detail-body">
                {node.rules.map((r) => (
                  <p key={r.metric}>
                    {metricLabels[r.metric]?.[0] || r.metric}: waspada ≥ {r.high} {r.unit}
                    {r.danger_high != null ? ` · bahaya ≥ ${r.danger_high} ${r.unit}` : ""}
                  </p>
                ))}
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
