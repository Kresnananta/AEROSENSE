import { filledGrid, sample, type Grid } from "@/lib/heatGrid";
import { useEffect, useRef, useState } from "react";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";
import { Link, useSearchParams } from "react-router-dom";
import {
  CloudSun,
  Wind,
  Sprout,
  Flame,
  Waves,
  Activity,
  RefreshCw,
  ArrowUpRight,
  ArrowRight,
  MapPin,
  ShieldCheck,
  ChevronDown,
  Clock3,
  TriangleAlert,
} from "@/components/ui/aeroIcons";
import { useLiveData } from "@/hooks/useLiveData";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { WeatherOutlook, QuakeHazardPanel } from "@/components/weather/WeatherOutlook";
import { useScrollEdges } from "@/hooks/useScrollEdges";
import { useDayPeriod } from "@/hooks/useDayPeriod";
import { useAuth } from "@/hooks/useAuth";
import { DataState } from "@/components/shared/DataState";
import { DisasterNews } from "@/components/environment/DisasterNews";
import { SoilHistory } from "@/components/environment/SoilHistory";
import { SensorHistoryPanel } from "@/components/live/SensorHistoryPanel";
import {
  dateLabel,
  metricLabels,
  type EnvironmentResponse,
  type LiveNode,
  type Reading,
} from "@/types/live.types";
import "@/styles/insights.css";
import { Atmosphere, ConditionScene } from "@/components/environment/ConditionScene";
import {
  conditionScene,
  environmentHighlights,
  riverDayLabel,
  sensorSummary,
} from "@/lib/environmentPresentation";
import { distanceKm, distanceLabel, validPoint, type GeoPoint } from "@/lib/nearbyNodes";

const categories = [
  { id: "weather", label: "Cuaca", icon: CloudSun },
  { id: "air_quality", label: "Udara", icon: Wind },
  { id: "soil", label: "Tanah", icon: Sprout },
  { id: "fire", label: "Titik panas", icon: Flame },
  { id: "flood", label: "Sungai", icon: Waves },
  { id: "earthquake", label: "Gempa", icon: Activity },
  { id: "disasters", label: "Bencana", icon: TriangleAlert },
];
const periodLabel: Record<string, string> = {
  current: "Estimasi wilayah",
  forecast: "Prakiraan",
  monitoring: "Pantauan satelit 24 jam",
  reference: "Catatan sumber",
};

