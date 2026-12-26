import { robotCondition } from "../../../packages/robot-shared/robotCondition.mjs";
import { awakeHour, MOOD_EVERY_MS } from "./robotMood.mjs";

const METRIC_LABELS = {
  pm25_ug_m3: ["PM2.5", "µg/m³", "PM2 koma 5"],
  dust_ug_m3: ["Debu halus", "µg/m³", "debu halus"],
  eco2_ppm: ["eCO₂", "ppm", "karbon dioksida"],
  tvoc_ppb: ["TVOC", "ppb", "uap gas organik"],
  temperature_c: ["Suhu", "°C", "suhu udara"],
  humidity_pct: ["Kelembapan", "%", "kelembapan udara"],
};

function fmtNum(v) {
  if (!Number.isFinite(v)) return "–";
  return String(Math.round(v * 10) / 10).replace(".", ",");
}

function tipsFor(metric, band) {
  if (metric === "pm25_ug_m3" || metric === "dust_ug_m3") {
    if (band === "danger") {
      return [
        "Tetap di dalam ruangan dan tutup pintu serta jendela rapat-rapat.",
        "Pakai masker N95 atau KN95 bila terpaksa harus keluar ruangan.",
        "Tunda olahraga dan aktivitas fisik berat di luar ruangan.",
        "Perhatikan anak-anak, lansia, dan warga yang memiliki riwayat asma.",
      ];
    }
    if (band === "warning") {
      return [
        "Gunakan masker saat beraktivitas lama di luar ruangan.",
        "Kurangi olahraga berat di luar dan lebih sering istirahat di dalam.",
        "Tutup jendela bila udara luar mulai terasa berdebu atau pengap.",
      ];
    }
    return [
      "Udara bersih dan aman — waktu yang pas untuk membuka jendela agar udara segar masuk.",
      "Cocok untuk berjalan kaki atau beraktivitas ringan di luar ruangan.",
      "Tetap jaga kebersihan udara dengan tidak membakar sampah.",
    ];
  }
  if (metric === "eco2_ppm") {
    if (band === "danger") {
      return [
        "Segera buka jendela atau pintu agar udara segar dari luar mengalir masuk.",
        "Nyalakan kipas angin atau exhaust untuk membantu sirkulasi ruangan.",
        "Istirahat sejenak di area terbuka bila kepala mulai terasa berat atau mengantuk.",
      ];
    }
    return [
      "Buka sedikit jendela atau ventilasi supaya udara ruangan tetap berganti.",
      "Minum air putih dan regangkan badan sejenak agar tetap fokus.",
    ];
  }
  if (metric === "tvoc_ppb") {
    return [
      "Buka ventilasi atau jendela agar ruangan cepat teraliri udara segar.",
      "Menjauh dulu dari area berbau tajam seperti asap, cat, atau pembersih kimia.",
      "Gunakan masker atau pindah ke ruangan lain bila mata dan hidung terasa perih.",
    ];
  }
  if (metric === "temperature_c") {
    if (band === "calm") {
      return [
        "Suhu udara terasa nyaman untuk beraktivitas di dalam maupun di luar ruangan.",
        "Tetap jaga asupan air putih secara rutin sepanjang hari.",
      ];
    }
    return [
      "Perbanyak minum air putih walau belum merasa haus.",
      "Pilih tempat teduh dan kurangi aktivitas berat di bawah terik matahari.",
      "Gunakan pakaian yang ringan, longgar, dan menyerap keringat.",
    ];
  }
  if (metric === "humidity_pct") {
    return [
      "Buka ventilasi atau nyalakan kipas agar udara di dalam ruangan tetap mengalir.",
      "Gunakan pakaian yang ringan dan mudah menyerap keringat.",
      "Jaga ruangan tetap kering agar tidak terasa pengap.",
    ];
  }
  return [
    "Pantau pembaruan kondisi lingkungan berkala di layar AEROSENSE.",
    "Sesuaikan aktivitas luar ruangan dengan kondisi udara saat ini.",
  ];
}

