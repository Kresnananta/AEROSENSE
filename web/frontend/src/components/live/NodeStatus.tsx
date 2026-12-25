import { CheckCircle2, TriangleAlert, OctagonAlert, Clock3 } from "@/components/ui/aeroIcons";
import { sensorSummary } from "@/lib/environmentPresentation";
import type { LiveNode } from "@/types/live.types";

export function NodeStatus({ node }: { node: LiveNode }) {
  const statusPemantauan = sensorSummary(node);
  const Icon =
    statusPemantauan.tone === "calm"
      ? CheckCircle2
      : statusPemantauan.tone === "warning"
        ? TriangleAlert
        : statusPemantauan.tone === "danger"
          ? OctagonAlert
          : Clock3;
  return (
    <span
      className={`node-status status-${statusPemantauan.tone}`}
      title="Berdasarkan ambang sensor (bukan AQI)"
      aria-label={`${statusPemantauan.label}. Berdasarkan ambang sensor yang diatur, bukan AQI atau kategori kesehatan.`}
    >
      <Icon size={14} aria-hidden="true" />
      {statusPemantauan.label}
    </span>
  );
}
