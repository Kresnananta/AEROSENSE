import type { Alert, GruResult, LiveNode, Reading, SensorContext, SensorRule } from "../types/live.types.ts";

type SensorResponse = {
  nodes?: LiveNode[];
  readings?: Reading[];
  rules?: SensorRule[];
  alerts?: Alert[];
};

const HIDDEN_METRICS = new Set(["eco2_ppm", "dust_ug_m3"]);

function tanpaMetrikTersembunyi<T>(values: Record<string, T>): Record<string, T> {
  const keys = Object.keys(values);
  if (!keys.some((key) => HIDDEN_METRICS.has(key))) return values;
  const terlihat: Record<string, T> = {};
  for (const key of keys) {
    if (!HIDDEN_METRICS.has(key)) terlihat[key] = values[key];
  }
  return terlihat;
}

function modelTerlihat(gru: GruResult | null) {
  if (!gru || (gru.target && HIDDEN_METRICS.has(gru.target) && gru.task !== "fault_detection")) {
    return null;
  }
  return {
    ...gru,
    ...(gru.estimates && { estimates: tanpaMetrikTersembunyi(gru.estimates) }),
    ...(gru.fault_scores && { fault_scores: tanpaMetrikTersembunyi(gru.fault_scores) }),
    ...(gru.thresholds && { thresholds: tanpaMetrikTersembunyi(gru.thresholds) }),
    ...(gru.suspect && { suspect: gru.suspect.filter((key) => !HIDDEN_METRICS.has(key)) }),
    ...(gru.target && HIDDEN_METRICS.has(gru.target) && { target: undefined, value: undefined }),
  };
}

function pembacaanTerlihat<T extends Reading | SensorContext>(pembacaan: T): T {
  const quality = pembacaan.quality;
  const channels = quality && "channels" in quality ? quality.channels : null;
  return {
    ...pembacaan,
    metrics: tanpaMetrikTersembunyi(pembacaan.metrics),
    ...(channels !== null && typeof channels === "object" && {
      quality: { ...quality, channels: tanpaMetrikTersembunyi(channels as Record<string, unknown>) },
    }),
    ...("gru" in pembacaan && { gru: modelTerlihat(pembacaan.gru) }),
    ...("raw_metrics" in pembacaan && pembacaan.raw_metrics && {
      raw_metrics: tanpaMetrikTersembunyi(pembacaan.raw_metrics),
    }),
  };
}

function aturanAtauPeringatanTerlihat(aturan: { metric: string }) {
  return !HIDDEN_METRICS.has(aturan.metric);
}

export function visibleSensorResponse(body: SensorResponse): SensorResponse {
  return {
    ...body,
    ...(body.nodes && {
      nodes: body.nodes.map((node) => ({
        ...node,
        latest: node.latest && pembacaanTerlihat(node.latest),
        ...(node.rules && { rules: node.rules.filter(aturanAtauPeringatanTerlihat) }),
      })),
    }),
    ...(body.readings && { readings: body.readings.map(pembacaanTerlihat) }),
    ...(body.rules && { rules: body.rules.filter(aturanAtauPeringatanTerlihat) }),
    ...(body.alerts && { alerts: body.alerts.filter(aturanAtauPeringatanTerlihat) }),
  };
}
