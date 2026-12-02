import type {
  LiveNode,
  Reading,
  EnvironmentFact,
  EnvironmentResponse,
  Alert,
} from "../types/live.types";

export const DEMO_NOTICE =
  "Data simulasi. Bukan hasil pengukuran lapangan; informasi wilayah dari API ditampilkan terpisah.";

const koordinatDemo = [
  [-7.2309, 112.7227],
  [-7.2518, 112.7083],
  [-7.2374, 112.7486],
  [-7.2472, 112.7802],
  [-7.2677, 112.7282],
  [-7.2729, 112.7541],
  [-7.2594, 112.7705],
  [-7.2824, 112.7896],
  [-7.2891, 112.7148],
  [-7.3048, 112.7366],
  [-7.2926, 112.7642],
  [-7.3144, 112.7861],
  [-7.3222, 112.7162],
  [-7.3273, 112.7549],
  [-7.2713, 112.6901],
  [-7.3351, 112.7798],
];
export const DEMO_POINTS = koordinatDemo.map(([latitude, longitude], indeks) => ({
  id: `demo-sby-${String(indeks + 1).padStart(2, "0")}`,
  name: `Surabaya ${String(indeks + 1).padStart(2, "0")}`,
  latitude,
  longitude,
}));
const pembulatan = (nilai: number, desimal = 1) => Number(nilai.toFixed(desimal));
const waktuISO = (nilai: number) => new Date(nilai).toISOString();
export function demoHistory(index: number, now = Date.now()): Reading[] {
  const akhirWaktu = Math.floor(now / 60000) * 60000 - (index === 15 ? 45 : 1) * 60000;
  return Array.from({ length: 96 }, (_, indeksWaktu) => {
    const waktuPembacaan = akhirWaktu - indeksWaktu * 15 * 60000;
    const jamWib = new Date(waktuPembacaan + 7 * 3600000).getUTCHours();
    const faktorSiang = Math.sin(((jamWib - 8) * Math.PI) / 12);
    const fluktuasi = Math.sin(indeksWaktu * 0.29 + index * 0.8);
    const lonjakan = [4, 7, 10].includes(index)
      ? 11 * Math.exp(-Math.pow((indeksWaktu - 4) / 5, 2))
      : 0;
    const metrics = {
      temperature_c: pembulatan(28.4 + 2.5 * faktorSiang + (index % 4) * 0.3 + fluktuasi * 0.15),
      humidity_pct: pembulatan(74 - 8 * faktorSiang - (index % 3) * 1.2 - fluktuasi),
      tvoc_ppb: Math.round(95 + index * 6 + 14 * fluktuasi + lonjakan * 3),
      pm25_ug_m3: pembulatan(
        22 +
          index * 1.3 +
          3 * fluktuasi +
          lonjakan +
          ([10, 13].includes(index) ? 28 : [4, 7].includes(index) ? 10 : 0),
      ),
    };
    return {
      id: `${DEMO_POINTS[index].id}-${indeksWaktu}`,
      node_id: DEMO_POINTS[index].id,
      observed_at: waktuISO(waktuPembacaan),
      metrics,
      raw_metrics: {
        ...metrics,
        pm25_ug_m3: pembulatan(metrics.pm25_ug_m3 + 0.6 * Math.cos(indeksWaktu * 0.6)),
      },
      gru: {
        target: "pm25_ug_m3",
        value: pembulatan(metrics.pm25_ug_m3 + 0.9 * Math.sin(indeksWaktu * 0.2 + index)),
        model_version: "demo-illustration-not-inference",
        horizon_seconds: 0,
      },
      processing: { data_origin: "synthetic_demo", note: DEMO_NOTICE },
    };
  });
}
export function demoNodes(role = "viewer", now = Date.now()): LiveNode[] {
  return DEMO_POINTS.map((titik, indeks) => {
    const pembacaan = demoHistory(indeks, now)[0];
    const kedaluwarsa = indeks === 15;
    return {
      ...titik,
      location_id: "demo-surabaya",
      gateway_id: `demo-gateway-${1 + Math.floor(indeks / 8)}`,
      pm25_validated: true,
      calibration_version: null,
      role,
      rules: demoRules(indeks, now),
      latest: {
        node_id: titik.id,
        name: titik.name,
        reading_id: pembacaan.id,
        observed_at: pembacaan.observed_at,
        received_at: waktuISO(Date.parse(pembacaan.observed_at) + 1500),
        metrics: pembacaan.metrics,
        gru: pembacaan.gru,
        stale: kedaluwarsa,
        pm25_validated: true,
        quality: {
          data_origin: "synthetic_demo",
          note: DEMO_NOTICE,
          ...(kedaluwarsa ? { reason: "Contoh keterlambatan kiriman" } : {}),
        },
      },
    };
  });
}
export function demoRules(index: number, now = Date.now()) {
  const nilai = demoHistory(index, now)[0].metrics.pm25_ug_m3!;
  return [
    {
      id: `demo-rule-${index}`,
      metric: "pm25_ug_m3",
      high: 40,
      danger_high: 60,
      clear_below: 35,
      unit: "µg/m³",
      cooldown_seconds: 1800,
      enabled: true,
      active: nilai >= 40,
      note: "Ambang skenario demo, bukan baku mutu atau kategori kesehatan.",
    },
  ];
}
export function demoAlerts(index: number, now = Date.now()): Alert[] {
  if (index < 8 && ![4, 7].includes(index)) return [];
  return [
    {
      id: `demo-alert-${index}`,
      node_id: DEMO_POINTS[index].id,
      metric: "pm25_ug_m3",
      value: pembulatan(42 + index * 1.2),
      threshold: 40,
      unit: "µg/m³",
      created_at: waktuISO(now - 22 * 60000),
      acknowledged_at: index % 3 === 0 ? waktuISO(now - 15 * 60000) : null,
    },
  ];
}
export function demoEnvironment(index: number, now = Date.now()): EnvironmentResponse {
  const titik = DEMO_POINTS[index],
    idArea = `demo-area-${titik.id}`;
  const waktuValid = waktuISO(now - 5 * 60000),
    berlakuSampai = waktuISO(now + 3600000);
  const spesifikasi: [string, string, number | string, string, string, string][] = [
    ["weather", "Suhu udara", 31.2, "°C", "model", "Open-Meteo · simulasi"],
    ["weather", "Kelembapan udara", 68, "%", "model", "Open-Meteo · simulasi"],
    ["weather", "Kecepatan angin", 11.5, "km/jam", "model", "Open-Meteo · simulasi"],
    ["weather", "Arah angin", 110, "°", "model", "Open-Meteo · simulasi"],
    ["weather", "Kode kondisi cuaca (WMO)", 2, "", "model", "Open-Meteo · simulasi"],
    [
      "air_quality",
      "Estimasi PM2.5 wilayah",
      18.6,
      "µg/m³",
      "model",
      "CAMS / Open-Meteo · simulasi",
    ],
    [
      "air_quality",
      "Estimasi AQI US wilayah, bukan ISPU",
      68,
      "indeks US AQI",
      "model",
      "CAMS / Open-Meteo · simulasi",
    ],
    ["soil", "Estimasi kadar air tanah 0–1 cm", 0.29, "m³/m³", "model", "Open-Meteo · simulasi"],
    ["soil", "Estimasi suhu tanah 0 cm", 30.6, "°C", "model", "Open-Meteo · simulasi"],
    [
      "fire",
      "Jumlah titik panas pada feed satelit 24 jam",
      0,
      "titik",
      "satellite",
      "FIRMS · simulasi",
    ],
    ["flood", "Prakiraan debit sungai", 17.8, "m³/s", "forecast", "GloFAS / Open-Meteo · simulasi"],
    [
      "earthquake",
      "Cakupan hasil gempa BMKG",
      "Tidak ada entri pada daftar M5+ dalam radius skenario.",
      "",
      "event",
      "BMKG · simulasi",
    ],
  ];
  const fakta: EnvironmentFact[] = spesifikasi.map(
    ([kategori, label, nilai, satuan, jenis, sumber], indeks) => ({
    id: `${idArea}-fact-${indeks}`,
    area_id: idArea,
    category: kategori,
    label,
    value: nilai,
    unit: satuan,
    kind: jenis,
    source: sumber,
    source_url:
      kategori === "fire"
        ? "https://firms.modaps.eosdis.nasa.gov/"
        : kategori === "earthquake"
          ? "https://data.bmkg.go.id/gempabumi/"
          : "https://open-meteo.com/",
    valid_at: jenis === "forecast" ? waktuISO(now + 3600000) : waktuValid,
    fresh_until: berlakuSampai,
    stale: false,
    spatial_context: `Surabaya · titik simulasi ${titik.latitude}, ${titik.longitude}. ${DEMO_NOTICE}`,
    data_origin: "synthetic_demo",
  }),
  );
  const ringkasan: [string, string, string, string, string][] = [
    [
      "weather",
      "Cuaca terasa hangat",
      "Pilih tempat teduh saat beraktivitas di luar.",
      "warm",
      "current",
    ],
    [
      "air_quality",
      "Udara wilayah kategori sedang",
      "Pantau perubahan udara sebelum aktivitas luar yang lama.",
      "notice",
      "current",
    ],
    [
      "soil",
      "Tanah permukaan cukup lembap",
      "Sesuaikan penyiraman dengan kondisi tanah di lokasi.",
      "calm",
      "current",
    ],
    [
      "fire",
      "Tidak ada deteksi pada skenario ini",
      "Ketiadaan deteksi satelit belum menjamin tidak ada kebakaran.",
      "calm",
      "monitoring",
    ],
    [
      "flood",
      "Pantau kondisi sungai setempat",
      "Prakiraan debit tidak menentukan banjir pada rumah atau jalan tertentu.",
      "neutral",
      "forecast",
    ],
    [
      "earthquake",
      "Tidak ada entri pada skenario ini",
      "Ikuti informasi resmi BMKG jika merasakan guncangan.",
      "neutral",
      "reference",
    ],
  ];
  return {
    area: {
      id: idArea,
      name: `Surabaya · ${titik.name}`,
      latitude: titik.latitude,
      longitude: titik.longitude,
      coordinate_source: "synthetic_robot_node",
    },
    facts: fakta,
    providers: [
      {
        provider: "synthetic_demo",
        last_attempt_at: waktuValid,
        last_error: null,
        refresh_after: berlakuSampai,
        facts: fakta,
      },
    ],
    insights: ringkasan.map(([kategori, judul, tindakan, nada, periode]) => ({
      category: kategori,
      title: judul,
      body: DEMO_NOTICE,
      action: tindakan,
      tone: nada,
      period: periode,
      available: true,
      fact_ids: fakta.filter((itemFakta) => itemFakta.category === kategori).map((itemFakta) => itemFakta.id),
      valid_at:
        fakta.find((itemFakta) => itemFakta.category === kategori)?.valid_at || waktuValid,
      fresh_until: berlakuSampai,
      method: "scripted-demo",
    })),
    summary_method: "scripted-demo-not-live-api",
    fetched_at: waktuISO(now),
  };
}
