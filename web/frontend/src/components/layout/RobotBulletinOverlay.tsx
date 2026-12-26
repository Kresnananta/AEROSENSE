import { useEffect } from "react";
import { CheckIcon, TriangleAlert, X } from "@/components/ui/aeroIcons";
import { apiRequest } from "@/services/api";
import { speakBulletinWithLipSync, type FaceFrameEvent } from "@/lib/robotSpeech";
import type { RobotBulletinItem } from "@/hooks/useRobotBulletin";

const BADGE_LABEL: Record<RobotBulletinItem["mood"], string> = {
  danger: "PERINGATAN BAHAYA",
  warning: "PERINGATAN WASPADA",
  happy: "KONDISI BAIK · CEK RUTIN",
};

function fmtClock(iso: string) {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  return (
    new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Jakarta",
    })
      .format(new Date(ts))
      .replace(":", ".") + " WIB"
  );
}

function readableDisplayText(spoken: string) {
  return spoken
    .replace(/\bPM2\s+koma\s+5\b/gi, "PM2.5")
    .replace(/\bmikrogram\s+per\s+meter\s+kubik\b/gi, "µg/m³")
    .replace(/\bderajat\s+Celsius\b/gi, "°C");
}

let syncChannel: BroadcastChannel | undefined;

function relayFaceToHead(
  userId: string | undefined,
  robotSlot: string,
  event: FaceFrameEvent,
  syncId: string,
) {
  if (!userId) return;
  const payload = {
    ...event,
    userId,
    syncId,
    at: Date.now(),
    kind: "aerosense-face",
    monitorOnly: true,
  };
  // 1. Instant 0ms local sync when Head Screen is in the same browser
  try {
    if (typeof BroadcastChannel !== "undefined") {
      syncChannel ??= new BroadcastChannel("aerosense-robot-face-v1");
      syncChannel.postMessage(payload);
    }
  } catch {}

  // 2. Cloud SSE relay if Head Screen is on another Chrome profile or separate device
  if (["speak", "expression", "stop", "wake"].includes(event.action)) {
    const body: Record<string, unknown> = {
      owner_id: userId,
      action: event.action,
      text: event.text || "",
    };
    if (event.emotion) body.emotion = event.emotion;
    if (event.action === "speak" && event.envelope) {
      body.envelope = event.envelope;
    }
    void apiRequest(
      "/v1/robot-face/events?robot_id=" + encodeURIComponent(robotSlot),
      { method: "POST", body: JSON.stringify(body) },
      true,
    ).catch(() => {});
  }
}

export function RobotBulletinOverlay({
  bulletin,
  userId,
  robotSlot = "robot-1",
  onDismiss,
}: {
  bulletin: RobotBulletinItem | null;
  userId?: string;
  robotSlot?: string;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!bulletin) return;
    const autoMs = bulletin.kind === "checkin" ? 24000 : 48000;
    const timer = setTimeout(onDismiss, autoMs);
    return () => clearTimeout(timer);
  }, [bulletin, onDismiss]);

  useEffect(() => {
    if (!bulletin || typeof window === "undefined") return;
    const runId = `${bulletin.key}:${Date.now()}`;
    // Chest screen (robot account only) is the sole speaker and drives the head face in exact sync
    const stopSpeech = speakBulletinWithLipSync({
      text: bulletin.speech,
      mood: bulletin.mood,
      onFrameEvent: (event) => {
        relayFaceToHead(userId, robotSlot, event, `${runId}:${event.action}`);
      },
    });
    return () => {
      stopSpeech();
      relayFaceToHead(userId, robotSlot, { action: "stop" }, `${runId}:stop`);
    };
  }, [bulletin, robotSlot, userId]);

  if (!bulletin) return null;

  const timeText = fmtClock(bulletin.timeIso);
  const displayCopy = readableDisplayText(bulletin.speech);

  return (
    <div
      className={`robot-bulletin-overlay is-${bulletin.mood}`}
      role={bulletin.kind === "alert" ? "alertdialog" : "dialog"}
      aria-modal="true"
      aria-labelledby="robot-bulletin-title"
    >
      <div className="robot-bulletin-inner">
        <article className="robot-bulletin-card">
          <div className="robot-bulletin-card-top">
            <span className={`robot-bulletin-pill is-${bulletin.mood}`}>
              {bulletin.mood === "happy" ? (
                <CheckIcon size={14} aria-hidden="true" />
              ) : (
                <TriangleAlert size={14} aria-hidden="true" />
              )}
              {BADGE_LABEL[bulletin.mood]}
            </span>
            <button
              type="button"
              className="robot-bulletin-close"
              onClick={onDismiss}
              aria-label="Tutup pemberitahuan"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <h2 id="robot-bulletin-title" className="robot-bulletin-title">
            {bulletin.valueText}
          </h2>
          <p className="robot-bulletin-meta">
            {bulletin.nodeName}
            {bulletin.thresholdText ? ` · ${bulletin.thresholdText}` : ""}
            {timeText ? ` · ${timeText}` : ""}
          </p>

          <p className="robot-bulletin-speech">{displayCopy}</p>

          {bulletin.tips.length > 0 && (
            <div className="robot-bulletin-tips">
              <h3>Tips &amp; langkah untuk kamu</h3>
              <ul>
                {bulletin.tips.map((tip, i) => (
                  <li key={i}>{tip}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="robot-bulletin-actions">
            <button
              type="button"
              className="robot-bulletin-dismiss"
              onClick={onDismiss}
            >
              Mengerti · Tutup
            </button>
          </div>
        </article>
      </div>
    </div>
  );
}
