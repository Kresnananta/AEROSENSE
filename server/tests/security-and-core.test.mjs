import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { validateTelemetry } from "../api/core.mjs";
import { guestChatRoutes } from "../api/guestChat.mjs";
import { publicMonitoring } from "../api/publicMonitoring.mjs";
import { nodeRoutes } from "../api/nodes.mjs";
import { canAuditEsg, canManage, canUseRobotScreen, canViewModel } from "../api/access.mjs";

test("access role capability hierarchy", () => {
  assert.equal(canViewModel("viewer"), false);
  assert.equal(canViewModel("robot"), false);
  assert.equal(canViewModel("auditor"), true);
  assert.equal(canViewModel("operator"), true);
  assert.equal(canViewModel("admin"), true);
  assert.equal(canAuditEsg("operator"), false);
  assert.equal(canAuditEsg("auditor"), true);
  assert.equal(canAuditEsg("admin"), true);
  assert.equal(canManage("viewer"), false);
  assert.equal(canManage("operator"), true);
  assert.equal(canUseRobotScreen("viewer"), false);
  assert.equal(canUseRobotScreen("robot"), true);
  assert.equal(canUseRobotScreen("operator"), true);
});

test("validateTelemetry rejects prototype property keys and accepts valid metrics", () => {
  const nowIso = new Date().toISOString();
  assert.throws(() =>
    validateTelemetry(
      { node_id: "n1", boot_id: "b1", sequence: 1, observed_at: nowIso, metrics: { toString: 10 } },
      { pm25_validated: false },
    ),
  );
  assert.throws(() =>
    validateTelemetry(
      {
        node_id: "n1",
        boot_id: "b1",
        sequence: 1,
        observed_at: nowIso,
        metrics: { dust_ug_m3: 20 },
        gru: { model_version: "v1", input_features: { names: ["constructor"] } },
      },
      { pm25_validated: false },
    ),
  );
  const ok = validateTelemetry(
    { node_id: "n1", boot_id: "b1", sequence: 1, observed_at: nowIso, metrics: { dust_ug_m3: 25.5 } },
    { id: "n1", enabled: true, pm25_validated: false },
  );
  assert.equal(ok.metrics.dust_ug_m3, 25.5);
});

test("guestChatRoutes accepts X-Guest-Token header and strips gru/quality", async () => {
  const rawTok = "a".repeat(48);
  const tokHash = createHash("sha256").update(rawTok).digest("hex");
  let sent = null;
  const route = guestChatRoutes({
    one: async () => ({
      id: "00000000-0000-0000-0000-000000000001",
      status: "done",
      body: { guest_token: tokHash },
      result: {
        text: "hello",
        sensor_context: [{ node_id: "n1", gru: { value: 99 }, quality: { raw: 1, invalid: false } }],
      },
    }),
    filter: (v) => encodeURIComponent(v),
    enqueue: async () => ({}),
    rawBody: async () => "",
    send: (_res, code, body) => {
      sent = { code, body };
    },
    rate: () => {},
    clientIp: () => "1.2.3.4",
  });
  await route(
    { method: "GET", headers: { "x-guest-token": rawTok } },
    {},
    new URL("http://localhost/v1/guest/jobs?id=00000000-0000-0000-0000-000000000001"),
  );
  assert.equal(sent.code, 200);
  assert.equal(sent.body.result.sensor_context[0].gru, null);
  assert.deepEqual(sent.body.result.sensor_context[0].quality, { invalid: false });
});

test("publicMonitoring rate limits and caches dashboard responses", async () => {
  let dbCalls = 0;
  const rateKeys = [];
  const deps = {
    db: async () => {
      dbCalls++;
      return [];
    },
    one: async () => null,
    send: () => {},
    filter: (v) => encodeURIComponent(v),
    readEnvironment: async () => ({}),
    readEnvironmentForPoint: async () => ({}),
    openMeteo: async () => ({}),
    rate: (k) => rateKeys.push(k),
    clientIp: () => "9.9.9.9",
  };
  const url = new URL("http://localhost/v1/public/dashboard?node_id=cache-test-node");
  await publicMonitoring(deps, { method: "GET", headers: {} }, {}, url);
  await publicMonitoring(deps, { method: "GET", headers: {} }, {}, url);
  assert.equal(dbCalls, 1);
  assert.deepEqual(rateKeys, ["pub:9.9.9.9", "pub:9.9.9.9"]);
});

test("nodeRoutes restricts gateway visibility to authorized locations", async () => {
  let response = null;
  const route = nodeRoutes({
    db: async (table) => {
      if (table === "ae_members") return [{ user_id: "u1", location_id: "loc-a", role: "operator" }];
      return [];
    },
    user: async () => ({ id: "u1" }),
    send: (_res, code, body) => {
      response = { code, body };
    },
    filter: (v) => encodeURIComponent(v),
    rawBody: async () => "",
    rate: () => {},
    devices: {
      "gw-a": { type: "gateway", key: "k1", location_id: "loc-a" },
      "gw-b": { type: "gateway", key: "k2", location_id: "loc-b" },
      "gw-shared": { type: "gateway", key: "k3" },
    },
  });
  await route(
    { method: "GET", headers: {} },
    {},
    new URL("http://localhost/v1/nodes/registration"),
  );
  assert.equal(response.code, 200);
  assert.deepEqual(response.body.gateways, ["gw-a", "gw-shared"]);
});
