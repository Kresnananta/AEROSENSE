import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useAccess } from "@/hooks/useAccess";
import { useRobotPresence } from "@/hooks/useRobotPresence";
import { useRobotBulletin } from "@/hooks/useRobotBulletin";
import { useRobotSlot } from "@/hooks/useRobotSlot";
import { configureRobotFace, publishRobotFace } from "@/lib/robotFaceBus";
import { unlockRobotAudio } from "@/lib/robotSpeech";
import { apiRequest } from "@/services/api";
import { RobotBulletinOverlay } from "@/components/layout/RobotBulletinOverlay";
import { Eye, EyeOff, X } from "@/components/ui/aeroIcons";
import type { PresenceCommand } from "@/lib/robotPresence";

const PRESENCE_URL = "http://127.0.0.1:4210/presence/events";
const PRESENCE_PAUSE_URL = "http://127.0.0.1:4210/presence/pause";
const ACTIVITY_URL = "http://127.0.0.1:4210/activity";
const CAM_PAUSED_KEY = "aerosense_camera_paused_v1";
const PILL_POS_KEY = "aerosense_kiosk_pill_pos_v1";

const KEY_ROWS = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
  ["SHIFT", "z", "x", "c", "v", "b", "n", "m", "DEL"],
];

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function isTextEditable(el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    const type = (el.type || "text").toLowerCase();
    return (
      !el.readOnly &&
      !el.disabled &&
      ["text", "search", "email", "password", "url", "tel", "number"].includes(type)
    );
  }
  return false;
}

