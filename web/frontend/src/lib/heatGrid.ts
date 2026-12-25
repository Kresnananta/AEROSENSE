export type Grid = {
  south: number;
  west: number;
  step: number;
  rows: number;
  cols: number;
  values: (number | null)[][];
  wind_speed?: (number | null)[][];
  direction?: (number | null)[][];
  source: string;
  valid_at: string | null;
  stale?: boolean;
};

export function filledGrid(values: (number | null)[][]) {
  const nilaiTersedia = values
    .flat()
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const rataRata =
    nilaiTersedia.length
      ? nilaiTersedia.reduce((total, value) => total + value, 0) / nilaiTersedia.length
      : 0;
  return values.map((row) =>
    row.map((value) => (typeof value === "number" && Number.isFinite(value) ? value : rataRata)),
  );
}
export const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));

function mcSlope(a: number, b: number, c: number) {
  const d0 = b - a,
    d1 = c - b;
  return d0 * d1 <= 0 ? 0 : (2 * d0 * d1) / (d0 + d1);
}
export function mc(p0: number, p1: number, p2: number, p3: number, t: number) {
  const m1 = mcSlope(p0, p1, p2),
    m2 = mcSlope(p1, p2, p3);
  const t2 = t * t,
    t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * p1 +
    (t3 - 2 * t2 + t) * m1 +
    (-2 * t3 + 3 * t2) * p2 +
    (t3 - t2) * m2
  );
}

export function sample(g: Grid, v: number[][], lat: number, lng: number, monotone = false) {
  if (
    !(g.step > 0) ||
    !Number.isFinite(g.step) ||
    !Number.isFinite(g.south) ||
    !Number.isFinite(g.west) ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    g.rows < 1 ||
    g.cols < 1 ||
    v.length < g.rows ||
    v[0]?.length < g.cols
  )
    return null;
  const posisiBaris = (lat - g.south) / g.step,
    posisiKolom = (lng - g.west) / g.step;
  if (
    !Number.isFinite(posisiBaris) ||
    !Number.isFinite(posisiKolom) ||
    posisiBaris < 0 ||
    posisiKolom < 0 ||
    posisiBaris > g.rows - 1 ||
    posisiKolom > g.cols - 1
  )
    return null;
  const nilaiPada = (baris: number, kolom: number) =>
    v[Math.min(g.rows - 1, Math.max(0, baris))]?.[Math.min(g.cols - 1, Math.max(0, kolom))] ?? 0;
  if (g.rows === 1 && g.cols === 1) return nilaiPada(0, 0);
  const indeksBaris = Math.max(0, Math.min(Math.floor(posisiBaris), g.rows - 2)),
    indeksKolom = Math.max(0, Math.min(Math.floor(posisiKolom), g.cols - 2));
  const interpolasi = monotone ? mc : mc;
  const nilaiBaris = (baris: number) =>
    interpolasi(
      nilaiPada(baris, indeksKolom - 1),
      nilaiPada(baris, indeksKolom),
      nilaiPada(baris, indeksKolom + 1),
      nilaiPada(baris, indeksKolom + 2),
      posisiKolom - indeksKolom,
    );
  const hasil = interpolasi(
    nilaiBaris(indeksBaris - 1),
    nilaiBaris(indeksBaris),
    nilaiBaris(indeksBaris + 1),
    nilaiBaris(indeksBaris + 2),
    posisiBaris - indeksBaris,
  );
  const corners = [
    nilaiPada(indeksBaris, indeksKolom),
    nilaiPada(indeksBaris, indeksKolom + 1),
    nilaiPada(indeksBaris + 1, indeksKolom),
    nilaiPada(indeksBaris + 1, indeksKolom + 1),
  ];
  return Math.min(Math.max(...corners), Math.max(Math.min(...corners), hasil));
}
