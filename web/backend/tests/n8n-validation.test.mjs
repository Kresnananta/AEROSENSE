import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

test("n8n environment-normalizer exposes pm25Ispu at top-level scope", () => {
  const src = fs.readFileSync(path.join(root, "gateway/flows/environment-normalizer.js"), "utf8");
  const body = src.replace(/\r\n/g, "\n").replace(/\nreturn [^\n]+;\s*$/, "\n");
  const now = Date.now();
  const ctx = {
    $json: {},
    $: () => ({ first: () => ({ json: {} }), item: { json: {} } }),
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    JSON,
    RegExp,
    isNaN,
    isFinite,
    Infinity,
  };
  vm.runInNewContext(
    body +
      `\nthis.ispuNeg = pm25Ispu(-1); this.ispu35 = pm25Ispu(35); this.out = summarizeEnvironment([{ id: "f1", category: "air_quality", label: "PM2.5", value: 35, unit: "µg/m³", valid_at: "${new Date(now).toISOString()}", fresh_until: "${new Date(now + 3600000).toISOString()}" }], ${now});`,
    ctx,
  );
  assert.equal(ctx.ispuNeg, 0);
  assert.ok(ctx.ispu35 > 50 && ctx.ispu35 < 100);
  assert.ok(Array.isArray(ctx.out) && ctx.out.length > 0);
});

test("n8n mist-decision supports 300s sensor intervals and enforces 600s min cooldown", () => {
  const src = fs.readFileSync(path.join(root, "gateway/flows/mist-decision.js"), "utf8");
  const body = src.replace(/\r\n/g, "\n").replace(/\nconst config =[\s\S]*$/, "\n");
  const ctx = { Date, Math, Number, String, Array, Object, Set, Map, JSON, RegExp };
  vm.runInNewContext(body + "\nthis.decideMist = decideMist;", ctx);
  const now = Date.now();
  const snapshot = {
    node: { id: "n1", enabled: true },
    rule: { node_id: "n1", metric: "dust_ug_m3", enabled: true, high: 50, danger_high: 100, clear_below: 40 },
    readings: [
      { id: "r3", node_id: "n1", observed_at: new Date(now - 60000).toISOString(), metrics: { dust_ug_m3: 70 } },
      { id: "r2", node_id: "n1", observed_at: new Date(now - 360000).toISOString(), metrics: { dust_ug_m3: 75 } },
      { id: "r1", node_id: "n1", observed_at: new Date(now - 660000).toISOString(), metrics: { dust_ug_m3: 80 } },
    ],
  };
  const ok = ctx.decideMist(
    {
      node_id: "n1",
      actuator_id: "m1",
      metric: "dust_ug_m3",
      enabled: true,
      dry_run: true,
      confirm_readings: 3,
      max_age_seconds: 360,
      max_gap_seconds: 360,
      warning_seconds: 3,
      danger_seconds: 5,
      cooldown_seconds: 600,
    },
    snapshot,
    {},
    now,
  );
  assert.equal(ok.reason, "dry_run");
  const bad = ctx.decideMist(
    {
      node_id: "n1",
      actuator_id: "m1",
      metric: "dust_ug_m3",
      enabled: true,
      dry_run: true,
      confirm_readings: 3,
      max_age_seconds: 360,
      warning_seconds: 3,
      danger_seconds: 5,
      cooldown_seconds: 120,
    },
    snapshot,
    {},
    now,
  );
  assert.equal(bad.reason, "invalid_cooldown");
});

test("n8n robot-interaction aligns all 6 moods and fault expression", () => {
  const src = fs.readFileSync(path.join(root, "gateway/flows/robot-interaction.js"), "utf8");
  const body = src.replace(/\r\n/g, "\n").replace(/\nreturn \{ json: planRobot[\s\S]*$/, "\n");
  const ctx = { Date, Number, String, Array, Object, Set, Map, JSON, RegExp };
  vm.runInNewContext(body + "\nthis.planRobot = planRobot;", ctx);
  const now = Date.now();
  const ans = ctx.planRobot(
    {
      robot_id: "r1",
      event_id: "e1",
      state: "thinking",
      event: "answer",
      observed_at: new Date(now).toISOString(),
      job_id: "j1",
      active_job_id: "j1",
      audio_ready: true,
      answer_expression: "warning",
      text: "Waspada debu.",
    },
    now,
  );
  assert.equal(ans.steps[1].expression, "warning");
  const flt = ctx.planRobot(
    { robot_id: "r1", event_id: "e2", state: "awake", event: "fault", observed_at: new Date(now).toISOString() },
    now,
  );
  assert.equal(flt.steps[0].expression, "concerned");
});
