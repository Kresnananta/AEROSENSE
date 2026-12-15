const PM25_BANDS = [
  [0, 15.5, 0, 50],
  [15.5, 55.4, 50, 100],
  [55.4, 150.4, 100, 200],
  [150.4, 250.4, 200, 300],
  [250.4, 500, 300, 500],
];

const PM10_BANDS = [
  [0, 50, 0, 50],
  [50, 150, 50, 100],
  [150, 350, 100, 200],
  [350, 420, 200, 300],
  [420, 500, 300, 500],
];

function piecewiseIspu(value, bands) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  for (const [x0, x1, y0, y1] of bands) {
    if (value <= x1) return Math.round(y0 + ((value - x0) / (x1 - x0)) * (y1 - y0));
  }
  return 500;
}

export const pm25ToIspu = (pm25) => piecewiseIspu(pm25, PM25_BANDS);
export const pm10ToIspu = (pm10) => piecewiseIspu(pm10, PM10_BANDS);

export function indonesianAqi(pm25, pm10 = null) {
  const scores = [pm25ToIspu(pm25), pm10ToIspu(pm10)].filter((v) => v !== null);
  if (!scores.length) return null;
  const value = Math.max(...scores);
  if (value <= 50) return { value, label: "Baik", tone: "calm" };
  if (value <= 100) return { value, label: "Sedang", tone: "notice" };
  if (value <= 200) return { value, label: "Tidak sehat", tone: "warning" };
  if (value <= 300) return { value, label: "Sangat tidak sehat", tone: "danger" };
  return { value, label: "Berbahaya", tone: "danger" };
}
