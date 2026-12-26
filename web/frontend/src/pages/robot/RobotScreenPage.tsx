import { useEffect, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useLiveData } from "@/hooks/useLiveData";
import { getSupabase } from "@/services/supabase";
import { API_CONFIG } from "@/lib/constants";
import { robotFaceDocument } from "@/lib/robotFaceDocument";
import { apiRequest } from "@/services/api";
import { clockOffset } from "../../../../../aerobot/display/screen/timeline.js";
import { ROBOT_SLOTS, useRobotSlot } from "@/hooks/useRobotSlot";
import { unlockRobotAudio } from "@/lib/robotSpeech";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";

const document = robotFaceDocument(
  typeof window !== "undefined" ? window.location.origin : "",
);

export function RobotScreenPage() {
  const { user, isLoading } = useAuth();
  const userId = user?.id;
  const [robot, setRobot] = useRobotSlot(userId);
  const access = useLiveData<{ can_manage?: boolean; can_use_robot_screen?: boolean }>(
    user ? "/v1/access?account=" + encodeURIComponent(user.id) : null,
    60000,
  );
  const canUseScreen =
    access.data?.can_use_robot_screen === true || access.data?.can_manage === true;
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState(false);
  const [notice, setNotice] = useState("");
  const lastLocalSyncRef = useRef<{ action: string; at: number }>({ action: "", at: 0 });
  const sendToFrame = (type: "aerobot-receive" | "aerobot-unlock", payload?: unknown) => {
    frame.current?.contentWindow?.postMessage({ type, payload }, "*");
  };

  useEffect(() => {
    if (!active || !userId || typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel("aerosense-robot-face-v1");
    ch.onmessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || msg.kind !== "aerosense-face" || msg.userId !== userId) return;
      if (["speak", "sleep", "wake", "stop", "expression", "thinking"].includes(msg.action)) {
        lastLocalSyncRef.current = { action: msg.action, at: Date.now() };
        // Head screen is strictly visual-only (never plays duplicate audio); drive face + lip-sync envelope
        const visualEvent = { ...msg, monitorOnly: true, local: false, audio: undefined, audioBase64: undefined };
        sendToFrame("aerobot-receive", visualEvent);
      }
    };
    return () => ch.close();
  }, [active, userId]);

  useEffect(() => {
    const settings = (event: MessageEvent) => {
      if (
        event.source === frame.current?.contentWindow &&
        (event.origin === window.location.origin || event.origin === "null") &&
        event.data?.type === "aerobot-settings"
      )
        setActive(false);
    };
    window.addEventListener("message", settings);
    return () => {
      window.removeEventListener("message", settings);
    };
  }, []);
  useEffect(() => {
    const previous = window.document.title;
    window.document.title = "AERO-BOT · " + robot.replace("robot-", "Robot ");
    return () => {
      window.document.title = previous;
    };
  }, [robot]);

  useEffect(() => {
    if (!canUseScreen) return;
    let disposed = false;
    type LockLike = {
      released?: boolean;
      release: () => Promise<void>;
      addEventListener?: (type: string, listener: () => void) => void;
    };
    let sentinel: LockLike | null = null;
    const nav = window.navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<LockLike> };
    };
    const acquire = async () => {
      if (disposed || window.document.visibilityState !== "visible" || !nav.wakeLock) return;
      if (sentinel && !sentinel.released) return;
      try {
        const lock = await nav.wakeLock.request("screen");
        if (disposed) {
          void lock.release().catch(() => {});
          return;
        }
        sentinel = lock;
        lock.addEventListener?.("release", () => {
          if (sentinel === lock) sentinel = null;
        });
      } catch {
        // Fallback jika browser butuh interaksi pengguna pertama atau DPMS OS masih aktif
      }
    };
    const onVisibility = () => {
      if (window.document.visibilityState === "visible") void acquire();
    };
    const onGesture = () => void acquire();
    void acquire();
    window.document.addEventListener("visibilitychange", onVisibility);
    window.document.addEventListener("fullscreenchange", onVisibility);
    window.addEventListener("pointerdown", onGesture, { passive: true });
    return () => {
      disposed = true;
      window.document.removeEventListener("visibilitychange", onVisibility);
      window.document.removeEventListener("fullscreenchange", onVisibility);
      window.removeEventListener("pointerdown", onGesture);
      const current = sentinel;
      sentinel = null;
      if (current && !current.released) void current.release().catch(() => {});
    };
  }, [canUseScreen, active]);

  useEffect(() => {
    if (!active || !userId || !canUseScreen) return;
    const controller = new AbortController();
    const receive = (payload: unknown) => sendToFrame("aerobot-receive", payload);
    const encodedRobot = encodeURIComponent(robot);
    let reconnect: ReturnType<typeof setTimeout>;
    let settle: ReturnType<typeof setTimeout> | undefined;
    let awakened = false;
    async function connect() {
      try {
        const sent = Date.now();
        const clock = await apiRequest<{ received_at: number; server_time: number }>(
          "/v1/robot-face/status?robot_id=" + encodedRobot,
          { signal: controller.signal },
        );
        const offset = clockOffset(sent, Date.now(), clock.received_at, clock.server_time);
        const { data, error } = await (await getSupabase()).auth.getSession();
        if (error || !data.session) throw new Error("Masuk kembali untuk menyambungkan layar.");
        const response = await fetch(
          `${API_CONFIG.baseUrl}/v1/robot-face/events?robot_id=${encodedRobot}`,
          {
            headers: { Authorization: `Bearer ${data.session.access_token}` },
            signal: controller.signal,
          },
        );
        if (!response.ok || !response.body) {
          if ([401, 403].includes(response.status)) {
            setNotice("Akses layar tidak tersedia untuk akun ini.");
            return;
          }
          throw new Error("Layar belum tersambung.");
        }
        setNotice("");
        if (!awakened) {
          awakened = true;
          receive({ action: "wake" });
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let end;
          while ((end = buffer.indexOf("\n\n")) >= 0) {
            const packet = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            if (packet.startsWith("data: ")) {
              const event = JSON.parse(packet.slice(6));
              // Skip redundant cloud SSE echo if BroadcastChannel already delivered this exact action < 1.5s ago
              if (
                lastLocalSyncRef.current.action === event.action &&
                Date.now() - lastLocalSyncRef.current.at < 1500
              ) {
                continue;
              }
              if (Number.isFinite(event.start_at)) event.localStartAt = event.start_at - offset;
              clearTimeout(settle);
              if (event.replay && event.action === "sleep") {
                settle = setTimeout(() => receive({ action: "sleep" }), 5000);
              } else receive({ ...event, monitorOnly: true, local: false });
            }
          }
          if (buffer.length > 1600000) throw new Error("Paket layar terlalu besar.");
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      if (!controller.signal.aborted) {
        receive({ action: "stop" });
        setNotice("Menyambungkan kembali…");
        reconnect = setTimeout(() => void connect(), 1500);
      }
    }
    void connect();
    return () => {
      controller.abort();
      clearTimeout(reconnect);
      clearTimeout(settle);
      receive({ action: "stop" });
    };
  }, [active, userId, canUseScreen, robot]);

  useEffect(() => {
    const manifest = window.document.createElement("link");
    manifest.rel = "manifest";
    manifest.href = "/robot-screen.webmanifest";
    window.document.head.appendChild(manifest);
    const meta = window.document.createElement("meta");
    meta.name = "apple-mobile-web-app-capable";
    meta.content = "yes";
    window.document.head.appendChild(meta);
    const icon = window.document.createElement("link");
    icon.rel = "apple-touch-icon";
    icon.href = "/assets/brand/aerosense-touch-icon.png";
    window.document.head.appendChild(icon);
    return () => {
      manifest.remove();
      meta.remove();
      icon.remove();
    };
  }, []);

  if (isLoading || (user && access.loading)) return <p role="status">Menyiapkan layar…</p>;
  if (!user) return <Navigate to="/login?next=/robot-screen" replace />;
  if (access.error || !canUseScreen)
    return (
      <p role="alert">
        Layar robot hanya tersedia untuk akun robot, pengelola kawasan, dan admin.
      </p>
    );

  return (
    <main style={{ position: "fixed", inset: 0, background: "#eef4f6" }}>
      <iframe
        ref={frame}
        title="Wajah AERO-BOT"
        sandbox="allow-scripts"
        srcDoc={document}
        allow="autoplay; fullscreen"
        onLoad={() => setReady(true)}
        style={{ border: 0, width: "100%", height: "100%" }}
      />
      {!active && (
        <div className="robot-screen-controls">
          <label>
            Pilih robot
            <MonitoringSelect
              label="Pilih robot"
              value={robot}
              onValueChange={setRobot}
              options={ROBOT_SLOTS.map((id, i) => ({ value: id, label: `Robot ${i + 1}` }))}
            />
          </label>
          <button
            type="button"
            disabled={!ready}
            onClick={() => {
              unlockRobotAudio();
              void window.document.documentElement.requestFullscreen?.().catch(() => {});
              sendToFrame("aerobot-unlock");
              setActive(true);
            }}
            className="login-submit"
          >
            Aktifkan wajah
          </button>
        </div>
      )}
      {notice && (
        <p
          role="status"
          style={{
            position: "absolute",
            bottom: 12,
            left: 16,
            right: 16,
            textAlign: "center",
            color: "#234763",
          }}
        >
          {notice}
        </p>
      )}
    </main>
  );
}
