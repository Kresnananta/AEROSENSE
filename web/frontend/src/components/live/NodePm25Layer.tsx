import { useEffect, useMemo } from "react";
import { ImageOverlay, Marker, Pane } from "react-leaflet";
import { divIcon, type LatLngBoundsExpression } from "leaflet";
import type { LiveNode } from "@/types/live.types";
import { HEAT_LAYERS } from "./heatLayers";

export type NodeOverlayMetric = "pm25" | "temperature";

export interface NodePm25Info {
  source: string;
  valid_at: string | null;
  error?: string;
  count: number;
  unvalidated: number;
  faulty?: number;
  usedGruFallback?: boolean;
  fallback?: boolean;
  metric?: NodeOverlayMetric;
}

type SensorPoint = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  value: number;
  validated: boolean;
  faulty: boolean;
  gruEstimate: number | null;
  observedAt: string | null;
};

const MAX_RADIUS_KM = 3.5;
const CLUSTER_LINK_KM = 12;
const IDW_EPS_KM2 = 0.0004; // (~20 m)^2 — preserves local node readings while interpolating smoothly between neighbors
const IDW_HALF_POWER = 1.25; // p = 2.5 inverse-distance weighting

function escapeHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, s))));
}

function hexToRgb(hex: string): [number, number, number] {
  const v = hex.replace("#", "");
  return [
    parseInt(v.slice(0, 2), 16),
    parseInt(v.slice(2, 4), 16),
    parseInt(v.slice(4, 6), 16),
  ];
}

function colorForMetric(metric: NodeOverlayMetric, value: number): [number, number, number] {
  const stops = HEAT_LAYERS[metric].stops;
  if (value <= stops[0][0]) return hexToRgb(stops[0][1]);
  for (let i = 1; i < stops.length; i++) {
    const [v0, c0] = stops[i - 1];
    const [v1, c1] = stops[i];
    if (value <= v1) {
      const t = (value - v0) / (v1 - v0);
      const a = hexToRgb(c0);
      const b = hexToRgb(c1);
      return [
        Math.round(a[0] + (b[0] - a[0]) * t),
        Math.round(a[1] + (b[1] - a[1]) * t),
        Math.round(a[2] + (b[2] - a[2]) * t),
      ];
    }
  }
  return hexToRgb(stops[stops.length - 1][1]);
}

function cssForMetric(metric: NodeOverlayMetric, value: number) {
  const [r, g, b] = colorForMetric(metric, value);
  return `rgb(${r},${g},${b})`;
}

export function extractSensorPoints(nodes: LiveNode[], metric: NodeOverlayMetric): SensorPoint[] {
  const out: SensorPoint[] = [];
  const metricKey = metric === "temperature" ? "temperature_c" : "pm25_ug_m3";
  for (const n of nodes) {
    if (!Number.isFinite(n.latitude) || !Number.isFinite(n.longitude)) continue;
    const latest = n.latest;
    if (!latest?.reading_id || latest.stale || latest.quality?.invalid === true) continue;
    const raw =
      metric === "temperature" ? latest.metrics?.temperature_c : latest.metrics?.pm25_ug_m3;
    if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
    if (metric === "pm25" && raw < 0) continue;
    if (metric === "temperature" && (raw < -30 || raw > 65)) continue;
    const gru = latest.gru;
    const isFaulty =
      gru?.task === "fault_detection" &&
      Array.isArray(gru.suspect) &&
      gru.suspect.includes(metricKey);
    const estRaw = gru?.estimates?.[metricKey];
    const gruEstimate =
      typeof estRaw === "number" && Number.isFinite(estRaw) ? estRaw : null;
    out.push({
      id: n.id,
      name: n.name,
      lat: n.latitude,
      lng: n.longitude,
      value: raw,
      validated:
        metric === "temperature"
          ? true
          : n.pm25_validated === true || latest.pm25_validated === true,
      faulty: isFaulty,
      gruEstimate,
      observedAt: latest.observed_at || latest.received_at || null,
    });
  }
  return out;
}

export function hasFreshSensorMetric(nodes: LiveNode[], metric: NodeOverlayMetric): boolean {
  const points = extractSensorPoints(nodes, metric);
  return points.some((p) => !p.faulty || p.gruEstimate != null);
}

