import { filledGrid, mc, sample, type Grid } from "@/lib/heatGrid";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ImageOverlay, Marker, Pane, useMap } from "react-leaflet";
import {
  divIcon,
  GridLayer,
  Point,
  popup,
  type Coords,
  type DoneCallback,
  type LayerEvent,
  type LeafletMouseEvent,
  type Map as LeafletMap,
} from "leaflet";
import { apiRequest } from "@/services/api";
import { normalizeWeatherLabel } from "@/lib/timeOfDay";
import referencePoints from "@/lib/indonesiaReferencePoints.json";
import type { LiveNode } from "@/types/live.types";
import { HEAT_LAYERS, type HeatLayerKey, type Stop } from "./heatLayers";

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function nearestFreshSensor(
  nodes: LiveNode[] | undefined,
  lat: number,
  lng: number,
  metric: "temperature_c" | "pm25_ug_m3",
  maxKm = 2.5,
): { node: LiveNode; value: number; observedAt?: string | null } | null {
  if (!nodes?.length) return null;
  let best: { node: LiveNode; value: number; observedAt?: string | null; dist: number } | null = null;
  for (const node of nodes) {
    if (!Number.isFinite(node.latitude) || !Number.isFinite(node.longitude)) continue;
    const latest = node.latest;
    if (!latest || latest.stale || latest.quality?.invalid === true) continue;
    const val = latest.metrics?.[metric];
    if (typeof val !== "number" || !Number.isFinite(val)) continue;
    if (metric === "pm25_ug_m3" && val < 0) continue;
    const dist = haversineKm(lat, lng, node.latitude, node.longitude);
    if (dist <= maxKm && (!best || dist < best.dist)) {
      best = {
        node,
        value: val,
        observedAt: latest.observed_at || latest.received_at || null,
        dist,
      };
    }
  }
  return best ? { node: best.node, value: best.value, observedAt: best.observedAt } : null;
}

