import test from "node:test";
import assert from "node:assert/strict";
import {
  conditionScene,
  environmentHighlights,
  formatQuakeRegion,
  sensorSummary as sensorSummaryDefault,
} from "../../src/lib/environment-presentation.ts";
import { visibleSensorResponse } from "../../src/lib/sensor-display.ts";
import { summarizeEnvironment } from "../api/environment-insights.mjs";

const sensorSummary = (node, rules, pm25Only = false) => sensorSummaryDefault(node, rules, pm25Only);
const now = Date.now();
const fact = (changes = {}) => ({
  id: "temperature",
  category: "weather",
  label: "Suhu udara",
  value: 30,
  unit: "°C",
  kind: "model",
  valid_at: new Date(now - 300000).toISOString(),
  fresh_until: new Date(now + 3600000).toISOString(),
  stale: false,
  ...changes,
});
test("highlighted numbers ignore expired readings and future measurements", () => {
  const current = fact();
  const expired = fact({
    id: "old",
    value: 99,
    fresh_until: new Date(now - 1).toISOString(),
  });
  const future = fact({
    id: "future",
    value: 55,
    valid_at: new Date(now + 86400000).toISOString(),
  });
  const insight = summarizeEnvironment([expired, future, current], now)[0];
  assert.equal(environmentHighlights(insight, [expired, future, current], now)[0].value, "30");
  assert.deepEqual(environmentHighlights({ ...insight, available: false }, [current], now), []);
});
test("condition illustration follows fresh weather evidence, not temperature alone", () => {
  const noon = Date.parse("2026-11-06T05:00:00Z");
  const midday = { valid_at: new Date(noon - 300000).toISOString(), fresh_until: new Date(noon + 3600000).toISOString() };
  const current = fact({ ...midday, value: 24 });
  for (const [code, scene] of [
    [3, "cloudy"],
    [45, "fog"],
    [51, "drizzle"],
    [63, "steady-rain"],
    [80, "light-rain"],
    [95, "storm"],
    [97, "storm"],
  ]) {
    const evidence = [
      current,
      fact({
        ...midday,
        id: "code",
        label: "Kode kondisi cuaca (WMO)",
        value: code,
        unit: "",
      }),
    ];
    const insight = summarizeEnvironment(evidence, noon)[0];
    assert.equal(conditionScene(insight, evidence, noon), scene);
    if (code === 95) assert.match(insight.title, /petir/);
  }
  const oldCode = fact({
    ...midday,
    id: "code",
    label: "Kode kondisi cuaca (WMO)",
    value: 0,
    fresh_until: new Date(noon - 1).toISOString(),
  });
  assert.equal(
    conditionScene(summarizeEnvironment([current], noon)[0], [oldCode, current], noon),
    "cloudy",
  );
});
test("weather illustrations use both the condition and the reading's time in WIB", () => {
  const insight = { category: "weather", available: true };
  for (const [validAt, code, scene, title] of [
    ["2026-11-05T23:00:00Z", 0, "sunny"],
    ["2026-11-06T05:00:00Z", 0, "sunny"],
    ["2026-11-06T05:00:00Z", 2, "partly-cloudy"],
    ["2026-11-06T05:00:00Z", 2, "partly-cloudy", "Cuaca terasa hangat"],
    ["2026-11-06T05:00:00Z", 2, "partly-cloudy", "Cuaca terasa panas"],
    ["2026-11-07T00:00:00Z", 3, "cloudy", "Cuaca terasa hangat"],
    ["2026-11-06T05:00:00Z", 45, "fog", "Cuaca terasa hangat"],
    ["2026-11-06T08:00:00Z", 0, "sunny"],
    ["2026-11-06T10:00:00Z", 0, "sunny"],
    ["2026-11-06T10:00:00Z", 1, "sunny-dusk"],
    ["2026-11-06T10:00:00Z", 63, "steady-rain"],
    ["2026-11-06T11:00:00Z", 0, "sunny-night"],
    ["2026-11-06T11:00:00Z", 1, "cloudy-night"],
    ["2026-11-06T11:00:00Z", 2, "cloudy-night"],
    ["2026-11-06T11:00:00Z", 2, "warm-night", "Cuaca terasa hangat"],
    ["2026-11-06T11:00:00Z", 3, "cloudy-night", "Cuaca terasa hangat"],
    ["2026-11-06T13:00:00Z", 3, "cloudy-night"],
    ["2026-11-06T13:00:00Z", 45, "fog-night"],
    ["2026-11-06T13:00:00Z", 63, "rain-night"],
    ["2026-11-06T13:00:00Z", 51, "drizzle-night"],
    ["2026-11-06T13:00:00Z", 80, "light-rain-night"],
    ["2026-11-06T13:00:00Z", 95, "storm-night", "Cuaca terasa hangat"],
  ]) {
    const checkedAt = Date.parse(validAt) + 60000;
    const weather = fact({
      label: "Kode kondisi cuaca (WMO)",
      value: code,
      valid_at: validAt,
      fresh_until: new Date(checkedAt + 3600000).toISOString(),
    });
    assert.equal(conditionScene({ ...insight, title }, [weather], checkedAt), scene);
  }
  // When a cached daytime reading is viewed hours later at night, follow current WIB period
  const cachedAfternoon = fact({
    label: "Kode kondisi cuaca (WMO)",
    value: 0,
    valid_at: "2026-11-06T09:00:00Z",
    fresh_until: "2026-11-06T15:00:00Z",
  });
  assert.equal(
    conditionScene(insight, [cachedAfternoon], Date.parse("2026-11-06T13:00:00Z")),
    "sunny-night",
  );
  // Unavailable weather at night uses cloudy-night
  assert.equal(
    conditionScene({ category: "weather", available: false }, [], Date.parse("2026-11-06T13:00:00Z")),
    "cloudy-night",
  );
});
test("moderate regional air quality uses the haze illustration", () => {
  const dayTime = Date.parse("2026-11-06T05:00:00Z"); // 12:00 WIB
  const nightTime = Date.parse("2026-11-06T13:00:00Z"); // 20:00 WIB
  const ispu = fact({
    category: "air_quality",
    label: "Estimasi ISPU PM2.5 (24 jam)",
    value: 85,
    valid_at: new Date(dayTime - 60000).toISOString(),
    fresh_until: new Date(nightTime + 3600000).toISOString(),
  });
  const insight = summarizeEnvironment([ispu], dayTime).find((item) => item.category === "air_quality");
  assert.equal(conditionScene(insight, [ispu], dayTime), "haze");
  assert.equal(conditionScene({ ...insight, available: false }, [], dayTime), "air");
  assert.equal(conditionScene(insight, [ispu], nightTime), "haze-night");
  assert.equal(conditionScene({ ...insight, available: false }, [], nightTime), "air-night");
  assert.equal(conditionScene({ category: "fire", available: true, tone: "calm" }, [], dayTime), "fire");
  assert.equal(conditionScene({ category: "fire", available: true, tone: "calm" }, [], nightTime), "fire-night");
});
test("sensor summary respects hysteresis, validation and missing readings", () => {
  const rule = {
    metric: "pm25_ug_m3",
    enabled: true,
    high: 80,
    clear_below: 50,
    active: true,
    unit: "µg/m³",
  };
  const node = {
    pm25_validated: true,
    latest: {
      reading_id: "test",
      stale: false,
      metrics: { pm25_ug_m3: 60 },
    },
  };
  assert.equal(sensorSummary(node, [rule]).tone, "warning");
  assert.equal(sensorSummary(node, [{ ...rule, active: false }]).tone, "calm");
  assert.doesNotMatch(sensorSummary(node, [rule]).title, /ambang/);
  assert.equal(
    sensorSummary({ ...node, latest: { ...node.latest, stale: true } }, [rule]).tone,
    "pending",
  );
  assert.equal(sensorSummary(undefined, [rule]).tone, "pending");
});

