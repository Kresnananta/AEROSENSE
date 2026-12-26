import { useState } from "react";
import { CheckIcon, Loader2, LockKeyhole, MapPin, RefreshCw, Save } from "@/components/ui/aeroIcons";
import { useLiveData } from "@/hooks/useLiveData";
import { DataState } from "@/components/shared/DataState";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";
import { api } from "@/services/api";
import type { ExportRule } from "@/lib/csvExport";
import { metricLabels, type LiveNode } from "@/types/live.types";
import "@/styles/management.css";

const ruleNote: Record<string, string> = {
  dust_ug_m3: "Dari sensor debu optik. Dipakai juga untuk semprotan otomatis WATERSENSE.",
  pm25_ug_m3: "Dari pembacaan PM2.5 sensor. Belum dipakai untuk semprotan otomatis.",
};

interface RulePreset {
  high: number;
  danger_high: number;
  clear_below: number;
  cooldown_minutes: number;
  buttonLabel: string;
  sourceLabel: string;
}

const STANDARD_PRESETS: Record<string, RulePreset> = {
  pm25_ug_m3: {
    high: 55.4,
    danger_high: 150.4,
    clear_below: 35,
    cooldown_minutes: 30,
    buttonLabel: "Reset standar Permen LHK",
    sourceLabel: "Permen LHK No. 14/2020 (ISPU: waspada 55,4 · bahaya 150,4 · pulih 35 µg/m³)",
  },
  dust_ug_m3: {
    high: 55.4,
    danger_high: 150.4,
    clear_below: 35,
    cooldown_minutes: 30,
    buttonLabel: "Reset standar Permen LHK",
    sourceLabel: "Permen LHK No. 14/2020 (ISPU: waspada 55,4 · bahaya 150,4 · pulih 35 µg/m³)",
  },
  temperature_c: {
    high: 35,
    danger_high: 38,
    clear_below: 33,
    cooldown_minutes: 30,
    buttonLabel: "Reset standar operasional",
    sourceLabel: "standar suhu ekstrem Indonesia (waspada 35 · bahaya 38 · pulih 33 °C)",
  },
  humidity_pct: {
    high: 85,
    danger_high: 95,
    clear_below: 78,
    cooldown_minutes: 30,
    buttonLabel: "Reset standar operasional",
    sourceLabel: "standar kelembapan tropis (waspada 85 · bahaya 95 · pulih 78%)",
  },
  eco2_ppm: {
    high: 1000,
    danger_high: 2000,
    clear_below: 800,
    cooldown_minutes: 30,
    buttonLabel: "Reset standar operasional",
    sourceLabel: "standar kualitas udara ruang (waspada 1000 · bahaya 2000 · pulih 800 ppm)",
  },
  tvoc_ppb: {
    high: 500,
    danger_high: 1000,
    clear_below: 300,
    cooldown_minutes: 30,
    buttonLabel: "Reset standar operasional",
    sourceLabel: "standar TVOC ruang (waspada 500 · bahaya 1000 · pulih 300 ppb)",
  },
};

interface Rule extends ExportRule {
  id: string;
}

