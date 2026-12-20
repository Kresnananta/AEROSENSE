import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { NAV_ITEMS, ROUTES } from "@/lib/constants";
import { ROLE_LABELS, useAccess } from "@/hooks/useAccess";
import { useAuth } from "@/hooks/useAuth";
import {
  Bell,
  FileText,
  LayoutGrid,
  Leaf,
  LineChart,
  Map,
  Menu,
  MessageCircle,
  Radio,
  Settings,
  Settings2,
  UserRound,
  X,
} from "@/components/ui/aeroIcons";

const ICONS: Record<string, React.ElementType> = {
  LayoutGrid,
  Map,
  LineChart,
  FileText,
  Bell,
  MessageCircle,
  Radio,
  Leaf,
  Settings2,
};

const PRIMARY_ITEMS = [
  { path: ROUTES.DASHBOARD, label: "Ringkasan", icon: LayoutGrid },
  { path: ROUTES.ENVIRONMENT, label: "Lingkungan", icon: Leaf },
  { path: ROUTES.AEROBOT, label: "AERO-BOT", icon: MessageCircle },
  { path: ROUTES.SENSOR_MAP, label: "Peta", icon: Map },
] as const;

const MORE_PATHS = [
  ROUTES.ALERTS,
  ROUTES.ANALYTICS,
  ROUTES.NODE_MONITORING,
  ROUTES.MANAGEMENT,
  ROUTES.ESG_REPORTS,
];

export function BottomNav() {
  const { canAudit, canViewModel, canManage, canUseRobotScreen, role } = useAccess();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const moreItems = MORE_PATHS.flatMap((path) =>
    NAV_ITEMS.filter(
      (item) =>
        item.path === path &&
        (item.path !== ROUTES.ESG_REPORTS || canAudit) &&
        (item.path !== ROUTES.MANAGEMENT || canManage),
    ),
  );

  const moreActive =
    pathname === "/robot-screen" ||
    pathname === ROUTES.SYSTEM ||
    moreItems.some((item) => pathname === item.path || pathname.startsWith(`${item.path}/`));

  return (
    <div className="app-dock-wrap">
      {open && (
        <div
          className="app-dock-sheet"
          role="dialog"
          aria-label="Menu lainnya"
        >
          <div className="app-dock-sheet-header">
            <span>{user ? `${ROLE_LABELS[role]} · ${user.email}` : "Menu lainnya"}</span>
            <button
              type="button"
              className="app-dock-sheet-close"
              onClick={() => setOpen(false)}
              aria-label="Tutup menu"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <nav className="app-dock-sheet-list" aria-label="Menu tambahan">
            {moreItems.map((item) => {
              const Icon = ICONS[item.icon] || LayoutGrid;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    `app-dock-sheet-item${isActive ? " is-active" : ""}`
                  }
                >
                  <Icon size={18} aria-hidden="true" />
                  <span>
                    {item.path === ROUTES.ANALYTICS && !canViewModel
                      ? "Riwayat udara"
                      : item.label}
                  </span>
                </NavLink>
              );
            })}
            {canUseRobotScreen && (
              <NavLink
                to="/robot-screen"
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  `app-dock-sheet-item${isActive ? " is-active" : ""}`
                }
              >
                <UserRound size={18} aria-hidden="true" />
                <span>Layar AERO-BOT</span>
              </NavLink>
            )}
            <NavLink
              to={ROUTES.FAQ}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `app-dock-sheet-item${isActive ? " is-active" : ""}`
              }
            >
              <FileText size={18} aria-hidden="true" />
              <span>FAQ</span>
            </NavLink>
            <NavLink
              to={ROUTES.TERMS}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `app-dock-sheet-item${isActive ? " is-active" : ""}`
              }
            >
              <FileText size={18} aria-hidden="true" />
              <span>Ketentuan Layanan</span>
            </NavLink>
            <NavLink
              to={ROUTES.PRIVACY}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `app-dock-sheet-item${isActive ? " is-active" : ""}`
              }
            >
              <FileText size={18} aria-hidden="true" />
              <span>Kebijakan Privasi</span>
            </NavLink>
            <NavLink
              to={user ? ROUTES.SYSTEM : ROUTES.LOGIN}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `app-dock-sheet-item${isActive ? " is-active" : ""}`
              }
            >
              <Settings size={18} aria-hidden="true" />
              <span>{user ? "Pengaturan akun" : "Masuk"}</span>
            </NavLink>
          </nav>
        </div>
      )}

      <nav className="app-bottom-dock" aria-label="Navigasi utama">
        {PRIMARY_ITEMS.map(({ path, label, icon: Icon }) => (
          <NavLink
            key={path}
            to={path}
            title={label}
            aria-label={label}
            data-destination={path}
            className={({ isActive }) => `dock-item${isActive ? " is-active" : ""}`}
          >
            <Icon size={19} aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          title="Lainnya"
          className={`dock-item dock-more-btn${moreActive ? " is-active" : ""}`}
          aria-expanded={open}
          aria-label={open ? "Tutup menu lainnya" : "Buka menu lainnya"}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
          <span>Lainnya</span>
        </button>
      </nav>
    </div>
  );
}
