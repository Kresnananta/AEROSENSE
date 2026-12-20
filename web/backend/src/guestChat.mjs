import { randomBytes, randomUUID } from "node:crypto";
import { cleanText, sha, equal } from "./core.mjs";

const fail = (message, status = 400) =>
  Object.assign(new Error(message), { status, publicMessage: message });

export const publicNode = (n) => n?.public_read === true && n?.enabled === true;

export function guestChatRoutes({ one, filter, enqueue, rawBody, send, rate, clientIp }) {
  const ip = (req) =>
    clientIp
      ? clientIp(req)
      : String(req.headers["x-real-ip"] || req.socket?.remoteAddress || "unknown").trim();
  return async (req, res, url) => {
    if (url.pathname === "/v1/guest/chat" && req.method === "POST") {
      rate("guest-chat:" + ip(req), 6);
      const p = JSON.parse(await rawBody(req, 10000));
      if (typeof p.node_id !== "string" || !p.node_id) throw fail("Pilih titik pemantauan.");
      const node = await one("ae_nodes", "id=eq." + filter(p.node_id) + "&select=id,public_read,enabled");
      if (!publicNode(node)) throw fail("Titik pemantauan ini tidak publik.", 403);
      const token = randomBytes(24).toString("hex");
      const j = await enqueue("web_chat", "guest:" + randomUUID(), {
        text: cleanText(p.text),
        node_ids: [node.id],
        voice: false,
        guest_token: sha(token),
      });
      send(res, 202, { id: j.id, status: j.status, token });
      return true;
    }
    if (url.pathname === "/v1/guest/jobs" && req.method === "GET") {
      rate("guest-jobs:" + ip(req), 120);
      const id = url.searchParams.get("id") || "";
      const headerToken = req.headers["x-guest-token"];
      const token =
        (typeof headerToken === "string" && headerToken.trim()) ||
        url.searchParams.get("token") ||
        "";
      const j = /^[0-9a-f-]{36}$/i.test(id)
        ? await one("ae_jobs", "id=eq." + filter(id) + "&kind=eq.web_chat&owner_id=is.null")
        : null;
      if (!j?.body?.guest_token || !token || !equal(sha(token), j.body.guest_token))
        throw fail("Not found", 404);
      const safeResult =
        j.result && Array.isArray(j.result.sensor_context)
          ? {
              ...j.result,
              sensor_context: j.result.sensor_context.map((row) => ({
                ...row,
                gru: null,
                quality: { invalid: row?.quality?.invalid === true },
              })),
            }
          : j.result;
      send(res, 200, {
        id: j.id,
        status: j.status,
        result: safeResult,
        error: j.status === "failed" ? "Permintaan belum dapat diproses" : null,
      });
      return true;
    }
    return false;
  };
}