function ThresholdEditor({
  node,
  metric,
  rule,
  onSaved,
  onEdited,
}: {
  node: LiveNode;
  metric: string;
  rule?: Rule;
  onSaved: (message?: string) => void;
  onEdited: () => void;
}) {
  const [high, setHigh] = useState(rule ? String(rule.high) : "");
  const [danger, setDanger] = useState(rule?.danger_high != null ? String(rule.danger_high) : "");
  const [clear, setClear] = useState(rule ? String(rule.clear_below) : "");
  const [minutes, setMinutes] = useState(String((rule?.cooldown_seconds || 1800) / 60));
  const [enabled, setEnabled] = useState(rule?.enabled ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [metricLabel, unit] = metricLabels[metric] || [metric, ""];
  const preset = STANDARD_PRESETS[metric];

  async function resetToStandard() {
    if (!preset || busy) return;
    setError("");
    onEdited();
    setHigh(String(preset.high));
    setDanger(String(preset.danger_high));
    setClear(String(preset.clear_below));
    setMinutes(String(preset.cooldown_minutes));
    setEnabled(true);
    setBusy(true);
    try {
      await api.post("/v1/rules", {
        node_id: node.id,
        metric,
        high: preset.high,
        danger_high: preset.danger_high,
        clear_below: preset.clear_below,
        unit,
        cooldown_seconds: preset.cooldown_minutes * 60,
        enabled: true,
      });
      onSaved(
        `Ambang ${metricLabel} dikembalikan ke ${preset.sourceLabel} dan langsung aktif pada ${node.name}.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal mengatur ulang ke standar. Coba kembali.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="threshold-editor"
      onSubmit={async (e) => {
        e.preventDefault();
        setError("");
        onEdited();
        const warn = Number(high),
          critical = Number(danger),
          recovery = Number(clear),
          cooldown = Number(minutes) * 60;
        if (
          ![high, danger, clear, minutes].every((v) => v.trim()) ||
          ![warn, critical, recovery, cooldown].every(Number.isFinite)
        ) {
          setError("Lengkapi semua nilai ambang dan jeda notifikasi.");
          return;
        }
        if (critical <= warn) {
          setError("Ambang bahaya harus lebih besar daripada ambang waspada.");
          return;
        }
        if (recovery >= warn) {
          setError("Batas pulih harus lebih kecil daripada ambang waspada.");
          return;
        }
        if (!Number.isInteger(cooldown) || cooldown < 60 || cooldown > 86400) {
          setError("Jeda notifikasi harus berada antara 1 dan 1.440 menit.");
          return;
        }
        setBusy(true);
        try {
          await api.post("/v1/rules", {
            node_id: node.id,
            metric,
            high: warn,
            danger_high: critical,
            clear_below: recovery,
            unit,
            cooldown_seconds: cooldown,
            enabled,
          });
          onSaved();
        } catch (err) {
          setError(
            err instanceof Error ? err.message : "Ambang belum dapat disimpan. Coba kembali.",
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="threshold-form-heading">
        <div>
          <h3>Ambang {metricLabel}</h3>
          <p>{ruleNote[metric] ?? "Ambang operasional khusus untuk perangkat sensor ini."}</p>
        </div>
        <span>{unit}</span>
      </div>
      <div className="threshold-inputs">
        <label>
          Ambang waspada <span>({unit})</span>
          <input
            type="number"
            step="any"
            required
            value={high}
            onChange={(e) => {
              setHigh(e.target.value);
              onEdited();
            }}
            disabled={busy}
          />
        </label>
        <label>
          Ambang bahaya <span>({unit})</span>
          <input
            type="number"
            step="any"
            required
            value={danger}
            onChange={(e) => {
              setDanger(e.target.value);
              onEdited();
            }}
            disabled={busy}
          />
        </label>
        <label>
          Batas pulih <span>({unit})</span>
          <input
            type="number"
            step="any"
            required
            value={clear}
            onChange={(e) => {
              setClear(e.target.value);
              onEdited();
            }}
            disabled={busy}
          />
          <small>Lebih rendah dari ambang waspada agar status tidak berganti terlalu sering.</small>
        </label>
        <label>
          Jeda notifikasi <span>(menit)</span>
          <input
            type="number"
            min="1"
            max="1440"
            step="1"
            required
            value={minutes}
            onChange={(e) => {
              setMinutes(e.target.value);
              onEdited();
            }}
            disabled={busy}
          />
          <small>
            Waktu tunggu minimum sebelum peringatan dikirim ulang bila nilai masih di atas ambang (bukan jadwal kirim rutin).
          </small>
        </label>
      </div>
      <div className="threshold-scale" aria-label="Urutan status berdasarkan ambang">
        <span>
          Di bawah waspada<strong>{high.trim() ? `< ${high} ${unit}` : "Belum diatur"}</strong>
        </span>
        <span>
          Waspada<strong>{high.trim() ? `≥ ${high} ${unit}` : "Belum diatur"}</strong>
        </span>
        <span>
          Bahaya<strong>{danger.trim() ? `≥ ${danger} ${unit}` : "Belum diatur"}</strong>
        </span>
      </div>
      <label className="threshold-enable">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            setEnabled(e.target.checked);
            onEdited();
          }}
          disabled={busy}
        />
        <span>Aktifkan peringatan untuk parameter ini</span>
      </label>
      {error && (
        <p className="threshold-error" role="alert">
          {error}
        </p>
      )}
      <div className="threshold-actions">
        <button className="live-button" type="submit" disabled={busy}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          {busy ? "Menyimpan…" : "Simpan ambang"}
        </button>
        {preset && (
          <button
            className="threshold-reset-btn"
            type="button"
            disabled={busy}
            onClick={resetToStandard}
            title={`Atur ulang ke ${preset.sourceLabel}`}
          >
            <RefreshCw size={15} aria-hidden="true" />
            {preset.buttonLabel}
          </button>
        )}
      </div>
    </form>
  );
}

export function ThresholdRulesPanel({
  nodes,
  onChanged,
}: {
  nodes: LiveNode[];
  onChanged?: () => void;
}) {
  const [selectedId, setSelectedId] = useState("");
  const [metric, setMetric] = useState("pm25_ug_m3");
  const [savedNotice, setSavedNotice] = useState("");

  const node =
    nodes.find((n) => n.id === selectedId) ||
    nodes.find((n) => ["super_admin", "admin", "operator"].includes(n.role)) ||
    nodes[0];

  const rules = useLiveData<{ rules: Rule[] }>(
    node ? `/v1/rules?node_id=${encodeURIComponent(node.id)}` : null,
    60000,
  );

  if (!node) return null;

  const canManage = ["super_admin", "admin", "operator"].includes(node.role);
  const availableMetrics = Object.keys(metricLabels).filter((key) => key !== "tvoc_ppb");
  const fallbackMetric = availableMetrics[0] || "temperature_c";
  const currentMetric = availableMetrics.includes(metric) ? metric : fallbackMetric;
  const saved = rules.data?.rules.find((r) => r.metric === currentMetric);

  return (
    <section id="aturan-peringatan" className="management-rules sensor-rules-panel">
      <div className="sensor-rules-head">
        <div>
          <h2>Aturan peringatan per sensor</h2>
          <p className="sensor-rules-sub">
            Setiap perangkat memiliki ambang waspada, bahaya, dan jeda notifikasi sendiri.
          </p>
        </div>
        <div className="sensor-rules-node-picker">
          <MapPin size={15} aria-hidden="true" />
          <MonitoringSelect
            label="Pilih perangkat sensor"
            value={node.id}
            onValueChange={(value) => {
              setSelectedId(value);
              setSavedNotice("");
            }}
            options={nodes.map((n) => ({ value: n.id, label: n.name }))}
          />
        </div>
      </div>

      {rules.error ? (
        <DataState error={rules.error} retry={rules.refresh} />
      ) : rules.loading && !rules.data ? (
        <DataState loading />
      ) : (
        <>
          <div className="management-parameters" aria-label="Pilih parameter ambang">
            {availableMetrics.map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={currentMetric === key}
                onClick={() => {
                  setMetric(key);
                  setSavedNotice("");
                }}
              >
                {metricLabels[key][0]}
                {rules.data?.rules.some((r) => r.metric === key && r.enabled) && (
                  <CheckIcon size={14} className="rule-active-check" aria-label="Aturan aktif" />
                )}
              </button>
            ))}
          </div>

          {currentMetric === "pm25_ug_m3" && !node.pm25_validated ? (
            <div className="management-readonly" style={{ display: "grid", gap: "12px", justifyItems: "start" }}>
              <p style={{ margin: 0 }}>
                Parameter <strong>PM2.5 estimasi</strong> belum diaktifkan pada node{" "}
                <strong>{node.name}</strong>. Pastikan sensor partikulat sudah terhubung, lalu aktifkan untuk mengatur ambang peringatan.
              </p>
              {canManage ? (
                <button
                  type="button"
                  className="live-button"
                  onClick={async () => {
                    try {
                      await api.patch(`/v1/nodes/${encodeURIComponent(node.id)}`, {
                        pm25_validated: true,
                      });
                      setSavedNotice("PM2.5 estimasi berhasil diaktifkan untuk node ini.");
                      onChanged?.();
                      rules.refresh();
                    } catch (err) {
                      setSavedNotice(
                        err instanceof Error ? err.message : "Gagal mengaktifkan PM2.5 estimasi.",
                      );
                    }
                  }}
                >
                  Aktifkan PM2.5 estimasi
                </button>
              ) : (
                <p style={{ margin: 0 }}>Hubungi admin atau pengelola lokasi untuk mengaktifkan.</p>
              )}
            </div>
          ) : canManage ? (
            <ThresholdEditor
              key={`${node.id}:${currentMetric}:${saved?.high}:${saved?.danger_high}:${saved?.clear_below}:${saved?.enabled}:${saved?.cooldown_seconds}`}
              node={node}
              metric={currentMetric}
              rule={saved}
              onEdited={() => setSavedNotice("")}
              onSaved={(customMessage) => {
                setSavedNotice(
                  customMessage ||
                    "Ambang tersimpan dan langsung aktif untuk pembacaan berikutnya pada " +
                      node.name +
                      ".",
                );
                rules.refresh();
                onChanged?.();
              }}
            />
          ) : (
            <div className="management-readonly">
              <LockKeyhole size={21} />
              <p>Untuk mengubah ambang, minta akses pengelola kepada admin.</p>
              {saved ? (
                <dl>
                  <div>
                    <dt>Waspada</dt>
                    <dd>
                      {saved.high} {saved.unit}
                    </dd>
                  </div>
                  <div>
                    <dt>Bahaya</dt>
                    <dd>
                      {saved.danger_high ?? "Belum diatur"}{" "}
                      {saved.danger_high != null && saved.unit}
                    </dd>
                  </div>
                  <div>
                    <dt>Pulih di bawah</dt>
                    <dd>
                      {saved.clear_below} {saved.unit}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p>Belum ada aturan untuk parameter ini.</p>
              )}
            </div>
          )}

          {savedNotice && (
            <p className="threshold-success" role="status">
              {savedNotice}
            </p>
          )}
        </>
      )}
    </section>
  );
}
