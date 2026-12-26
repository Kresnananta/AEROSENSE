import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Bell, CheckIcon, RefreshCw, Trash2 } from "@/components/ui/aeroIcons";
import { useAuth } from "@/hooks/useAuth";
import { useLiveData } from "@/hooks/useLiveData";
import { DataState } from "@/components/shared/DataState";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";
import { api } from "@/services/api";
import { dateLabel, metricLabels, type Alert, type LiveNode } from "@/types/live.types";

export function NodeAlertsLog() {
  const { user, isLoading: authLoading } = useAuth();
  const [params, setParams] = useSearchParams();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");

  const accountId = user?.id || "guest";
  const dashboard = useLiveData<{ nodes: LiveNode[] }>(
    user ? `/v1/dashboard?account=${encodeURIComponent(accountId)}` : null,
    60000,
  );
  const nodes = dashboard.data?.nodes || [];
  const nodeParam = params.get("node_id") || "__all__";
  const selectedNodeId =
    nodeParam === "__all__" || nodes.some((n) => n.id === nodeParam) ? nodeParam : "__all__";

  const alertsUrl = user
    ? selectedNodeId === "__all__"
      ? `/v1/alerts?account=${encodeURIComponent(accountId)}`
      : `/v1/alerts?node_id=${encodeURIComponent(selectedNodeId)}&account=${encodeURIComponent(accountId)}`
    : null;

  const alertsData = useLiveData<{ alerts: Alert[] }>(alertsUrl, 30000);
  const alerts = alertsData.data?.alerts || [];

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const manageableNodeIds = useMemo(
    () =>
      new Set(
        nodes
          .filter((n) => ["super_admin", "admin", "operator"].includes(n.role))
          .map((n) => n.id),
      ),
    [nodes],
  );

  const manageableAlerts = useMemo(
    () => alerts.filter((a) => manageableNodeIds.has(a.node_id)),
    [alerts, manageableNodeIds],
  );

  useEffect(() => {
    setSelectedIds([]);
    setConfirmClearAll(false);
  }, [selectedNodeId]);

  if (authLoading || !user) return null;

  const selectedSet = new Set(selectedIds);
  const allManageableSelected =
    manageableAlerts.length > 0 && manageableAlerts.every((a) => selectedSet.has(a.id));

  function toggleOne(id: string) {
    setConfirmClearAll(false);
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleAll() {
    setConfirmClearAll(false);
    if (allManageableSelected) setSelectedIds([]);
    else setSelectedIds(manageableAlerts.map((a) => a.id));
  }

  async function dismissIds(ids: string[]) {
    if (!ids.length) return;
    setBusy(true);
    setFeedback("");
    try {
      const res = await api.post<{ deleted: number }>("/v1/alerts/dismiss", { ids });
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
      setFeedback(`${res.deleted || ids.length} peringatan ditandai selesai dan dihapus.`);
      alertsData.refresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Gagal menghapus peringatan.");
    } finally {
      setBusy(false);
    }
  }

  async function dismissAllVisible() {
    setBusy(true);
    setFeedback("");
    try {
      const body =
        selectedNodeId === "__all__"
          ? { all: true }
          : { all: true, node_id: selectedNodeId };
      const res = await api.post<{ deleted: number }>("/v1/alerts/dismiss", body);
      setSelectedIds([]);
      setConfirmClearAll(false);
      setFeedback(`${res.deleted || 0} peringatan selesai ditelusuri dan dibersihkan.`);
      alertsData.refresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Gagal membersihkan peringatan.");
    } finally {
      setBusy(false);
    }
  }

  const activeNodeName =
    selectedNodeId === "__all__"
      ? "Semua node"
      : nodeMap.get(selectedNodeId)?.name || selectedNodeId;

  return (
    <section className="live-panel alerts-log-panel" aria-labelledby="node-alerts-heading">
      <div className="alerts-log-head">
        <div>
          <h2 id="node-alerts-heading">
            <Bell size={18} aria-hidden="true" />
            Riwayat peringatan · {activeNodeName}
          </h2>
          <p className="alerts-log-sub">
            Pilih perangkat untuk memantau peringatan ambang batas. Tandai peringatan yang sudah ditelusuri untuk menghapusnya.
          </p>
        </div>
        <div className="alerts-log-controls">
          <div className="alerts-log-select">
            <MonitoringSelect
              label="Filter peringatan berdasarkan node"
              value={selectedNodeId}
              onValueChange={(value) => {
                const next = new URLSearchParams(params);
                if (value === "__all__") next.delete("node_id");
                else next.set("node_id", value);
                setParams(next, { replace: true });
                setFeedback("");
              }}
              options={[
                { value: "__all__", label: `Semua node (${nodes.length})` },
                ...nodes.map((n) => ({ value: n.id, label: n.name })),
              ]}
            />
          </div>
          <button
            type="button"
            className="live-icon-button"
            aria-label="Perbarui daftar peringatan"
            onClick={() => {
              dashboard.refresh();
              alertsData.refresh();
            }}
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      {manageableAlerts.length > 0 && (
        <div className="alerts-log-toolbar">
          <button
            type="button"
            className="alerts-log-action"
            disabled={busy}
            onClick={toggleAll}
          >
            <CheckIcon size={14} aria-hidden="true" />
            {allManageableSelected ? "Batal pilih semua" : `Pilih semua (${manageableAlerts.length})`}
          </button>

          {selectedIds.length > 0 && (
            <button
              type="button"
              className="alerts-log-action is-danger"
              disabled={busy}
              onClick={() => void dismissIds(selectedIds)}
            >
              <Trash2 size={14} aria-hidden="true" />
              Hapus terpilih ({selectedIds.length})
            </button>
          )}

          {!confirmClearAll ? (
            <button
              type="button"
              className="alerts-log-action is-danger-ghost"
              disabled={busy}
              onClick={() => setConfirmClearAll(true)}
            >
              <Trash2 size={14} aria-hidden="true" />
              Tandai &amp; hapus semua
            </button>
          ) : (
            <div className="alerts-log-confirm" role="group" aria-label="Konfirmasi hapus semua peringatan">
              <span>Hapus semua ({manageableAlerts.length})?</span>
              <button
                type="button"
                className="alerts-log-action is-danger"
                disabled={busy}
                onClick={() => void dismissAllVisible()}
              >
                Ya, hapus
              </button>
              <button
                type="button"
                className="alerts-log-action"
                disabled={busy}
                onClick={() => setConfirmClearAll(false)}
              >
                Batal
              </button>
            </div>
          )}
        </div>
      )}

      {alertsData.error ? (
        <DataState error={alertsData.error} retry={alertsData.refresh} />
      ) : alertsData.loading && !alertsData.data ? (
        <DataState loading />
      ) : !alerts.length ? (
        <p className="alerts-log-empty">
          Belum ada peringatan aktif untuk {activeNodeName.toLowerCase()}. Semua riwayat sudah bersih.
        </p>
      ) : (
        <ul className="live-alerts alerts-log-list">
          {alerts.map((alert) => {
            const canDelete = manageableNodeIds.has(alert.node_id);
            const checked = selectedSet.has(alert.id);
            const nodeName = nodeMap.get(alert.node_id)?.name || alert.node_id;
            const label = metricLabels[alert.metric]?.[0] || alert.metric;
            return (
              <li key={alert.id} className={checked ? "is-selected" : undefined}>
                <div className="alerts-log-main">
                  {canDelete && (
                    <input
                      type="checkbox"
                      className="alerts-log-check"
                      checked={checked}
                      disabled={busy}
                      aria-label={`Tandai peringatan ${label} di ${nodeName}`}
                      onChange={() => toggleOne(alert.id)}
                    />
                  )}
                  <div>
                    <div className="alerts-log-title-row">
                      <strong>
                        {label}:{" "}
                        {alert.value.toLocaleString("id-ID", { maximumFractionDigits: 2 })}{" "}
                        {alert.unit}
                      </strong>
                      {selectedNodeId === "__all__" && (
                        <span className="alerts-log-node-pill">{nodeName}</span>
                      )}
                    </div>
                    <p>
                      Ambang{" "}
                      {alert.threshold.toLocaleString("id-ID", { maximumFractionDigits: 2 })}{" "}
                      {alert.unit} · {dateLabel(alert.created_at)}
                    </p>
                  </div>
                </div>
                {canDelete && (
                  <button
                    type="button"
                    className="live-button secondary alerts-log-row-btn"
                    disabled={busy}
                    onClick={() => void dismissIds([alert.id])}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    Tandai &amp; hapus
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {feedback && (
        <p className="alerts-log-feedback" role="status">
          {feedback}
        </p>
      )}
    </section>
  );
}
