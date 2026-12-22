export const ROBOT_GREETING = "Halo halo! Aku AERO-BOT. Kalau kamu punya pertanyaan tentang lingkungan, tanya aku ya!";
export const DEFAULT_PRESENCE_URL = "http://127.0.0.1:4210/presence/events";

export type PresenceCommand = { kind: "wake"; greet: boolean } | { kind: "sleep" };
export type PresenceMode = "sleeping" | "waking" | "listening" | "thinking" | "speaking";

export function presenceStateUrl(eventsUrl: string) {
  return eventsUrl.replace(/\/events$/, "/state");
}

export function reportPresenceState(eventsUrl: string, mode: PresenceMode) {
  fetch(presenceStateUrl(eventsUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode }),
  }).catch(() => {});
}

export function presenceCommand(type: string, raw: string): PresenceCommand | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const event = data as { greet?: unknown; awake?: unknown };
  if (type === "robot_wake") return { kind: "wake", greet: event.greet !== false };
  if (type === "robot_sleep") return { kind: "sleep" };
  if (type === "robot_state" && typeof event.awake === "boolean")
    return event.awake ? { kind: "wake", greet: false } : { kind: "sleep" };
  return null;
}

export function presenceUrl(value: string | null | undefined) {
  if (!value) return DEFAULT_PRESENCE_URL;
  try {
    const url = new URL(value);
    if (
      url.protocol === "http:" &&
      !url.username &&
      !url.password &&
      ["127.0.0.1", "localhost"].includes(url.hostname) &&
      url.port === "4210" &&
      url.pathname === "/presence/events"
    )
      return url.href;
  } catch {
  }
  return DEFAULT_PRESENCE_URL;
}
