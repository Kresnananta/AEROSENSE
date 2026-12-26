import { SprinklerControl } from "@/components/live/SprinklerControl";
import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  FileSpreadsheet,
  LockKeyhole,
  MapPin,
  ArrowUpRight,
} from "@/components/ui/aeroIcons";
import { useAuth } from "@/hooks/useAuth";
import { useAccess } from "@/hooks/useAccess";
import { ROUTES } from "@/lib/constants";
import { useLiveData } from "@/hooks/useLiveData";
import { DataState } from "@/components/shared/DataState";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";
import { downloadCsv, rulesCsv, type ExportRule } from "@/lib/csvExport";
import type { LiveNode } from "@/types/live.types";
import "@/styles/management.css";
import { RoleRequestsPanel } from "@/components/account/RoleRequestsPanel";

interface Rule extends ExportRule {
  id: string;
}

export function ManagementPage() {
  const auth = useAuth();
  const access = useAccess();
  const dashboard = useLiveData<{ nodes: LiveNode[] }>(auth.user ? "/v1/dashboard" : null, 60000);
  const [selected, setSelected] = useState("");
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
  if (access.loading) return <DataState loading />;
  if (access.role === "robot") return <Navigate to={ROUTES.ENVIRONMENT} replace />;
  const canManage = !!node && ["super_admin", "admin", "operator"].includes(node.role);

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
                    setExportNotice("");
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
            <section className="management-rules management-shortcut-card">
              <h2>Aturan ambang peringatan</h2>
              <p>
                Pengaturan ambang waspada, bahaya, batas pulih, dan jeda notifikasi untuk setiap perangkat kini dikelola langsung di halaman <strong>Perangkat sensor</strong>.
              </p>
              <div className="management-shortcut-actions">
                <Link className="live-button" to="/nodes#aturan-peringatan">
                  Atur ambang di Perangkat sensor
                  <ArrowUpRight size={16} />
                </Link>
                <Link className="live-button secondary" to={`/alerts?node_id=${encodeURIComponent(node.id)}`}>
                  Buka riwayat peringatan
                  <ArrowUpRight size={16} />
                </Link>
              </div>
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