function selectOverlayPoints(points: SensorPoint[]): {
  surfacePoints: SensorPoint[];
  usedGruFallback: boolean;
} {
  const healthy = points.filter((p) => !p.faulty);
  const faulty = points.filter((p) => p.faulty);
  const surfacePoints: SensorPoint[] = [...healthy];
  let usedGruFallback = false;

  // Sensor anomali GRU dikecualikan dari permukaan IDW agar sensor sehat di sekitarnya
  // menutup area secara realistis. Jika tidak ada tetangga sehat dalam radius MAX_RADIUS_KM,
  // pakai estimasi rekonstruksi GRU (bila tersedia) sebagai cadangan.
  for (const f of faulty) {
    const hasHealthyNeighbor = healthy.some(
      (h) => haversineKm(f.lat, f.lng, h.lat, h.lng) <= MAX_RADIUS_KM,
    );
    if (!hasHealthyNeighbor && f.gruEstimate != null) {
      surfacePoints.push({
        ...f,
        value: f.gruEstimate,
        faulty: false,
      });
      usedGruFallback = true;
    }
  }
  return { surfacePoints, usedGruFallback };
}

function clusterPoints(points: SensorPoint[]): SensorPoint[][] {
  const clusters: SensorPoint[][] = [];
  const used = new Set<string>();
  for (const p of points) {
    if (used.has(p.id)) continue;
    const queue = [p];
    const group: SensorPoint[] = [];
    used.add(p.id);
    while (queue.length) {
      const cur = queue.shift()!;
      group.push(cur);
      for (const other of points) {
        if (!used.has(other.id) && haversineKm(cur.lat, cur.lng, other.lat, other.lng) <= CLUSTER_LINK_KM) {
          used.add(other.id);
          queue.push(other);
        }
      }
    }
    clusters.push(group);
  }
  return clusters;
}

function renderClusterCanvas(
  group: SensorPoint[],
  metric: NodeOverlayMetric,
): { url: string; bounds: LatLngBoundsExpression } | null {
  if (typeof document === "undefined" || !group.length) return null;
  const padLat = MAX_RADIUS_KM / 111 + 0.008;
  const avgLat = group.reduce((s, p) => s + p.lat, 0) / group.length;
  const padLng = MAX_RADIUS_KM / (111 * Math.max(0.2, Math.cos((avgLat * Math.PI) / 180))) + 0.008;

  const south = Math.min(...group.map((p) => p.lat)) - padLat;
  const north = Math.max(...group.map((p) => p.lat)) + padLat;
  const west = Math.min(...group.map((p) => p.lng)) - padLng;
  const east = Math.max(...group.map((p) => p.lng)) + padLng;

  const w = 192;
  const h = 192;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(w, h);
  const d = img.data;

  for (let y = 0; y < h; y++) {
    const lat = north - (y / (h - 1)) * (north - south);
    for (let x = 0; x < w; x++) {
      const lng = west + (x / (w - 1)) * (east - west);
      let minDist = Infinity;
      let wSum = 0;
      let vSum = 0;
      for (const p of group) {
        const dist = haversineKm(lat, lng, p.lat, p.lng);
        if (dist < minDist) minDist = dist;
        const wt = 1 / Math.pow(dist * dist + IDW_EPS_KM2, IDW_HALF_POWER);
        wSum += wt;
        vSum += wt * p.value;
      }
      if (minDist > MAX_RADIUS_KM || wSum === 0) continue;
      const ratio = minDist / MAX_RADIUS_KM;
      const alpha = Math.round(168 * (1 - ratio * ratio));
      const [r, g, b] = colorForMetric(metric, vSum / wSum);
      const off = (y * w + x) * 4;
      d[off] = r;
      d[off + 1] = g;
      d[off + 2] = b;
      d[off + 3] = alpha;
    }
  }
  ctx.putImageData(img, 0, 0);
  return {
    url: canvas.toDataURL("image/png"),
    bounds: [[south, west], [north, east]],
  };
}

function formatMetricValue(metric: NodeOverlayMetric, value: number, validated = true) {
  return metric === "temperature"
    ? `${value.toLocaleString("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} °C`
    : `${Math.round(Math.max(0, value))} µg/m³${validated ? "" : " *"}`;
}