test("node bands use sensor evidence and configured thresholds, with no invented danger level", () => {
  const rule = {
    metric: "pm25_ug_m3",
    enabled: true,
    active: false,
    high: 40,
    danger_high: 60,
    clear_below: 35,
    unit: "µg/m³",
  };
  const node = (value) => ({
    pm25_validated: true,
    rules: [rule],
    latest: { reading_id: "r1", stale: false, metrics: { pm25_ug_m3: value } },
  });
  assert.equal(sensorSummary(node(22)).label, "Terpantau baik");
  assert.equal(sensorSummary(node(40)).label, "Waspada");
  assert.equal(sensorSummary(node(60)).label, "Bahaya");
  assert.equal(sensorSummary(node(200), [{ ...rule, danger_high: null }]).label, "Waspada");
  assert.equal(sensorSummary(node(38), [{ ...rule, active: true }]).label, "Waspada");
  assert.equal(sensorSummary(node(35), [{ ...rule, active: true }]).label, "Terpantau baik");
  for (const value of [null, NaN, Infinity, -1])
    assert.equal(sensorSummary(node(value)).label, "Data belum cukup");
  assert.equal(
    sensorSummary({ ...node(22), latest: { ...node(22).latest, stale: true } }).label,
    "Data belum cukup",
  );
  assert.equal(
    sensorSummary({ ...node(22), latest: { ...node(22).latest, quality: { invalid: true } } })
      .label,
    "Data belum cukup",
  );
  assert.equal(sensorSummary(node(22), []).label, "Data belum cukup");
  assert.equal(
    sensorSummary(node(22), [{ ...rule, metric: "temperature_c" }]).label,
    "Data belum cukup",
  );
  assert.equal(
    sensorSummary(node(22), [rule, { ...rule, metric: "tvoc_ppb" }]).label,
    "Data belum cukup",
  );
  assert.equal(
    sensorSummary(node(22), [{ ...rule, metric: "dust_ug_m3" }]).label,
    "Data belum cukup",
  );
});

