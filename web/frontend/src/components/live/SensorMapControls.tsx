import { ChevronDown } from "@/components/ui/aeroIcons";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";
import { MapSymbol } from "./MapSymbol";
import { HEAT_LAYERS, type HeatLayerKey } from "./heatLayers";
import type { Hazards } from "@/types/weather.types";
import { dateLabel, type LiveNode } from "@/types/live.types";

export type EventType = "none" | "fire" | "earthquake" | "all";

type SensorMapControlsProps = {
  nodes: LiveNode[];
  node: LiveNode;
  eventType: EventType;
  heat: HeatLayerKey | "off";
  eventCountLabel: string;
  checkedAt?: string;
  eventWarning: string;
  hasWatersense: boolean;
  hazardData: Hazards | null;
  onNodeChange: (nodeId: string) => void;
  onNodePreview: (nodeId: string | null) => void;
  onEventTypeChange: (eventType: string) => void;
  onHeatChange: (heat: string) => void;
};

function quakeDescription(feed: Hazards["quake_feed"] | undefined) {
  if (feed === "bmkg_web") {
    return "hingga 30 kejadian M5,0+ dari daftar nasional BMKG";
  }
  if (feed === "bmkg_json") {
    return "hingga 15 kejadian M5,0+ dari umpan BMKG";
  }
  return "catatan BMKG M5,0+ dalam 7 hari terakhir";
}

export function SensorMapControls({
  nodes,
  node,
  eventType,
  heat,
  eventCountLabel,
  checkedAt,
  eventWarning,
  hasWatersense,
  hazardData,
  onNodeChange,
  onNodePreview,
  onEventTypeChange,
  onHeatChange,
}: SensorMapControlsProps) {
  return (
    <div className="map-controls">
      <div className="map-controls-main">
        <label className="map-filter">
          <span>Titik acuan</span>
          {nodes.length > 1 ? (
            <MonitoringSelect
              label="Titik acuan"
              value={node.id}
              onValueChange={onNodeChange}
              onPreviewChange={onNodePreview}
              options={nodes.map((sensor) => ({ value: sensor.id, label: sensor.name }))}
            />
          ) : (
            <strong className="map-reference">{node.name}</strong>
          )}
        </label>
        <label className="map-filter">
          <span>Kejadian publik</span>
          <MonitoringSelect
            label="Kejadian publik"
            searchable={false}
            value={eventType}
            onValueChange={onEventTypeChange}
            options={[
              { value: "none", label: "Sembunyikan" },
              { value: "all", label: "Semua kejadian" },
              { value: "fire", label: "Titik panas" },
              { value: "earthquake", label: "Gempa" },
            ]}
          />
        </label>
        <div className="map-filter map-filter-layers">
          <span>Lapisan wilayah</span>
          <div className="map-layer-pills" role="group" aria-label="Pilih lapisan wilayah peta">
            <button
              type="button"
              aria-pressed={heat === "off"}
              onClick={() => onHeatChange("off")}
            >
              Peta dasar
            </button>
            {Object.entries(HEAT_LAYERS).map(([value, layer]) => (
              <button
                key={value}
                type="button"
                aria-pressed={heat === value}
                onClick={() => onHeatChange(value)}
              >
                {layer.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="map-controls-meta">
        <span role="status">{nodes.length} node{eventCountLabel}</span>
        <details className="map-info">
          <summary>
            Legenda & cakupan <ChevronDown size={14} aria-hidden="true" />
          </summary>
          <div className="map-info-content">
            <div className="map-event-legend">
              <span className="legend-sensor">
                <MapSymbol kind="sensor" />
                Node AEROSENSE
              </span>
              {hasWatersense && (
                <span className="legend-watersense">
                  <MapSymbol kind="watersense" />
                  WATERSENSE
                </span>
              )}
              <span className="legend-fire">
                <MapSymbol kind="fire" />
                Titik panas satelit
              </span>
              <span className="legend-earthquake">
                <MapSymbol kind="earthquake" />
                Episenter gempa BMKG
              </span>
            </div>
            <p>
              Titik acuan: <strong>{node.name}</strong>
              <br />
              {node.latitude}, {node.longitude}
            </p>
            <p>
              Titik panas: feed 24 jam, radius 50 km. Deteksi satelit belum mengonfirmasi kebakaran.
            </p>
            <p>
              Gempa: {quakeDescription(hazardData?.quake_feed)}. Pin menandai episenter, lingkaran
              menunjukkan jumlah gempa berdekatan.
            </p>
            <p>Diperiksa {dateLabel(checkedAt)}</p>
            <p>Perbesar dengan mencubit layar, klik dua kali, atau tekan +/− saat peta terfokus.</p>
            <p>
              Titik biru menunjukkan lokasi perangkat setelah Anda mengizinkan akses lokasi.
              Koordinat tetap di peramban dan tidak dikirim ke server AEROSENSE.
            </p>
          </div>
        </details>
      </div>
      {eventType !== "none" && eventWarning && (
        <p className="map-event-notice" role="status">
          {eventWarning}
        </p>
      )}
    </div>
  );
}
