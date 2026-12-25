import { SprinklerControl } from "@/components/live/SprinklerControl";
import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  CheckIcon,
  FileSpreadsheet,
  LockKeyhole,
  MapPin,
  Save,
  ArrowUpRight,
  Loader2,
} from "@/components/ui/aeroIcons";
import { useAuth } from "@/hooks/useAuth";
import { useAccess } from "@/hooks/useAccess";
import { ROUTES } from "@/lib/constants";
import { useLiveData } from "@/hooks/useLiveData";
import { DataState } from "@/components/shared/DataState";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";
import { api } from "@/services/api";
import { downloadCsv, rulesCsv, type ExportRule } from "@/lib/csvExport";
import { metricLabels, type LiveNode } from "@/types/live.types";
import "@/styles/management.css";
import { RoleRequestsPanel } from "@/components/account/RoleRequestsPanel";

const ruleNote: Record<string, string> = {
  dust_ug_m3: "Dari sensor debu optik. Dipakai juga untuk semprotan otomatis WATERSENSE.",
  pm25_ug_m3: "Dari pembacaan PM2.5 sensor. Belum dipakai untuk semprotan otomatis.",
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
  onSaved: () => void;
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
          <p>{ruleNote[metric] ?? "Ambang operasional di titik sensor."}</p>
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
          <small>Jeda antarperingatan berulang pada parameter yang sama.</small>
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
      <button className="live-button" type="submit" disabled={busy}>
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
        {busy ? "Menyimpan…" : "Simpan ambang"}
      </button>
    </form>
  );
}

export function ManagementPage() {
  const auth = useAuth();
  const access = useAccess();
  const dashboard = useLiveData<{ nodes: LiveNode[] }>(auth.user ? "/v1/dashboard" : null, 60000);
  const [selected, setSelected] = useState("");
  const [metric, setMetric] = useState("temperature_c");
  const nodes = dashboard.data?.nodes || [];
  const node =
    nodes.find((n) => n.id === selected) ||
    nodes.find((n) => ["super_admin", "admin", "operator"].includes(n.role)) ||
    nodes[0];
  const rules = useLiveData<{ rules: Rule[] }>(
    node ? `/v1/rules?node_id=${encodeURIComponent(node.id)}` : null,
    60000,
  );
  const [exportNotice, setExportNotice] = useState("");
  const [savedNotice, setSavedNotice] = useState("");
  if (access.loading) return <DataState loading />;
  if (access.role === "robot") return <Navigate to={ROUTES.ENVIRONMENT} replace />;
  const canManage = !!node && ["super_admin", "admin", "operator"].includes(node.role);
  const availableMetrics = Object.keys(metricLabels).filter(
    (key) => key !== "tvoc_ppb",
  );
  const fallbackMetric = availableMetrics[0] || "temperature_c";
  const currentMetric = availableMetrics.includes(metric) ? metric : fallbackMetric;
  const saved = rules.data?.rules.find((r) => r.metric === currentMetric);
  return (
    <section className="management-page">
      <header className="live-heading">
        <h1>Kelola kawasan</h1>
      </header>
      {auth.isLoading || (auth.user && dashboard.loading && !dashboard.data) ? (
        <DataState loading />
      ) : !auth.user ? (
        <div className="management-access">
          <LockKeyhole size={28} />
          <h2>Masuk sebagai pengelola lokasi</h2>
          <p>Daftar lalu ajukan peran pengelola. Tim AEROSENSE memverifikasi permintaan Anda.</p>
          <Link className="live-button" to="/login">
            Masuk ke akun
            <ArrowUpRight size={16} />
          </Link>
        </div>
      ) : null}
      {auth.user && !canManage && <RoleRequestsPanel />}
      {!auth.user || auth.isLoading || (auth.user && dashboard.loading && !dashboard.data) ? null : dashboard.error ? (
        <DataState error={dashboard.error} retry={dashboard.refresh} />
      ) : !node ? (
        <DataState empty="Belum ada node publik maupun node pada lokasi akun Anda." />
      ) : (
        <>
          <div className="management-location">
            <label>
              <span>Perangkat pemantauan</span>
              <div className="management-select-row">
                <MapPin size={18} aria-hidden="true" />
                <MonitoringSelect
                  label="Perangkat untuk pengelolaan"
                  value={node.id}
                  onValueChange={(value) => {
                    setSelected(value);
                    setMetric(fallbackMetric);
                    setExportNotice("");
                    setSavedNotice("");
                  }}
                  options={nodes.map((n) => ({ value: n.id, label: n.name }))}
                />
              </div>
            </label>
            <span className="management-role">
              <LockKeyhole size={14} aria-hidden="true" />
              {canManage ? "Akses pengelola lokasi" : "Akses lihat saja"}
            </span>
          </div>
          {canManage && (
            <SprinklerControl key={node.id} nodeId={node.id} nodeName={node.name} />
          )}
          <div className="management-layout">
            <section className="management-rules">
              <div className="management-section-heading">
                <div>
                  <h2>Aturan peringatan</h2>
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
                        <strong>{node.name}</strong>. Pastikan sensor debu/partikulat sudah terhubung, lalu aktifkan untuk mengatur ambang peringatan dan otomasi WATERSENSE.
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
                              dashboard.refresh();
                              rules.refresh();
                            } catch (err) {
                              setSavedNotice(
                                err instanceof Error
                                  ? err.message
                                  : "Gagal mengaktifkan PM2.5 estimasi.",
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
                      onSaved={() => {
                        setSavedNotice(
                          "Ambang tersimpan. Aturan digunakan pada pembacaan berikutnya.",
                        );
                        rules.refresh();
                        dashboard.refresh();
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
            <aside className="management-side">
              <section>
                <FileSpreadsheet size={25} />
                <h2>Ekspor data</h2>
                <button
                  className="live-button secondary"
                  disabled={
                    !canManage || !rules.data?.rules.length || rules.loading || !!rules.error
                  }
                  onClick={() => {
                    downloadCsv(
                      rulesCsv(node, rules.data?.rules || []),
                      `aerosense-ambang-${node.id}.csv`,
                    );
                    setExportNotice("CSV konfigurasi ambang diunduh.");
                  }}
                >
                  Unduh CSV ambang
                </button>
                <Link className="management-history-link" to="/analytics">
                  Buka riwayat & ekspor CSV
                  <ArrowUpRight size={15} />
                </Link>
                {exportNotice && <p role="status">{exportNotice}</p>}
              </section>
            </aside>
          </div>
        </>
      )}
      {auth.user && canManage && <RoleRequestsPanel />}
    </section>
  );
}
