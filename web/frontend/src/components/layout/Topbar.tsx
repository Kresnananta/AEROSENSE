import { Link, useLocation } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useAccess } from "@/hooks/useAccess";
import { useLiveData } from "@/hooks/useLiveData";
import { NAV_ITEMS, ROUTES } from "@/lib/constants";
import type { Alert } from "@/types/live.types";
import { Bell, ChevronRight, Menu, X } from "@/components/ui/aeroIcons";

export function Topbar({
  navOpen = false,
  onToggleNav,
}: {
  navOpen?: boolean;
  onToggleNav?: () => void;
}) {
  const { user } = useAuth();
  const { canViewModel, role } = useAccess();
  const location = useLocation();
  const alertsFeed = useLiveData<{ alerts: Alert[] }>(
    user ? `/v1/alerts?account=${encodeURIComponent(user.id)}` : null,
    60000,
  );
  const cutoffMs = Date.now() - 24 * 3600_000;
  const unreadCount = (alertsFeed.data?.alerts || []).filter(
    (a) => !a.acknowledged_at && (!a.created_at || Date.parse(a.created_at) >= cutoffMs),
  ).length;

  const currentItem = NAV_ITEMS.find((item) => item.path === location.pathname);
  const currentLabel =
    location.pathname === ROUTES.ANALYTICS && !canViewModel
      ? "Riwayat udara"
      : currentItem?.label ??
        (location.pathname.startsWith("/nodes/")
          ? "Detail sensor"
          : location.pathname === ROUTES.SYSTEM
            ? "Pengaturan"
            : "Pemantauan");

  const homeRoute = role === "robot" ? ROUTES.ENVIRONMENT : ROUTES.DASHBOARD;

  return (
    <header className="app-topbar sticky top-0 z-20">
      <div className="app-topbar-inner d-flex align-items-center justify-content-between">
        <div className="d-flex align-items-center gap-3 min-w-0">
          {onToggleNav && (
            <button
              type="button"
              className={`topbar-menu-btn${navOpen ? " is-open" : ""}`}
              onClick={onToggleNav}
              aria-expanded={navOpen}
              aria-controls="app-side-panel"
              aria-label={navOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
            >
              {navOpen ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
            </button>
          )}

          <Link to={homeRoute} className="topbar-brand" aria-label="AEROSENSE Ringkasan">
            <img
              className="topbar-brand-mark"
              src="/assets/brand/aerosense-mark.png"
              width="34"
              height="34"
              alt=""
            />
            <span className="topbar-brand-word">
              AERO<strong>SENSE</strong>
            </span>
          </Link>

          <nav aria-label="Lokasi halaman" className="topbar-breadcrumb d-flex align-items-center min-w-0">
            <strong className="topbar-page-title">{currentLabel}</strong>
          </nav>
        </div>

        <div className="topbar-actions d-flex align-items-center gap-2 sm:gap-3">
          <Link
            to={ROUTES.ALERTS}
            aria-label={
              unreadCount > 0
                ? `Peringatan (${unreadCount} belum ditinjau)`
                : "Peringatan"
            }
            title="Peringatan"
            className={`topbar-icon topbar-alert-link${location.pathname === ROUTES.ALERTS ? " is-active" : ""}`}
          >
            <Bell size={16} aria-hidden="true" />
            {unreadCount > 0 && (
              <span className="topbar-alert-badge" aria-hidden="true">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </Link>

          <Link className="account-link rounded-pill" to={user ? ROUTES.SYSTEM : ROUTES.LOGIN}>
            {user ? "Akun saya" : "Masuk"}
            <ChevronRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </header>
  );
}