function compassArrow(deg: number | null | undefined) {
  if (deg == null || !Number.isFinite(deg)) return "";
  const arrows = ["↓", "↙", "←", "↖", "↑", "↗", "→", "↘"];
  return arrows[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

type PointWeatherResponse = {
  source?: string;
  valid_at?: string | null;
  bmkg_location?: { name?: string | null; adm4?: string | null } | null;
  field_sources?: Record<string, "BMKG" | "Open-Meteo">;
  current?: {
    label?: string;
    rain?: number | null;
    temperature?: number | null;
    wind?: number | null;
    wind_direction?: number | null;
    cloud?: number | null;
  };
};

export type HeatInfo = { source: string; valid_at: string | null; error?: string } | null;

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const rgbStops = new Map(Object.values(HEAT_LAYERS).flatMap(({ stops }) =>
  stops.map(([, color]) => [color, hex(color)] as const),
));
function colorAt(stops: readonly Stop[], v: number) {
  if (v <= stops[0][0]) return rgbStops.get(stops[0][1])!;
  for (let i = 1; i < stops.length; i++) {
    const [b, cb] = stops[i];
    if (v <= b) {
      const [a, ca] = stops[i - 1];
      const t = (v - a) / (b - a),
        x = rgbStops.get(ca)!,
        y = rgbStops.get(cb)!;
      return x.map((k, j) => Math.round(k + (y[j] - k) * t));
    }
  }
  return rgbStops.get(stops[stops.length - 1][1])!;
}

function modelTime(timestamp: string | null | undefined) {
  return timestamp ? new Date(timestamp).toLocaleTimeString("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
  }) + " WIB" : "";
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function coverage(g: Grid, layer: HeatLayerKey, value: number, row: number, col: number) {
  const cfg = HEAT_LAYERS[layer];
  const edge = Math.min(row, col, g.rows - 1 - row, g.cols - 1 - col);
  const fade = Math.min(1, Math.max(0, edge / (Math.min(g.rows - 1, g.cols - 1) * 0.12)));
  return "alphaFloor" in cfg ? fade * smoothstep(cfg.alphaFloor, cfg.alphaCeiling, value) : fade;
}

function render(map: LeafletMap, g: Grid, v: number[][], key: HeatLayerKey) {
  const stops = HEAT_LAYERS[key].stops;
  const interp = mc;
  const W = Math.min(720, (g.cols - 1) * 32 + 1),
    H = Math.min(520, (g.rows - 1) * 32 + 1);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(W, H);
  const at = (i: number, j: number) =>
    v[Math.min(g.rows - 1, Math.max(0, i))][Math.min(g.cols - 1, Math.max(0, j))];
  const lo = stops[0][0],
    hi = stops[stops.length - 1][0];
  const maxAlpha = key === "cloud" ? 215 : key === "rain" ? 215 : 255;
  const top = map.project([g.south + (g.rows - 1) * g.step, g.west], 0).y;
  const bottom = map.project([g.south, g.west], 0).y;

  const columns = Array.from({ length: W }, (_, x) => {
    const gx = (x / (W - 1)) * (g.cols - 1);
    const j = Math.min(Math.floor(gx), g.cols - 2);
    const tx = gx - j;
    const rows = v.map((_, r) => interp(at(r, j - 1), at(r, j), at(r, j + 1), at(r, j + 2), tx));
    return { gx, rows };
  });

  for (let y = 0; y < H; y++) {
    const lat = map.unproject([0, top + ((bottom - top) * y) / (H - 1)], 0).lat;
    const gy = Math.max(0, Math.min(g.rows - 1, (lat - g.south) / g.step));
    const i = Math.min(Math.floor(gy), g.rows - 2),
      ty = gy - i;
    for (let x = 0; x < W; x++) {
      const { gx, rows } = columns[x];
      let value = interp(rows[Math.max(0, i - 1)], rows[i], rows[i + 1], rows[Math.min(g.rows - 1, i + 2)], ty);
      if (key === "rain") {
        const nr = Math.min(g.rows - 1, Math.max(0, Math.round(gy)));
        const nc = Math.min(g.cols - 1, Math.max(0, Math.round(gx)));
        const nearestVal = at(nr, nc);
        if (nearestVal < 0.1) {
          value = 0;
        } else {
          value = Math.min(value, nearestVal);
        }
      }
      const alphaRatio = coverage(g, key, value, gy, gx);
      const o = (y * W + x) * 4;
      if (alphaRatio <= 0.01) {
        img.data[o + 3] = 0;
        continue;
      }
      const [r, gr, b] = colorAt(stops, Math.min(hi, Math.max(lo, value)));
      img.data[o] = r;
      img.data[o + 1] = gr;
      img.data[o + 2] = b;
      img.data[o + 3] = Math.round(maxAlpha * alphaRatio);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}

type Overlay = { url: string; bounds: [[number, number], [number, number]] };
type Field = {
  g: Grid;
  v: number[][];
  zoom: number;
  covers: [[number, number], [number, number]];
  uv?: { u: number[][]; v: number[][] };
};
type CachedField = {
  field: Field;
  overlay: Overlay;
  expires: number;
  fetchedAt: number;
  layer: HeatLayerKey;
  zoom: number;
  stale: boolean;
  cacheKey: string;
};

function windComponents(g: Grid, speed: number[][]) {
  const u: number[][] = [],
    v: number[][] = [];
  for (let i = 0; i < g.rows; i++) {
    u.push([]);
    v.push([]);
    for (let j = 0; j < g.cols; j++) {
      const d = g.direction?.[i]?.[j];
      const rad = ((typeof d === "number" ? d : 0) * Math.PI) / 180;
      const sp = typeof d === "number" ? speed[i][j] : 0;
      u[i].push(-sp * Math.sin(rad));
      v[i].push(-sp * Math.cos(rad));
    }
  }
  return { u, v };
}
const ARROWS = ["→", "↗", "↑", "↖", "←", "↙", "↓", "↘"];
const arrow = (u: number, v: number) =>
  ARROWS[((Math.round(Math.atan2(v, u) / (Math.PI / 4)) % 8) + 8) % 8];

function WindParticles({ field }: { field: Field }) {
  const map = useMap();
  useEffect(() => {
    const uv = field.uv;
    if (!uv || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = document.createElement("canvas");
    canvas.className = "wind-canvas";
    map.getContainer().appendChild(canvas);
    const ctx = canvas.getContext("2d")!;
    const CELL = 8,
      SPEED = 0.13,
      LIFE = 90;
    let raf = 0,
      W = 0,
      H = 0,
      cw = 0,
      ch = 0;
    let cells = new Float32Array(0),
      px = new Float32Array(0),
      py = new Float32Array(0),
      age = new Uint16Array(0);

    const build = () => {
      const size = map.getSize();
      W = size.x;
      H = size.y;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      canvas.style.width = W + "px";
      canvas.style.height = H + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cw = Math.ceil(W / CELL) + 1;
      ch = Math.ceil(H / CELL) + 1;
      cells = new Float32Array(cw * ch * 2);
      for (let y = 0; y < ch; y++)
        for (let x = 0; x < cw; x++) {
          const ll = map.containerPointToLatLng([x * CELL, y * CELL]);
          const u = sample(field.g, uv.u, ll.lat, ll.lng),
            v = sample(field.g, uv.v, ll.lat, ll.lng);
          const k = (y * cw + x) * 2;
          cells[k] = u ?? NaN;
          cells[k + 1] = v ?? NaN;
        }
      const n = Math.min(1800, Math.round((W * H) / 900));
      px = new Float32Array(n);
      py = new Float32Array(n);
      age = new Uint16Array(n);
      for (let i = 0; i < n; i++) reset(i);
    };
    const reset = (i: number) => {
      px[i] = Math.random() * W;
      py[i] = Math.random() * H;
      age[i] = Math.floor(Math.random() * LIFE);
    };
    const frame = () => {
      ctx.globalCompositeOperation = "destination-in";
      ctx.fillStyle = "rgba(0,0,0,0.88)";
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.shadowColor = "rgba(16,42,71,0.35)";
      ctx.shadowBlur = 2;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < px.length; i++) {
        const cx = Math.round(px[i] / CELL),
          cy = Math.round(py[i] / CELL);
        if (++age[i] > LIFE || cx < 0 || cy < 0 || cx >= cw || cy >= ch) {
          reset(i);
          continue;
        }
        const k = (cy * cw + cx) * 2,
          u = cells[k],
          v = cells[k + 1];
        if (!Number.isFinite(u) || !Number.isFinite(v)) {
          reset(i);
          continue;
        }
        const nx = px[i] + u * SPEED,
          ny = py[i] - v * SPEED;
        ctx.moveTo(px[i], py[i]);
        ctx.lineTo(nx, ny);
        px[i] = nx;
        py[i] = ny;
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      ctx.clearRect(0, 0, W, H);
    };
    const start = () => {
      stop();
      build();
      raf = requestAnimationFrame(frame);
    };
    start();
    map.on("movestart zoomstart", stop);
    map.on("moveend resize", start);
    return () => {
      stop();
      map.off("movestart zoomstart", stop);
      map.off("moveend resize", start);
      canvas.remove();
    };
  }, [map, field]);
  return null;
}

function RainParticles({ field }: { field: Field }) {
  const map = useMap();
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = document.createElement("canvas");
    canvas.className = "wind-canvas";
    map.getContainer().appendChild(canvas);
    const ctx = canvas.getContext("2d")!;
    const CELL = 10;
    let raf = 0,
      W = 0,
      H = 0,
      cw = 0,
      ch = 0;
    let rainGrid = new Float32Array(0);
    let wetCells: { x: number; y: number }[] = [];
    let drops: { x: number; y: number; len: number; vy: number; life: number; maxLife: number }[] = [];

    const spawnDrop = () => {
      const cell = wetCells[Math.floor(Math.random() * wetCells.length)];
      const maxLife = 18 + Math.floor(Math.random() * 18);
      return {
        x: cell.x + Math.random() * CELL,
        y: cell.y + Math.random() * CELL,
        len: 7 + Math.random() * 5,
        vy: 3.4 + Math.random() * 2.2,
        life: Math.floor(Math.random() * maxLife),
        maxLife,
      };
    };

    const build = () => {
      const size = map.getSize();
      W = size.x;
      H = size.y;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      canvas.style.width = W + "px";
      canvas.style.height = H + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cw = Math.ceil(W / CELL) + 1;
      ch = Math.ceil(H / CELL) + 1;
      rainGrid = new Float32Array(cw * ch);
      wetCells = [];
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
          const px = x * CELL;
          const py = y * CELL;
          const ll = map.containerPointToLatLng([px, py]);
          const r = Math.max(0, sample(field.g, field.v, ll.lat, ll.lng, true) ?? 0);
          const row = (ll.lat - field.g.south) / field.g.step;
          const col = (ll.lng - field.g.west) / field.g.step;
          const visible = r >= 0.1 && coverage(field.g, "rain", r, row, col) >= 0.06;
          rainGrid[y * cw + x] = visible ? r : 0;
          if (visible && r >= 0.12) wetCells.push({ x: px, y: py });
        }
      }
      if (!wetCells.length) {
        drops = [];
        return;
      }
      const n = Math.min(260, Math.max(16, Math.round(wetCells.length * 1.1)));
      drops = Array.from({ length: n }, () => spawnDrop());
    };

    const frame = () => {
      if (!wetCells.length) return;
      ctx.clearRect(0, 0, W, H);
      ctx.lineWidth = 1.1;
      ctx.lineCap = "round";
      for (let i = 0; i < drops.length; i++) {
        const d = drops[i];
        d.x -= d.vy * 0.2;
        d.y += d.vy;
        d.life--;
        const cx = Math.min(cw - 1, Math.max(0, Math.floor(d.x / CELL)));
        const cy = Math.min(ch - 1, Math.max(0, Math.floor(d.y / CELL)));
        const mm = rainGrid[cy * cw + cx];
        if (d.life <= 0 || mm < 0.1 || d.y > H || d.x < 0) {
          drops[i] = spawnDrop();
          continue;
        }
        const env = Math.sin(Math.PI * (d.life / d.maxLife));
        const alpha = Math.min(0.65, (0.28 + Math.min(1, mm / 8) * 0.35) * env);
        ctx.strokeStyle = `rgba(232, 246, 255, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - d.len * 0.2, d.y + d.len);
        ctx.stroke();
      }
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      ctx.clearRect(0, 0, W, H);
    };
    const start = () => {
      stop();
      build();
      if (wetCells.length) raf = requestAnimationFrame(frame);
    };
    start();
    map.on("movestart zoomstart", stop);
    map.on("moveend resize", start);
    return () => {
      stop();
      map.off("movestart zoomstart", stop);
      map.off("moveend resize", start);
      canvas.remove();
    };
  }, [map, field]);
  return null;
}

type Label = {
  key: string;
  position: [number, number];
  text: string;
  color: number[];
  name?: string;
  shift: Point;
};

export type HeatScope = "province" | "district" | "detail";
const heatScope = (zoom: number): HeatScope => zoom <= 7 ? "province" : zoom <= 10 ? "district" : "detail";
const scopeText = {
  province: "Titik acuan provinsi",
  district: "Titik acuan kota dan kabupaten",
  detail: "Detail warna",
};
const labelOrigin = new Point(0, 0);
const regionLabelShifts = [labelOrigin, new Point(0, 44), new Point(0, -44)];
const VALUE_PANE = "weatherValues";
const REGION = { south: -13, west: 92, north: 8, east: 143 };
const clip = (b: {
  getSouth(): number;
  getWest(): number;
  getNorth(): number;
  getEast(): number;
}) => {
  const s = Math.max(REGION.south, b.getSouth()),
    w = Math.max(REGION.west, b.getWest()),
    n = Math.min(REGION.north, b.getNorth()),
    e = Math.min(REGION.east, b.getEast());
  return s < n && w < e ? { s, w, n, e } : null;
};

function containsView([[south, west], [north, east]]: Overlay["bounds"], view: NonNullable<ReturnType<typeof clip>>) {
  return view.s >= south - 1e-6 && view.w >= west - 1e-6 &&
    view.n <= north + 1e-6 && view.e <= east + 1e-6;
}

type WeatherPoint = {
  point: Point;
  position: [number, number];
  value: number;
  band: number;
  text: string;
  cloud?: boolean;
  name?: string;
};

const BEST_POINT_VALUES = new Map<string, { value: number; step: number; expires: number }>();

function weatherPoint(
  { g, v, uv }: Field,
  layer: HeatLayerKey,
  point: Point,
  position: [number, number],
  name?: string,
): WeatherPoint | null {
  const [lat, lng] = position;
  const raw = sample(g, v, lat, lng, layer === "rain");
  if (raw == null || !Number.isFinite(raw)) return null;
  let value = layer === "temperature" ? raw : Math.max(0, raw);
  if (name && layer !== "cloud") {
    const lk = `${layer}:${lat.toFixed(2)}:${lng.toFixed(2)}`;
    const nowMs = Date.now();
    const prev = BEST_POINT_VALUES.get(lk);
    if (prev && prev.expires > nowMs && prev.step < g.step) {
      value = prev.value;
    } else {
      BEST_POINT_VALUES.set(lk, { value, step: g.step, expires: nowMs + 10 * 60_000 });
    }
  }
  const row = (lat - g.south) / g.step;
  const col = (lng - g.west) / g.step;
  const opacity = coverage(g, layer, value, row, col);
  const cfg = HEAT_LAYERS[layer];

  if (layer === "cloud") {
    if (!name && coverage(g, layer, 100, row, col) < 0.12) return null;
    const u = uv ? sample(g, uv.u, lat, lng) ?? 0 : 0;
    const vv = uv ? sample(g, uv.v, lat, lng) ?? 0 : 0;
    const speed = Math.round(Math.hypot(u, vv));
    const cloud = opacity >= 0.12;
    if (!name && !cloud && speed < 3) return null;
    const wind = uv ? `${speed}${speed ? " " + arrow(u, vv) : ""}` : "";
    const cloudText = name || cloud ? cfg.format(Math.min(100, value)) : "";
    const text = [wind, cloudText].filter(Boolean).join(" · ");
    const band = cloud ? 100 + Math.round(value / 10) : Math.floor(speed / 8);
    return { point, position, value, band, text, cloud, name };
  }

  if (!name && opacity < (layer === "rain" ? 0.05 : 0.12)) return null;
  const band = layer === "rain"
    ? HEAT_LAYERS.rain.stops.slice(1).reduce((index, [stop], i) => {
        const midpoint = (stop + HEAT_LAYERS.rain.stops[i][0]) / 2;
        return index + Number(value >= midpoint) + Number(value >= stop);
      }, 0)
    : Math.round(value / (layer === "pm25" ? 5 : 1));
  return { point, position, value, band, text: cfg.format(value), name };
}

function weatherRegions(map: LeafletMap, field: Field, layer: HeatLayerKey) {
  const { x: width, y: height } = map.getSize();
  const stride = 12;
  const origin = map.getPixelBounds().getTopLeft();
  const startX = ((-origin.x % stride) + stride) % stride;
  const startY = ((-origin.y % stride) + stride) % stride;
  const cols = Math.ceil((width - startX) / stride);
  const rows = Math.ceil((height - startY) / stride);
  const cells = Array.from({ length: Math.max(0, cols * rows) }, (_, i): WeatherPoint | null => {
    const point = new Point(startX + (i % cols) * stride, startY + Math.floor(i / cols) * stride);
    const { lat, lng } = map.containerPointToLatLng(point);
    return weatherPoint(field, layer, point, [lat, lng]);
  });

  const regions: WeatherPoint[][] = [];
  cells.forEach((start, i) => {
    if (!start) return;
    const region = [start];
    const queue = [i];
    cells[i] = null;
    for (let read = 0; read < queue.length; read++) {
      const j = queue[read];
      const neighbors = [j - cols, j + cols];
      if (j % cols > 0) neighbors.push(j - 1);
      if (j % cols < cols - 1) neighbors.push(j + 1);
      for (const next of neighbors) {
        const candidate = cells[next];
        if (candidate?.band !== start.band) continue;
        region.push(candidate);
        queue.push(next);
        cells[next] = null;
      }
    }
    regions.push(region);
  });

  regions.sort((a, b) => layer === "rain" || layer === "pm25"
    ? b[0].band - a[0].band || b.length - a.length
    : b.length - a.length);
  return regions;
}

function fieldLabels(map: LeafletMap, field: Field, layer: HeatLayerKey, scope: HeatScope): Label[] {
  const size = map.getSize();
  const container = map.getContainer();
  const viewport = container.getBoundingClientRect();
  const obstacles = Array.from(container.querySelectorAll(
    ".aerosense-map-marker, .leaflet-tooltip, .leaflet-popup, .leaflet-control, .map-location-dot",
  ), (el) => el.getBoundingClientRect());
  const labelSize = ({ text, name }: WeatherPoint) => name
    ? { halfWidth: Math.min(75, Math.max(text.length * 4 + 13, name.length * 3.3 + 10)),
        halfHeight: name.length > 22 ? 26 : 20 }
    : { halfWidth: text.length * 4 + 13, halfHeight: 14 };
  const fitsMap = (candidate: WeatherPoint, point = candidate.point) => {
    const { halfWidth, halfHeight } = labelSize(candidate);
    if (point.x < halfWidth || point.x > size.x - halfWidth ||
        point.y < halfHeight || point.y > size.y - halfHeight) return false;
    const x = viewport.left + point.x;
    const y = viewport.top + point.y;
    return !obstacles.some((box) =>
      x + halfWidth > box.left && x - halfWidth < box.right &&
      y + halfHeight > box.top && y - halfHeight < box.bottom,
    );
  };

  const areas: WeatherPoint[][] = [];
  if (scope === "detail") {
    const bounds = map.getBounds();
    const { g } = field;
    const stride = g.step >= 0.4 ? 1 : g.step >= 0.2 ? 1 : 2;
    const startRow = Math.max(0, Math.floor((bounds.getSouth() - g.south) / g.step));
    const endRow = Math.min(g.rows - 1, Math.ceil((bounds.getNorth() - g.south) / g.step));
    const startCol = Math.max(0, Math.floor((bounds.getWest() - g.west) / g.step));
    const endCol = Math.min(g.cols - 1, Math.ceil((bounds.getEast() - g.west) / g.step));
    for (let r = startRow; r <= endRow; r++) {
      if (r % stride !== 0) continue;
      for (let c = startCol; c <= endCol; c++) {
        if (c % stride !== 0) continue;
        const lat = g.south + r * g.step;
        const lng = g.west + c * g.step;
        const position: [number, number] = [lat, lng];
        if (!bounds.contains(position)) continue;
        const pt = weatherPoint(field, layer, map.latLngToContainerPoint(position), position);
        if (pt && fitsMap(pt)) areas.push([pt]);
      }
    }
    if (!areas.length) areas.push(...weatherRegions(map, field, layer));
  } else {
    if (layer === "rain") {
      areas.push(...weatherRegions(map, field, layer).slice(0, scope === "province" ? 6 : 10));
    }
    const bounds = map.getBounds();
    for (const [name, lat, lng] of referencePoints[scope] as [string, number, number][]) {
      const position: [number, number] = [lat, lng];
      if (!bounds.contains(position)) continue;
      const label = weatherPoint(field, layer, map.latLngToContainerPoint(position), position,
        name.replace(/^Kabupaten /, "Kab. "));
      if (label) areas.push([label]);
    }
  }
  const regions = areas.map((area) => ({
    center: area.reduce((sum, { point }) => sum.add(point), new Point(0, 0)).divideBy(area.length),
    candidates: scope === "detail" ? area.filter((candidate) => fitsMap(candidate)) : area,
  })).filter((region) => region.candidates.length > 0);
  const firstByColor = new Map<number, (typeof regions)[number]>();
  if (scope === "detail") {
    for (const region of regions) {
      const { band } = region.candidates[0];
      if (!firstByColor.has(band)) firstByColor.set(band, region);
    }
  }
  const colorRegions = [...firstByColor.values()];
  const priority = layer === "temperature" && colorRegions.length
    ? [
        colorRegions.reduce((a, b) => a.candidates[0].band <= b.candidates[0].band ? a : b),
        colorRegions.reduce((a, b) => a.candidates[0].band >= b.candidates[0].band ? a : b),
      ]
    : [];
  const ordered = new Set([...priority, ...colorRegions, ...regions]);

  const named = scope !== "detail";
  const areaPerLabel = named ? 64000 : 30000;
  const maxLabels = Math.max(2, Math.min(named ? 10 : 16, Math.round(size.x * size.y / areaPerLabel)));
  const placed: WeatherPoint[] = [];
  const labels: Label[] = [];

  for (const { center, candidates } of ordered) {
    candidates.sort((a, b) =>
      (layer === "rain" ? b.value - a.value : 0) ||
      a.point.distanceTo(center) - b.point.distanceTo(center),
    );
    for (const candidate of candidates) {
      const { point, position, text, value, cloud, name, band } = candidate;
      const { halfWidth, halfHeight } = labelSize(candidate);
      const shift = !named || fitsMap(candidate) ? labelOrigin
        : regionLabelShifts.find((offset) => fitsMap(candidate, point.add(offset)));
      if (!shift) continue;
      const target = point.add(shift);
      const overlaps = placed.some((other) => {
        if (target.distanceTo(other.point) < (named ? 122 : other.band === band ? 108 : 50))
          return true;
        const otherSize = labelSize(other);
        return Math.abs(target.x - other.point.x) < halfWidth + otherSize.halfWidth &&
          Math.abs(target.y - other.point.y) < halfHeight + otherSize.halfHeight;
      });
      if (overlaps) continue;

      const tone =
        layer === "rain" && value < HEAT_LAYERS.rain.quiet
          ? ([100, 116, 139] as [number, number, number])
          : cloud === false
            ? ([64, 122, 168] as [number, number, number])
            : colorAt(HEAT_LAYERS[layer].stops, value);
      placed.push({ ...candidate, point: target });
      labels.push({
        key: position.map((coordinate) => coordinate.toFixed(6)).join(","),
        position,
        text,
        color: tone,
        name,
        shift,
      });
      break;
    }
    if (labels.length >= maxLabels) break;
  }
  return labels;
}

const LAYER_CACHE = new Map<HeatLayerKey, CachedField[]>();

/* aerosense-adaptive-heat-lock-v3 */
const HEAT_TTL_BY_LAYER: Record<string, number> = {
  pm25: 10 * 60_000,
  temperature: 10 * 60_000,
  temp: 10 * 60_000,
  default: 10 * 60_000,
};
function heatLayerTtl(layer: string): number {
  return HEAT_TTL_BY_LAYER[layer] ?? HEAT_TTL_BY_LAYER.default;
}
function heatZoomBucket(zoom: number): number {
  return Number.isFinite(zoom) ? Math.round(zoom) : 0;
}
function heatBboxKey(south: number, west: number, north: number, east: number, zoom: number): string {
  const step = zoom >= 14 ? 0.02 : zoom >= 12 ? 0.05 : 0.1;
  const q = (v: number) => (Math.round(v / step) * step).toFixed(2);
  return [q(south), q(west), q(north), q(east)].join(",");
}
function heatCacheKey(
  layer: string,
  zoom: number,
  south: number,
  west: number,
  north: number,
  east: number,
  anchorSig: string
): string {
  const z = heatZoomBucket(zoom);
  return `${layer}:z${z}:${heatBboxKey(south, west, north, east, z)}:${anchorSig || "no-anchor"}`;
}
function heatEntryValid(entry: any, layer: string, zoom: number): boolean {
  if (!entry || entry.stale) return false;
  if (entry.layer && String(entry.layer) !== String(layer)) return false;
  if (typeof entry.zoom === "number" && heatZoomBucket(entry.zoom) !== heatZoomBucket(zoom)) return false;
  const ts = typeof entry.fetchedAt === "number" ? entry.fetchedAt : 0;
  if (!ts) return true;
  return Date.now() - ts <= heatLayerTtl(layer);
}


/* aer-adaptive-cache-v1 */
const HEAT_TTL_MS: Record<string, number> = {
  pm25: 10 * 60_000,
  temperature: 10 * 60_000,
  temp: 10 * 60_000,
  default: 10 * 60_000,
};
function heatTtlMs(layer: string): number {
  return HEAT_TTL_MS[layer] ?? HEAT_TTL_MS.default;
}
function quantizeBbox(south: number, west: number, north: number, east: number, zoom: number): string {
  const step = zoom >= 14 ? 0.02 : zoom >= 12 ? 0.05 : 0.1;
  const q = (v: number) => (Math.round(v / step) * step).toFixed(2);
  return [q(south), q(west), q(north), q(east)].join(",");
}
function buildHeatCacheKey(
  layer: string,
  zoom: number,
  south: number,
  west: number,
  north: number,
  east: number,
  anchorSig: string
): string {
  const zBucket = Math.round(zoom);
  const bKey = quantizeBbox(south, west, north, east, zBucket);
  return `${layer}|z${zBucket}|${bKey}|${anchorSig}`;
}
function isHeatEntryFresh(entry: { fetchedAt?: number; layer?: string; stale?: boolean } | null | undefined): boolean {
  if (!entry || entry.stale) return false;
  const ts = typeof entry.fetchedAt === "number" ? entry.fetchedAt : 0;
  if (!ts) return false;
  return Date.now() - ts <= heatTtlMs(String(entry.layer || "default"));
}

function resolveAdaptiveHeatEntry(
  cache: any[],
  layer: string,
  zoom: number,
  south: number,
  west: number,
  north: number,
  east: number,
  anchorSig: string
) {
  const key = buildHeatCacheKey(layer, zoom, south, west, north, east, anchorSig);
  const zBucket = Math.round(zoom);
  const exact = cache.find(
    (entry: any) =>
      entry &&
      !entry.stale &&
      entry.cacheKey === key &&
      Math.round(Number(entry.zoom ?? zBucket)) === zBucket &&
      isHeatEntryFresh({ ...entry, layer })
  );
  return exact || null;
}
void resolveAdaptiveHeatEntry;

const INFLIGHT_GRIDS = new Map<string, Promise<Grid>>();

function quantizeBounds(b: { s: number; w: number; n: number; e: number }) {
  const q = 0.2;
  return {
    s: Math.max(REGION.south, Math.floor(b.s / q) * q),
    w: Math.max(REGION.west, Math.floor(b.w / q) * q),
    n: Math.min(REGION.north, Math.ceil(b.n / q) * q),
    e: Math.min(REGION.east, Math.ceil(b.e / q) * q),
  };
}


/* RainViewer real-time Doppler weather radar tile layer (512px discrete 2/0_1 + exact white→blue→purple→dark-blue remapping) */
type RadarState = { host: string; path: string; tileUrl: string; validAt: string } | null;
let RADAR_CACHE: { state: RadarState; expires: number } | null = null;
const RADAR_TILE_CANVAS = new Map<string, Promise<CanvasRenderingContext2D | null>>();
const RADAR_REMAPPED_CANVAS = new Map<string, Promise<HTMLCanvasElement | null>>();

// Exact discrete Universal Blue stops from RainViewer 2/0_1.png -> target palette:
// putih-biru -> biru -> ungu -> biru gelap pekat (no cross-gray interpolation artifacts)
const RV_DISCRETE_STOPS: {
  src: [number, number, number];
  dst: [number, number, number, number];
  intensity: number;
}[] = [
  { src: [146, 136, 113], dst: [219, 234, 254, 150], intensity: 0.08 }, // trace -> putih kebiruan lembut
  { src: [206, 192, 135], dst: [191, 219, 254, 195], intensity: 0.16 }, // gerimis tipis -> putih-biru
  { src: [136, 221, 238], dst: [147, 197, 253, 230], intensity: 0.28 }, // gerimis / ringan -> biru langit
  { src: [0, 163, 224],   dst: [59, 130, 246, 244],  intensity: 0.42 }, // hujan ringan -> biru cerah
  { src: [0, 119, 170],   dst: [37, 99, 235, 250],   intensity: 0.56 }, // hujan sedang -> biru tegas
  { src: [0, 85, 136],    dst: [99, 102, 241, 252],  intensity: 0.68 }, // sedang-lebat -> indigo
  { src: [255, 238, 0],   dst: [124, 58, 237, 255],  intensity: 0.78 }, // hujan lebat -> ungu
  { src: [255, 170, 0],   dst: [76, 29, 149, 255],   intensity: 0.88 }, // sangat lebat -> ungu tua
  { src: [255, 68, 0],    dst: [30, 27, 75, 255],    intensity: 0.95 }, // deras banget -> dark indigo-blue
  { src: [193, 0, 0],     dst: [11, 20, 55, 255],    intensity: 1.00 }, // badai ekstrem -> dark blue pekat
  { src: [255, 102, 255], dst: [11, 20, 55, 255],    intensity: 1.00 }, // hail/extreme magenta -> dark blue pekat
];

let RV_STOP_LUT: Uint8Array | null = null;

function ensureRainLuts() {
  if (RV_STOP_LUT) return;
  const lut = new Uint8Array(32 * 32 * 32);
  for (let r5 = 0; r5 < 32; r5++) {
    const r = r5 * 8 + 4;
    for (let g5 = 0; g5 < 32; g5++) {
      const g = g5 * 8 + 4;
      for (let b5 = 0; b5 < 32; b5++) {
        const b = b5 * 8 + 4;
        let bestDist = Infinity;
        let bestIdx = 0;
        for (let i = 0; i < RV_DISCRETE_STOPS.length; i++) {
          const [sr, sg, sb] = RV_DISCRETE_STOPS[i].src;
          const d2 = (r - sr) ** 2 + (g - sg) ** 2 + (b - sb) ** 2;
          if (d2 < bestDist) {
            bestDist = d2;
            bestIdx = i;
          }
        }
        lut[(r5 << 10) | (g5 << 5) | b5] = bestIdx;
      }
    }
  }
  RV_STOP_LUT = lut;
}

function rainIntensityFromRgb(r: number, g: number, b: number): number {
  ensureRainLuts();
  const idx = RV_STOP_LUT![((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)];
  return RV_DISCRETE_STOPS[idx]?.intensity ?? 0;
}

function loadRadarTileCtx(url: string): Promise<CanvasRenderingContext2D | null> {
  const existing = RADAR_TILE_CANVAS.get(url);
  if (existing) return existing;
  const promise = new Promise<CanvasRenderingContext2D | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth || 512;
        canvas.height = img.naturalHeight || 512;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0);
        resolve(ctx);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
  if (RADAR_TILE_CANVAS.size > 48) {
    const firstKey = RADAR_TILE_CANVAS.keys().next().value;
    if (firstKey) RADAR_TILE_CANVAS.delete(firstKey);
  }
  RADAR_TILE_CANVAS.set(url, promise);
  return promise;
}

function loadRemappedRadarCanvas(url: string): Promise<HTMLCanvasElement | null> {
  const existing = RADAR_REMAPPED_CANVAS.get(url);
  if (existing) return existing;
  const promise = loadRadarTileCtx(url).then((srcCtx) => {
    if (!srcCtx) return null;
    ensureRainLuts();
    const w = srcCtx.canvas.width || 512;
    const h = srcCtx.canvas.height || 512;
    const rawOut = document.createElement("canvas");
    rawOut.width = w;
    rawOut.height = h;
    const rawCtx = rawOut.getContext("2d");
    if (!rawCtx) return null;
    try {
      const imgData = srcCtx.getImageData(0, 0, w, h);
      const d = imgData.data;
      const stopLut = RV_STOP_LUT!;
      for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3];
        if (a < 20) {
          d[i + 3] = 0;
          continue;
        }
        const stopIdx = stopLut[((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3)];
        const [dr, dg, db, da] = RV_DISCRETE_STOPS[stopIdx].dst;
        d[i] = dr;
        d[i + 1] = dg;
        d[i + 2] = db;
        d[i + 3] = da;
      }
      rawCtx.putImageData(imgData, 0, 0);
      // Smooth once in our target white->blue->purple->navy space (zero hollow edges)
      const smoothOut = document.createElement("canvas");
      smoothOut.width = w;
      smoothOut.height = h;
      const smoothCtx = smoothOut.getContext("2d");
      if (!smoothCtx) return rawOut;
      smoothCtx.filter = "blur(1.2px)";
      smoothCtx.drawImage(rawOut, 0, 0);
      smoothCtx.filter = "none";
      return smoothOut;
    } catch {
      return srcCtx.canvas;
    }
  });
  if (RADAR_REMAPPED_CANVAS.size > 48) {
    const firstKey = RADAR_REMAPPED_CANVAS.keys().next().value;
    if (firstKey) RADAR_REMAPPED_CANVAS.delete(firstKey);
  }
  RADAR_REMAPPED_CANVAS.set(url, promise);
  return promise;
}

async function readRadarAt(
  radar: NonNullable<RadarState>,
  lat: number,
  lng: number,
): Promise<{ raining: boolean; label: string } | null> {
  const z = 7;
  const n = 2 ** z;
  const xFloat = ((lng + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const tx = Math.floor(xFloat);
  const ty = Math.floor(yFloat);
  const tileUrl = `${radar.host}${radar.path}/512/${z}/${tx}/${ty}/2/0_1.png`;
  const ctx = await loadRadarTileCtx(tileUrl);
  if (!ctx) return null;
  const size = ctx.canvas.width || 512;
  const px = Math.min(size - 1, Math.max(0, Math.floor((xFloat - tx) * size)));
  const py = Math.min(size - 1, Math.max(0, Math.floor((yFloat - ty) * size)));
  try {
    const [r, g, b, a] = ctx.getImageData(px, py, 1, 1).data;
    if (a < 20) return { raining: false, label: "Tidak ada hujan (radar)" };
    const t = rainIntensityFromRgb(r, g, b);
    if (t <= 0.1) return { raining: false, label: "Awan tipis / belum hujan (radar)" };
    if (t < 0.30) return { raining: true, label: "Gerimis / hujan sangat ringan" };
    if (t < 0.56) return { raining: true, label: "Hujan ringan" };
    if (t < 0.72) return { raining: true, label: "Hujan sedang" };
    if (t < 0.90) return { raining: true, label: "Hujan lebat" };
    return { raining: true, label: "Hujan sangat lebat / badai" };
  } catch {
    return null;
  }
}

function RainRadarLayer({
  onInfo,
  onScope,
}: {
  onInfo: (i: HeatInfo) => void;
  onScope: (scope: HeatScope) => void;
}) {
  const map = useMap();
  const [radar, setRadar] = useState<RadarState>(() =>
    RADAR_CACHE && RADAR_CACHE.expires > Date.now() ? RADAR_CACHE.state : null,
  );
  const radarRef = useRef<RadarState>(radar);
  radarRef.current = radar;
  const infoRef = useRef(onInfo);
  infoRef.current = onInfo;
  const clickPopup = useMemo(() => popup({ className: "heat-inspection", minWidth: 200, maxWidth: 280 }), []);

  useEffect(() => () => { clickPopup.remove(); }, [clickPopup]);

  useEffect(() => {
    const container = map.getContainer();
    const syncBlur = () => {
      const z = map.getZoom();
      const px = z <= 7 ? 0 : z === 8 ? 0.6 : z === 9 ? 1.6 : z === 10 ? 3.2 : z === 11 ? 5 : 6.8;
      container.style.setProperty("--radar-blur", `${px}px`);
    };
    syncBlur();
    map.on("zoomend", syncBlur);
    return () => {
      map.off("zoomend", syncBlur);
      container.style.removeProperty("--radar-blur");
    };
  }, [map]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController | null = null;
    const cancel = () => {
      clearTimeout(timer);
      controller?.abort();
      controller = null;
    };
    const onMapClick = ({ latlng, originalEvent }: LeafletMouseEvent) => {
      if (
        originalEvent.target instanceof Element &&
        originalEvent.target.closest(".leaflet-interactive, .aerosense-map-marker, .leaflet-control, .leaflet-popup")
      ) {
        return;
      }
      cancel();
      timer = setTimeout(async () => {
        const pos: [number, number] = [latlng.lat, latlng.lng];
        const loadingCard = document.createElement("div");
        const lt = document.createElement("strong");
        lt.textContent = "Titik pada peta";
        const lp = document.createElement("p");
        lp.textContent = "Membaca radar & prakiraan…";
        loadingCard.append(lt, lp);
        clickPopup.setLatLng(pos).setContent(loadingCard).openOn(map);

        controller = new AbortController();
        const currentRadar = radarRef.current;
        try {
          const [radarRead, wx] = await Promise.all([
            currentRadar ? readRadarAt(currentRadar, latlng.lat, latlng.lng) : Promise.resolve(null),
            apiRequest<PointWeatherResponse>(
              `/v1/weather?lat=${latlng.lat.toFixed(4)}&lng=${latlng.lng.toFixed(4)}`,
              { signal: controller.signal },
              false,
            ).catch(() => null),
          ]);
          if (controller.signal.aborted) return;
          const cur = wx?.current;
          const tempC =
            typeof cur?.temperature === "number" && Number.isFinite(cur.temperature)
              ? Math.round(cur.temperature)
              : null;
          const wxSource =
            wx?.field_sources?.condition ||
            wx?.field_sources?.current ||
            (/bmkg/i.test(wx?.source || "") ? "BMKG" : "Open-Meteo");
          const bmkgPlace = wxSource === "BMKG" && wx?.bmkg_location?.name ? ` · ${wx.bmkg_location.name}` : "";
          const normCurLabel = cur?.label ? normalizeWeatherLabel(cur.label) : "";

          const card = document.createElement("div");
          const title = document.createElement("strong");
          title.textContent = radarRead ? radarRead.label : normCurLabel || "Pantauan hujan";

          const radarMeta = document.createElement("small");
          radarMeta.className = "heat-popup-meta";
          const radarTime = modelTime(currentRadar?.validAt);
          radarMeta.textContent = ["Sumber radar: RainViewer (jaringan radar BMKG)", radarTime]
            .filter(Boolean)
            .join(" · ");

          const val = document.createElement("p");
          if (normCurLabel || tempC != null) {
            val.textContent = [
              "Prakiraan titik:",
              [normCurLabel, tempC != null ? `${tempC}°C` : ""].filter(Boolean).join(" · "),
            ].join(" ");
          } else {
            val.textContent = radarRead?.raining
              ? "Terdeteksi pantulan awan hujan di radar Doppler."
              : "Tidak terdeteksi pantulan hujan pada radar.";
          }

          const detail = document.createElement("small");
          const wxTime = modelTime(wx?.valid_at);
          detail.textContent = wx
            ? [`Sumber prakiraan: ${wxSource}${bmkgPlace}`, wxTime].filter(Boolean).join(" · ")
            : radarTime;

          card.append(title, radarMeta, val, detail);
          clickPopup.setLatLng(pos).setContent(card).openOn(map);
        } catch {
          if (controller?.signal.aborted) return;
          const errCard = document.createElement("div");
          const et = document.createElement("strong");
          et.textContent = "Titik pada peta";
          const ep = document.createElement("p");
          ep.textContent = "Data hujan titik ini sementara belum tersedia.";
          errCard.append(et, ep);
          clickPopup.setLatLng(pos).setContent(errCard).openOn(map);
        }
      }, 220);
    };
    map.on("click", onMapClick);
    map.on("dblclick movestart", cancel);
    return () => {
      cancel();
      map.off("click", onMapClick);
      map.off("dblclick movestart", cancel);
    };
  }, [clickPopup, map]);

  useEffect(() => {
    let active = true;
    onScope("detail");

    const loadRadar = async (force = false) => {
      if (!force && RADAR_CACHE && RADAR_CACHE.expires > Date.now() && RADAR_CACHE.state) {
        if (!active) return;
        setRadar(RADAR_CACHE.state);
        infoRef.current({
          source: "RainViewer (komposit radar hujan, pembaruan tiap ~10 menit)",
          valid_at: RADAR_CACHE.state.validAt,
        });
        return;
      }
      try {
        const res = await fetch("https://api.rainviewer.com/public/weather-maps.json", {
          cache: "no-store",
        });
        if (!res.ok) throw new Error("Gagal memuat radar hujan.");
        const data = (await res.json()) as {
          host?: string;
          radar?: { past?: { time: number; path: string }[] };
        };
        const past = data?.radar?.past;
        const latest = Array.isArray(past) && past.length ? past[past.length - 1] : null;
        if (!data?.host || !latest?.path) throw new Error("Frame radar hujan belum tersedia.");
        const next: RadarState = {
          host: data.host,
          path: latest.path,
          tileUrl: `${data.host}${latest.path}/512/{z}/{x}/{y}/2/0_1.png`,
          validAt: new Date(latest.time * 1000).toISOString(),
        };
        const changed = radarRef.current?.path !== next.path;
        RADAR_CACHE = { state: next, expires: Date.now() + 60_000 };
        if (changed) {
          RADAR_TILE_CANVAS.clear();
          RADAR_REMAPPED_CANVAS.clear();
        }
        if (!active) return;
        if (changed || !radarRef.current) {
          setRadar(next);
        }
        infoRef.current({
          source: "RainViewer (komposit radar hujan, pembaruan tiap ~10 menit)",
          valid_at: next.validAt,
        });
      } catch (e) {
        if (!active) return;
        infoRef.current({
          source: "RainViewer (radar hujan)",
          valid_at: null,
          error: e instanceof Error ? e.message : "Radar hujan sementara belum tersedia.",
        });
      }
    };

    void loadRadar(false);
    const interval = setInterval(() => {
      void loadRadar(true);
    }, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void loadRadar(true);
    };
    const onOnline = () => void loadRadar(true);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [onScope]);

  useEffect(() => {
    if (!radar) return;
    const host = radar.host;
    const path = radar.path;
    const MAX_NATIVE_Z = 7;

    class RecoloredRadarGrid extends GridLayer {
      createTile(coords: Coords, done: DoneCallback): HTMLElement {
        const tile = document.createElement("canvas");
        const size = this.getTileSize();
        tile.width = size.x;
        tile.height = size.y;
        const ctx = tile.getContext("2d");
        if (!ctx) {
          done(undefined, tile);
          return tile;
        }
        const z = coords.z;
        const srcZ = Math.min(z, MAX_NATIVE_Z);
        const factor = 2 ** (z - srcZ);
        const srcX = Math.floor(coords.x / factor);
        const srcY = Math.floor(coords.y / factor);
        const maxTile = 2 ** srcZ;
        if (srcX < 0 || srcY < 0 || srcX >= maxTile || srcY >= maxTile) {
          done(undefined, tile);
          return tile;
        }
        const url = `${host}${path}/512/${srcZ}/${srcX}/${srcY}/2/0_1.png`;
        void loadRemappedRadarCanvas(url).then((srcCanvas) => {
          if (srcCanvas) {
            const sw = srcCanvas.width / factor;
            const sh = srcCanvas.height / factor;
            const sx = (coords.x - srcX * factor) * sw;
            const sy = (coords.y - srcY * factor) * sh;
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, size.x, size.y);
          }
          done(undefined, tile);
        });
        return tile;
      }
    }

    const layer = new RecoloredRadarGrid({
      pane: "heatPane",
      className: "rain-radar-hd",
      opacity: 0.86,
      tileSize: 256,
      maxZoom: 18,
      attribution: "Radar hujan &copy; RainViewer",
    });
    layer.addTo(map);
    return () => {
      layer.remove();
    };
  }, [map, radar]);

  return null;
}

/* aer-sensor-anchor-priority */
void heatCacheKey;
export function HeatField({
  layer,
  nodes,
  onInfo,
  onScope,
}: {
  layer: HeatLayerKey;
  nodes?: LiveNode[];
  onInfo: (i: HeatInfo) => void;
  onScope: (scope: HeatScope) => void;
}) {
  if (layer === "rain") {
    return <RainRadarLayer onInfo={onInfo} onScope={onScope} />;
  }
  return <GridHeatField layer={layer} nodes={nodes} onInfo={onInfo} onScope={onScope} />;
}

function buildOverlayStack(cache: CachedField[], active: CachedField | null): CachedField[] {
  const byStep = new Map<number, CachedField>();
  const candidates = active ? [active, ...cache] : [...cache];
  for (const item of candidates) {
    if (!item || (!isHeatEntryFresh(item) && item !== active)) continue;
    const stepKey = Math.round(item.field.g.step * 100);
    if (!byStep.has(stepKey)) byStep.set(stepKey, item);
  }
  return [...byStep.values()]
    .sort((a, b) => b.field.g.step - a.field.g.step)
    .slice(0, 4);
}

function finestFieldFor(stack: CachedField[], lat: number, lng: number, fallback: CachedField | null): Field | null {
  for (let i = stack.length - 1; i >= 0; i--) {
    const [[s, w], [n, e]] = stack[i].overlay.bounds;
    if (lat >= s && lat <= n && lng >= w && lng <= e) return stack[i].field;
  }
  return fallback?.field ?? null;
}

function GridHeatField({
  layer,
  nodes,
  onInfo,
  onScope,
}: {
  layer: HeatLayerKey;
  nodes?: LiveNode[];
  onInfo: (i: HeatInfo) => void;
  onScope: (scope: HeatScope) => void;
}) {
  const map = useMap();
  const [snapshot, setSnapshot] = useState<CachedField | null>(null);
  const [overlayStack, setOverlayStack] = useState<CachedField[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const readingPopup = useMemo(() => popup({ className: "heat-inspection", minWidth: 196, maxWidth: 280 }), []);
  const inspectAbortRef = useRef<AbortController | null>(null);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;

  const renderPopupCard = useCallback(
    (position: [number, number], heading: string, valueText: string, sourceText: string, fromKeyboard = false) => {
      const card = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = heading;
      const value = document.createElement("p");
      value.textContent = valueText;
      const detail = document.createElement("small");
      detail.textContent = sourceText;
      card.append(title, value, detail);
      readingPopup.setLatLng(position).setContent(card).openOn(map);
      if (fromKeyboard) readingPopup.getElement()?.querySelector<HTMLElement>(".leaflet-popup-close-button")?.focus();
    },
    [map, readingPopup],
  );

  const inspect = useCallback((position: [number, number], name = "Titik pada peta", fromKeyboard = false) => {
    inspectAbortRef.current?.abort();
    inspectAbortRef.current = null;

    const [lat, lng] = position;
    const cfg = HEAT_LAYERS[layer];

    // 1. Prioritize live physical AEROSENSE sensor node for PM2.5 & Suhu within 2.5 km.
    if (layer === "pm25" || layer === "temperature") {
      const metric = layer === "pm25" ? "pm25_ug_m3" : "temperature_c";
      const sensorHit = nearestFreshSensor(nodesRef.current, lat, lng, metric, 2.5);
      if (sensorHit) {
        const formatted = sensorHit.value.toLocaleString("id-ID", { maximumFractionDigits: 1 });
        const valueText =
          layer === "pm25" ? `PM2.5 ${formatted} µg/m³` : `Suhu ${formatted}°C`;
        const srcTime = modelTime(sensorHit.observedAt);
        const sourceText = [`Sumber: Sensor fisik AEROSENSE (${sensorHit.node.name})`, srcTime]
          .filter(Boolean)
          .join(" · ");
        renderPopupCard(position, sensorHit.node.name, valueText, sourceText, fromKeyboard);
        return;
      }
    }

    // 2. Render instant Open-Meteo grid reading (single-source labeled), then upgrade to BMKG for temperature/cloud!
    const field = finestFieldFor(overlayStack, lat, lng, snapshot);
    const reading = field ? weatherPoint(field, layer, map.latLngToContainerPoint(position), position, name) : null;
    const gridTime = modelTime(field?.g.valid_at);

    const gridValueText = !reading
      ? "Data belum tersedia di titik ini."
      : layer === "cloud"
        ? (() => {
            const [first, second] = reading.text.split(" · ");
            return second ? `${first} km/jam · ${second} awan` : `${first} awan`;
          })()
        : `${cfg.label} ${reading.text}${layer === "temperature" ? "C" : " " + cfg.unit}`;

    const gridSourceLabel =
      layer === "pm25"
        ? "Sumber: Open-Meteo CAMS (estimasi wilayah, di luar node)"
        : "Sumber: Open-Meteo (model wilayah)";

    renderPopupCard(
      position,
      name,
      gridValueText,
      [gridSourceLabel, gridTime].filter(Boolean).join(" · "),
      fromKeyboard,
    );

    // 3. For Suhu and Awan & Angin, query BMKG-first point forecast and replace popup with exact BMKG reading when covered.
    if (layer === "temperature" || layer === "cloud") {
      const controller = new AbortController();
      inspectAbortRef.current = controller;
      void apiRequest<PointWeatherResponse>(
        `/v1/weather?lat=${lat.toFixed(4)}&lng=${lng.toFixed(4)}`,
        { signal: controller.signal },
        false,
      )
        .then((wx) => {
          if (controller.signal.aborted || !wx?.current) return;
          const srcKey = layer === "temperature" ? "temperature" : "wind";
          const actualSource =
            wx.field_sources?.[srcKey] ||
            wx.field_sources?.current ||
            (/bmkg/i.test(wx.source || "") ? "BMKG" : "Open-Meteo");
          if (actualSource !== "BMKG") return;

          const bmkgHeading =
            name !== "Titik pada peta"
              ? name
              : wx.bmkg_location?.name
                ? `Kel. ${wx.bmkg_location.name}`
                : "Titik pada peta";
          const wxTime = modelTime(wx.valid_at);

          if (layer === "temperature" && typeof wx.current.temperature === "number" && Number.isFinite(wx.current.temperature)) {
            const cond = wx.current.label ? ` · ${normalizeWeatherLabel(wx.current.label)}` : "";
            renderPopupCard(
              position,
              bmkgHeading,
              `Suhu ${Math.round(wx.current.temperature)}°C${cond}`,
              ["Sumber: BMKG (prakiraan resmi)", wxTime].filter(Boolean).join(" · "),
              fromKeyboard,
            );
          } else if (layer === "cloud") {
            const parts: string[] = [];
            if (typeof wx.current.wind === "number" && Number.isFinite(wx.current.wind)) {
              const dir = compassArrow(wx.current.wind_direction);
              parts.push(`${Math.round(wx.current.wind)} km/jam${dir ? " " + dir : ""}`);
            }
            if (typeof wx.current.cloud === "number" && Number.isFinite(wx.current.cloud)) {
              parts.push(`${Math.round(wx.current.cloud)}% awan`);
            }
            if (parts.length) {
              renderPopupCard(
                position,
                bmkgHeading,
                parts.join(" · "),
                ["Sumber: BMKG (prakiraan resmi)", wxTime].filter(Boolean).join(" · "),
                fromKeyboard,
              );
            }
          }
        })
        .catch(() => {});
    }
  }, [layer, map, overlayStack, renderPopupCard, snapshot]);
  useEffect(() => () => {
    inspectAbortRef.current?.abort();
    readingPopup.remove();
  }, [readingPopup]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const cancel = () => clearTimeout(timer);
    const inspectMap = ({ latlng, originalEvent }: LeafletMouseEvent) => {
      if (originalEvent.target instanceof Element &&
          originalEvent.target.closest(".leaflet-interactive, .aerosense-map-marker, .leaflet-control, .leaflet-popup"))
        return;
      cancel();
      timer = setTimeout(() => inspect([latlng.lat, latlng.lng]), 240);
    };
    map.on("click", inspectMap);
    map.on("dblclick movestart", cancel);
    return () => {
      cancel();
      map.off("click", inspectMap);
      map.off("dblclick movestart", cancel);
    };
  }, [inspect, map]);
  const info = useRef(onInfo);
  info.current = onInfo;
  useEffect(() => {
    const cache = LAYER_CACHE.get(layer) || [];
    LAYER_CACHE.set(layer, cache);
    let active: CachedField | null = null;
    let failed = false;
    let refreshQueued = false;
    let retryTimer: ReturnType<typeof setTimeout>;
    let pending: { controller: AbortController; bounds: Overlay["bounds"]; zoom: number } | null = null;
    let timer: ReturnType<typeof setTimeout>;
    setSnapshot(null);
    setOverlayStack([]);
    info.current(null);
    setLabels([]);

    let layoutFrame = 0;
    const relabel = () => {
      cancelAnimationFrame(layoutFrame);
      layoutFrame = requestAnimationFrame(() => {
        const scope = heatScope(map.getZoom());
        onScope(scope);
        setLabels(active ? fieldLabels(map, active.field, layer, scope) : []);
      });
    };
    const relabelOnLayer = (event: LayerEvent) => {
      if (event.layer.options?.pane !== VALUE_PANE) relabel();
    };

    const remember = (entry: CachedField) => {
      const index = cache.indexOf(entry);
      if (index >= 0) cache.splice(index, 1);
      cache.unshift(entry);
      if (cache.length > 16) cache.pop();
    };
    const show = (entry: CachedField) => {
      remember(entry);
      const nextStack = buildOverlayStack(cache, entry);
      setOverlayStack(nextStack);
      if (active === entry && !failed) return;
      active = entry;
      failed = false;
      setSnapshot(entry);
      info.current({
        source: entry.field.g.source,
        valid_at: entry.field.g.valid_at,
        ...(entry.field.g.stale ? { error: "Pembaruan tertunda. Peta menampilkan data tersimpan." } : {}),
      });
      relabel();
    };
    const stopPending = () => {
      pending?.controller.abort();
      pending = null;
    };
    const stopTimer = () => {
      clearTimeout(timer);
      clearTimeout(retryTimer);
    };
    const load = () => {
      refreshQueued = false;
      relabel();
      stopTimer();
      const view = clip(map.getBounds());
      if (!view) return;
      const zoom = map.getZoom();
      const paddedCheck = clip(map.getBounds().pad(0.2));
      const coveringCached = cache.find(
        (entry) =>
          entry &&
          !entry.stale &&
          isHeatEntryFresh(entry) &&
          containsView(entry.overlay.bounds, view),
      );
      if (coveringCached && paddedCheck) {
        const qb = quantizeBounds(paddedCheck);
        const span = Math.max(qb.n - qb.s, qb.e - qb.w);
        const wantFine = span <= 3.0;
        const isFine = coveringCached.field.g.step <= 0.25;
        if (!wantFine || isFine) {
          show(coveringCached);
          return;
        }
      }
      if (!active) {
        /* aer-heatmap-lock-v2 */
        const preview = cache.find((entry) => heatEntryValid(entry, layer, zoom) && containsView(entry.overlay.bounds, view));
        if (preview) show(preview);
      }
      if (pending) {
        refreshQueued = zoom > pending.zoom + 1 || !containsView(pending.bounds, view);
        return;
      }

      timer = setTimeout(async () => {
        const padded = clip(map.getBounds().pad(0.2));
        if (!padded) return;
        const b = quantizeBounds(padded);
        const zoom = map.getZoom();
        const controller = new AbortController();
        pending = { controller, zoom, bounds: [[b.s, b.w], [b.n, b.e]] };
        const qs = new URLSearchParams({
          layer,
          south: b.s.toFixed(3),
          west: b.w.toFixed(3),
          north: b.n.toFixed(3),
          east: b.e.toFixed(3),
        });
        const reqKey = qs.toString();
        try {
          let promise = INFLIGHT_GRIDS.get(reqKey);
          if (!promise) {
            promise = apiRequest<Grid>("/v1/heatmap?" + reqKey, {}, false).finally(() => {
              INFLIGHT_GRIDS.delete(reqKey);
            });
            INFLIGHT_GRIDS.set(reqKey, promise);
          }
          const g = await promise;
          if (controller.signal.aborted) return;
          if (g.rows < 2 || g.cols < 2) throw new Error("Data model untuk area ini belum tersedia.");
          const v = filledGrid(g.values);
          const windGrid = g.wind_speed ? filledGrid(g.wind_speed) : v;
          const bounds: Overlay["bounds"] = [
            [g.south, g.west],
            [g.south + (g.rows - 1) * g.step, g.west + (g.cols - 1) * g.step],
          ];
          const entry: CachedField = {
            field: {
              g, v, zoom, covers: bounds,
              ...(g.direction ? { uv: windComponents(g, windGrid) } : {}),
            },
            overlay: { url: render(map, g, v, layer), bounds },
            expires: Date.now() + (g.stale ? 90_000 : 10 * 60_000),
            fetchedAt: Date.now(),
            layer,
            zoom,
            stale: Boolean(g.stale),
            cacheKey: buildHeatCacheKey(layer, zoom, b.s, b.w, b.n, b.e, "grid"),
          };
          const current = clip(map.getBounds());
          const coversCurrent = current && containsView(bounds, current) && map.getZoom() <= zoom + 1;
          if (coversCurrent || (!active && !refreshQueued)) show(entry);
          else remember(entry);
        } catch (e) {
          if (controller.signal.aborted || refreshQueued) return;
          failed = true;
          if (!active) {
            retryTimer = setTimeout(() => {
              if (!active) load();
            }, 2500);
          }
          info.current({
            source: active?.field.g.source ?? "",
            valid_at: active?.field.g.valid_at ?? null,
            error: active
              ? "Menampilkan lapisan tersimpan sambil menunggu pembaruan."
              : e instanceof Error
                ? e.message
                : "Heatmap sedang dimuat ulang.",
          });
        } finally {
          if (pending?.controller === controller) {
            pending = null;
            if (refreshQueued) load();
          }
        }
      }, active ? 380 : 150);
    };
    load();
    const onMoveStart = () => {
      refreshQueued = false;
      stopTimer();
    };
    map.on("movestart zoomstart", onMoveStart);
    map.on("moveend resize", load);
    map.on("layeradd layerremove", relabelOnLayer);
    map.on("popupopen popupclose tooltipopen tooltipclose", relabel);
    return () => {
      stopTimer();
      stopPending();
      cancelAnimationFrame(layoutFrame);
      map.off("movestart zoomstart", onMoveStart);
      map.off("moveend resize", load);
      map.off("layeradd layerremove", relabelOnLayer);
      map.off("popupopen popupclose tooltipopen tooltipclose", relabel);
    };
  }, [map, layer, onScope]);
  const icons = useMemo(
    () =>
      new Map(
        labels.map((label) => {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = label.name ? "heat-chip heat-place" : "heat-chip";
          chip.style.setProperty("--label-fill", `rgb(${label.color.join(" ")})`);
          chip.style.setProperty("--label-ink", "#ffffff");
          chip.setAttribute("aria-label", [label.name, HEAT_LAYERS[layer].label, label.text].filter(Boolean).join(" · "));
          chip.onclick = (event) => {
            event.stopPropagation();
            inspect(label.position, label.name, event.detail === 0);
          };
          chip.ondblclick = (event) => event.stopPropagation();
          if (label.name) {
            const name = document.createElement("b");
            name.textContent = label.name;
            chip.append(name);
          }
          const value = document.createElement("span");
          value.className = "heat-value";
          value.textContent = label.text;
          chip.append(value);
          const { x, y } = label.shift;
          let html: HTMLElement = chip;
          if (x || y) {
            html = document.createElement("div");
            chip.style.left = x + "px";
            chip.style.top = y + "px";
            html.append(chip);
          }
          return [label.key, divIcon({
            className: "heat-label",
            html,
            iconSize: [0, 0],
          })];
        }),
      ),
    [inspect, labels, layer],
  );
  return (
    <>
      {snapshot?.field.uv && <WindParticles field={snapshot.field} />}
      {snapshot && layer === "rain" && <RainParticles field={snapshot.field} />}
      {overlayStack.map((item) => (
        <ImageOverlay
          key={item.cacheKey}
          url={item.overlay.url}
          bounds={item.overlay.bounds}
          interactive={false}
          pane="heatPane"
        />
      ))}
      <Pane name={VALUE_PANE} style={{ zIndex: 500, pointerEvents: "none" }}>
        {labels.map((l) => (
          <Marker
            key={l.key}
            position={l.position}
            icon={icons.get(l.key)!}
            interactive={false}
            keyboard={false}
            pane={VALUE_PANE}
          />
        ))}
      </Pane>
    </>
  );
}

export function HeatLegend({ layer, info, scope }: { layer: HeatLayerKey; info: HeatInfo; scope: HeatScope }) {
  const l = HEAT_LAYERS[layer];
  const stopPosition = (i: number) => (i / (l.stops.length - 1)) * 100 + "%";
  const gradient = l.stops
    .map(([, c], i) => `${c} ${stopPosition(i)}`)
    .join(", ");
  const time = modelTime(info?.valid_at);
  const estimate = info?.source
    ? layer === "rain"
      ? `${info.source}${time ? " · Frame " + time : ""}.`
      : `${info.source}${time ? " · " + time : ""}. Estimasi model di ${scope === "detail" ? "titik label" : "titik acuan wilayah"}.`
    : "";
  return (
    <div className="heat-legend" role="group" aria-label={l.label + " · " + l.unit}>
      <div className="heat-legend-head">
        <strong>{l.label}</strong>
        <span>{l.unit}</span>
      </div>
      <div>
        <div className="heat-scale" style={{ background: `linear-gradient(90deg, ${gradient})` }} />
        <div className="heat-ticks">
          {l.stops.map(([v], i) => (
            <span key={v} style={{ left: stopPosition(i) }}>{l.format(v)}</span>
          ))}
        </div>
      </div>
      <div className="heat-legend-context">
        <strong>{scopeText[scope]}</strong>
        <p role="status">
          {info?.error || estimate || "Memuat estimasi model…"}
        </p>
        {info?.error && estimate && <p>{estimate}</p>}
        {info?.source && <p className="heat-inspect-hint">Pilih titik atau label untuk melihat detail.</p>}
      </div>
    </div>
  );
}