export function EnvironmentPage({ compact = false }: { compact?: boolean }) {
  const Heading = compact ? "h2" : "h1";
  const { user, isLoading: authLoading } = useAuth();
  const hubRef = useRef<HTMLElement>(null);
  const dashboard = useLiveData<{ nodes: LiveNode[] }>(
    `/v1/dashboard?account=${encodeURIComponent(user?.id || "guest")}`,
    60000,
  );
  const dayPeriod = useDayPeriod();
  const nodes = dashboard.data?.nodes || [];
  const [params, setParams] = useSearchParams();
  const [airMetric, setAirMetric] = useState("pm25_ug_m3");
  const { rail: topicRail, ref: topics, edges: topicEdges } = useScrollEdges(categories.length);
  const [locationMode, setLocationMode] = useState<"node" | "device">("node");
  const [userPoint, setUserPoint] = useState<GeoPoint | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const selectedNode = nodes.find((n) => n.id === params.get("node_id")) || nodes[0];
  const nearest =
    userPoint && nodes.length
      ? nodes
          .filter(validPoint)
          .map((candidate) => ({
            node: candidate,
            distance: distanceKm(userPoint, candidate),
          }))
          .sort((a, b) => a.distance - b.distance)[0]
      : null;
  const node = selectedNode;
  const activePoint =
    locationMode === "device" && userPoint
      ? userPoint
      : node && validPoint(node)
        ? node
        : null;
  const envUrl =
    locationMode === "device" && userPoint
      ? `/v1/environment?lat=${userPoint.latitude.toFixed(4)}&lng=${userPoint.longitude.toFixed(4)}`
      : node
        ? `/v1/environment?node_id=${encodeURIComponent(node.id)}`
        : null;
  const { data: liveData, error, loading, refresh } = useLiveData<EnvironmentResponse>(envUrl, 60000);
  const lastDataRef = useRef<{ url: string | null; data: EnvironmentResponse } | null>(null);
  useEffect(() => {
    if (liveData) lastDataRef.current = { url: envUrl, data: liveData };
  }, [envUrl, liveData]);
  const data =
    liveData ?? (lastDataRef.current?.url === envUrl ? lastDataRef.current.data : null);
  const category = categories.some((c) => c.id === params.get("topic"))
    ? params.get("topic")!
    : "weather";
  const airHistory = useLiveData<{ readings: Reading[]; detail?: "simple" | "model" }>(
    !compact && category === "air_quality" && node && locationMode === "node"
      ? `/v1/history?node_id=${encodeURIComponent(node.id)}&account=${encodeURIComponent(user?.id || "guest")}`
      : null,
    60000,
  );
  useGsapReveal(hubRef, [category, node?.id, Boolean(data)]);
  const pageLoading = authLoading || dashboard.loading || (!!envUrl && loading);
  useEffect(() => {
    const row = topicRail;
    const active = row?.querySelector('[aria-pressed="true"]');
    if (!row || !active) return;
    const tab = active.getBoundingClientRect();
    const strip = row.getBoundingClientRect();
    if (tab.left < strip.left) row.scrollLeft += tab.left - strip.left;
    if (tab.right > strip.right) row.scrollLeft += tab.right - strip.right;
  }, [category, topicRail]);
  const insights = data?.insights || [];
  const important =
    insights.find(
      (i) => i.category === "air_quality" && ["warning", "danger"].includes(i.tone) && i.available,
    ) ||
    insights.find((i) => i.category === "weather" && i.available) ||
    insights.find((i) => i.available && i.period !== "reference") ||
    insights[0];
  const selected = compact ? important : insights.find((i) => i.category === category);
  const facts = data?.facts || data?.providers.flatMap((p) => p.facts) || [];
  const selectedFacts = facts.filter(
    (f) =>
      f.category === (selected?.category || category) ||
      ((selected?.category || category) === "soil" && f.category === "soil_profile"),
  );
  const highlights = selected ? environmentHighlights(selected, facts) : [];
  const mapPoint = !compact && selected?.category === "air_quality" && activePoint ? activePoint : null;
  const mapQuery = mapPoint ? new URLSearchParams({
    layer: "pm25",
    south: String(mapPoint.latitude - 0.21),
    north: String(mapPoint.latitude + 0.21),
    west: String(mapPoint.longitude - 0.21),
    east: String(mapPoint.longitude + 0.21),
  }) : null;
  const mapAir = useLiveData<Grid>(mapQuery ? "/v1/heatmap?" + mapQuery : null, 600000, false);
  const weatherOutlook = useLiveData<{ current?: { is_day?: boolean | null } }>(
    activePoint
      ? `/v1/weather?lat=${activePoint.latitude.toFixed(3)}&lng=${activePoint.longitude.toFixed(3)}`
      : null,
    900000,
    false,
  );
  const grid = mapAir.data;
  const mapPm25 = mapPoint && grid
    ? sample(grid, filledGrid(grid.values), mapPoint.latitude, mapPoint.longitude)
    : null;
  const isDay = weatherOutlook.data?.current?.is_day ?? null;
  const effectiveDayPeriod =
    isDay === false ? "night" : isDay === true && dayPeriod === "night" ? "day" : dayPeriod;
  const scene = selected
    ? conditionScene(selected, facts, Date.now(), isDay)
    : "cloudy";
  const forecastSummary = selected?.category === "weather" && selected.period === "forecast";
  const forecastSummaryDay = forecastSummary && selected.valid_at
    ? new Date(selected.valid_at).toLocaleDateString("id-ID", { day: "numeric", month: "long", timeZone: "Asia/Jakarta" })
    : null;
  const weatherUnavailable = selected?.category === "weather" && !selected.available;
  const activeCategory = categories.find((c) => c.id === selected?.category);
  function updateParams(changes: Record<string, string>) {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([key, value]) => next.set(key, value));
    setParams(next, { replace: true });
  }
  function selectTopic(topic: string) {
    if (topic === category) return;
    updateParams({ topic });
  }

  useEffect(() => {
    if (compact || params.get("node_id") || !navigator.geolocation) return;
    let active = true;
    navigator.geolocation.getCurrentPosition(
      (result) => {
        if (!active) return;
        const point = {
          latitude: result.coords.latitude,
          longitude: result.coords.longitude,
          accuracy: result.coords.accuracy,
        };
        if (validPoint(point)) {
          setUserPoint(point);
          setLocationMode("device");
        }
      },
      () => {},
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 },
    );
    return () => {
      active = false;
    };
  }, [compact]);

  function requestDeviceLocation() {
    setLocationError("");
    if (!navigator.geolocation) {
      setLocationError("Peramban ini belum mendukung lokasi perangkat.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (result) => {
        const point = {
          latitude: result.coords.latitude,
          longitude: result.coords.longitude,
          accuracy: result.coords.accuracy,
        };
        setLocating(false);
        if (!validPoint(point)) {
          setLocationError("Koordinat belum terbaca. Coba lagi.");
          return;
        }
        setUserPoint(point);
        setLocationMode("device");
      },
      (locationFailure) => {
        setLocating(false);
        setLocationError(
          locationFailure.code === 1
            ? "Izin lokasi ditolak. Izinkan lokasi melalui pengaturan situs, lalu coba lagi."
            : locationFailure.code === 3
              ? "Lokasi belum ditemukan. Coba di area dengan sinyal lebih baik."
              : "Lokasi perangkat belum tersedia. Periksa layanan lokasi lalu coba lagi.",
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }
  const actions = (
    <div className="live-actions">
      <label className="sensor-select sensor-select--light">
        <MapPin size={15} aria-hidden="true" />
        <span className="sr-only">Acuan lokasi</span>
        <MonitoringSelect
          label="Acuan lokasi"
          value={locationMode === "device" ? "__device__" : node?.id || "__device__"}
          disabled={locating}
          onOpenChange={(open) => {
            if (open && typeof window !== "undefined" && window.scrollY > 40) {
              window.scrollTo({ top: 0, behavior: "auto" });
            }
          }}
          options={[
            { value: "__device__", label: "Lokasi saya" },
            ...nodes.map((n) => ({ value: n.id, label: n.name })),
          ]}
          onValueChange={(value) => {
            if (value === "__device__") {
              requestDeviceLocation();
              return;
            }
            setLocationMode("node");
            setLocationError("");
            updateParams({ node_id: value });
          }}
        />
      </label>
      {locating && <span className="sr-only" role="status">Mencari lokasi…</span>}
      <button
        className="live-icon-button"
        onClick={() => {
          if (locationMode === "device") requestDeviceLocation();
          refresh();
        }}
        disabled={loading || locating}
        aria-label="Perbarui informasi lingkungan"
      >
        <RefreshCw size={17} className={loading ? "refreshing" : ""} />
      </button>
    </div>
  );
  return (
    <section
      ref={hubRef}
      className={`environment-hub insights-hub ${compact ? "insights-compact" : ""}`}
      data-topic={category}
    >
      <header className="insights-heading">
        <div>
          <Heading>
            {locationMode === "device" && userPoint
              ? "Lingkungan di sekitar Anda"
              : node
                ? `Lingkungan di ${node.name}`
                : "Cuaca dan lingkungan"}
          </Heading>
          {!compact && ((locationMode === "device" && userPoint && node) || !node) && (
            <p>
              <MapPin size={15} aria-hidden="true" />
              {locationMode === "device" && userPoint && node
                ? `Sekitar Anda · acuan ${node.name}${nearest ? ` (${distanceLabel(nearest.distance)})` : ""}`
                : "Pilih titik sensor"}
            </p>
          )}
          {locationError && (
            <p className="environment-location-error" role="alert">
              {locationError}
            </p>
          )}
        </div>
        {compact && (
          <Link
            className="insight-text-link"
            to={node ? `/environment?node_id=${encodeURIComponent(node.id)}` : "/environment"}
          >
            Lihat prakiraan dan data wilayah <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        )}
      </header>
      {!compact && (
        <div className="environment-nav">
          {actions}
          <div className="scroll-vignette topic-vignette" {...topicEdges}>
            <div ref={topics} className="insight-topics" role="group" aria-label="Jenis informasi lingkungan">
              {categories.map((c) => (
                <button
                  key={c.id}
                  data-topic={c.id}
                  aria-pressed={category === c.id}
                  aria-label={c.label}
                  title={c.label}
                  onClick={() => selectTopic(c.id)}
                >
                  <c.icon size={17} aria-hidden="true" />
                  <span className="insight-topic-label">{c.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {!compact && category === "disasters" ? (
        <DisasterNews />
      ) : compact && !selected ? null : pageLoading && !data ? (
        <DataState loading />
      ) : (dashboard.error || error) && !data ? (
        <DataState
          error={dashboard.error || error}
          retry={() => {
            dashboard.refresh();
            refresh();
          }}
        />
      ) : !nodes.length ? (
        <div className="app-section-stack">
          <DataState
            empty={
              user
                ? "Belum ada titik sensor untuk akun ini."
                : "Belum ada titik sensor publik."
            }
          />
          {!user && (
            <Link className="insight-text-link" to="/login">
              Masuk untuk melihat node akun <ArrowUpRight size={16} />
            </Link>
          )}
        </div>
      ) : !selected ? (
        <DataState empty="Ringkasan belum siap. Coba perbarui beberapa saat lagi." />
      ) : (
        <>
          {error && (
            <p className="live-notice" role="alert">
              Pembaruan belum berhasil. Periksa waktu data di bawah.
            </p>
          )}
          <article
            key={selected.category}
            className={`insight-lead panel-${scene} tone-${selected.tone}`}
            data-day-period={effectiveDayPeriod}
            data-category={selected.category}
          >
            <Atmosphere />
            <div className="insight-message">
              <span className={`insight-status ${!selected.available ? "status-pending" : selected.period === "current" && !forecastSummary ? "status-estimate" : ""}`}>
                {forecastSummary ? "Ringkasan prakiraan" : selected.available ? periodLabel[selected.period] : "Menunggu pembaruan"}
              </span>
              <h2>{weatherUnavailable ? "Informasi cuaca belum tersedia" : forecastSummary ? "Perkiraan cuaca hari ini" : selected.title}</h2>
              {(selected.category !== "weather" || forecastSummary || weatherUnavailable) && (
                <p>{forecastSummary ? "Data cuaca saat ini belum tersedia. Ringkasan ini memakai prakiraan harian yang masih berlaku." : selected.body}</p>
              )}
              <div className="insight-action">
                <ArrowRight size={18} aria-hidden="true" />
                <strong>{selected.action}</strong>
              </div>
              {selected.valid_at && (
                <small className="insight-date">
                  <Clock3 size={13} aria-hidden="true" />
                  {selected.category === "flood" && selected.period === "forecast"
                    ? "Prakiraan harian"
                    : selected.period === "reference"
                    ? "Catatan sumber"
                    : selected.period === "forecast"
                      ? forecastSummary ? "Prakiraan untuk" : "Berlaku pada"
                      : "Waktu data"}{" "}
                  {selected.category === "flood" && selected.period === "forecast"
                    ? `${riverDayLabel(selected.valid_at)} UTC`
                    : forecastSummaryDay ?? dateLabel(selected.valid_at)}
                </small>
              )}
            </div>
            {highlights.length > 0 && (
              <dl className="panel-metrics">
                {highlights.map((h) => (
                  <div key={h.label}>
                    <dt>{h.label}</dt>
                    <dd>
                      {h.value}
                      <small>{h.unit}</small>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <ConditionScene scene={scene} muted={!selected.available} />
          </article>
          {!compact && selected.category === "air_quality" && node && locationMode === "node" && (
            <>
              {(() => {
                const latest = node.latest;
                const readable = !!latest?.reading_id && latest.quality?.invalid !== true;
                const fresh = readable && !latest.stale;
                const status = sensorSummary(node, node.rules);
                const actualMetrics = ["pm25_ug_m3", "tvoc_ppb", "temperature_c", "humidity_pct"] as const;
                return (
                  <section
                    data-reveal
                    className={`live-panel env-actual-card tone-${status.tone}`}
                    aria-labelledby="actual-air-heading"
                  >
                    <div className="live-heading">
                      <div>
                        <h3 id="actual-air-heading">Pembacaan sensor aktual</h3>
                        <p className="env-actual-sub">
                          {node.name} ({status.label})
                          {" · "}
                          {fresh
                            ? `diperbarui ${dateLabel(latest?.observed_at)}`
                            : readable
                              ? `data terakhir ${dateLabel(latest?.observed_at)}`
                              : "menunggu pembacaan terbaru"}
                        </p>
                      </div>
                      <Link className="panel-link" to={`/nodes/${encodeURIComponent(node.id)}`}>
                        Detail node
                        <ArrowUpRight size={15} aria-hidden="true" />
                      </Link>
                    </div>
                    <dl className="panel-metrics env-actual-metrics">
                      {actualMetrics.map((kunci) => {
                        const raw = readable ? latest?.metrics[kunci] : null;
                        const val =
                          typeof raw === "number" &&
                          Number.isFinite(raw) &&
                          (kunci === "temperature_c" || raw >= 0)
                            ? raw.toLocaleString("id-ID", { maximumFractionDigits: 1 })
                            : "—";
                        return (
                          <div key={kunci}>
                            <dt>{metricLabels[kunci][0]}</dt>
                            <dd className="tabular-nums">
                              {val}
                              <small>{metricLabels[kunci][1]}</small>
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  </section>
                );
              })()}
              <div data-reveal>
                <SensorHistoryPanel
                  node={node}
                  history={airHistory}
                  metric={airMetric}
                  onMetricChange={setAirMetric}
                  canExport={!!user && airHistory.data?.detail === "model"}
                  onExportJson={() => {
                    if (!airHistory.data?.readings.length) return;
                    const blob = new Blob(
                      [
                        JSON.stringify(
                          { node, readings: airHistory.data.readings },
                          null,
                          2,
                        ),
                      ],
                      { type: "application/json" },
                    );
                    const href = URL.createObjectURL(blob);
                    const link = document.createElement("a");
                    link.href = href;
                    link.download = `aerosense-riwayat-${node.id}.json`;
                    link.click();
                    URL.revokeObjectURL(href);
                  }}
                />
              </div>
            </>
          )}
          {mapPoint && (
            <div className="insight-map-comparison">
              <div>
                <strong>PM2.5 per jam di peta wilayah (API)</strong>
                <p>
                  {mapPm25 != null && Number.isFinite(mapPm25)
                    ? `${Math.round(Math.max(0, mapPm25))} µg/m³ · ${dateLabel(grid?.valid_at)}${grid?.stale ? " · Data tersimpan" : ""}`
                    : mapAir.loading
                      ? "Memuat estimasi peta wilayah…"
                      : "Estimasi peta wilayah dapat dibuka langsung di halaman Peta lingkungan."}
                </p>
              </div>
              <Link className="insight-text-link" to={node && locationMode === "node" ? `/sensor-map?overlay=pm25&node_id=${encodeURIComponent(node.id)}` : "/sensor-map?overlay=pm25"}>
                Buka peta PM2.5
                <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
            </div>
          )}
          {!compact && selected.category === "soil" && (
            <SoilHistory
              history={selectedFacts.find((f) => selected.fact_ids.includes(f.id))?.soil_history}
            />
          )}
          {!compact && (
            <div className="insight-secondary">
              {node && ["fire", "earthquake"].includes(category) && (
                <Link
                  className="insight-text-link"
                  to={`/sensor-map?layer=events&event_type=${category}&node_id=${encodeURIComponent(node.id)}`}
                >
                  <MapPin size={16} />
                  {data?.event_layers?.some((layer) => layer.category === category && layer.event_count > 0)
                    ? "Lihat lokasi di peta"
                    : "Lihat cakupan di peta"}
                  <ArrowUpRight size={15} />
                </Link>
              )}
              <Link
                className="live-button"
                to={`/aerobot?question=${encodeURIComponent(`Jelaskan kondisi ${activeCategory?.label.toLowerCase()} ${locationMode === "device" ? `di sekitar lokasi saya dengan node acuan ${node?.name || "terdekat"}` : `di sekitar titik ${node?.name || "robot"}`} dari informasi publik terbaru.`)}`}
              >
                Tanya AERO-BOT
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </div>
          )}
        </>
      )}
      {!compact && category === "weather" && (
        <WeatherOutlook
          fallbackFacts={locationMode === "node" ? facts : undefined}
          place={locationMode === "device" && userPoint ? "lokasi Anda" : node?.name}
          point={locationMode === "device" && userPoint ? userPoint : node && validPoint(node) ? node : undefined}
        />
      )}
      {!compact && category === "fire" && <DisasterNews lockedFilter="Karhutla" />}
      {!compact && category === "flood" && <DisasterNews lockedFilter="Banjir" />}
      {!compact && category === "earthquake" && (
        <>
          <QuakeHazardPanel />
          <DisasterNews lockedFilter="gempa-longsor" />
        </>
      )}
      {selected && (
        <>
          {!compact && (
            <details id="rincian-lingkungan" className="insight-disclosure">
              <summary>
                <span>Rincian {activeCategory?.label.toLowerCase()}</span>
                <ChevronDown size={18} />
              </summary>
              <div className="insight-detail-body">
                {(() => {
                  const visibleFacts = selectedFacts.filter(
                    (f) => !/Kode kondisi cuaca \(WMO\)/i.test(f.label),
                  );
                  if (!visibleFacts.length) {
                    return <p>Belum ada rincian untuk kategori ini.</p>;
                  }
                  const uniqueSources = Array.from(
                    new Map(
                      visibleFacts.map((f) => [f.source, { name: f.source, url: f.source_url }]),
                    ).values(),
                  );
                  const latestTime = visibleFacts.find((f) => f.valid_at)?.valid_at;
                  return (
                    <>
                      <dl className="insight-fact-list">
                        {visibleFacts.map((f) => (
                          <div key={f.id}>
                            <dt>
                              {f.label}
                              {f.stale && <small>Data lama</small>}
                            </dt>
                            <dd>
                              <strong>
                                {typeof f.value === "number"
                                  ? f.value.toLocaleString("id-ID", {
                                      maximumFractionDigits: 2,
                                    })
                                  : f.value}
                                {f.unit ? <small> {f.unit}</small> : null}
                              </strong>
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <div className="insight-fact-footer">
                        {latestTime && <span>Diperbarui {dateLabel(latestTime)}</span>}
                        {uniqueSources.map((src) => (
                          <a
                            key={src.name}
                            href={/^https:\/\//.test(src.url) ? src.url : undefined}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {src.name}
                            <ArrowUpRight size={12} />
                          </a>
                        ))}
                      </div>
                    </>
                  );
                })()}
              </div>
            </details>
          )}
          <details className="insight-disclosure credibility-section">
            <summary>
              <span>
                <ShieldCheck size={18} />
                Sumber & catatan
              </span>
              <ChevronDown size={18} />
            </summary>
            <div className="insight-detail-body">
              <p>
                {locationMode === "device" && userPoint
                  ? "Data wilayah dihitung langsung dari koordinat posisi Anda tanpa bergantung pada titik sensor."
                  : "Data wilayah mengikuti koordinat titik yang dipilih."}
              </p>
              {category === "air_quality" && (
                <p>
                  Perhitungan AQI (ISPU) mengikuti standar{" "}
                  <a
                    href="https://peraturan.bpk.go.id/Details/163466/permen-lhk-no-14-tahun-2020"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Permen LHK No. 14 Tahun 2020
                  </a>{" "}
                  berdasarkan konsentrasi partikel halus PM2.5.
                </p>
              )}
              <ul className="insight-source-list">
                {(() => {
                  const categoryProviders = (data?.providers || []).filter((p) =>
                    p.facts.some((f) => f.category === category),
                  );
                  const visibleProviders = categoryProviders.length
                    ? categoryProviders
                    : data?.providers || [];
                  return visibleProviders.map((p) => {
                    const f = p.facts.find((fact) => fact.category === category) || p.facts[0];
                    return (
                      <li key={p.provider}>
                        <div>
                          {f && /^https:\/\//.test(f.source_url) ? (
                            <a href={f.source_url} target="_blank" rel="noreferrer">
                              {f.source}
                              <ArrowUpRight size={13} />
                            </a>
                          ) : (
                            <strong>{p.provider.replace(/_/g, " ")}</strong>
                          )}
                          <small>
                            {p.last_error ||
                              (p.facts.length ? "Terhubung ke sumber" : "Belum ada data yang sesuai")}
                          </small>
                          <small>
                            {p.facts.some((fact) => fact.stale)
                              ? "Sebagian data melewati masa berlaku"
                              : p.facts.length
                                ? "Data masih dalam masa berlaku sumber"
                                : "Belum ada fakta yang tersedia"}
                          </small>
                        </div>
                        <span>
                          Terakhir dicoba {dateLabel(p.last_attempt_at)}
                          <small>Jadwal berikutnya {dateLabel(p.refresh_after)}</small>
                        </span>
                      </li>
                    );
                  });
                })()}
              </ul>
              {category === "fire" && (
                <p>
                  Titik panas belum memastikan kebakaran. Cakupan pemantauan titik panas 50 km dari titik node.
                </p>
              )}
              {category === "flood" && <p>Debit sungai bukan peringatan banjir.</p>}
              {category === "earthquake" && <p>Cakupan gempa 300 km dari titik node.</p>}
              <p>
                Lokasi acuan data: {data?.area.latitude}, {data?.area.longitude}
                {locationMode === "device" && userPoint
                  ? " (koordinat perangkat Anda)"
                  : ""}
                .
              </p>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
