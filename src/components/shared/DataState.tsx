import { AeroMascot } from "@/components/environment/AeroMascot";
import { Link } from "react-router-dom";

export function DataState({
  loading,
  error,
  empty,
  hint,
  retry,
  title,
  actionLabel,
  actionTo,
  onAction,
}: {
  title?: string;
  loading?: boolean;
  error?: string;
  empty?: string;
  hint?: string;
  retry?: () => void;
  actionLabel?: string;
  actionTo?: string;
  onAction?: () => void;
}) {
  if (loading) {
    return (
      <div className="aero-skeleton-panel" role="status" aria-label="Memuat data">
        <div className="aero-skeleton aero-skeleton-title" />
        <div className="aero-skeleton aero-skeleton-sub" />
        <div className="aero-skeleton-grid">
          <div className="aero-skeleton aero-skeleton-card" />
          <div className="aero-skeleton aero-skeleton-card" />
          <div className="aero-skeleton aero-skeleton-card" />
        </div>
      </div>
    );
  }
  return (
    <div className="live-state" role={error ? "alert" : "status"}>
      <AeroMascot pose={error ? "guide" : "calm"} className="live-state-art" animated={false} />
      <strong>
        {title || (error ? "Data belum dapat dimuat" : empty || "Belum ada data di sini")}
      </strong>
      {error ? (
        <p>{error}</p>
      ) : (
        <p>
          {hint ||
            "Pembacaan sensor, status perangkat, dan riwayat terbaru akan tampil otomatis di sini begitu data tersedia."}
        </p>
      )}
      {error ? (
        <div className="live-actions">
          {retry && (
            <button type="button" className="live-button" onClick={retry}>
              Coba lagi
            </button>
          )}
          <Link className="live-button secondary" to="/login">
            Masuk
          </Link>
        </div>
      ) : actionLabel && (actionTo || onAction) ? (
        <div className="live-actions">
          {actionTo ? (
            <Link className="live-button" to={actionTo}>
              {actionLabel}
            </Link>
          ) : (
            <button type="button" className="live-button" onClick={onAction}>
              {actionLabel}
            </button>
          )}
        </div>
      ) : retry ? (
        <div className="live-actions">
          <button type="button" className="live-button" onClick={retry}>
            Muat ulang data
          </button>
        </div>
      ) : null}
    </div>
  );
}
