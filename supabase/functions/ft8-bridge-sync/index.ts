import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
if (!supabaseUrl || !serviceRoleKey) throw new Error("Supabase server credentials are not configured.");

const db = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

const encoder = new TextEncoder();
async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
function randomString(length: number, alphabet: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}
function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function normalizeCallsign(value: unknown): string {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}
function validCallsign(value: string): boolean {
  return value.length >= 3 && value.length <= 24 && /^[A-Z0-9/.-]+$/.test(value);
}
function validDate(value: string): boolean {
  if (!/^\d{8}$/.test(value)) return false;
  const year = Number(value.slice(0, 4)), month = Number(value.slice(4, 6)), day = Number(value.slice(6, 8));
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
function validTime(value: string): boolean {
  if (!/^\d{4}(\d{2})?$/.test(value)) return false;
  const h = Number(value.slice(0, 2)), m = Number(value.slice(2, 4)), s = value.length === 6 ? Number(value.slice(4, 6)) : 0;
  return h < 24 && m < 60 && s < 60;
}
async function verifyBrowserIdentity(callsign: string, identityToken: string): Promise<boolean> {
  if (!validCallsign(callsign) || !/^[0-9a-f-]{36}$/i.test(identityToken)) return false;
  const { data, error } = await db.from("community_call_signs")
    .select("callsign").eq("callsign", callsign).eq("identity_token", identityToken).maybeSingle();
  return !error && Boolean(data);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  const action = typeof body.action === "string" ? body.action : "";

  if (action === "create_pair_code") {
    const callsign = normalizeCallsign(body.callsign);
    const identityToken = typeof body.identityToken === "string" ? body.identityToken.trim() : "";
    if (!(await verifyBrowserIdentity(callsign, identityToken))) {
      return json({ ok: false, error: "identity_not_verified" }, 403);
    }

    const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { count, error: countError } = await db.from("ft8_bridge_pair_codes")
      .select("id", { count: "exact", head: true })
      .eq("callsign", callsign).gte("created_at", since);
    if (countError) return json({ ok: false, error: "rate_check_failed" }, 500);
    if ((count ?? 0) >= 5) return json({ ok: false, error: "pair_rate_limited" }, 429);

    const now = new Date().toISOString();
    await db.from("ft8_bridge_pair_codes").update({ consumed_at: now })
      .eq("callsign", callsign).is("consumed_at", null);
    const code = randomString(12, "ABCDEFGHJKLMNPQRSTUVWXYZ23456789");
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const { error } = await db.from("ft8_bridge_pair_codes").insert({
      callsign, code_hash: await sha256(code), expires_at: expiresAt,
    });
    if (error) return json({ ok: false, error: "pair_code_create_failed" }, 500);
    return json({ ok: true, callsign, code, expiresAt });
  }

  if (action === "exchange_pair_code") {
    const code = typeof body.code === "string" ? body.code.replace(/\s+/g, "").toUpperCase() : "";
    if (!/^[A-HJ-NP-Z2-9]{12}$/.test(code)) return json({ ok: false, error: "invalid_pair_code" }, 400);
    const { data: pair, error } = await db.from("ft8_bridge_pair_codes")
      .select("id,callsign").eq("code_hash", await sha256(code))
      .is("consumed_at", null).gt("expires_at", new Date().toISOString()).maybeSingle();
    if (error || !pair) return json({ ok: false, error: "pair_code_expired_or_invalid" }, 401);

    const { data: consumed, error: consumeError } = await db.from("ft8_bridge_pair_codes")
      .update({ consumed_at: new Date().toISOString() })
      .eq("id", pair.id).is("consumed_at", null).select("id").maybeSingle();
    if (consumeError || !consumed) return json({ ok: false, error: "pair_code_already_used" }, 409);

    const token = randomToken();
    const { error: deviceError } = await db.from("ft8_bridge_devices").insert({
      callsign: pair.callsign, token_hash: await sha256(token),
    });
    if (deviceError) return json({ ok: false, error: "device_registration_failed" }, 500);
    return json({ ok: true, callsign: pair.callsign, deviceToken: token });
  }

  if (action === "revoke_device") {
    const auth = req.headers.get("authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (token.length < 40) return json({ ok: false, error: "missing_device_token" }, 401);
    const tokenHash = await sha256(token);
    const { data: device, error: lookupError } = await db.from("ft8_bridge_devices")
      .select("id,revoked_at").eq("token_hash", tokenHash).maybeSingle();
    if (lookupError) return json({ ok: false, error: "device_lookup_failed" }, 500);
    if (!device) return json({ ok: false, error: "device_not_authorized" }, 401);
    if (!device.revoked_at) {
      const { error: revokeError } = await db.from("ft8_bridge_devices")
        .update({ revoked_at: new Date().toISOString() }).eq("id", device.id).is("revoked_at", null);
      if (revokeError) return json({ ok: false, error: "device_revoke_failed" }, 500);
    }
    return json({ ok: true, revoked: true, alreadyRevoked: Boolean(device.revoked_at) });
  }

  if (action === "status" || action === "revoke_devices") {
    const callsign = normalizeCallsign(body.callsign);
    const identityToken = typeof body.identityToken === "string" ? body.identityToken.trim() : "";
    if (!(await verifyBrowserIdentity(callsign, identityToken))) {
      return json({ ok: false, error: "identity_not_verified" }, 403);
    }

    if (action === "revoke_devices") {
      const now = new Date().toISOString();
      const { data, error } = await db.from("ft8_bridge_devices")
        .update({ revoked_at: now })
        .eq("callsign", callsign).is("revoked_at", null)
        .select("id");
      if (error) return json({ ok: false, error: "device_revoke_failed" }, 500);
      return json({ ok: true, revokedCount: data?.length ?? 0, callsign });
    }

    const { data: devices, error: deviceError } = await db.from("ft8_bridge_devices")
      .select("id,created_at,last_seen_at")
      .eq("callsign", callsign).is("revoked_at", null)
      .order("created_at", { ascending: false }).limit(1);
    if (deviceError) return json({ ok: false, error: "device_status_failed" }, 500);
    const device = devices?.[0] ?? null;
    const { count: qsoCount, error: qsoError } = await db.from("logbook_qsos")
      .select("client_qso_id", { count: "exact", head: true })
      .eq("callsign", callsign).is("deleted_at", null);
    if (qsoError) return json({ ok: false, error: "qso_status_failed" }, 500);
    const lastSeen = device?.last_seen_at ?? null;
    const bridgeConnected = Boolean(lastSeen && Date.now() - new Date(lastSeen).getTime() <= 2 * 60 * 1000);
    const lastSyncResult = (qsoCount ?? 0) > 0
      ? await db.from("logbook_qsos").select("server_received_at")
          .eq("callsign", callsign).is("deleted_at", null)
          .order("server_received_at", { ascending: false }).limit(1).maybeSingle()
      : { data: null, error: null };
    if (lastSyncResult.error) return json({ ok: false, error: "qso_status_failed" }, 500);
    const hasSyncedQso = (qsoCount ?? 0) > 0;
    const paired = Boolean(device);
    return json({
      ok: true, paired, bridgeConnected, lastSeenAt: lastSeen,
      lastSyncAt: lastSyncResult.data?.server_received_at ?? null,
      hasSyncedQso, verified: paired && bridgeConnected && hasSyncedQso,
    });
  }

  if (action === "sync" || action === "heartbeat") {
    const auth = req.headers.get("authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (token.length < 40) return json({ ok: false, error: "missing_device_token" }, 401);
    const tokenHash = await sha256(token);
    const { data: device, error: deviceError } = await db.from("ft8_bridge_devices")
      .select("id,callsign").eq("token_hash", tokenHash).is("revoked_at", null).maybeSingle();
    if (deviceError || !device) return json({ ok: false, error: "device_not_authorized" }, 401);

    if (action === "heartbeat") {
      const lastSeenAt = new Date().toISOString();
      const { error: heartbeatError } = await db.from("ft8_bridge_devices")
        .update({ last_seen_at: lastSeenAt }).eq("id", device.id);
      if (heartbeatError) return json({ ok: false, error: "heartbeat_update_failed" }, 500);
      return json({ ok: true, lastSeenAt });
    }

    if (!Array.isArray(body.records) || body.records.length < 1 || body.records.length > 100) {
      return json({ ok: false, error: "records_must_contain_1_to_100_qsos" }, 400);
    }

    const rows = [];
    const acceptedIds: string[] = [];
    for (const item of body.records) {
      if (!item || typeof item !== "object") return json({ ok: false, error: "invalid_record" }, 400);
      const q = item as Record<string, unknown>;
      const id = typeof q.clientQsoId === "string" ? q.clientQsoId.toLowerCase() : "";
      const station = normalizeCallsign(q.stationCallsign);
      const remote = normalizeCallsign(q.callsign);
      const dateRaw = typeof q.qsoDate === "string" ? q.qsoDate : "";
      const timeRaw = typeof q.timeOn === "string" ? q.timeOn : "";
      if (!/^[a-f0-9]{64}$/.test(id) || station !== device.callsign || !validCallsign(remote)
        || !validDate(dateRaw) || !validTime(timeRaw)) {
        return json({ ok: false, error: "invalid_qso_or_station_mismatch" }, 400);
      }
      const date = dateRaw.slice(0, 4) + "-" + dateRaw.slice(4, 6) + "-" + dateRaw.slice(6, 8);
      const time = timeRaw.slice(0, 2) + ":" + timeRaw.slice(2, 4)
        + (timeRaw.length === 6 ? ":" + timeRaw.slice(4, 6) : ":00");
      const band = typeof q.band === "string" ? q.band.slice(0, 32) : "";
      const frequency = typeof q.frequency === "string" ? q.frequency.slice(0, 32) : "";
      const mode = typeof q.mode === "string" ? q.mode.slice(0, 32) : "FT8";
      const payload = {
        id, callsign: remote, stationCallsign: device.callsign, date, time,
        band, frequency, mode,
        rstSent: typeof q.rstSent === "string" ? q.rstSent.slice(0, 16) : "",
        rstRcvd: typeof q.rstReceived === "string" ? q.rstReceived.slice(0, 16) : "",
        email: "", grid: typeof q.gridSquare === "string" ? q.gridSquare.slice(0, 16) : "",
        notes: "Importado desde LogBook FT8 Bridge",
        qslSent: false, qslRcvd: false,
      };
      rows.push({
        callsign: device.callsign, client_qso_id: id, payload,
        client_updated_at: new Date().toISOString(),
      });
      acceptedIds.push(id);
    }

    const { error: upsertError } = await db.from("logbook_qsos")
      .upsert(rows, { onConflict: "callsign,client_qso_id" });
    if (upsertError) return json({ ok: false, error: "qso_store_failed" }, 500);
    await db.from("ft8_bridge_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", device.id);
    return json({ ok: true, acceptedIds, acceptedCount: acceptedIds.length });
  }

  if (action === "pull") {
    const callsign = normalizeCallsign(body.callsign);
    const identityToken = typeof body.identityToken === "string" ? body.identityToken.trim() : "";
    if (!(await verifyBrowserIdentity(callsign, identityToken))) {
      return json({ ok: false, error: "identity_not_verified" }, 403);
    }
    const offset = Number.isInteger(body.offset) && Number(body.offset) >= 0 ? Number(body.offset) : 0;
    if (offset > 1000000) return json({ ok: false, error: "pull_offset_too_large" }, 400);
    const { data, error } = await db.from("logbook_qsos")
      .select("client_qso_id,payload,server_received_at")
      .eq("callsign", callsign).is("deleted_at", null)
      .order("server_received_at", { ascending: true })
      .order("client_qso_id", { ascending: true })
      .range(offset, offset + 999);
    if (error) return json({ ok: false, error: "qso_pull_failed" }, 500);
    const records = data ?? [];
    return json({ ok: true, callsign, records, nextOffset: records.length === 1000 ? offset + 1000 : null });
  }

  return json({ ok: false, error: "unknown_action" }, 400);
});
