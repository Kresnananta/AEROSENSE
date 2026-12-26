import crypto from "node:crypto";
import { canManage } from "./access.mjs";
import { encryptSecret, decryptSecret, hashSecret } from "./crypto.mjs";

const idPattern = /^[a-zA-Z0-9_-]{1,40}$/;
const fail = (message, status = 400) =>
  Object.assign(new Error(message), { status, publicMessage: message });

// Standar ambang awal mengikuti ISPU KLHK/BMKG (PM2.5) & kenyamanan termal/lingkungan Indonesia.
// Setiap node tetap dapat mengubah ambang batasnya secara mandiri lewat menu Perangkat sensor.
const DEFAULT_NODE_RULES = [
  { metric: "dust_ug_m3", high: 55.4, danger_high: 150.4, clear_below: 35, unit: "µg/m³", cooldown_seconds: 1800, enabled: true },
  { metric: "temperature_c", high: 35, danger_high: 38, clear_below: 33, unit: "°C", cooldown_seconds: 1800, enabled: true },
  { metric: "humidity_pct", high: 85, danger_high: 95, clear_below: 78, unit: "%", cooldown_seconds: 1800, enabled: true },
];
const DEFAULT_PM25_RULE = {
  metric: "pm25_ug_m3",
  high: 55.4,
  danger_high: 150.4,
  clear_below: 35,
  unit: "µg/m³",
  cooldown_seconds: 1800,
  enabled: true,
};

async function seedDefaultRules(db, nodeId, { includePm25 = false, onlyPm25 = false } = {}) {
  const specs = onlyPm25
    ? [DEFAULT_PM25_RULE]
    : includePm25
      ? [DEFAULT_PM25_RULE, ...DEFAULT_NODE_RULES]
      : DEFAULT_NODE_RULES;
  const rows = specs.map((rule) => ({
    node_id: nodeId,
    ...rule,
    active: false,
    last_alert_at: null,
  }));
  try {
    await db(
      "ae_rules",
      "on_conflict=node_id,metric",
      "POST",
      rows,
      "resolution=ignore-duplicates,return=minimal",
    );
  } catch (err) {
    console.warn("[nodes] gagal membuat aturan default node:", nodeId, err?.message || err);
  }
}

