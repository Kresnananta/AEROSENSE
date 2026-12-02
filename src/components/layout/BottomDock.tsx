import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { ROUTES } from "@/lib/constants";
import { useAccess } from "@/hooks/useAccess";
import {
  FileText,
  LayoutGrid,
  Leaf,
  LineChart,
  Map,
  Menu,
  MessageCircle,
  Radio,
  Settings2,
  UserRound,
  X,
} from "@/components/ui/aero-icons";

const PRIMARY_LINKS = [
  { label: "Ringkasan", path: ROUTES.DASHBOARD, icon: LayoutGrid },
  { label: "Lingkungan", path: ROUTES.ENVIRONMENT, icon: Leaf },
  { label: "AERO-BOT", path: ROUTES.AEROBOT, icon: MessageCircle },
  { label: "Peta", path: ROUTES.SENSOR_MAP, icon: Map },
] as const;

export function BottomDock() {
  const { canAudit, canViewModel, canManage, canUseRobotScreen } = useAccess();
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const dockRef = useRef<HTMLDivElement>(null);

  const secondaryLinks = [
    {
      label: canViewModel ? "Riwayat & model" : "Riwayat udara",
      path: ROUTES.ANALYTICS,
      icon: LineChart,
    },
    { label: "Perangkat sensor", path: ROUTES.NODE_MONITORING, icon: Radio },
    ...(canManage ? [{ label: "Kelola kawasan", path: ROUTES.MANAGEMENT, icon: Settings2 }] : []),
    ...(canAudit ? [{ label: "Laporan lingkungan", path: ROUTES.ESG_REPORTS, icon: FileText }] : []),
    ...(canUseRobotScreen ? [{ label: "Layar AERO-BOT", path: "/robot-screen", icon: UserRound }] : []),
  ];

  const isSecondaryActive = secondaryLinks.some(
    (item) => pathname === item.path || pathname.startsWith(`${item.path}/`),
  );

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (dockRef.current && !dockRef.current.contains(event.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [moreOpen]);

  return (
    <div ref={dockRef} className="app-dock-wrap">
      {moreOpen && (
        <div
          id="dock-more-sheet"
          className="app-dock-sheet"
          role="menu"
          aria-label="Menu data dan perangkat"
        >
          <div className="app-dock-sheet-header">
            <span>Data &amp; perangkat</span>
            <button
              type="button"
              className="app-dock-sheet-close"
              onClick={() => setMoreOpen(false)}
              aria-label="Tutup menu lainnya"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="app-dock-sheet-list">
            {secondaryLinks.map(({ label, path, icon: Icon }) => (
              <NavLink
                key={path}
                to={path}
                role="menuitem"
                onClick={() => setMoreOpen(false)}
                className={({ isActive }) =>
                  isActive ? "app-dock-sheet-item is-active" : "app-dock-sheet-item"
                }
              >
                <Icon size={18} aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </div>
        </div>
      )}

      <nav className="app-bottom-dock" aria-label="Navigasi utama">
        {PRIMARY_LINKS.map(({ label, path, icon: Icon }) => (
          <NavLink
            key={path}
            to={path}
            data-destination={path}
            className={({ isActive }) => (isActive ? "dock-item is-active" : "dock-item")}
          >
            <Icon size={19} aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}

        <button
          type="button"
          className={`dock-item dock-more-btn${moreOpen || isSecondaryActive ? " is-active" : ""}`}
          aria-expanded={moreOpen}
          aria-controls="dock-more-sheet"
          onClick={() => setMoreOpen((open) => !open)}
        >
          {moreOpen ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
          <span>Lainnya</span>
        </button>
      </nav>
    </div>
  );
}
