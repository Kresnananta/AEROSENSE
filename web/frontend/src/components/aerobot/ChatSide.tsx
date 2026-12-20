import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Hand, MapPin } from "@/components/ui/aeroIcons";
import { Link } from "react-router-dom";
import { AeroMascot, GREETING_MS, type MascotPose } from "@/components/environment/AeroMascot";
import type { LiveNode } from "@/types/live.types";
import { robotCondition } from "../../../../../packages/robot-shared/robotCondition.mjs";

const number = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
const time = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const suasanaRobot = {
  calm: { pose: "calm", title: "Aku sehat!", action: "Yuk, jaga udara tetap nyaman. Hindari membakar sampah." },
  warning: { pose: "watch", title: "Aku agak khawatir", action: "Jauhi sumber asap dan kurangi aktivitas berat di luar." },
  danger: { pose: "alert", title: "Aku kurang nyaman", action: "Tunda aktivitas berat di luar dan hindari area berasap." },
  unknown: { pose: "calm", title: "Aku sehat!", action: "Pilih titik sensor untuk melihat bagaimana perasaanku." },
} satisfies Record<string, { pose: MascotPose; title: string; action: string }>;

export function ChatSide({ node, loading, refreshFailed, fixedLocation }: { node?: LiveNode; loading: boolean; refreshFailed: boolean; fixedLocation: boolean }) {
  const [greeting, setGreeting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const pembacaan = node?.latest;
  const kondisiSensor = robotCondition({
    latest: pembacaan,
    rules: node?.rules,
    pm25Validated: node?.pm25_validated,
  });
  const tingkatKondisi = kondisiSensor?.band ?? "unknown";
  const suasana = suasanaRobot[tingkatKondisi];
  const waktuPembacaan = pembacaan?.observed_at ? new Date(pembacaan.observed_at) : null;
  const ringkasanPembacaan = kondisiSensor
    ? `${kondisiSensor.metric === "pm25_ug_m3" ? "PM2.5" : "Debu sensor"} ${number.format(kondisiSensor.value)} µg/m³${refreshFailed ? " · terakhir diterima" : ""}`
    : loading ? "Memuat pembacaan…" : refreshFailed ? "Data sensor belum dapat dimuat" : "Kondisi udara belum diketahui.";
  const sapaanTampil = greeting ? "Halo!" : suasana.title;
  return (
    <aside className="robotMood" data-mood={tingkatKondisi} aria-label="Kondisi AERO-BOT">
      <div className="robot-mood-scene">
        <p className="robot-mood-bubble" role="status" key={sapaanTampil}>{sapaanTampil}</p>
        <AeroMascot pose={suasana.pose} greeting={greeting} />
      </div>
      <div className="robot-mood-body">
        <div className="robot-mood-reading">
          <p>{ringkasanPembacaan}</p>
          {node && <span className="robot-mood-location"><MapPin size={14} aria-hidden="true" />{node.name}
            {waktuPembacaan && Number.isFinite(waktuPembacaan.getTime()) && <> · <time dateTime={pembacaan?.observed_at ?? undefined}>{time.format(waktuPembacaan)} WIB</time></>}
          </span>}
        </div>
        <p className="robot-mood-tip">{tingkatKondisi === "unknown" && (node || loading || refreshFailed || fixedLocation) ? "Cek lagi saat pembacaan tersedia." : suasana.action}</p>
        <div className="robot-mood-actions">
          <button type="button" className="robot-mood-greet" aria-disabled={greeting} onClick={() => {
            if (greeting) return;
            setGreeting(true);
            timer.current = setTimeout(() => setGreeting(false), GREETING_MS);
          }}><Hand size={16} aria-hidden="true" />{greeting ? "Halo!" : "Sapa aku"}</button>
          {node && <Link to={`/nodes/${encodeURIComponent(node.id)}`}>Lihat sensor <ArrowUpRight size={15} aria-hidden="true" /></Link>}
        </div>
      </div>
    </aside>
  );
}
