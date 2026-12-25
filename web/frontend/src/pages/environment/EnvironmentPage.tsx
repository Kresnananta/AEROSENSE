import { useEffect, useRef, useState } from "react";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";
import { Link, useSearchParams } from "react-router-dom";
import {
  CloudSun,
  Wind,
  Flame,
  Activity,
  Waves,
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
import { FireHazardPanel } from "./FireHazardPanel";
import { useScrollEdges } from "@/hooks/useScrollEdges";
import { useDayPeriod } from "@/hooks/useDayPeriod";
import { useAuth } from "@/hooks/useAuth";
import { DataState } from "@/components/shared/DataState";
import { DisasterNews } from "@/components/environment/DisasterNews";
import { SensorHistoryPanel } from "@/components/live/SensorHistoryPanel";
import {
  dateLabel,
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
  type Scene,
} from "@/lib/environmentPresentation";
import type { WeatherOutlook as OutlookType } from "@/types/weather.types";
import { weatherSceneForPeriod } from "@/lib/timeOfDay";


import { distanceKm, distanceLabel, validPoint, type GeoPoint } from "@/lib/nearbyNodes";
const wxPoint = (
  mode: "node" | "device",
  userPt: GeoPoint | null,
  nodeObj: LiveNode | undefined,
): { latitude: number; longitude: number } | null => {
  if (mode === "device" && userPt) return userPt;
  if (nodeObj && validPoint(nodeObj)) return nodeObj;
  return null;
};

function safeSourceUrl(rawUrl?: string, sourceName = ""): string | undefined {
  const url = (rawUrl || "").trim();
  if (/api\.bmkg\.go\.id\/publik\/prakiraan-cuaca/i.test(url) || /bmkg\.go\.id\/publik\/cuaca/i.test(url)) {
    const m = url.match(/(\d{2}\.\d{2}\.\d{2}\.\d{4})/);
    return m ? `https://www.bmkg.go.id/cuaca/prakiraan-cuaca/${m[1]}` : "https://www.bmkg.go.id/cuaca/prakiraan-cuaca";
  }
  if (/data\.bmkg\.go\.id\/DataMKG/i.test(url) || /bmkg.*gempa/i.test(sourceName)) {
    return "https://www.bmkg.go.id/gempabumi/gempabumi-m5";
  }
  if (/firms\.modaps\.eosdis\.nasa\.gov\/api/i.test(url) || /firms/i.test(sourceName)) {
    return "https://firms.modaps.eosdis.nasa.gov/map/";
  }
  if (/api\.open-meteo\.com/i.test(url) || /open-meteo\.com\/en\/docs/i.test(url)) {
    return "https://open-meteo.com/en/licence";
  }
  return /^https:\/\//.test(url) ? url : undefined;
}


function safeSourceUrl(rawUrl?: string, sourceName = ""): string | undefined {
  const url = (rawUrl || "").trim();
  if (/api\.bmkg\.go\.id\/publik\/prakiraan-cuaca/i.test(url) || /bmkg\.go\.id\/publik\/cuaca/i.test(url)) {
    const m = url.match(/(\d{2}\.\d{2}\.\d{2}\.\d{4})/);
    return m ? `https://www.bmkg.go.id/cuaca/prakiraan-cuaca/${m[1]}` : "https://www.bmkg.go.id/cuaca/prakiraan-cuaca";
  }
  if (/data\.bmkg\.go\.id\/DataMKG/i.test(url) || /bmkg.*gempa/i.test(sourceName)) {
    return "https://www.bmkg.go.id/gempabumi/gempabumi-m5";
  }
  if (/firms\.modaps\.eosdis\.nasa\.gov\/api/i.test(url) || /firms/i.test(sourceName)) {
    return "https://firms.modaps.eosdis.nasa.gov/map/";
  }
  if (/api\.open-meteo\.com/i.test(url) || /open-meteo\.com\/en\/docs/i.test(url)) {
    return "https://open-meteo.com/en/licence";
  }
  return /^https:\/\//.test(url) ? url : undefined;
}

const categories = [
  { id: "weather", label: "Cuaca", icon: CloudSun },
  { id: "air_quality", label: "Udara", icon: Wind },
  { id: "fire", label: "Titik panas", icon: Flame },
  { id: "earthquake", label: "Gempa", icon: Activity },
  { id: "marine", label: "Gelombang", icon: Waves },
  { id: "disasters", label: "Bencana", icon: TriangleAlert },
];
const periodLabel: Record<string, string> = {
  current: "Estimasi wilayah",
  forecast: "Prakiraan",
  monitoring: "Pantauan satelit 24 jam",
  reference: "Catatan sumber",
};

function normalizeFireTitle(title?: string | null): string {
  const raw = (title ?? "").trim();
  if (/^tidak ada titik panas (?:tercatat|terdekat|dalam cakupan)[.!]?$/i.test(raw)) {
    return "Tidak ada titik panas di area ini";
  }
  return raw;
}

function normalizeQuakeTitle(title: string | null | undefined, facts: EnvironmentResponse["facts"]): string {
  const raw = (title ?? "").trim();
  const quakeCount = (facts || []).filter(
    (f) => f.category === "earthquake" && f.kind === "event" && !f.stale && Boolean(f.valid_at),
  ).length;
  if (/^ada catatan gempa di sekitar wilayah[.!]?$/i.test(raw) && quakeCount > 0) {
    return `${quakeCount.toLocaleString("id-ID")} gempa di sekitar wilayah`;
  }
  if (/^tidak ada catatan gempa dalam cakupan[.!]?$/i.test(raw)) {
    return "Tidak ada gempa di area ini";
  }
  return raw;
}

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
  void activePoint;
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
  const mapPoint = null as { latitude: number; longitude: number } | null;
  const mapQuery = null as string | null;
  const mapAir = { data: null as { valid_at?: string | null; values?: unknown } | null, loading: false, error: null };
  const grid = mapAir.data;
  const mapPm25: number | null =
    !compact &&
    selected?.category === "air_quality" &&
    node?.latest?.reading_id &&
    node.latest.quality?.invalid !== true &&
    !node.latest.stale &&
    typeof node.latest.metrics?.pm25_ug_m3 === "number" &&
    Number.isFinite(node.latest.metrics.pm25_ug_m3)
      ? node.latest.metrics.pm25_ug_m3
      : null;
  const wxTarget = wxPoint(locationMode, userPoint, node);
  const wxUrl =
    !compact && category === "weather" && wxTarget
      ? `/v1/weather?lat=${wxTarget.latitude.toFixed(4)}&lng=${wxTarget.longitude.toFixed(4)}`
      : null;
  const weatherOutlook = useLiveData<OutlookType>(wxUrl, 900000, false);
  const liveWxCurrent = weatherOutlook.data && !weatherOutlook.data.stale ? weatherOutlook.data.current : null;
  void mapPoint;
  void mapQuery;
  void grid;
  void mapPm25;
  const isDay = liveWxCurrent?.is_day ?? null;
  const effectiveDayPeriod =
    isDay === false ? "night" : isDay === true && dayPeriod === "night" ? "day" : dayPeriod;
  const scene: Scene =
    !compact && selected?.category === "weather" && liveWxCurrent
      ? (weatherSceneForPeriod({
          icon: liveWxCurrent.icon,
          code: liveWxCurrent.code,
          period: effectiveDayPeriod,
          isDay,
        }) as Scene)
      : selected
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
      {!compact && category === "marine" ? (
        <div className="marine-section-stack">
          <article
            className="insight-lead marine-hero"
            data-day-period={effectiveDayPeriod}
            data-category="marine"
          >
            <Atmosphere />
            <div className="insight-message">
              <span className="insight-status">Prakiraan maritim 3 hari</span>
              <h2>Gelombang laut di perairan Jawa Timur</h2>
              <p>
                Tinggi, periode, dan arah gelombang perairan Indonesia (BMKG Maritim primer, Open-Meteo cadangan).
              </p>
              <div className="insight-action">
                <ArrowRight size={18} aria-hidden="true" />
                <strong>Cek kategori gelombang sebelum aktivitas melaut atau pesisir.</strong>
              </div>
            </div>
            <ConditionScene scene="marine" />
          </article>
          <MarineWavePanel defaultOpen />
        </div>
      ) : !compact && category === "disasters" ? (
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
            {!compact && selected.category === "air_quality" && node ? (() => {
              const latest = node.latest;
              const readable = !!latest?.reading_id && latest.quality?.invalid !== true;
              const fresh = readable && !latest.stale;
              const st = sensorSummary(node, node.rules);
              const pmVal = readable && typeof latest?.metrics?.pm25_ug_m3 === "number" && Number.isFinite(latest.metrics.pm25_ug_m3) ? latest.metrics.pm25_ug_m3 : null;
              const tvocVal = readable && typeof latest?.metrics?.tvoc_ppb === "number" && Number.isFinite(latest.metrics.tvoc_ppb) ? latest.metrics.tvoc_ppb : null;
              const tempVal = readable && typeof latest?.metrics?.temperature_c === "number" && Number.isFinite(latest.metrics.temperature_c) ? latest.metrics.temperature_c : null;
              const humVal = readable && typeof latest?.metrics?.humidity_pct === "number" && Number.isFinite(latest.metrics.humidity_pct) ? latest.metrics.humidity_pct : null;
              return (
                <>
                  <div className="insight-message">
                    <span className={`insight-status ${!fresh ? "status-pending" : ""}`}>
                      {fresh ? "Pembacaan sensor langsung" : "Menunggu data sensor"}
                    </span>
                    <h2>{fresh ? st.title : "Sensor udara belum aktif"}</h2>
                    <p>
                      {fresh
                        ? `Data fisik langsung dari ${node.name}.`
                        : `Hub udara hanya menampilkan pembacaan sensor asli ${node.name}. Fallback Open-Meteo tersedia di Peta lingkungan.`}
                    </p>
                    <div className="insight-action">
                      <ArrowRight size={18} aria-hidden="true" />
                      <strong>{fresh ? (st.body || "Pantau tren kualitas udara di riwayat sensor.") : "Periksa koneksi node atau buka Peta lingkungan untuk estimasi wilayah."}</strong>
                    </div>
                    {latest?.observed_at && (
                      <small className="insight-date">
                        <Clock3 size={13} aria-hidden="true" />
                        {fresh ? "Diperbarui" : "Data terakhir"} {dateLabel(latest.observed_at)}
                      </small>
                    )}
                  </div>
                  <dl className="panel-metrics">
                    <div>
                      <dt>PM2.5 sensor</dt>
                      <dd>{pmVal != null ? pmVal.toLocaleString("id-ID", { maximumFractionDigits: 1 }) : "—"}<small>µg/m³</small></dd>
                    </div>
                    <div>
                      <dt>TVOC</dt>
                      <dd>{tvocVal != null ? tvocVal.toLocaleString("id-ID", { maximumFractionDigits: 1 }) : "—"}<small>ppb</small></dd>
                    </div>
                    <div>
                      <dt>Suhu sensor</dt>
                      <dd>{tempVal != null ? tempVal.toLocaleString("id-ID", { maximumFractionDigits: 1 }) : "—"}<small>°C</small></dd>
                    </div>
                    <div>
                      <dt>Kelembapan</dt>
                      <dd>{humVal != null ? humVal.toLocaleString("id-ID", { maximumFractionDigits: 1 }) : "—"}<small>%</small></dd>
                    </div>
                  </dl>
                  <ConditionScene scene={scene} muted={!fresh} />
                </>
              );
            })() : (
              <>
                <div className="insight-message">
                  <span className={`insight-status ${!selected.available ? "status-pending" : selected.period === "current" && !forecastSummary ? "status-estimate" : ""}`}>
                    {forecastSummary ? "Ringkasan prakiraan" : selected.available ? periodLabel[selected.period] : "Menunggu pembaruan"}
                  </span>
                  <h2>
                    {weatherUnavailable
                      ? "Informasi cuaca belum tersedia"
                      : !compact && selected.category === "weather" && liveWxCurrent
                        ? liveWxCurrent.label
                        : forecastSummary
                          ? "Perkiraan cuaca hari ini"
                          : selected.category === "fire"
                            ? normalizeFireTitle(selected.title)
                            : selected.category === "earthquake"
                              ? normalizeQuakeTitle(selected.title, selectedFacts)
                              : selected.title}
                  </h2>
                  {(selected.category !== "weather" || forecastSummary || weatherUnavailable) && (
                    <p>{forecastSummary ? "Data cuaca saat ini belum tersedia. Ringkasan ini memakai prakiraan harian yang masih berlaku." : selected.body}</p>
                  )}
                  <div className="insight-action">
                    <ArrowRight size={18} aria-hidden="true" />
                    <strong>
                      {!compact && selected.category === "weather" && liveWxCurrent
                        ? ["drizzle", "rain", "heavy-rain", "thunder"].includes(liveWxCurrent.icon)
                          ? "Siapkan payung atau jas hujan saat beraktivitas di luar."
                          : liveWxCurrent.temperature != null && liveWxCurrent.temperature >= 32
                            ? "Pilih tempat teduh dan cukupi air minum saat beraktivitas di luar."
                            : "Pantau prakiraan per jam di bawah sebelum beraktivitas di luar."
                        : selected.action}
                    </strong>
                  </div>
                  {(selected.category === "weather" && weatherOutlook.data?.valid_at
                    ? weatherOutlook.data.valid_at
                    : selected.valid_at) && (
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
                        ? `${riverDayLabel(selected.valid_at!)} UTC`
                        : forecastSummaryDay ??
                          dateLabel(
                            selected.category === "weather" && weatherOutlook.data?.valid_at
                              ? weatherOutlook.data.valid_at
                              : selected.valid_at!,
                          )}
                    </small>
                  )}
                </div>
                {(() => {
                  const displayHighlights =
                    !compact && selected.category === "weather" && liveWxCurrent
                      ? [
                          {
                            label: "Suhu wilayah",
                            value: liveWxCurrent.temperature != null ? String(Math.round(liveWxCurrent.temperature)) : "–",
                            unit: "°C",
                          },
                          {
                            label: "Kelembapan",
                            value: liveWxCurrent.humidity != null ? String(Math.round(liveWxCurrent.humidity)) : "–",
                            unit: "%",
                          },
                          {
                            label: "Angin",
                            value:
                              liveWxCurrent.wind != null
                                ? liveWxCurrent.wind.toLocaleString("id-ID", { maximumFractionDigits: 1 })
                                : "–",
                            unit: "km/jam",
                          },
                        ]
                      : highlights;
                  return displayHighlights.length > 0 ? (
                    <dl className="panel-metrics">
                      {displayHighlights.map((h) => (
                        <div key={h.label}>
                          <dt>{h.label}</dt>
                          <dd>
                            {h.value}
                            <small>{h.unit}</small>
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null;
                })()}
                <ConditionScene scene={scene} muted={!selected.available} />
              </>
            )}
          </article>
          {!compact && selected.category === "air_quality" && node && locationMode === "node" && (
            <>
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
                    ? `${Math.round(Math.max(0, mapPm25))} µg/m³ · ${dateLabel(grid?.valid_at)}${Boolean((grid as { stale?: boolean } | null)?.stale) ? " · Data tersimpan" : ""}`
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
          {!compact && (
            <div className="insight-secondary">
              {node && selected.category === "air_quality" && (
                <Link className="insight-text-link" to={`/nodes/${encodeURIComponent(node.id)}`}>
                  Detail node
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              )}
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
      {!compact && category === "fire" && (
        <>
          <FireHazardPanel />
          <DisasterNews lockedFilter="Karhutla" />
        </>
      )}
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
                            href={safeSourceUrl(src.url, src.name)}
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
                  const matchesCategoryProvider = (name: string) => {
                    if (category === "earthquake") return /bmkg/i.test(name) && !/weather|cuaca/i.test(name);
                    if (category === "fire") return /firms|viirs|nasa|fire|hotspot/i.test(name);
                    if (category === "soil") return /soil|tanah|isric/i.test(name);
                    if (category === "flood") return /flood|glofas|banjir|river/i.test(name);
                    if (category === "air_quality") return /air|cams|aq|pm|aerosense/i.test(name);
                    if (category === "weather") return /weather|cuaca/i.test(name) || (/bmkg/i.test(name) && !/quake|gempa/i.test(name));
                    return true;
                  };
                  const categoryProviders = (data?.providers || []).filter((p) => {
                    if (category === "earthquake") return /bmkg/i.test(p.provider) && !/weather|cuaca/i.test(p.provider);
                    return p.facts.some((f) => f.category === category) || matchesCategoryProvider(p.provider);
                  });
                  const strictCategoryProviders = categoryProviders.filter((p) =>
                    p.facts.some((f) => f.category === category),
                  );
                  const visibleProviders = strictCategoryProviders.length
                    ? (category === "earthquake"
                        ? strictCategoryProviders.filter((p) => /bmkg/i.test(p.provider))
                        : strictCategoryProviders)
                    : categoryProviders;
                  if (category === "fire" && visibleProviders.length === 0) {
                    return (
                      <li key="firms-fire-only">
                        <div>
                          <a href="https://firms.modaps.eosdis.nasa.gov/map/" target="_blank" rel="noreferrer">
                            NASA FIRMS (NOAA-21 VIIRS)
                            <ArrowUpRight size={13} />
                          </a>
                          <small>Deteksi anomali termal satelit (24 jam terakhir)</small>
                        </div>
                        <span>Mengikuti jadwal pembaruan NASA FIRMS</span>
                      </li>
                    );
                  }
                  if (category === "earthquake" && visibleProviders.length === 0) {
                    return (
                      <li key="bmkg-earthquake-only">
                        <div>
                          <a href="https://www.bmkg.go.id/gempabumi/gempabumi-m5" target="_blank" rel="noreferrer">
                            BMKG (Gempa M5,0+)
                            <ArrowUpRight size={13} />
                          </a>
                          <small>Sumber resmi tunggal untuk data gempa bumi Indonesia</small>
                        </div>
                        <span>Mengikuti jadwal pembaruan BMKG</span>
                      </li>
                    );
                  }
                  return visibleProviders.map((p) => {
                    const f = p.facts.find((fact) => fact.category === category) || p.facts[0];
                    return (
                      <li key={p.provider}>
                        <div>
                          {f && safeSourceUrl(f.source_url, f.source) ? (
                            <a href={safeSourceUrl(f.source_url, f.source)} target="_blank" rel="noreferrer">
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
                  Titik panas belum memastikan kebakaran. Cakupan pemantauan area sekitar 50 km dari titik acuan.
                </p>
              )}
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
