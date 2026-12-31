import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPresence } from "./presence.mjs";
import { MOODS, expressionFor, poseFor } from "./screen/expression.js";
import { clockOffset, envelopeFor, envelopeAt } from "./screen/timeline.js";

test("expression moods and poseFor return finite values", () => {
  assert.ok(MOODS.includes("neutral"));
  assert.ok(MOODS.includes("warning"));
  assert.ok(MOODS.includes("danger"));
  assert.equal(expressionFor("", "danger"), "danger");
  assert.equal(expressionFor("tidak ada bahaya di sini"), "neutral");
  assert.equal(expressionFor("Halo selamat datang"), "happy");
  const pose = poseFor("speaking", "happy", 0.5);
  assert.equal(typeof pose, "object");
  assert.ok(Object.values(pose).every((v) => typeof v === "number" && Number.isFinite(v)));
});

test("timeline envelope and clockOffset calculations", () => {
  const samples = new Float32Array(960);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(i / 8) * 0.5;
  const env = envelopeFor(samples, 24000);
  assert.equal(env.frameMs, 20);
  assert.ok(env.values.length > 0);
  assert.ok(envelopeAt(env.values, env.frameMs, 10) > 0);
  assert.equal(envelopeAt(env.values, env.frameMs, -5), 0);
  assert.equal(clockOffset(1000, 1020, 2010, 2010), 1000);
});

test("presence hub wakes on detection and sleeps after timeout", () => {
  const hub = createPresence({ sleepAfterMs: 5000, staleAfterMs: 3000 });
  assert.equal(hub.update(true, 1000), "wake");
  assert.equal(hub.state(1000).awake, true);
  assert.equal(hub.update(false, 2000), null);
  assert.equal(hub.update(false, 4500), null);
  assert.equal(hub.update(false, 7000), "sleep");
  assert.equal(hub.state(7000).awake, false);
});

test("presence/state CORS preflight and SSE broadcast to display=arm and display=servo", async () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const port = 14219;
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(here, "start.mjs")], {
    env: {
      ...process.env,
      AEROBOT_DISPLAY_PORT: String(port),
      AEROBOT_OFFLINE: "1",
      AEROBOT_PRESENCE: "camera",
      AEROBOT_OPEN_WINDOW: "0",
      AEROBOT_CHAT_URL: "https://aerosense.me/aerobot",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const waitForReady = () =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("start.mjs did not become ready")), 5000);
      child.stdout.on("data", (chunk) => {
        if (String(chunk).includes("Chest screen stream")) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`start.mjs exited early with code ${code}`));
      });
    });

  const readSseUntil = async (url, expected, controller) => {
    const res = await fetch(url, { signal: controller.signal });
    assert.equal(res.status, 200);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      if (buffer.includes(expected)) return buffer;
    }
    throw new Error(`Did not receive ${expected} from ${url}; got ${buffer}`);
  };

  try {
    await waitForReady();

    // 1. Allowed CORS preflight
    const okPreflight = await fetch(`${baseUrl}/presence/state`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://aerosense.me",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    });
    assert.equal(okPreflight.status, 204);
    assert.equal(okPreflight.headers.get("access-control-allow-origin"), "https://aerosense.me");
    assert.equal(okPreflight.headers.get("access-control-allow-private-network"), "true");

    // 2. Rejected untrusted Origin
    const badOrigin = await fetch(`${baseUrl}/presence/state`, {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example" },
    });
    assert.equal(badOrigin.status, 403);

    // 3. SSE broadcast to both ?display=arm and ?display=servo
    const ac = new AbortController();
    const expected = 'data: {"action":"speaking"}';
    const armPromise = readSseUntil(`${baseUrl}/events?display=arm`, expected, ac);
    const servoPromise = readSseUntil(`${baseUrl}/events?display=servo`, expected, ac);
    await new Promise((r) => setTimeout(r, 150));

    const post = await fetch(`${baseUrl}/presence/state`, {
      method: "POST",
      headers: {
        Origin: "https://aerosense.me",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mode: "speaking" }),
    });
    assert.equal(post.status, 204);
    assert.equal(post.headers.get("access-control-allow-origin"), "https://aerosense.me");

    const [armData, servoData] = await Promise.all([armPromise, servoPromise]);
    assert.ok(armData.includes(expected));
    assert.ok(servoData.includes(expected));
    ac.abort();
  } finally {
    child.kill();
  }
});