export function NodePm25Layer({
  nodes,
  metric = "pm25",
  onInfo,
}: {
  nodes: LiveNode[];
  metric?: NodeOverlayMetric;
  onInfo?: (info: NodePm25Info) => void;
}) {
  const points = useMemo(() => extractSensorPoints(nodes, metric), [nodes, metric]);
  const { surfacePoints, usedGruFallback } = useMemo(() => selectOverlayPoints(points), [points]);
  const healthyPoints = useMemo(() => points.filter((p) => !p.faulty), [points]);
  const faultyCount = points.length - healthyPoints.length;
  const validatedCount = useMemo(() => healthyPoints.filter((p) => p.validated).length, [healthyPoints]);
  const unvalidatedCount = healthyPoints.length - validatedCount;

  const overlays = useMemo(
    () =>
      clusterPoints(surfacePoints)
        .map((group) => ({
          key: `${metric}:${group.map((g) => `${g.id}=${g.value.toFixed(1)}`).join(",")}`,
          rendered: renderClusterCanvas(group, metric),
        }))
        .filter((item): item is { key: string; rendered: { url: string; bounds: LatLngBoundsExpression } } => !!item.rendered),
    [surfacePoints, metric],
  );

  const labelIcons = useMemo(() => {
    const sorted = [...points].sort((a, b) => b.lat - a.lat || a.id.localeCompare(b.id));
    const offsets = new Map<string, number>();
    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i];
      let stack = 0;
      for (let j = 0; j < i; j++) {
        const prev = sorted[j];
        if (haversineKm(cur.lat, cur.lng, prev.lat, prev.lng) <= 0.18) {
          stack++;
        }
      }
      offsets.set(cur.id, 14 + stack * 28);
    }

    return new Map(
      points.map((p) => {
        const formatted = formatMetricValue(metric, p.value, p.validated);
        const yOffset = offsets.get(p.id) ?? 14;
        let html: string;
        if (p.faulty) {
          const estText =
            p.gruEstimate != null
              ? `<small class="node-fault-est">Est. ${formatMetricValue(metric, p.gruEstimate, true)}</small>`
              : "";
          html = `<div class="node-pm25-label is-faulty" style="--label-y:${yOffset}px"><span>${escapeHtml(p.name)}</span><span class="node-fault-tag">Anomali GRU</span><s>${formatted}</s>${estText}</div>`;
        } else {
          const bg = cssForMetric(metric, p.value);
          html = `<div class="node-pm25-label" style="--pm-color:${bg};--label-y:${yOffset}px"><span>${escapeHtml(p.name)}</span><strong>${formatted}</strong></div>`;
        }
        return [
          p.id,
          divIcon({
            className: "node-pm25-icon",
            html,
            iconSize: [0, 0],
          }),
        ];
      }),
    );
  }, [points, metric]);

  useEffect(() => {
    if (!onInfo) return;
    const newest = points
      .map((p) => p.observedAt)
      .filter((t): t is string => Boolean(t))
      .sort()
      .at(-1) ?? null;
    if (surfacePoints.length === 0) {
      onInfo({
        source:
          metric === "temperature"
            ? "Fallback Open-Meteo (belum ada suhu sensor node valid)"
            : "Fallback Open-Meteo CAMS (belum ada PM2.5 sensor node valid)",
        valid_at: null,
        count: 0,
        unvalidated: 0,
        faulty: faultyCount,
        usedGruFallback: false,
        fallback: true,
        metric,
      });
      return;
    }
    const faultSuffix =
      faultyCount > 0 ? ` · ${faultyCount} anomali GRU dikecualikan` : "";
    const sourceLabel =
      metric === "temperature"
        ? `Sensor fisik node AEROSENSE (${healthyPoints.length} node valid${faultSuffix})`
        : unvalidatedCount > 0 && validatedCount === 0
          ? `Sensor fisik node AEROSENSE (${healthyPoints.length} node belum tervalidasi${faultSuffix})`
          : unvalidatedCount > 0
            ? `Sensor fisik node AEROSENSE (${validatedCount} tervalidasi, ${unvalidatedCount} belum tervalidasi${faultSuffix})`
            : `Sensor fisik node AEROSENSE (${validatedCount} node tervalidasi${faultSuffix})`;
    onInfo({
      source: sourceLabel,
      valid_at: newest,
      count: healthyPoints.length,
      unvalidated: unvalidatedCount,
      faulty: faultyCount,
      usedGruFallback,
      fallback: false,
      metric,
    });
  }, [points, surfacePoints.length, healthyPoints.length, validatedCount, unvalidatedCount, faultyCount, usedGruFallback, metric, onInfo]);

  if (points.length === 0) return null;

  return (
    <>
      <Pane name={`nodeOverlayPane-${metric}`} style={{ zIndex: 420, pointerEvents: "none" }}>
        {overlays.map((o) => (
          <ImageOverlay
            key={o.key}
            url={o.rendered.url}
            bounds={o.rendered.bounds}
            interactive={false}
            pane={`nodeOverlayPane-${metric}`}
          />
        ))}
      </Pane>
      <Pane name={`nodeOverlayLabelPane-${metric}`} style={{ zIndex: 510, pointerEvents: "none" }}>
        {points.map((p) => (
          <Marker
            key={`${metric}-${p.id}`}
            position={[p.lat, p.lng]}
            icon={labelIcons.get(p.id)!}
            interactive={false}
            keyboard={false}
            pane={`nodeOverlayLabelPane-${metric}`}
          />
        ))}
      </Pane>
    </>
  );
}

