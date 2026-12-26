import { robotCondition } from "../../../packages/robot-shared/robotCondition.mjs";

export const MOOD_EVERY_MS = 30 * 60000;

const HOOKS = {
  danger: [
    "Aduh, kok aku ngerasa sesak dan panas banget ya. Pasti karena udara di luar sedang buruk nih.",
    "Uhuk uhuk, aduh tenggorokanku nggak enak. Kayaknya udara di luar lagi kotor banget.",
    "Aduh, kepalaku pusing nih. Sepertinya udara di sekitar sini sedang tidak sehat.",
  ],
  warning: [
    "Hmm, hidungku mulai gatal nih. Sepertinya udara di luar mulai kurang bersih.",
    "Eh, aku merasa udaranya agak pengap ya. Yuk kita cek bareng.",
    "Hmm, aku agak kurang nyaman nih. Udara di luar sedang tidak terlalu bersih.",
  ],
  calm: [
    "Yeay, napasku lega banget! Udara di sekitar sini lagi segar.",
    "Halo semuanya! Aku lagi senang nih, udaranya bersih.",
    "Asyik, sensorku bilang udaranya lagi bagus hari ini.",
  ],
};
const MEANING = {
  danger:
    "Artinya debu halus cukup banyak dan bisa masuk ke paru-paru, bikin batuk atau sesak, terutama untuk anak-anak, lansia, dan penderita asma.",
  warning:
    "Artinya udara masih bisa dipakai beraktivitas, tapi teman-teman yang sensitif seperti penderita asma bisa mulai merasa terganggu.",
  calm: "Artinya udara aman untuk beraktivitas di luar.",
};
const ACTION = {
  danger:
    "Yuk tutup jendela, pakai masker N95 atau KN95 kalau harus keluar, tunda olahraga di luar, dan jangan bakar sampah ya.",
  warning:
    "Kalau mau keluar lama, siapkan masker, kurangi olahraga berat di luar, dan hindari asap kendaraan ya.",
  calm: "Waktu yang pas untuk buka jendela supaya udara segar masuk. Tetap jaga ya, jangan bakar sampah.",
};
const FACE = { danger: "danger", warning: "warning", calm: "happy" };

const num = (v, d = 0) => String(Math.round(v * 10 ** d) / 10 ** d).replace(".", ",");

const SPOKEN_METRIC = {
  pm25_ug_m3: ["PM2 koma 5", "mikrogram per meter kubik"],
  dust_ug_m3: ["kadar debu halus", "mikrogram per meter kubik"],
  eco2_ppm: ["karbon dioksida", "ppm"],
  tvoc_ppb: ["uap gas organik", "ppb"],
  temperature_c: ["suhu udara", "derajat Celsius"],
  humidity_pct: ["kelembapan udara", "persen"],
};

export function moodFor({ latest, rules = [], pm25Validated, slot = 0, now = Date.now() }) {
  const condition = robotCondition({ latest, rules, pm25Validated, now });
  if (!condition) return null;
  const { band, metric, value, category } = condition;
  const [label, unit] = SPOKEN_METRIC[metric] || [metric, ""];
  const hooks = HOOKS[band];
  const parts = [
    hooks[slot % hooks.length],
    `Sensorku membaca ${label} di angka ${num(value, 1)}${unit ? " " + unit : ""}, masuk kategori ${category}.`,
    MEANING[band],
    ACTION[band],
  ];
  const t = latest.metrics?.temperature_c;
  if (metric !== "temperature_c" && Number.isFinite(t) && t >= 32)
    parts.push(`Suhunya juga ${num(t, 1)} derajat, jadi minum air putih yang cukup dan cari tempat teduh.`);
  return { band, face: FACE[band], severity: band === "calm" ? null : band, text: parts.join(" ") };
}

export const awakeHour = (now = Date.now()) => {
  const h = new Date(now + 7 * 3600000).getUTCHours();
  return h >= 6 && h < 21;
};

export function startRobotMood({ db, filter, speak, now = Date.now }) {
  async function tick() {
    const t = now();
    if (!awakeHour(t)) return;
    const slot = Math.floor(t / MOOD_EVERY_MS);
    const robots = await db("ae_robots", "enabled=eq.true&quiet=eq.false&select=id,node_id,last_seen_at");
    for (const robot of robots || []) {

      if (!robot.last_seen_at || t - Date.parse(robot.last_seen_at) > 600000) continue;
      const [latest] = await db("ae_latest", "node_id=eq." + filter(robot.node_id) + "&limit=1");
      const [node] = await db("ae_nodes", "id=eq." + filter(robot.node_id) + "&select=pm25_validated&limit=1");
      const rules = await db("ae_rules", "node_id=eq." + filter(robot.node_id));
      const mood = moodFor({ latest, rules, pm25Validated: node?.pm25_validated === true, slot, now: t });
      if (!mood) continue;
      await speak(robot, "mood:" + robot.id + ":" + slot, mood).catch((err) =>
        console.error("[robot mood]", robot.id, err.message),
      );
    }
  }
  const run = () => void tick().catch((err) => console.error("[robot mood]", err.message));
  const timer = setInterval(run, MOOD_EVERY_MS);
  timer.unref();
  return timer;
}
