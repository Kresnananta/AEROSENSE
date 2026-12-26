export type Stop = [number, string];
export const HEAT_LAYERS = {
  temperature: {
    label: "Suhu",
    unit: "°C",
    format: (v: number) => `${Math.round(v)}°`,
    stops: [
      [18, "#3182ce"],
      [22, "#46a9c9"],
      [25, "#74c69d"],
      [27, "#c9db6b"],
      [29, "#f0c259"],
      [31, "#ef9440"],
      [33, "#e0623a"],
      [36, "#b83232"],
    ] as Stop[],
  },
  pm25: {
    label: "PM2.5",
    unit: "µg/m³",
    format: (v: number) => String(Math.round(v)),
    stops: [
      [0, "#3fae6a"],
      [15.5, "#a8cf4f"],
      [35, "#f0d24a"],
      [55.4, "#f39a3a"],
      [100, "#e2533a"],
      [150.4, "#b8323f"],
      [250, "#7b2c74"],
    ] as Stop[],
  },
  rain: {
    label: "Hujan",
    unit: "mm/jam",
    format: (v: number) => (v < 0.1 ? "0" : String(Math.round(v * 10) / 10).replace(".", ",")),
    quiet: 0.15,
    alphaFloor: 0.15,
    alphaCeiling: 0.85,
    stops: [
      [0.1, "#dbeafe"],
      [0.6, "#60a5fa"],
      [2, "#2563eb"],
      [5, "#7c3aed"],
      [12, "#4c1d95"],
      [25, "#0b1437"],
    ] as Stop[],
  },
  cloud: {
    label: "Awan & Angin",
    unit: "% awan · km/jam",
    format: (v: number) => `${Math.round(v)}%`,
    quiet: 20,
    alphaFloor: 18,
    alphaCeiling: 55,
    stops: [
      [20, "#b8cde3"],
      [45, "#7a97b8"],
      [70, "#496585"],
      [90, "#273b54"],
      [100, "#172538"],
    ] as Stop[],
  },
} as const;
export type HeatLayerKey = keyof typeof HEAT_LAYERS;
