import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import readline from "node:readline";
import { launchLiveBrowser } from "./liveBrowser.mjs";
import { expressionFor } from "./screen/expression.js";
import { createPresence } from "./presence.mjs";
import { randomUUID } from "node:crypto";
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "screen");
try {
  process.loadEnvFile(path.join(here, ".env.local"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const offline = process.env.AEROBOT_OFFLINE === "1";
const cameraMode = process.env.AEROBOT_PRESENCE === "camera";
const sleepAfterMs = Number(process.env.AEROBOT_SLEEP_AFTER_MS || 15_000);
if (!Number.isSafeInteger(sleepAfterMs) || sleepAfterMs < 1000)
  throw new Error("AEROBOT_SLEEP_AFTER_MS must be an integer of at least 1000");
const dashboardUrl = new URL(process.env.AEROBOT_DASHBOARD_URL || "https://aerosense.me/dashboard");
if (!["http:", "https:"].includes(dashboardUrl.protocol) || dashboardUrl.username || dashboardUrl.password)
  throw new Error("AEROBOT_DASHBOARD_URL must be an HTTP(S) URL without credentials");
const port = Number(process.env.AEROBOT_DISPLAY_PORT || 4210),
  host = "127.0.0.1",
  origin = `http://${host}:${port}`,
  clients = new Set(),
  bodyClients = new Set(),
  servoClients = new Set();
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error("Invalid local display port");
const api = (process.env.AEROSENSE_API_URL || "https://aerosense.me/api").replace(/\/$/, "");
const device = offline ? "" : process.env.AEROBOT_DEVICE_ID,
  key = offline ? "" : process.env.AEROBOT_DEVICE_KEY;
const headers = {
  "x-device-id": device || "",
  "x-device-key": key || "",
  "Content-Type": "application/json",
};
let state = { action: "sleep" },
  pending = null,
  pendingAt = 0,
  polling = false,
  closed = false,
  browserSession;
const presence = createPresence(cameraMode ? { sleepAfterMs } : undefined);
// Chest screen: the AEROSENSE chat page (/aerobot) listens to GET /presence/events and greets
// through the web voice. While it is connected, the presence event is not also sent to the API,
// so the robot never greets twice.
const chestOrigin = new URL(process.env.AEROBOT_CHAT_URL || "https://aerosense.me/aerobot").origin;
const chestClients = new Set();
let chestAwake = null;
function chestPacket(type, data) {
  return `event: ${type}\ndata: ${JSON.stringify({ type, ...data, ts: Date.now() })}\n\n`;
}
function syncChest(greet) {
  const awake = screenState().awake;
  if (awake === chestAwake) return;
  chestAwake = awake;
  const packet = awake
    ? chestPacket("robot_wake", { greet: !!greet })
    : chestPacket("robot_sleep", {});
  for (const client of chestClients) client.write(packet);
  console.log(`[chest] ${awake ? "robot_wake" + (greet ? " (greet)" : "") : "robot_sleep"}`);
}
let voiceBusyUntil = 0;
let presenceEvent = null;
let cameraPaused = false;
function screenState() {
  return {
    awake: cameraMode ? presence.state(performance.now()).awake : state.action !== "sleep",
    dashboard: dashboardUrl.href,
  };
}
// Team decision: the face and chest screens stay lit while the robot sleeps; sleep is shown by
// the sleeping animation only. AEROBOT_DARK_WHEN_ASLEEP=1 restores the dark screens.
const darkWhenAsleep = process.env.AEROBOT_DARK_WHEN_ASLEEP === "1";
function sendDisplay(client) {
  const display = screenState();
  const isIdle = !display.awake;
  if (!darkWhenAsleep) display.awake = true;
  display.idle = isIdle;
  client.write(`event: display\ndata: ${JSON.stringify(display)}\n\n`);
}
function updatePresence(detected, source) {
  const now = performance.now();
  const wasAwake = presence.state(now).awake;
  const action = presence.update(detected, now, !!pending || Date.now() < voiceBusyUntil);
  if (!action && cameraMode && !wasAwake && presence.state(now).awake) {
    syncChest(false);
    for (const client of clients) sendDisplay(client);
    for (const client of bodyClients) sendDisplay(client);
  }
  if (!action) return;
  emit({ action });
  if (action === "wake") queuePresence(source);
}
function queuePresence(source = "camera") {
  if (chestClients.size) return; // the chest page greets with the web voice
  if (device && key)
    presenceEvent = { event_id: source + "-" + randomUUID(), type: "presence", created: Date.now() };
}
async function sendPresence() {
  if (!presenceEvent) return;
  if (Date.now() - presenceEvent.created > 30000) {
    presenceEvent = null;
    console.error("[presence] Event kedaluwarsa sebelum diterima API.");
    return;
  }
  const event = presenceEvent;
  await remote("/v1/robot/event", {
    method: "POST",
    body: JSON.stringify({ type: event.type, event_id: event.event_id }),
  });
  if (presenceEvent === event) presenceEvent = null;
  console.log("[API] Presence diterima; menunggu perintah robot dari n8n.");
}
const completed = new Set();
const queuedAcks = new Map();
function sendServo(client, action) {
  client.write(`data: ${JSON.stringify({ action })}\n\n`);
}
function broadcastServo(action) {
  for (const client of servoClients) sendServo(client, action);
}
function emit(event) {
  if (["speak", "thinking"].includes(event.action)) voiceBusyUntil = Date.now() + 150000;
  if (["speak", "expression"].includes(event.action))
    event = { ...event, emotion: expressionFor(event.text, event.severity, event.emotion) };
  state = event;
  for (const client of clients) client.write(`data: ${JSON.stringify(event)}\n\n`);
  broadcastServo(event.action);
  if (event.action === "wake" || event.action === "sleep") {
    syncChest(event.action === "wake");
    if (cameraMode) for (const client of clients) sendDisplay(client);
    for (const client of bodyClients) sendDisplay(client);
  }
  console.log(`[face] ${event.action}${event.emotion ? " / " + event.emotion : ""}`);
}
async function remote(endpoint, options = {}) {
  const r = await fetch(api + endpoint, {
    ...options,
    headers,
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`AEROSENSE returned ${r.status}`);
  return r;
}
async function flushAcks() {
  for (const [id, result] of queuedAcks) {
    await remote("/v1/robot/ack", { method: "POST", body: JSON.stringify({ id, state: result }) });
    queuedAcks.delete(id);
    completed.add(id);
    if (completed.size > 100) completed.delete(completed.values().next().value);
  }
}
async function acknowledge(id, result) {
  if (!pending || pending.id !== id) return false;
  pending = null;
  queuedAcks.set(id, result);
  await flushAcks();
  return true;
}
const server = http.createServer(async (req, res) => {
  try {
    const reqPath = req.url.split("?")[0];
    const chestAllowed =
      ["/presence/events", "/presence/pause", "/activity"].includes(reqPath) &&
      req.headers.origin === chestOrigin;
    const chestStream = reqPath === "/presence/events" && chestAllowed;
    if (
      req.headers.host !== `${host}:${port}` ||
      (req.headers.origin && req.headers.origin !== origin && !chestAllowed)
    ) {
      res.writeHead(403);
      return res.end();
    }
    const url = new URL(req.url, origin);
    const corsHeaders = chestAllowed
      ? {
          "Access-Control-Allow-Origin": chestOrigin,
          "Access-Control-Allow-Private-Network": "true",
          "Access-Control-Allow-Local-Network": "true",
          Vary: "Origin",
        }
      : {};
    if (req.method === "OPTIONS" && chestAllowed) {
      res.writeHead(204, {
        ...corsHeaders,
        "Access-Control-Allow-Methods": "GET, POST",
        "Access-Control-Allow-Headers": "Content-Type, Cache-Control, Last-Event-ID",
        "Access-Control-Max-Age": "600",
      });
      return res.end();
    }
    if (url.pathname === "/presence/pause" && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 1000) {
          res.writeHead(413, corsHeaders);
          return res.end();
        }
      }
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        res.writeHead(400, corsHeaders);
        return res.end();
      }
      if (typeof body?.paused !== "boolean") {
        res.writeHead(400, corsHeaders);
        return res.end();
      }
      cameraPaused = body.paused;
      if (cameraPaused) {
        presence.forceSleep();
        if (state.action !== "sleep") emit({ action: "sleep" });
        else syncChest(false);
        console.log("[camera] DIJEDA — input presence dihentikan, robot masuk sleep");
      } else {
        console.log("[camera] AKTIF — menerima input presence kembali");
      }
      res.writeHead(200, { "Content-Type": "application/json", ...corsHeaders });
      return res.end(JSON.stringify({ paused: cameraPaused }));
    }
    if (url.pathname === "/presence/events") {
      if (req.method !== "GET") {
        res.writeHead(405);
        return res.end();
      }
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
        ...(chestStream
          ? {
              "Access-Control-Allow-Origin": chestOrigin,
              "Access-Control-Allow-Private-Network": "true",
              Vary: "Origin",
            }
          : {}),
      });
      chestClients.add(res);
      chestAwake = screenState().awake;
      res.write("retry: 2000\n");
      res.write(chestPacket("robot_state", { awake: chestAwake }));
      const pulse = setInterval(() => res.write(": keepalive\n\n"), 15000);
      req.on("close", () => {
        clearInterval(pulse);
        chestClients.delete(res);
      });
      return;
    }
    if (url.pathname === "/activity" && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 1000) {
          res.writeHead(413);
          return res.end();
        }
      }
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        res.writeHead(400);
        return res.end();
      }
      if (!["sleeping", "waking", "listening", "thinking", "speaking"].includes(body.mode)) {
        res.writeHead(400);
        return res.end();
      }
      voiceBusyUntil = ["thinking", "speaking"].includes(body.mode) ? Date.now() + 150000 : 0;
      broadcastServo(body.mode);
      res.writeHead(204, corsHeaders);
      return res.end();
    }
    if (cameraMode && url.pathname === "/presence" && req.method === "POST") {
      if (cameraPaused) {
        res.writeHead(204);
        return res.end();
      }
      if (req.headers["content-type"]?.split(";")[0] !== "application/json") {
        res.writeHead(415);
        return res.end();
      }
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 1000) {
          res.writeHead(413);
          return res.end();
        }
      }
      let sample;
      try {
        sample = JSON.parse(raw);
      } catch {}
      if (typeof sample?.detected !== "boolean") {
        res.writeHead(400);
        return res.end();
      }
      updatePresence(sample.detected, "camera");
      res.writeHead(204);
      return res.end();
    }
    if (url.pathname === "/events") {
      if (req.method !== "GET") {
        res.writeHead(405);
        return res.end();
      }
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
      });
      const displayKind = url.searchParams.get("display");
      const isBody = displayKind === "body";
      const isServo = displayKind === "servo";
      const audience = isBody ? bodyClients : isServo ? servoClients : clients;
      audience.add(res);
      if (isBody || (cameraMode && !isServo)) sendDisplay(res);
      if (isServo) {
        sendServo(res, state.action === "speak" ? "listening" : state.action);
      } else if (!isBody) {
        res.write(
          `data: ${JSON.stringify(state.action === "speak" ? { action: "listening" } : state)}\n\n`,
        );
      }
      const pulse = setInterval(() => res.write(": keepalive\n\n"), 20000);
      req.on("close", () => {
        clearInterval(pulse);
        audience.delete(res);
        if (!isBody && !isServo && !clients.size && pending) {
          state = { action: "listening" };
          void acknowledge(pending.id, "failed").catch((error) =>
            console.error("[ack retry queued]", error.message),
          );
        }
      });
      return;
    }
    if (url.pathname === "/ack" && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 1000) {
          res.writeHead(413);
          return res.end();
        }
      }
      const body = JSON.parse(raw);
      if (!["done", "failed"].includes(body.state)) {
        res.writeHead(400);
        return res.end();
      }
      await acknowledge(body.id, body.state);
      res.writeHead(204);
      return res.end();
    }
    if (req.method !== "GET") {
      res.writeHead(405);
      return res.end();
    }
    const name = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname === "/body" ? "/body.html" : url.pathname),
      file = path.resolve(root, "." + name);
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403);
      return res.end();
    }
    const body = await fs.readFile(file);
    const type =
      {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".png": "image/png",
        ".svg": "image/svg+xml",
      }[path.extname(file)] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": type,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(body);
  } catch (error) {
    res.writeHead(error.code === "ENOENT" ? 404 : 500);
    res.end("Request could not be completed");
  }
});
async function poll() {
  if (closed || polling || !device || !key) return;
  polling = true;
  try {
    await flushAcks();
    if (pending && Date.now() - pendingAt > 110000) {
      const id = pending.id;
      emit({ action: "stop" });
      await acknowledge(id, "failed");
    }
    if (pending || clients.size === 0) return;
    await sendPresence();
    const { commands } = await (await remote("/v1/robot/commands")).json();
    for (const command of commands || []) {
      if (completed.has(command.id)) continue;
      const body = command.body || {};
      if (Date.parse(command.expires_at) < Date.now() || body.muted === true) {
        pending = command;
        await acknowledge(command.id, "failed");
        continue;
      }
      if (body.action === "listen") {
        emit({ action: "listening" });
        pending = command;
        console.log(
          "[face-only] Microphone capture is not implemented; listen command is not acknowledged as executed.",
        );
        await acknowledge(command.id, "failed");
        continue;
      }
      if (body.action !== "speak") {
        pending = command;
        await acknowledge(command.id, "failed");
        continue;
      }
      pending = command;
      pendingAt = Date.now();
      emit({ action: "thinking" });
      if (!body.audio_path) throw new Error("Cloud audio is missing");
      const reply = await remote("/v1/robot/audio/" + encodeURIComponent(command.id));
      if (!reply.headers.get("content-type")?.startsWith("audio/"))
        throw new Error("Audio response was invalid");
      const bytes = Buffer.from(await reply.arrayBuffer());
      if (bytes.length > 12000000) throw new Error("Audio exceeds local limit");
      emit({
        action: "speak",
        commandId: command.id,
        text: String(body.text || "").slice(0, 4000),
        emotion: body.expression || body.face,
        severity: body.severity,
        audioBase64: bytes.toString("base64"),
        mime: reply.headers.get("content-type").split(";")[0].trim(),
      });
      break;
    }
  } catch (error) {
    console.error("[connection]", error.message);
    if (pending) {
      try {
        await acknowledge(pending.id, "failed");
      } catch {
        pending = null;
      }
    }
  } finally {
    polling = false;
  }
}
server.listen(port, host, async () => {
  console.log(`AERO-BOT physical face: ${origin}`);
  console.log(
    device && key
      ? "Device adapter enabled. Commands will be claimed only while this screen is connected."
      : offline || cameraMode || process.env.AEROBOT_OPEN_WINDOW === "0"
        ? "Local replay mode."
        : "Live web mode. Sign in to the AEROSENSE chat window opened by this app.",
  );
  console.log(
    "Commands: wake | sleep | think | neutral | happy | concerned | warning | danger | surprised | say TEXT | play PATH | TEXT",
  );
  if (cameraMode) console.log(`Camera presence: POST ${origin}/presence · sleep after ${sleepAfterMs / 1000}s`);
  console.log(`Chest screen stream: ${origin}/presence/events (allowed page origin ${chestOrigin})`);
  if (!offline && !cameraMode && process.env.AEROBOT_OPEN_WINDOW !== "0") {
    const candidates =
      process.platform === "win32"
        ? [
            "C:/Program Files/Google/Chrome/Application/chrome.exe",
            "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
          ]
        : process.platform === "darwin"
          ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
          : ["/usr/bin/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium-browser"];
    for (const browser of candidates) {
      try {
        await fs.access(browser);
        browserSession = launchLiveBrowser(
          browser,
          path.join(here, ".chrome-profile-studio"),
          origin,
          (event) => {
            if (!pending) emit(event);
          },
        );
        break;
      } catch {}
    }
  }
});
const interval = setInterval(() => {
  void poll();
}, 1400);
const input = readline.createInterface({ input: process.stdin, output: process.stdout });
input.on("line", async (line) => {
  const value = line.trim();
  if (value === "presence") {
    if (pending) return;
    emit({ action: "wake" });
    queuePresence("manual");
    return;
  }
  if (pending) {
    console.log("Tunggu sampai jawaban robot selesai.");
    return;
  }
  if (["wake", "sleep", "thinking", "think", "stop"].includes(value)) {
    emit({ action: value === "think" ? "thinking" : value });
    return;
  }
  if (["neutral", "happy", "concerned", "warning", "danger", "surprised"].includes(value)) {
    emit({ action: "expression", emotion: value });
    return;
  }
  if (value.startsWith("play ")) {
    const [file, text = "Halo, saya AERO-BOT."] = value.slice(5).split("|");
    try {
      const audio = await fs.readFile(file.trim().replace(/^"|"$/g, ""));
      if (audio.length > 12000000) throw new Error("Maximum audio size: 12 MB");
      emit({
        action: "speak",
        text,
        audioBase64: audio.toString("base64"),
        mime: file.trim().toLowerCase().endsWith(".mp3") ? "audio/mpeg" : "audio/wav",
      });
    } catch (error) {
      console.log(error.message);
    }
    return;
  }
  if (!value) return;
  const text = value.replace(/^say /, "");
  emit({ action: "speak", local: true, text });
});
function close() {
  closed = true;
  browserSession?.close();
  clearInterval(interval);
  for (const client of clients) client.end();
  for (const client of chestClients) client.end();
  for (const client of bodyClients) client.end();
  input.close();
  server.close();
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    const shutdown = browserSession?.close();
    close();
    Promise.resolve(shutdown).finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
