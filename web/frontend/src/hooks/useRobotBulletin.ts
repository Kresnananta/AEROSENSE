import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/services/api";

export interface RobotBulletinItem {
  key: string;
  kind: "alert" | "checkin";
  mood: "danger" | "warning" | "happy";
  title: string;
  nodeName: string;
  metricLabel: string;
  valueText: string;
  thresholdText?: string;
  speech: string;
  tips: string[];
  timeIso: string;
}

interface BulletinApiResponse {
  latest_alert: {
    id: string;
    node_name: string;
    metric_label: string;
    value: number;
    threshold: number;
    unit: string;
    severity: "danger" | "warning";
    is_demo?: boolean;
    title: string;
    speech: string;
    tips: string[];
    created_at: string;
  } | null;
  daily_checkin: {
    slot: string;
    node_name: string;
    band: "calm" | "warning" | "danger";
    face: "happy" | "warning" | "danger";
    is_demo?: boolean;
    metric_label: string;
    value: number;
    unit: string;
    title: string;
    speech: string;
    tips: string[];
    observed_at: string;
  } | null;
}

const SEEN_KEY = "aerosense_seen_bulletins_v1";
const COOLDOWN_KEY = "aerosense_bulletin_cooldown_v1";
const SCREEN_COOLDOWN_MS = 30 * 60_000;

function loadSeen(): Set<string> {
  try {
    const raw = sessionStorage.getItem(SEEN_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.slice(-40) : []);
  } catch {
    return new Set();
  }
}

function markSeen(key: string) {
  try {
    const set = loadSeen();
    set.add(key);
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...set].slice(-40)));
  } catch {}
}

function loadCooldowns(): Record<string, number> {
  try {
    const raw = sessionStorage.getItem(COOLDOWN_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function isCoolingDown(nodeName: string, mood: "danger" | "warning" | "happy"): boolean {
  const map = loadCooldowns();
  const lastAt = map[`${nodeName}:${mood}`];
  return typeof lastAt === "number" && Date.now() - lastAt < SCREEN_COOLDOWN_MS;
}

function recordCooldown(nodeName: string, mood: "danger" | "warning" | "happy") {
  try {
    const map = loadCooldowns();
    const now = Date.now();
    for (const [k, v] of Object.entries(map)) {
      if (typeof v !== "number" || now - v >= SCREEN_COOLDOWN_MS) delete map[k];
    }
    map[`${nodeName}:${mood}`] = now;
    sessionStorage.setItem(COOLDOWN_KEY, JSON.stringify(map));
  } catch {}
}

function fmtNum(v: number) {
  return Number.isFinite(v) ? v.toLocaleString("id-ID", { maximumFractionDigits: 1 }) : "–";
}

function hasActiveOrUnfinishedInput(kbOpen: boolean): boolean {
  if (kbOpen) return true;
  if (document.body.dataset.aerobotUserActive === "true") return true;

  const active = document.activeElement;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    const type = (active.type || "text").toLowerCase();
    if (
      active instanceof HTMLTextAreaElement ||
      ["text", "search", "email", "password", "url", "tel", "number"].includes(type)
    ) {
      return true;
    }
  }

  const textFields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'textarea, input[type="text"], input[type="search"], input:not([type])',
  );
  for (const field of textFields) {
    if (field.disabled || field.readOnly) continue;
    if (field.offsetParent === null) continue;
    if (field.value.trim().length > 0) return true;
  }

  return false;
}

export function useRobotBulletin({
  enabled,
  kbOpen = false,
  pollMs = 5000,
}: {
  enabled: boolean;
  kbOpen?: boolean;
  pollMs?: number;
}) {
  const [activeBulletin, setActiveBulletin] = useState<RobotBulletinItem | null>(null);
  const queuedRef = useRef<RobotBulletinItem | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const kbOpenRef = useRef(kbOpen);
  kbOpenRef.current = kbOpen;
  const activeRef = useRef<RobotBulletinItem | null>(null);
  activeRef.current = activeBulletin;

  useEffect(() => {
    if (!enabled) return;
    const markActivity = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener("pointerdown", markActivity, { passive: true });
    window.addEventListener("keydown", markActivity, { passive: true });
    window.addEventListener("input", markActivity, true);
    return () => {
      window.removeEventListener("pointerdown", markActivity);
      window.removeEventListener("keydown", markActivity);
      window.removeEventListener("input", markActivity, true);
    };
  }, [enabled]);

  const tryFlushQueue = useCallback(() => {
    const item = queuedRef.current;
    if (!item || activeRef.current) return;
    if (hasActiveOrUnfinishedInput(kbOpenRef.current)) return;

    const idleMs = Date.now() - lastActivityRef.current;
    const requiredIdle = item.kind === "alert" ? 2500 : 8000;
    if (idleMs < requiredIdle) return;

    queuedRef.current = null;
    markSeen(item.key);
    if (!item.key.startsWith("demo:")) {
      recordCooldown(item.nodeName, item.mood);
    }
    setActiveBulletin(item);
  }, []);

  useEffect(() => {
    if (!enabled) {
      queuedRef.current = null;
      setActiveBulletin(null);
      return;
    }

    let disposed = false;

    const poll = async () => {
      try {
        const data = await apiRequest<BulletinApiResponse>("/v1/robot/bulletin", {}, true);
        if (disposed || !data) return;
        const seen = loadSeen();

        if (data.latest_alert) {
          const a = data.latest_alert;
          const key = a.is_demo ? `demo:alert:${a.id}` : `alert:${a.id}`;
          if (
            !seen.has(key) &&
            (a.is_demo || !isCoolingDown(a.node_name, a.severity)) &&
            activeRef.current?.key !== key
          ) {
            queuedRef.current = {
              key,
              kind: "alert",
              mood: a.severity,
              title: a.title,
              nodeName: a.node_name,
              metricLabel: a.metric_label,
              valueText: `${a.metric_label} ${fmtNum(a.value)} ${a.unit}`,
              thresholdText: `Ambang aman ${fmtNum(a.threshold)} ${a.unit}`,
              speech: a.speech,
              tips: a.tips || [],
              timeIso: a.created_at,
            };
            tryFlushQueue();
            return;
          }
        }

        if (data.daily_checkin) {
          const c = data.daily_checkin;
          const key = c.is_demo ? `demo:checkin:${c.slot}` : `checkin:${c.slot}`;
          if (
            !seen.has(key) &&
            (c.is_demo || !isCoolingDown(c.node_name, c.face)) &&
            !queuedRef.current &&
            activeRef.current?.key !== key
          ) {
            queuedRef.current = {
              key,
              kind: "checkin",
              mood: c.face,
              title: c.title,
              nodeName: c.node_name,
              metricLabel: c.metric_label,
              valueText: `${c.metric_label} ${fmtNum(c.value)} ${c.unit}`,
              speech: c.speech,
              tips: c.tips || [],
              timeIso: c.observed_at,
            };
            tryFlushQueue();
          }
        }
      } catch {
        // Silent retry on next poll
      }
    };

    void poll();
    const pollTimer = setInterval(() => void poll(), pollMs);
    const flushTimer = setInterval(tryFlushQueue, 2000);
    return () => {
      disposed = true;
      clearInterval(pollTimer);
      clearInterval(flushTimer);
    };
  }, [enabled, pollMs, tryFlushQueue]);

  const dismissBulletin = useCallback(() => {
    setActiveBulletin(null);
    lastActivityRef.current = Date.now();
  }, []);

  return { activeBulletin, dismissBulletin };
}