function defaultAlertSpeech(nodeName, metric, val, unit, threshold, band) {
  const [, , spoken] = METRIC_LABELS[metric] || [metric, unit, metric];
  const v = fmtNum(val);
  const t = fmtNum(threshold);
  if (band === "danger") {
    return `Hati-hati ya! Kondisi di sekitar ${nodeName} masuk kategori bahaya. ${spoken} terukur ${v} ${unit}, jauh melewati batas aman ${t}. Sebaiknya tetap di dalam ruangan, tutup jendela, dan pakai masker bila terpaksa keluar.`;
  }
  return `Halo, izin mengingatkan ya. ${spoken} di sekitar ${nodeName} mulai naik ke angka ${v} ${unit}, melewati batas waspada ${t}. Siapkan masker dan kurangi aktivitas berat di luar ruangan ya.`;
}

function defaultCheckinSpeech(nodeName, metric, val, unit, band) {
  const [, , spoken] = METRIC_LABELS[metric] || [metric, unit, metric];
  const v = fmtNum(val);
  if (band === "danger") {
    return `Halo, kondisi di ${nodeName} saat ini masih tinggi. ${spoken} di angka ${v} ${unit}. Sebaiknya tetap di dalam ruangan dan pakai masker bila harus keluar ya.`;
  }
  if (band === "warning") {
    return `Halo semuanya! Cek kondisi rutin di ${nodeName}. ${spoken} saat ini di angka ${v} ${unit}, masuk kategori waspada. Jangan lupa siapkan masker bila beraktivitas lama di luar ya.`;
  }
  return `Halo semuanya! Cek kondisi rutin di ${nodeName}. Kabar baik, ${spoken} terukur ${v} ${unit} dan masuk kategori baik. Udara segar dan aman untuk beraktivitas, yuk tetap jaga lingkungan kita!`;
}

