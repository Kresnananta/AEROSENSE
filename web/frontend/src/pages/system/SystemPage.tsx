import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useAccess, ROLE_LABELS } from "@/hooks/useAccess";
import { DataState } from "@/components/shared/DataState";
import { AccountPreferences } from "@/components/account/AccountPreferences";
import { WhatsAppSettings } from "@/components/live/WhatsAppSettings";
export function SystemPage() {
  const auth = useAuth(),
    navigate = useNavigate();
  const { canUseRobotScreen, role } = useAccess();
  const [notice, setNotice] = useState("");
  return (
    <div className="app-section-stack settings-page">
      <header className="live-heading">
        <div>
          <h1>Pengaturan</h1>
        </div>
      </header>
      {auth.isLoading ? (
        <DataState loading />
      ) : !auth.user ? (
        <DataState
          title="Masuk untuk membuka pengaturan"
          error={auth.error || "Akun diperlukan untuk mengatur notifikasi dan perangkat."}
        />
      ) : (
        <div className="live-panel settings-unified">
          <section className="settings-list" aria-label="Akun" style={{ padding: "0 4px" }}>
            <div className="settings-row d-flex flex-wrap align-items-center justify-content-between gap-3" style={{ paddingInline: 0 }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                  <h2 className="mb-0">Akun</h2>
                  <span
                    style={{
                      padding: "3px 10px",
                      borderRadius: 999,
                      background: role === "super_admin" || role === "admin" ? "#dceeff" : "#edf5ff",
                      border: "1px solid #cddff0",
                      color: "#064ea8",
                      fontSize: "0.75rem",
                      fontWeight: 700,
                    }}
                  >
                    {ROLE_LABELS[role] || role}
                  </span>
                </div>
                <p className="mb-0">{auth.user.email}</p>
              </div>
              <button
                className="live-button secondary rounded-pill"
                onClick={async () => {
                  try {
                    await auth.logout();
                    navigate("/login");
                  } catch (e) {
                    setNotice(e instanceof Error ? e.message : "Gagal keluar.");
                  }
                }}
              >
                Keluar akun
              </button>
            </div>
            {canUseRobotScreen && (
              <div className="settings-row d-flex flex-wrap align-items-center justify-content-between gap-3" style={{ paddingInline: 0 }}>
                <div>
                  <h2 className="mb-1">Layar AERO-BOT</h2>
                  <p className="mb-0">
                    {role === "robot"
                      ? "Tampilan wajah fisik dan Hub Lingkungan untuk unit AERO-BOT."
                      : "Hubungkan layar wajah AERO-BOT fisik ke akun ini."}
                  </p>
                </div>
                <Link className="live-button secondary" to="/robot-screen">
                  Buka layar robot
                </Link>
              </div>
            )}
          </section>
          <AccountPreferences embedded />
          <WhatsAppSettings embedded />
        </div>
      )}
      {notice && (
        <p className="live-notice" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}
