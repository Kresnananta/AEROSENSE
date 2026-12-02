import { lazy, Suspense, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { AccessProvider } from "./AccessProvider";
import { DEMO_MODE } from "@/lib/demo-mode";
import { DemoBanner } from "@/components/shared/DemoBanner";
import { DataState } from "@/components/shared/DataState";
import { RoleRequestDialog } from "@/components/account/RoleRequestDialog";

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
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    if (onChat) setChatVisited(true);
  }, [onChat]);

  useEffect(() => {
    setNavOpen(false);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [location.pathname]);

  useEffect(() => {
    if (!navOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navOpen]);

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

      <Topbar navOpen={navOpen} onToggleNav={() => setNavOpen((open) => !open)} />

      <div
        className={`app-drawer-backdrop${navOpen ? " is-open" : ""}`}
        aria-hidden={!navOpen}
        onClick={() => setNavOpen(false)}
      />
      <div
        id="app-side-panel"
        className={`app-drawer-panel${navOpen ? " is-open" : ""}`}
        aria-hidden={!navOpen}
      >
        <Sidebar onClose={() => setNavOpen(false)} />
      </div>

      <main id="konten-utama" tabIndex={-1} className="app-content app-vertical-main flex-1">
        {chatVisited && (
          <div hidden={!onChat}>
            <Suspense fallback={<DataState loading />}>
              <AeroBotPage />
            </Suspense>
          </div>
        )}
        {!onChat && <Outlet />}
      </main>
    </div>
  );
}