test("displayed and exported sensor data omit hidden eCO2 and dust metrics while retaining PM2.5, TVOC and humidity", () => {
  const metrics = { eco2_ppm: 400, dust_ug_m3: 24, pm25_ug_m3: 18, tvoc_ppb: 15, humidity_pct: 57 };
  const rule = { metric: "eco2_ppm" };
  const dustRule = { metric: "dust_ug_m3" };
  const latest = {
    metrics,
    quality: { channels: { eco2_ppm: { flag: "suspect" }, dust_ug_m3: { flag: "suspect" }, tvoc_ppb: { flag: "suspect" } } },
    gru: {
      task: "fault_detection",
      estimates: metrics,
      fault_scores: { eco2_ppm: 0.2, dust_ug_m3: 0.1, tvoc_ppb: 0.8 },
      thresholds: { eco2_ppm: 0.4, dust_ug_m3: 0.5, tvoc_ppb: 0.7 },
      suspect: ["eco2_ppm", "dust_ug_m3", "tvoc_ppb"],
    },
  };
  const filtered = visibleSensorResponse({
    nodes: [{ latest, rules: [rule, dustRule] }],
    readings: [
      { metrics, raw_metrics: metrics, gru: { target: "eco2_ppm", value: 410 } },
      { metrics, gru: { target: "dust_ug_m3", value: 25 } },
      { metrics, gru: { target: "tvoc_ppb", value: 16 } },
    ],
    alerts: [rule, dustRule, { metric: "tvoc_ppb" }],
  });
  assert.doesNotMatch(JSON.stringify(filtered), /eco2_ppm|dust_ug_m3/);
  assert.deepEqual(filtered.nodes[0].latest.metrics, { pm25_ug_m3: 18, tvoc_ppb: 15, humidity_pct: 57 });
  assert.deepEqual(filtered.nodes[0].latest.gru.suspect, ["tvoc_ppb"]);
  assert.equal(filtered.readings[0].gru, null);
  assert.equal(filtered.readings[1].gru, null);
  assert.equal(filtered.readings[2].gru.value, 16);
  assert.equal(metrics.eco2_ppm, 400);
});

test("temporary PM2.5-only status: judged on PM2.5 estimasi, a missing dust_ug_m3 no longer blocks it", () => {
  const dust = { metric: "dust_ug_m3", enabled: true, active: false, high: 50, danger_high: null, clear_below: 35 };
  const pm25 = { metric: "pm25_ug_m3", enabled: true, active: false, high: 55.4, danger_high: 150, clear_below: 35 };
  const node = (value) => ({
    pm25_validated: false,
    latest: { reading_id: "r1", stale: false, metrics: { pm25_ug_m3: value, temperature_c: 28 } },
  });

  assert.equal(sensorSummary(node(41.8), [dust, pm25], false).label, "Terpantau baik");
  assert.equal(sensorSummary(node(41.8), [dust, pm25], true).label, "Terpantau baik");
  assert.equal(sensorSummary(node(60), [dust, pm25], true).label, "Waspada");
  assert.equal(sensorSummary(node(160), [dust, pm25], true).label, "Bahaya");
  assert.equal(sensorSummary(node(null), [dust, pm25], true).label, "Data belum cukup");
  assert.equal(sensorSummary(node(41.8), [dust], true).label, "Data belum cukup");
  assert.equal(sensorSummaryDefault(node(41.8), [dust, pm25]).label, "Terpantau baik");
});

test("formatQuakeRegion formats raw BMKG earthquake region strings cleanly", () => {
  assert.equal(
    formatQuakeRegion("43 km BaratLaut MALUKUBRTDAYA"),
    "43 km Barat Laut Maluku Barat Daya",
  );
  assert.equal(
    formatQuakeRegion("130 km BaratDaya MALUKUTENGGARA"),
    "130 km Barat Daya Maluku Tenggara",
  );
  assert.equal(
    formatQuakeRegion("49 km TimurLaut RUTENG-MANGGARAI-NTT"),
    "49 km Timur Laut Ruteng · Manggarai · NTT",
  );
  assert.equal(
    formatQuakeRegion("114 km BaratDaya NIASBARAT-SUMUT"),
    "114 km Barat Daya Nias Barat · Sumatera Utara",
  );
});