export function NodePm25Legend({
  info,
  metric = "pm25",
}: {
  info: NodePm25Info | null;
  metric?: NodeOverlayMetric;
}) {
  const isTemp = metric === "temperature";
  const stops = HEAT_LAYERS[metric].stops;
  const maxVal = stops[stops.length - 1][0];
  const minVal = stops[0][0];
  const span = maxVal - minVal || 1;
  const gradient = stops
    .map(([v, c]) => `${c} ${Math.min(100, Math.max(0, Math.round(((v - minVal) / span) * 100)))}%`)
    .join(", ");
  const ts = info?.valid_at
    ? new Date(info.valid_at).toLocaleString("id-ID", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Jakarta",
      }) + " WIB"
    : null;
  const faultyCount = info?.faulty ?? 0;

  return (
    <div className="node-pm25-legend" role="status">
      <div className="node-pm25-legend-head">
        <strong>{isTemp ? "Suhu Lokal (Node AEROSENSE)" : "PM2.5 Lokal (Node AEROSENSE)"}</strong>
        <span>
          {info?.source ||
            (isTemp
              ? "Sensor fisik node AEROSENSE"
              : "Sensor fisik node AEROSENSE")}
        </span>
      </div>
      <div className="node-pm25-bar" style={{ background: `linear-gradient(90deg, ${gradient})` }} aria-hidden="true" />
      <div className="node-pm25-scale">
        {isTemp ? (
          <>
            <span>{minVal}°C</span>
            <span>20°C</span>
            <span>28°C</span>
            <span>34°C</span>
            <span>{maxVal}°C+</span>
          </>
        ) : (
          <>
            <span>0</span>
            <span>15,5</span>
            <span>55,4</span>
            <span>150,4</span>
            <span>250+ µg/m³</span>
          </>
        )}
      </div>
      <p className="node-pm25-note">
        {info?.error
          ? info.error
          : info?.fallback
            ? "Belum ada data sensor node segar — menampilkan estimasi wilayah Open-Meteo sebagai fallback."
            : `Overlay murni dari sensor fisik aktif (skala ${isTemp ? "suhu °C standar" : "ISPU KLHK"}, radius ${MAX_RADIUS_KM.toString().replace(".", ",")} km).${
                faultyCount > 0
                  ? info?.usedGruFallback
                    ? ` ${faultyCount} node terdeteksi anomali GRU dan direkonstruksi dari estimasi GRU karena tidak ada tetangga sehat.`
                    : ` ${faultyCount} node terdeteksi anomali GRU, ditandai di peta dan dikecualikan dari overlay agar sensor sehat sekitar menutup area.`
                  : ""
              }${ts ? ` Data terbaru: ${ts}.` : ""}${!isTemp && info && info.unvalidated > 0 ? " Tanda * menandakan node belum tervalidasi." : ""}`}
      </p>
    </div>
  );
}