export async function buildRobotBulletin({ db, filter, userId, now = Date.now() }) {
  const memberships = await db("ae_members", "user_id=eq." + filter(userId));
  const isSuper = (memberships || []).some((m) => m.role === "super_admin");
  let nodes = [];
  if (isSuper) {
    nodes = await db(
      "ae_nodes",
      "enabled=eq.true&select=id,name,pm25_validated,location_id",
    );
  } else {
    const locIds = [...new Set((memberships || []).map((m) => m.location_id).filter(Boolean))];
    const ownNodes = locIds.length
      ? await db(
          "ae_nodes",
          "enabled=eq.true&location_id=in.(" + locIds.map(filter).join(",") + ")&select=id,name,pm25_validated,location_id",
        )
      : [];
    const pubNodes = await db(
      "ae_nodes",
      "enabled=eq.true&public_read=eq.true&select=id,name,pm25_validated,location_id",
    );
    const byId = new Map();
    for (const n of [...(pubNodes || []), ...(ownNodes || [])]) byId.set(n.id, n);
    nodes = [...byId.values()];
  }
  if (!nodes?.length) return { latest_alert: null, daily_checkin: null, server_time: now };

  const nodeIds = nodes.map((n) => n.id);
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const inNodes = nodeIds.map(filter).join(",");
  const tenMinAgo = new Date(now - 10 * 60_000).toISOString();

  const [recentAlerts, rules, latestRows] = await Promise.all([
    db(
      "ae_alerts",
      `node_id=in.(${inNodes})&created_at=gte.${filter(tenMinAgo)}&order=created_at.desc&limit=1`,
    ).catch(() => []),
    db(
      "ae_rules",
      `node_id=in.(${inNodes})&enabled=eq.true&select=id,node_id,metric,high,danger_high,clear_below,enabled,active,unit`,
    ).catch(() => []),
    db("ae_latest", `node_id=in.(${inNodes})&order=observed_at.desc`).catch(() => []),
  ]);

  let latest_alert = null;
  const a = recentAlerts?.[0];
  if (a) {
    const node = nodeMap.get(a.node_id);
    const rule = (rules || []).find((r) => r.id === a.rule_id || (r.node_id === a.node_id && r.metric === a.metric));
    const latestForNode = (latestRows || []).find((row) => row.node_id === a.node_id);
    const currentMetricVal = latestForNode?.metrics?.[a.metric];
    const clearBelow = typeof rule?.clear_below === "number" && Number.isFinite(rule.clear_below) ? rule.clear_below : null;
    // Skip older alert if the node has already recovered to a newer healthy reading
    const recovered =
      latestForNode &&
      Date.parse(latestForNode.observed_at || "") > Date.parse(a.created_at || "") &&
      typeof currentMetricVal === "number" &&
      Number.isFinite(currentMetricVal) &&
      (clearBelow !== null ? currentMetricVal <= clearBelow : currentMetricVal < Number(rule?.high ?? a.threshold));

    if (!recovered) {
      const val = Number(a.value);
      const high = Number(rule?.high ?? a.threshold);
      const dangerHigh =
        typeof rule?.danger_high === "number" && Number.isFinite(rule.danger_high)
          ? rule.danger_high
          : null;
      const isDanger =
        (dangerHigh !== null && val >= dangerHigh) ||
        (dangerHigh === null &&
          ((["pm25_ug_m3", "dust_ug_m3"].includes(a.metric) && val >= 150) ||
            (a.metric === "eco2_ppm" && val >= 2000) ||
            (a.metric === "temperature_c" && val >= 37) ||
            (high > 0 && val >= high * 2.5)));
      const severity = isDanger ? "danger" : "warning";
      const [metricLabel, defaultUnit] = METRIC_LABELS[a.metric] || [a.metric, a.unit || ""];
      const unit = a.unit || defaultUnit;

      const [cmdRows, readingRows] = await Promise.all([
        db(
          "ae_commands",
          `dedupe_key=like.${filter(`alert:${a.id}:*`)}&order=created_at.desc&limit=1&select=body`,
        ).catch(() => []),
        a.reading_id
          ? db("ae_readings", `id=eq.${filter(a.reading_id)}&select=boot_id&limit=1`).catch(() => [])
          : Promise.resolve([]),
      ]);
      const cmdText = cmdRows?.[0]?.body?.text;
      const isDemo = readingRows?.[0]?.boot_id === "demo-alert";
      const speech =
        typeof cmdText === "string" && cmdText.trim() && !/pm25_ug_m3|ambang operasional/i.test(cmdText)
          ? cmdText.trim()
          : defaultAlertSpeech(node?.name || a.node_id, a.metric, val, unit, high, severity);

      latest_alert = {
        id: a.id,
        node_id: a.node_id,
        node_name: node?.name || a.node_id,
        metric: a.metric,
        metric_label: metricLabel,
        value: val,
        threshold: high,
        danger_high: dangerHigh,
        unit,
        severity,
        face: severity,
        is_demo: isDemo,
        title: severity === "danger" ? `Peringatan Bahaya · ${node?.name || a.node_id}` : `Peringatan Waspada · ${node?.name || a.node_id}`,
        speech,
        tips: tipsFor(a.metric, severity),
        created_at: a.created_at,
      };
    }
  }

  let daily_checkin = null;
  if (awakeHour(now)) {
    const slotNum = Math.floor(now / MOOD_EVERY_MS);
    const wibDay = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
    for (const latest of latestRows || []) {
      const node = nodeMap.get(latest.node_id);
      if (!node) continue;
      const nodeRules = (rules || []).filter((r) => r.node_id === node.id);
      const cond = robotCondition({
        latest,
        rules: nodeRules,
        pm25Validated: node.pm25_validated === true,
        now,
      });
      if (!cond) continue;
      const [metricLabel, unit] = METRIC_LABELS[cond.metric] || [cond.metric, ""];
      const face = cond.band === "calm" ? "happy" : cond.band;
      const latestReadingRow = latest.reading_id
        ? (await db("ae_readings", `id=eq.${filter(latest.reading_id)}&select=boot_id&limit=1`).catch(() => []))?.[0]
        : null;
      const isDemoCheckin = latestReadingRow?.boot_id === "demo-alert";
      daily_checkin = {
        slot: isDemoCheckin ? `demo:${latest.reading_id}` : `${wibDay}:${slotNum}:${node.id}`,
        is_demo: isDemoCheckin,
        node_id: node.id,
        node_name: node.name,
        band: cond.band,
        face,
        metric: cond.metric,
        metric_label: metricLabel,
        value: cond.value,
        unit,
        category: cond.category,
        observed_at: latest.observed_at,
        title:
          cond.band === "danger"
            ? `Kondisi Udara Bahaya · ${node.name}`
            : cond.band === "warning"
              ? `Kondisi Udara Waspada · ${node.name}`
              : `Cek Kondisi Rutin · ${node.name}`,
        speech: defaultCheckinSpeech(node.name, cond.metric, cond.value, unit, cond.band),
        tips: tipsFor(cond.metric, cond.band),
      };
      break;
    }
  }

  return { latest_alert, daily_checkin, server_time: now };
}
