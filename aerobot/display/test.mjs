import test from "node:test";
import assert from "node:assert/strict";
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
