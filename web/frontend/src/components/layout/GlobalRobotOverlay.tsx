import { useCallback, useEffect, useRef, useState } from "react";
import { useAccess } from "@/hooks/useAccess";
import { useRobotPresence } from "@/hooks/useRobotPresence";
import { Eye, EyeOff, X } from "@/components/ui/aeroIcons";
import type { PresenceCommand } from "@/lib/robotPresence";

const PRESENCE_URL = "http://127.0.0.1:4210/presence/events";
const ACTIVITY_URL = "http://127.0.0.1:4210/activity";
const CAM_PAUSED_KEY = "aerosense_camera_paused_v1";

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

export function GlobalRobotOverlay() {
  const { canUseRobotScreen, role } = useAccess();
  const isRobotMode = role === "robot";
  const [idle, setIdle] = useState(false);
  const [cameraPaused, setCameraPaused] = useState(() => {
    try {
      return localStorage.getItem(CAM_PAUSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [kbOpen, setKbOpen] = useState(false);
  const [shift, setShift] = useState(false);
  const lastInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const nonTextTypes = new Set([
      "checkbox", "radio", "range", "file", "color", "button", "submit", "reset", "image", "hidden",
    ]);
    const isEditableField = (el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement => {
      if (el instanceof HTMLTextAreaElement) return !el.disabled && !el.readOnly && el.dataset.noOsk !== "true";
      if (el instanceof HTMLInputElement) {
        if (el.disabled || el.readOnly || el.dataset.noOsk === "true") return false;
        return !nonTextTypes.has((el.type || "text").toLowerCase());
      }
      return false;
    };
    const activate = (target: EventTarget | null) => {
      if (!isEditableField(target)) return;
      if (target.closest('[aria-label="Keyboard layar sentuh"]')) return;
      lastInputRef.current = target;
      if (isRobotMode) {
        setKbOpen(true);
        window.setTimeout(() => {
          target.scrollIntoView({ block: "center", behavior: "smooth" });
        }, 60);
      }
    };
    const onFocusIn = (e: FocusEvent) => activate(e.target);
    const onPointerDown = (e: PointerEvent) => {
      if (isRobotMode) activate(e.target);
    };
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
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
    enabled: canUseRobotScreen && (isRobotMode || !cameraPaused),
    url: PRESENCE_URL,
    onCommand: handlePresence,
  });

  const toggleCamera = () => {
    const next = !cameraPaused;
    setCameraPaused(next);
    try {
      localStorage.setItem(CAM_PAUSED_KEY, next ? "1" : "0");
    } catch {}
    if (next) {
      setIdle(false);
      // Keep physical display awake while camera detection is paused during presentation
      void fetch(ACTIVITY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "listening" }),
      }).catch(() => {});
    }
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
    const setCursor = (pos: number) => {
      try {
        target.setSelectionRange?.(pos, pos);
      } catch {}
    };
    if (key === "DEL") {
      if (start === end && start > 0) {
        setNativeValue(target, cur.slice(0, start - 1) + cur.slice(end));
        setCursor(start - 1);
      } else {
        setNativeValue(target, cur.slice(0, start) + cur.slice(end));
        setCursor(start);
      }
      return;
    }
    if (key === "SPACE") {
      setNativeValue(target, cur.slice(0, start) + " " + cur.slice(end));
      setCursor(start + 1);
      return;
    }
    if (key === "ENTER") {
      const form = target.form;
      if (form) form.requestSubmit();
      else target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      return;
    }
    const ch = shift ? key.toUpperCase() : key;
    setNativeValue(target, cur.slice(0, start) + ch + cur.slice(end));
    setCursor(start + ch.length);
    if (shift) setShift(false);
  };

  return (
    <>
      {idle && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Layar siaga AERO-BOT"
          onClick={() => setIdle(false)}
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
              width={88}
              height={88}
              style={{ opacity: 0.96, filter: "drop-shadow(0 12px 28px rgba(8,104,220,.45))" }}
            />
            <h2 style={{ margin: 0, fontSize: "2rem", fontWeight: 800, letterSpacing: "-0.03em" }}>
              AERO-BOT Siaga
            </h2>
            <p style={{ margin: 0, color: "#dceeff", fontSize: "1rem" }}>
              Sentuh layar atau dekati kamera untuk memulai.
            </p>
            <span
              style={{
                padding: "8px 18px",
                borderRadius: 999,
                background: "#c8f53b",
                color: "#0b2342",
                fontWeight: 700,
                fontSize: "0.875rem",
              }}
            >
              Ketuk untuk bangun
            </span>
          </div>
        </div>
      )}

      {/* Compact floating controls for robot & presentation touch Extend Mode */}
      {canUseRobotScreen && (
      <div
        style={{
          position: "fixed",
          right: 14,
          bottom: 78,
          zIndex: 70,
          display: kbOpen ? "none" : "flex",
          gap: 8,
          alignItems: "center",
        }}
      >
        {(isRobotMode || link === "connected") && (
          <button
            type="button"
            onClick={toggleCamera}
            title={cameraPaused ? "Aktifkan deteksi kamera" : "Hentikan sementara deteksi kamera (mode presentasi)"}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              height: 36,
              padding: "0 12px",
              borderRadius: 999,
              border: "1px solid #cddff0",
              background: cameraPaused ? "#0b2342" : "rgba(255,255,255,0.92)",
              color: cameraPaused ? "#c8f53b" : "#0b2342",
              fontSize: "0.78rem",
              fontWeight: 700,
              boxShadow: "0 6px 18px rgba(11,35,66,0.14)",
              cursor: "pointer",
            }}
          >
            {cameraPaused ? <EyeOff size={15} /> : <Eye size={15} />}
            <span>{cameraPaused ? "Kamera dijeda" : "Kamera aktif"}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setKbOpen((v) => !v)}
          aria-label={kbOpen ? "Tutup keyboard layar sentuh" : "Buka keyboard layar sentuh"}
          title="Keyboard sentuh (Extend mode)"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            height: 36,
            padding: "0 12px",
            borderRadius: 999,
            border: "1px solid #cddff0",
            background: kbOpen ? "#0868dc" : "rgba(255,255,255,0.92)",
            color: kbOpen ? "#ffffff" : "#0b2342",
            fontSize: "0.78rem",
            fontWeight: 700,
            boxShadow: "0 6px 18px rgba(11,35,66,0.14)",
            cursor: "pointer",
          }}
        >
          {kbOpen ? <X size={15} /> : <span aria-hidden="true">⌨</span>}
          <span>Keyboard</span>
        </button>
      </div>
      )}

      {kbOpen && (
        <div
          role="group"
          aria-label="Keyboard layar sentuh"
          style={{
            position: "fixed",
            left: "50%",
            bottom: 12,
            transform: "translateX(-50%)",
            width: "min(760px, calc(100vw - 24px))",
            padding: 12,
            borderRadius: 18,
            background: "rgba(255,255,255,0.97)",
            border: "1px solid #cddff0",
            boxShadow: "0 18px 46px rgba(11,35,66,0.24)",
            zIndex: 1200,
            display: "grid",
            gap: 6,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0 2px 2px" }}>
            <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "#42627b" }}>Keyboard layar sentuh</span>
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setKbOpen(false)}
              aria-label="Tutup keyboard"
              style={{
                height: 30,
                padding: "0 12px",
                borderRadius: 999,
                border: "1px solid #cddff0",
                background: "#edf5ff",
                color: "#0b2342",
                fontSize: "0.78rem",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Tutup
            </button>
          </div>
          {KEY_ROWS.map((row, ri) => (
            <div key={ri} style={{ display: "flex", gap: 6, justifyContent: "center" }}>
              {row.map((k) => {
                const isSpecial = k === "SHIFT" || k === "DEL";
                const label = k === "SHIFT" ? (shift ? "⇧ ON" : "⇧") : k === "DEL" ? "⌫" : shift ? k.toUpperCase() : k;
                return (
                  <button
                    key={k}
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pressKey(k)}
                    style={{
                      flex: isSpecial ? "1.4 1 0" : "1 1 0",
                      height: 44,
                      borderRadius: 10,
                      border: "1px solid #cddff0",
                      background: k === "SHIFT" && shift ? "#dceeff" : isSpecial ? "#edf5ff" : "#ffffff",
                      color: "#0b2342",
                      fontWeight: 700,
                      fontSize: "0.95rem",
                      cursor: "pointer",
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ))}
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pressKey("SPACE")}
              style={{
                flex: 3,
                height: 44,
                borderRadius: 10,
                border: "1px solid #cddff0",
                background: "#edf5ff",
                color: "#0b2342",
                fontWeight: 700,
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
                height: 44,
                borderRadius: 10,
                border: "none",
                background: "#0868dc",
                color: "#ffffff",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Kirim ↵
            </button>
          </div>
        </div>
      )}
    </>
  );
}