export function nodeRoutes({ db, user, send, filter, rawBody, rate, devices }) {
  return async (req, res, url) => {
    const options = url.pathname === "/v1/nodes/registration";
    const create = url.pathname === "/v1/nodes" && req.method === "POST";
    const edit = req.method === "PATCH" && url.pathname.match(/^\/v1\/nodes\/([a-zA-Z0-9_-]{1,40})$/);
    const listGateways = url.pathname === "/v1/gateways" && req.method === "GET";
    const createGateway = url.pathname === "/v1/gateways" && req.method === "POST";
    const editGateway = req.method === "PATCH" && url.pathname.match(/^\/v1\/gateways\/([a-zA-Z0-9_-]{1,40})$/);
    const createLocation = url.pathname === "/v1/locations" && req.method === "POST";
    const gatewaySecret =
      req.method === "GET" &&
      url.pathname.match(/^\/v1\/gateways\/([a-zA-Z0-9_-]{1,40})\/secret$/);
    const rotateGatewaySecret =
      req.method === "POST" &&
      url.pathname.match(/^\/v1\/gateways\/([a-zA-Z0-9_-]{1,40})\/rotate-secret$/);

    if (!options && !create && !edit && !listGateways && !createGateway && !editGateway && !gatewaySecret && !rotateGatewaySecret && !createLocation) {
      return false;
    }
    if (options && req.method !== "GET") throw fail("Metode tidak diizinkan.", 405);

    const account = await user(req);
    const allMemberships = await db("ae_members", "user_id=eq." + filter(account.id));
    const isSuperAdmin = allMemberships.some((m) => m.role === "super_admin");
    const memberships = allMemberships.filter((m) => m.role === "super_admin" || canManage(m.role));
    if (!isSuperAdmin && !memberships.length) {
      throw fail("Hanya pengelola lokasi yang dapat mengelola node/gateway.", 403);
    }

    if (createLocation) {
      if (!isSuperAdmin) {
        throw fail("Hanya super_admin yang dapat menambahkan lokasi baru.", 403);
      }
      let payload = {};
      try {
        const raw = await rawBody(req);
        payload = raw ? JSON.parse(String(raw)) : {};
      } catch {
        throw fail("Format JSON tidak valid.", 400);
      }
      const id = String(payload?.id ?? "").trim();
      const name = String(payload?.name ?? "").trim();
      if (!/^[a-zA-Z0-9_-]{1,40}$/.test(id)) {
        throw fail("ID lokasi hanya boleh berisi huruf, angka, garis bawah, atau tanda hubung (maks 40 karakter).", 400);
      }
      if (!name || name.length > 100) {
        throw fail("Nama lokasi wajib diisi (maks 100 karakter).", 400);
      }
      let rows;
      try {
        rows = await db("ae_locations", "", "POST", { id, name });
      } catch (error) {
        if (error.status === 409) throw fail("ID lokasi sudah digunakan. Pilih ID lain.", 409);
        throw error;
      }
      send(res, 201, { location: { id: rows[0].id, name: rows[0].name } });
      return true;
    }

    const allLocations = isSuperAdmin
      ? await db("ae_locations", "select=id,name&order=id.asc").catch(() => [])
      : [];
    const allowedLocationIds = new Set(
      isSuperAdmin ? allLocations.map((l) => l.id) : memberships.map((m) => m.location_id),
    );

    const locFilter = memberships.map((m) => filter(m.location_id)).join(",");
    const dbGateways = await db(
      "ae_gateways",
      isSuperAdmin
        ? "select=id,name,location_id,enabled,latitude,longitude,created_at&order=created_at.desc"
        : `select=id,name,location_id,enabled,latitude,longitude,created_at&location_id=in.(${locFilter})&order=created_at.desc`,
    ).catch(() => []);

    const envGatewayIds = Object.entries(devices)
      .filter(([, d]) => d.type === "gateway" && (isSuperAdmin || !d.location_id || allowedLocationIds.has(d.location_id)))
      .map(([id]) => id);
    const dbGatewayIds = dbGateways.filter((g) => g.enabled).map((g) => g.id);
    const gateways = [...new Set([...dbGatewayIds, ...envGatewayIds])];

    if (listGateways) {
      send(res, 200, { gateways: dbGateways, env_gateways: envGatewayIds, can_manage_all: isSuperAdmin });
      return true;
    }

    if (createGateway) {
      rate("gateway-create:" + account.id, 12);
      const p = JSON.parse((await rawBody(req, 4000)).toString());
      const membership = memberships.find((m) => m.location_id === p?.location_id);
      const targetGwLocation = isSuperAdmin && allowedLocationIds.has(p?.location_id)
        ? p.location_id
        : membership?.location_id;
      if (!targetGwLocation) throw fail("Anda tidak dapat menambah gateway pada lokasi ini.", 403);
      const id = typeof p.id === "string" ? p.id.trim() : "";
      const name = typeof p.name === "string" ? p.name.trim() : id;
      if (!idPattern.test(id) || !name || name.length > 100) {
        throw fail("Periksa ID dan nama gateway.");
      }
      const secretKey = crypto.randomBytes(24).toString("hex");
      let rows;
      try {
        rows = await db("ae_gateways", "", "POST", {
          id,
          name,
          location_id: targetGwLocation,
          key_encrypted: encryptSecret(secretKey),
          key_hash: hashSecret(secretKey),
          enabled: true,
        });
      } catch (error) {
        if (error.status === 409) throw fail("ID gateway sudah digunakan. Pilih ID lain.", 409);
        throw error;
      }
      send(res, 201, {
        gateway: {
          id: rows[0].id,
          name: rows[0].name,
          location_id: rows[0].location_id,
          enabled: rows[0].enabled,
        },
        secret_key: secretKey,
      });
      return true;
    }

    if (editGateway) {
      rate("gateway-edit:" + account.id, 30);
      const gwId = editGateway[1];
      const [existing] = await db("ae_gateways", `id=eq.${filter(gwId)}&select=id,location_id&limit=1`);
      if (!existing) throw fail("Gateway tidak ditemukan.", 404);
      const existingMembership = memberships.find((m) => m.location_id === existing.location_id);
      if (!isSuperAdmin && !existingMembership) {
        throw fail("Anda tidak dapat mengubah gateway ini.", 403);
      }

      const p = JSON.parse((await rawBody(req, 4000)).toString());
      const name = typeof p?.name === "string" ? p.name.trim() : "";
      const targetLoc = typeof p?.location_id === "string" ? p.location_id.trim() : existing.location_id;
      const targetMembership = memberships.find((m) => m.location_id === targetLoc);
      if (!isSuperAdmin && !targetMembership) {
        throw fail("Anda tidak dapat memindahkan gateway ke lokasi ini.", 403);
      }

      const lat = p?.latitude === null || p?.latitude === "" || p?.latitude === undefined ? null : Number(p.latitude);
      const lng = p?.longitude === null || p?.longitude === "" || p?.longitude === undefined ? null : Number(p.longitude);
      if (
        !name ||
        name.length > 100 ||
        (lat !== null && (!Number.isFinite(lat) || Math.abs(lat) > 90)) ||
        (lng !== null && (!Number.isFinite(lng) || Math.abs(lng) > 180)) ||
        (p?.enabled !== undefined && typeof p.enabled !== "boolean")
      ) {
        throw fail("Periksa nama, lokasi, dan koordinat gateway.");
      }

      const [updated] = await db("ae_gateways", `id=eq.${filter(gwId)}`, "PATCH", {
        name,
        location_id: targetLoc,
        latitude: lat,
        longitude: lng,
        ...(p.enabled === undefined ? {} : { enabled: p.enabled }),
      });
      if (!updated) throw fail("Gateway berubah. Muat ulang sebelum menyimpan.", 409);
      send(res, 200, { gateway: updated });
      return true;
    }

    if (rotateGatewaySecret) {
      rate("gateway-rotate:" + account.id, 10);
      const gwId = rotateGatewaySecret[1];
      const [gw] = await db(
        "ae_gateways",
        `id=eq.${filter(gwId)}&select=id,location_id&limit=1`,
      );
      if (!gw) throw fail("Gateway tidak ditemukan.", 404);
      const membership = memberships.find((m) => m.location_id === gw.location_id);
      if (!isSuperAdmin && (!membership || !["admin", "super_admin"].includes(membership.role))) {
        throw fail("Hanya admin lokasi yang dapat merotasi secret key gateway.", 403);
      }
      const secretKey = crypto.randomBytes(24).toString("hex");
      await db("ae_gateways", `id=eq.${filter(gwId)}`, "PATCH", {
        key_encrypted: encryptSecret(secretKey),
        key_hash: hashSecret(secretKey),
      });
      send(res, 200, { id: gw.id, secret_key: secretKey });
      return true;
    }

    if (gatewaySecret) {
      rate("gateway-secret:" + account.id, 20);
      const [gw] = await db(
        "ae_gateways",
        `id=eq.${filter(gatewaySecret[1])}&select=id,location_id,key_encrypted&limit=1`,
      );
      if (!gw) throw fail("Gateway tidak ditemukan.", 404);
      const membership = memberships.find((m) => m.location_id === gw.location_id);
      if (!isSuperAdmin && (!membership || !["admin", "super_admin"].includes(membership.role))) {
        throw fail("Hanya admin lokasi yang dapat melihat secret key gateway.", 403);
      }
      send(res, 200, {
        id: gw.id,
        secret_key: decryptSecret(gw.key_encrypted),
      });
      return true;
    }

    if (options) {
      const nodes = await db(
        "ae_nodes",
        isSuperAdmin
          ? "select=id,name,location_id,latitude,longitude,public_read&order=name"
          : "select=id,name,location_id,latitude,longitude,public_read&order=name&location_id=in.(" +
              locFilter +
              ")",
      );
      const locationRows = isSuperAdmin
        ? allLocations.map((l) => ({
            id: l.id,
            name: l.name || nodes.find((n) => n.location_id === l.id)?.name || l.id,
            can_publish: true,
          }))
        : memberships.map((m) => ({
            id: m.location_id,
            name: nodes.find((n) => n.location_id === m.location_id)?.name || m.location_id,
            can_publish: m.role === "admin" || m.role === "super_admin",
          }));
      send(res, 200, {
        locations: locationRows,
        gateways,
        nodes,
      });
      return true;
    }

    if (edit) {
      rate("node-edit:" + account.id, 30);
      const query = "id=eq." + filter(edit[1]);
      const [node] = await db("ae_nodes", query + "&select=location_id,public_read&limit=1");
      const membership = memberships.find((m) => m.location_id === node?.location_id);
      if (!isSuperAdmin && !membership) throw fail("Anda tidak dapat mengubah node ini.", 403);
      const p = JSON.parse(await rawBody(req, 4000));
      if (p?.pm25_validated !== undefined && typeof p.pm25_validated !== "boolean") {
        throw fail("Status validasi PM2.5 tidak valid.");
      }
      if (p?.enabled !== undefined && typeof p.enabled !== "boolean") {
        throw fail("Status aktif node tidak valid.");
      }
      if (
        (p?.pm25_validated !== undefined || p?.enabled !== undefined) &&
        p.name === undefined &&
        p.latitude === undefined &&
        p.longitude === undefined &&
        p.public_read === undefined
      ) {
        const patch = {};
        if (p.pm25_validated !== undefined) patch.pm25_validated = p.pm25_validated;
        if (p.enabled !== undefined) patch.enabled = p.enabled;
        const [updated] = await db("ae_nodes", query + "&location_id=eq." + filter(node.location_id), "PATCH", patch);
        if (!updated) throw fail("Sensor berubah. Muat ulang sebelum menyimpan.", 409);
        if (p.pm25_validated === true) {
          await seedDefaultRules(db, edit[1], { onlyPm25: true });
        }
        send(res, 200, { node: updated });
        return true;
      }
      const name = typeof p?.name === "string" ? p.name.trim() : "";
      if (
        !name ||
        name.length > 100 ||
        !Number.isFinite(p.latitude) ||
        Math.abs(p.latitude) > 90 ||
        !Number.isFinite(p.longitude) ||
        Math.abs(p.longitude) > 180 ||
        (p.public_read !== undefined && typeof p.public_read !== "boolean")
      ) {
        throw fail("Periksa nama dan koordinat sensor.");
      }
      if (p.public_read !== undefined && !isSuperAdmin && !["admin", "super_admin"].includes(membership.role)) {
        throw fail("Publikasi lokasi hanya dapat diubah admin.", 403);
      }
      const [updated] = await db("ae_nodes", query + "&location_id=eq." + filter(node.location_id), "PATCH", {
        name,
        latitude: p.latitude,
        longitude: p.longitude,
        ...(p.public_read === undefined ? {} : { public_read: p.public_read }),
        ...(p.pm25_validated === undefined ? {} : { pm25_validated: p.pm25_validated }),
      });
      if (!updated) throw fail("Sensor berubah. Muat ulang sebelum menyimpan.", 409);
      if (p.pm25_validated === true) {
        await seedDefaultRules(db, edit[1], { onlyPm25: true });
      }
      send(res, 200, { node: updated });
      return true;
    }

    rate("node-create:" + account.id, 12);
    const p = JSON.parse((await rawBody(req, 4000)).toString());
    const membership = memberships.find((m) => m.location_id === p?.location_id);
    const targetNodeLocation = isSuperAdmin && allowedLocationIds.has(p?.location_id)
      ? p.location_id
      : membership?.location_id;
    if (!targetNodeLocation) throw fail("Anda tidak dapat menambah node pada lokasi ini.", 403);
    if (
      typeof p.id !== "string" ||
      !idPattern.test(p.id) ||
      typeof p.name !== "string" ||
      !p.name.trim() ||
      p.name.trim().length > 100 ||
      !gateways.includes(p.gateway_id) ||
      !Number.isFinite(p.latitude) ||
      p.latitude < -90 ||
      p.latitude > 90 ||
      !Number.isFinite(p.longitude) ||
      p.longitude < -180 ||
      p.longitude > 180 ||
      typeof p.public_read !== "boolean"
    ) {
      throw fail("Periksa identitas, gateway, dan koordinat node.");
    }
    const dbGw = dbGateways.find((g) => g.id === p.gateway_id);
    const envGw = Object.hasOwn(devices, p.gateway_id) ? devices[p.gateway_id] : null;
    const gwLocationId = dbGw?.location_id ?? envGw?.location_id ?? null;
    if (!isSuperAdmin && gwLocationId && gwLocationId !== targetNodeLocation) {
      throw fail("Gateway ini terikat pada lokasi lain.", 403);
    }
    if (p.public_read && !isSuperAdmin && !["admin", "super_admin"].includes(membership.role)) {
      throw fail("Publikasi lokasi hanya dapat dilakukan admin.", 403);
    }
    let rows;
    try {
      rows = await db("ae_nodes", "", "POST", {
        id: p.id,
        name: p.name.trim(),
        location_id: targetNodeLocation,
        gateway_id: p.gateway_id,
        latitude: p.latitude,
        longitude: p.longitude,
        enabled: true,
        public_read: p.public_read,
        pm25_validated: false,
      });
    } catch (error) {
      if (error.status === 409) throw fail("ID node sudah digunakan. Pilih ID lain.", 409);
      throw error;
    }
    await seedDefaultRules(db, p.id);
    send(res, 201, { node: rows[0] });
    return true;
  };
}
