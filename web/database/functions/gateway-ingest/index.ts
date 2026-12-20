// Pintu masuk gateway Raspberry Pi -> ae_ingest / ae_ingest_event.
// Gateway memakai token per gateway, bukan kunci service_role. Secret AEROSENSE_GATEWAY_TOKENS berisi
// JSON {"gateway-01": "<sha256 hex dari token>"}; token aslinya hanya ada di Pi.
//
// POST body: {"gateway_id": "gateway-01", "readings": [<payload ae_ingest>], "events": [<payload ae_ingest_event>]}
// Header:    Authorization: Bearer <token>
// Respons:   {"readings": [{ok, permanent?, error?, ...}], "events": [...]} dengan urutan sama seperti request.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const MAX_ITEMS = 200;
const RPC_CONCURRENCY = 10;
const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function sameHex(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Kesalahan data (node tidak terdaftar, kolom wajib kosong, format salah) tidak akan berhasil bila dikirim
// ulang; gateway memindahkannya ke antrean gagal. Selain itu dianggap sementara dan dicoba lagi.
function isPermanent(code?: string) {
  return !!code && (code === "P0002" || code.startsWith("22") || code.startsWith("23"));
}

async function call(fn: string, payload: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(fn, { p: payload });
  if (error) return { ok: false, permanent: isPermanent(error.code), error: `${error.code ?? ""} ${error.message}`.trim() };
  return { ok: true, ...(data as Record<string, unknown>) };
}

async function mapConcurrent<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let body: { gateway_id?: string; readings?: Record<string, unknown>[]; events?: Record<string, unknown>[] };
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid JSON" }, 400);
  }
  const gatewayId = body.gateway_id ?? "";
  let tokens: Record<string, string>;
  try {
    tokens = JSON.parse(Deno.env.get("AEROSENSE_GATEWAY_TOKENS") ?? "{}") as Record<string, string>;
  } catch {
    return json({ error: "server_misconfigured" }, 500);
  }
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const expected = tokens[gatewayId];
  if (!token || !expected || !sameHex(await sha256Hex(token), expected.toLowerCase())) {
    return json({ error: "unauthorized" }, 401);
  }
  const readings = Array.isArray(body.readings) ? body.readings : [];
  const events = Array.isArray(body.events) ? body.events : [];
  if (readings.length + events.length > MAX_ITEMS) return json({ error: `max ${MAX_ITEMS} items` }, 413);

  // Gateway hanya boleh menulis untuk node yang terdaftar padanya.
  const { data: nodes, error } = await supabase.from("ae_nodes").select("id").eq("gateway_id", gatewayId);
  if (error) return json({ error: error.message }, 503);
  const allowed = new Set((nodes ?? []).map((n) => n.id as string));
  const notAllowed = { ok: false, permanent: true, error: "node_not_registered_on_gateway" };

  const readingResults = await mapConcurrent(readings, RPC_CONCURRENCY, (reading) =>
    allowed.has(String(reading.node_id)) ? call("ae_ingest", reading) : Promise.resolve(notAllowed),
  );
  const eventResults = await mapConcurrent(events, RPC_CONCURRENCY, (event) => {
    const nodeOk = event.node_id == null || allowed.has(String(event.node_id));
    return nodeOk ? call("ae_ingest_event", { ...event, gateway_id: gatewayId }) : Promise.resolve(notAllowed);
  });
  return json({ readings: readingResults, events: eventResults });
});
