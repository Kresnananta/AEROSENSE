import { dateLabel, metricLabels, type LiveNode } from "@/types/live.types";
import { AnimatedNumber } from "@/components/shared/AnimatedNumber";
import "@/styles/node-readings.css";

export function NodeReadings({ node }: { node: LiveNode }) {
  const pembacaanTerbaru = node.latest;
  const layakDitampilkan =
    !!pembacaanTerbaru?.reading_id && pembacaanTerbaru.quality?.invalid !== true;
  const dataTerkini = layakDitampilkan && !pembacaanTerbaru.stale;
  const kunciMetrik = ["pm25_ug_m3", "temperature_c", "humidity_pct"];
  return (
    <div className="node-reading-block">
      <dl className={"node-readings" + (layakDitampilkan && !dataTerkini ? " is-stale" : "")}>
        {kunciMetrik.map((kunci) => {
          const value = layakDitampilkan ? pembacaanTerbaru?.metrics[kunci] : null;
          return (
            <div key={kunci}>
              <dt>{metricLabels[kunci][0]}</dt>
              <dd>
                {typeof value === "number" &&
                Number.isFinite(value) &&
                (kunci === "temperature_c" || value >= 0) ? (
                  <AnimatedNumber value={value} decimals={1} />
                ) : (
                  "—"
                )}
                <small>{metricLabels[kunci][1]}</small>
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="node-reading-time">
        {dataTerkini
          ? "Dibaca"
          : layakDitampilkan
            ? "Data lama · terakhir dibaca"
            : "Data terbaru belum tersedia · terakhir"}{" "}
        {dateLabel(pembacaanTerbaru?.observed_at)}
      </p>
    </div>
  );
}