export function GlobalRobotOverlay() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const [robotSlot] = useRobotSlot(user?.id);
  const { canUseRobotScreen, role } = useAccess();
  const isRobotMode = role === "robot";
  const isOnRobotScreen = pathname === "/robot-screen";
  const [cameraPaused, setCameraPaused] = useState(() => {
    try {
      return localStorage.getItem(CAM_PAUSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [idle, setIdle] = useState(() => {
    try {
      return localStorage.getItem(CAM_PAUSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [kbOpen, setKbOpen] = useState(false);
  const [shift, setShift] = useState(false);
  const [previewValue, setPreviewValue] = useState("");
  const [isPortraitTall, setIsPortraitTall] = useState(() =>
    typeof window !== "undefined" ? window.innerHeight > window.innerWidth && window.innerHeight >= 1000 : false,
  );
  const [kbBottom, setKbBottom] = useState<number | null>(null);
  const [pillPos, setPillPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const raw = localStorage.getItem(PILL_POS_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (typeof parsed?.x === "number" && typeof parsed?.y === "number") return parsed;
    } catch {}
    return null;
  });
  const dragRef = useRef<{ startY: number; startBottom: number } | null>(null);
  const pillDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const pillElRef = useRef<HTMLDivElement | null>(null);
  const lastInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!isRobotMode) return;
    const primeOnce = () => unlockRobotAudio();
    window.addEventListener("pointerdown", primeOnce, { once: true, passive: true });
    return () => window.removeEventListener("pointerdown", primeOnce);
  }, [isRobotMode]);

  useEffect(() => {
    const onResize = () => {
      setIsPortraitTall(window.innerHeight > window.innerWidth && window.innerHeight >= 1000);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const trackFocus = (e: FocusEvent) => {
      if (isTextEditable(e.target)) {
        lastInputRef.current = e.target;
        setPreviewValue(e.target.type === "password" ? "•".repeat(e.target.value.length) : e.target.value);
        if (isRobotMode) setKbOpen(true);
      }
    };
    const trackInput = (e: Event) => {
      if (e.target === lastInputRef.current && isTextEditable(e.target)) {
        setPreviewValue(e.target.type === "password" ? "•".repeat(e.target.value.length) : e.target.value);
      }
    };
    document.addEventListener("focusin", trackFocus);
    document.addEventListener("input", trackInput, true);
    return () => {
      document.removeEventListener("focusin", trackFocus);
      document.removeEventListener("input", trackInput, true);
    };
  }, [isRobotMode]);

  const handlePresence = useCallback(
    (cmd: PresenceCommand) => {
      if (cameraPaused) return;
      if (cmd.kind === "sleep") setIdle(true);
      else if (cmd.kind === "wake") setIdle(false);
    },
    [cameraPaused],
  );

  const link = useRobotPresence({
    enabled: canUseRobotScreen && !cameraPaused,
    url: PRESENCE_URL,
    onCommand: handlePresence,
  });

  useEffect(() => {
    if (!isRobotMode) return;
    void fetch(PRESENCE_PAUSE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paused: cameraPaused }),
    }).catch(() => {});
  }, [isRobotMode, cameraPaused]);

  const { activeBulletin, dismissBulletin } = useRobotBulletin({
    enabled: isRobotMode && !isOnRobotScreen,
    kbOpen,
  });

  const setSleepState = useCallback(
    (sleeping: boolean) => {
      setIdle(sleeping);
      if (sleeping) setKbOpen(false);
      const action = sleeping ? "sleep" : "wake";
      if (user?.id) {
        configureRobotFace(user.id, true, robotSlot);
        publishRobotFace(user.id, { action }, true);
        void apiRequest(
          "/v1/robot-face/events?robot_id=" + encodeURIComponent(robotSlot),
          {
            method: "POST",
            body: JSON.stringify({ owner_id: user.id, action }),
          },
          true,
        ).catch(() => {});
      }
      void fetch(PRESENCE_PAUSE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paused: sleeping }),
      }).catch(() => {});
      void fetch(ACTIVITY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: sleeping ? "sleeping" : "listening" }),
      }).catch(() => {});
    },
    [robotSlot, user?.id],
  );

  const toggleCamera = () => {
    const next = !cameraPaused;
    setCameraPaused(next);
    try {
      localStorage.setItem(CAM_PAUSED_KEY, next ? "1" : "0");
    } catch {}
    // Menjeda kamera = sama seperti menutup lensa kamera dengan kain -> tidak ada input deteksi -> robot masuk mode sleep/idle
    setSleepState(next);
  };

  const defaultBottom = isPortraitTall
    ? Math.round((typeof window !== "undefined" ? window.innerHeight : 1920) * 0.24)
    : 96;
  const resolvedBottom = kbBottom ?? defaultBottom;

  const onDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startBottom: resolvedBottom };
  };
  const onDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.startY - e.clientY;
    const maxBottom = Math.max(120, window.innerHeight - 420);
    setKbBottom(Math.max(88, Math.min(maxBottom, dragRef.current.startBottom + dy)));
  };
  const onDragEnd = () => {
    dragRef.current = null;
  };

  const onPillPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const rect = pillElRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pillDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
      moved: false,
    };
  };
  const onPillPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pillDragRef.current;
    if (!st) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (Math.hypot(dx, dy) > 4) st.moved = true;
    const w = pillElRef.current?.offsetWidth || 260;
    const h = pillElRef.current?.offsetHeight || 52;
    const nx = Math.max(12, Math.min(window.innerWidth - w - 12, st.origX + dx));
    const ny = Math.max(12, Math.min(window.innerHeight - h - 12, st.origY + dy));
    setPillPos({ x: nx, y: ny });
  };
  const onPillPointerUp = () => {
    if (pillDragRef.current?.moved && pillPos) {
      try {
        localStorage.setItem(PILL_POS_KEY, JSON.stringify(pillPos));
      } catch {}
    }
    pillDragRef.current = null;
  };

  const pressKey = (key: string) => {
    if (key === "SHIFT") {
      setShift((s) => !s);
      return;
    }
    const target = lastInputRef.current;
    if (!target) return;
    target.focus();
    const cur = target.value || "";
    const start = target.selectionStart ?? cur.length;
    const end = target.selectionEnd ?? cur.length;
    let nextVal = cur;
    let nextPos = start;

    if (key === "DEL") {
      if (start === end && start > 0) {
        nextVal = cur.slice(0, start - 1) + cur.slice(end);
        nextPos = start - 1;
      } else {
        nextVal = cur.slice(0, start) + cur.slice(end);
        nextPos = start;
      }
      setNativeValue(target, nextVal);
      target.setSelectionRange?.(nextPos, nextPos);
      setPreviewValue(target.type === "password" ? "•".repeat(nextVal.length) : nextVal);
      return;
    }
    if (key === "SPACE") {
      nextVal = cur.slice(0, start) + " " + cur.slice(end);
      nextPos = start + 1;
      setNativeValue(target, nextVal);
      target.setSelectionRange?.(nextPos, nextPos);
      setPreviewValue(target.type === "password" ? "•".repeat(nextVal.length) : nextVal);
      return;
    }
    if (key === "ENTER") {
      const form = target.form;
      if (form) form.requestSubmit();
      else target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      return;
    }
    const ch = shift ? key.toUpperCase() : key;
    nextVal = cur.slice(0, start) + ch + cur.slice(end);
    nextPos = start + ch.length;
    setNativeValue(target, nextVal);
    target.setSelectionRange?.(nextPos, nextPos);
    setPreviewValue(target.type === "password" ? "•".repeat(nextVal.length) : nextVal);
    if (shift) setShift(false);
  };

  const keyHeight = isPortraitTall ? 60 : 48;
  const keyFont = isPortraitTall ? "1.18rem" : "0.98rem";

  return (
    <>
      {idle && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Layar siaga AERO-BOT"
          onClick={() => {
            setCameraPaused(false);
            try {
              localStorage.setItem(CAM_PAUSED_KEY, "0");
            } catch {}
            setSleepState(false);
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 90,
            display: "grid",
            placeItems: "center",
            background: "linear-gradient(155deg, #0b2342 0%, #113563 58%, #184982 100%)",
            color: "#ffffff",
            cursor: "pointer",
            textAlign: "center",
            padding: 24,
          }}
        >
          <div style={{ display: "grid", gap: 16, justifyItems: "center", maxWidth: 480 }}>
            <img
              src="/assets/brand/aerosense-mark.png"
              alt="AEROSENSE"
              width={96}
              height={96}
              style={{ opacity: 0.96, filter: "drop-shadow(0 12px 28px rgba(8,104,220,.45))" }}
            />
            <h2 style={{ margin: 0, fontSize: "2.15rem", fontWeight: 800, letterSpacing: "-0.03em" }}>
              AERO-BOT Siaga
            </h2>
            <p style={{ margin: 0, color: "#dceeff", fontSize: "1.05rem" }}>
              Sentuh layar atau dekati kamera untuk memulai.
            </p>
            <span
              style={{
                padding: "10px 22px",
                borderRadius: 999,
                background: "#c8f53b",
                color: "#0b2342",
                fontWeight: 700,
                fontSize: "0.95rem",
              }}
            >
              Ketuk untuk bangun
            </span>
          </div>
        </div>
      )}

      {/* Draggable frosted-glass robot utility pill (robot account only) */}
      {isRobotMode && !kbOpen && (
        <div
          ref={pillElRef}
          onPointerDown={onPillPointerDown}
          onPointerMove={onPillPointerMove}
          onPointerUp={onPillPointerUp}
          onPointerCancel={onPillPointerUp}
          style={{
            position: "fixed",
            ...(pillPos
              ? { left: pillPos.x, top: pillPos.y }
              : {
                  left: "50%",
                  bottom: isPortraitTall ? 136 : 112,
                  transform: "translateX(-50%)",
                }),
            zIndex: 95,
            display: "inline-flex",
            gap: 6,
            padding: "5px 6px 5px 10px",
            borderRadius: 999,
            background: "rgba(255, 255, 255, 0.9)",
            backdropFilter: "blur(18px)",
            WebkitBackdropFilter: "blur(18px)",
            border: "1px solid rgba(205, 223, 240, 0.95)",
            boxShadow: "0 10px 28px rgba(11, 35, 66, 0.14)",
            alignItems: "center",
            cursor: "grab",
            touchAction: "none",
            userSelect: "none",
          }}
        >
          <span
            aria-hidden="true"
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(2, 3px)",
              gap: 3,
              padding: "4px 2px",
              opacity: 0.45,
            }}
          >
            {Array.from({ length: 6 }).map((_, idx) => (
              <span
                key={idx}
                style={{ width: 3, height: 3, borderRadius: 99, background: "#0b2342" }}
              />
            ))}
          </span>
          {(isRobotMode || link === "connected") && (
            <button
              type="button"
              onClick={toggleCamera}
              title={
                cameraPaused
                  ? "Aktifkan deteksi kamera"
                  : "Hentikan sementara deteksi kamera (mode presentasi)"
              }
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                height: isPortraitTall ? 44 : 38,
                padding: isPortraitTall ? "0 16px" : "0 13px",
                borderRadius: 999,
                border: "none",
                background: cameraPaused ? "#0b2342" : "rgba(237, 245, 255, 0.9)",
                color: cameraPaused ? "#c8f53b" : "#0b2342",
                fontSize: isPortraitTall ? "0.9rem" : "0.82rem",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {cameraPaused ? <EyeOff size={16} /> : <Eye size={16} />}
              <span>{cameraPaused ? "Kamera dijeda" : "Kamera aktif"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setKbOpen((v) => !v)}
            aria-label={kbOpen ? "Tutup keyboard layar sentuh" : "Buka keyboard layar sentuh"}
            title="Keyboard layar sentuh"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
              height: isPortraitTall ? 44 : 38,
              padding: isPortraitTall ? "0 16px" : "0 13px",
              borderRadius: 999,
              border: "none",
              background: kbOpen ? "#0868dc" : "rgba(237, 245, 255, 0.9)",
              color: kbOpen ? "#ffffff" : "#0b2342",
              fontSize: isPortraitTall ? "0.9rem" : "0.82rem",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {kbOpen ? <X size={16} /> : <span aria-hidden="true">⌨</span>}
            <span>{kbOpen ? "Tutup" : "Keyboard"}</span>
          </button>
        </div>
      )}

      {isRobotMode && kbOpen && (
        <div
          role="group"
          aria-label="Keyboard layar sentuh"
          style={{
            position: "fixed",
            left: "50%",
            bottom: resolvedBottom,
            transform: "translateX(-50%)",
            width: isPortraitTall ? "min(960px, calc(100vw - 32px))" : "min(820px, calc(100vw - 28px))",
            padding: isPortraitTall ? "14px 18px 18px" : "12px 14px 14px",
            borderRadius: 24,
            background: "rgba(247, 251, 255, 0.94)",
            backdropFilter: "blur(24px)",
            WebkitBackdropFilter: "blur(24px)",
            border: "1px solid rgba(205, 223, 240, 0.95)",
            boxShadow: "0 24px 60px rgba(11, 35, 66, 0.24), 0 4px 14px rgba(11, 35, 66, 0.08)",
            zIndex: 95,
            display: "grid",
            gap: isPortraitTall ? 10 : 7,
            touchAction: "none",
          }}
        >
          {/* Clean drag bar — centered grab handle, optional live text preview, Tutup */}
          <div
            onPointerDown={onDragStart}
            onPointerMove={onDragMove}
            onPointerUp={onDragEnd}
            onPointerCancel={onDragEnd}
            style={{
              position: "relative",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              minHeight: isPortraitTall ? 38 : 32,
              padding: "2px 4px 6px",
              cursor: "ns-resize",
              userSelect: "none",
              borderBottom: "1px solid rgba(205, 223, 240, 0.65)",
            }}
          >
            <span
              style={{
                fontSize: isPortraitTall ? "0.95rem" : "0.84rem",
                fontWeight: 600,
                color: "#0b2342",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                flex: 1,
                minWidth: 0,
              }}
            >
              {previewValue}
            </span>
            <span
              aria-hidden="true"
              style={{
                position: "absolute",
                left: "50%",
                top: "44%",
                transform: "translate(-50%, -50%)",
                width: 44,
                height: 5,
                borderRadius: 999,
                background: "#b2cae3",
                pointerEvents: "none",
              }}
            />
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setKbOpen(false)}
              style={{
                height: isPortraitTall ? 38 : 32,
                padding: "0 14px",
                borderRadius: 999,
                border: "1px solid #cddff0",
                background: "#ffffff",
                color: "#0b2342",
                fontWeight: 700,
                fontSize: isPortraitTall ? "0.88rem" : "0.8rem",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              Tutup
            </button>
          </div>

          {KEY_ROWS.map((row, ri) => (
            <div key={ri} style={{ display: "flex", gap: isPortraitTall ? 8 : 6, justifyContent: "center" }}>
              {row.map((k) => {
                const isSpecial = k === "SHIFT" || k === "DEL";
                const label =
                  k === "SHIFT"
                    ? shift
                      ? "⇧ ON"
                      : "⇧"
                    : k === "DEL"
                      ? "⌫"
                      : shift
                        ? k.toUpperCase()
                        : k;
                return (
                  <button
                    key={k}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pressKey(k)}
                    style={{
                      flex: isSpecial ? "1.45 1 0" : "1 1 0",
                      height: keyHeight,
                      borderRadius: 13,
                      border: "1px solid #d4e3f2",
                      background:
                        k === "SHIFT" && shift
                          ? "#dceeff"
                          : isSpecial
                            ? "#e8f2fd"
                            : "#ffffff",
                      color: "#0b2342",
                      fontWeight: 700,
                      fontSize: keyFont,
                      boxShadow: "0 2px 0 rgba(11, 35, 66, 0.08)",
                      cursor: "pointer",
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ))}
          <div style={{ display: "flex", gap: isPortraitTall ? 8 : 6 }}>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pressKey("SPACE")}
              style={{
                flex: 3.2,
                height: keyHeight,
                borderRadius: 13,
                border: "1px solid #d4e3f2",
                background: "#ffffff",
                color: "#0b2342",
                fontWeight: 700,
                fontSize: keyFont,
                boxShadow: "0 2px 0 rgba(11, 35, 66, 0.08)",
                cursor: "pointer",
              }}
            >
              Spasi
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pressKey("ENTER")}
              style={{
                flex: 1.5,
                height: keyHeight,
                borderRadius: 13,
                border: "none",
                background: "#0868dc",
                color: "#ffffff",
                fontWeight: 700,
                fontSize: keyFont,
                boxShadow: "0 4px 12px rgba(8, 104, 220, 0.28)",
                cursor: "pointer",
              }}
            >
              Kirim ↵
            </button>
          </div>
        </div>
      )}
      <RobotBulletinOverlay
        bulletin={activeBulletin}
        userId={user?.id}
        robotSlot={robotSlot}
        onDismiss={dismissBulletin}
      />
    </>
  );
}
