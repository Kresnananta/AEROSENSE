import { lazy, Suspense, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { BottomNav } from "./BottomNav";
import { Topbar } from "./Topbar";
import { AccessProvider } from "./AccessProvider";
import { DEMO_MODE } from "@/lib/demoMode";
import { DemoBanner } from "@/components/shared/DemoBanner";
import { DataState } from "@/components/shared/DataState";
import { RoleRequestDialog } from "@/components/account/RoleRequestDialog";
import { GlobalRobotOverlay } from "./GlobalRobotOverlay";

const AeroBotPage = lazy(() =>
  import("@/pages/aerobot/AeroBotPage").then((m) => ({ default: m.AeroBotPage })),
);

export function DashboardLayout() {
  return (
    <AccessProvider>
      <DashboardShell />
    </AccessProvider>
  );
}

function DashboardShell() {
  const location = useLocation();
  const onChat = location.pathname === "/aerobot";
  const [chatVisited, setChatVisited] = useState(onChat);

  useEffect(() => {
    if (onChat) setChatVisited(true);
  }, [onChat]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [location.pathname]);

  return (
    <div
      className={`app-shell app-shell-vertical flex flex-col min-h-[100dvh] bg-[#eef6ff] text-[#0b2342] ${DEMO_MODE ? "demo-shell" : ""}`}
      data-page={location.pathname}
    >
      <a className="app-skip-link" href="#konten-utama">
        Lewati ke konten utama
      </a>
      {DEMO_MODE && <DemoBanner />}
      {!DEMO_MODE && <RoleRequestDialog />}

      <Topbar />

      <main id="konten-utama" tabIndex={-1} className="app-content app-vertical-main flex-1">
        {chatVisited && (
          <div hidden={!onChat}>
            <Suspense fallback={<DataState loading />}>
              <AeroBotPage />
            </Suspense>
          </div>
        )}
        {!onChat && (
          <Suspense fallback={<DataState loading />}>
            <Outlet />
          </Suspense>
        )}
      </main>

      <BottomNav />
      <GlobalRobotOverlay />
    </div>
  );
}
