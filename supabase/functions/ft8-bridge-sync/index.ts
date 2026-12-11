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


// Identifica prefijos de radioaficionado antes de clasificar identificadores numéricos como 11 m.
const HAM_CALL_PREFIXES = new Set<string>(["CE0Y","CE0Z","CE0X","3DN","EA6","EB6","EH6","EA8","EB8","EH8","EA9","EB9","EH9","CT3","CQ3","CS3","VR2","OH0","KH6","KH7","KH8","KH2","KH0","KP2","KP4","3B8","3B9","3D2","3DA","LU","LW","AY","AZ","LO","LP","LQ","LR","LS","LT","EA","EB","EC","ED","EE","EF","EG","EH","AM","AN","AO","CT","CR","CS","CU","PY","PP","PR","PS","PT","PU","PV","PW","PX","PZ","ZV","ZW","ZX","ZY","ZZ","CX","CV","CW","CE","CA","CB","CD","XQ","XR","3G","HK","HJ","5J","5K","OA","OB","OC","CP","ZP","YV","YW","YX","YY","4M","HC","HD","XE","XB","XC","XD","XF","XG","XH","4A","4B","4C","6D","6E","6F","6G","6H","6I","6J","KA","KB","KC","KD","KE","KF","KG","KH","KI","KJ","KK","KM","KN","KO","KP","KQ","KR","KS","KT","KU","KV","KW","KX","KY","KZ","AA","AB","AC","AD","AE","AF","AG","AH","AI","AJ","AK","WK","VE","VA","VO","VY","VZ","CF","CG","CH","CI","CJ","CK","CY","CZ","TM","TO","TK","DL","DA","DB","DC","DD","DF","DG","DH","DJ","DK","DM","DN","DO","DP","DQ","DR","JA","JE","JF","JG","JH","JI","JJ","JK","JL","JM","JN","JO","JP","JQ","JR","JS","7J","7K","7L","7M","7N","8J","VK","ZL","PA","PB","PC","PD","PE","PF","PG","PH","PI","LA","LB","LC","LD","LE","LF","LG","LH","LI","LJ","LK","LL","LM","LN","OZ","OU","SM","SA","SB","SC","SD","SE","SF","SG","SH","SI","SJ","SK","SL","OH","OF","OG","OI","HB","HE","ON","OO","OP","OQ","OR","OE","SV","SW","SX","SY","SZ","J4","SP","SQ","SO","SN","SR","HF","3Z","YO","YP","YQ","YR","HA","HG","OK","OL","HS","E2","TI","HP","HL","DS","D7","D8","D9","YB","YC","YD","YE","YF","YG","YH","8A","8B","8E","8I","UA","RA","RZ","UR","UT","UU","UV","UW","UX","UY","UZ","2A","2D","2E","2F","2G","2H","2I","2J","2K","2L","2M","2N","2O","2P","2Q","2R","2S","2T","2U","2V","2W","2X","2Y","2Z","3E","3F","3H","3I","3J","3K","3L","3M","3N","3O","3P","3Q","3R","3S","3T","3U","3V","3W","3X","3Y","4D","4E","4F","4G","4H","4I","4J","4K","4L","4O","4P","4Q","4R","4S","4T","4V","4W","4X","5A","5C","5D","5E","5F","5G","5I","5L","5M","5O","5P","5Q","5S","5V","6A","6B","6C","6K","6L","6M","6N","6O","6P","6Q","6R","6S","6T","6U","6V","6Z","7A","7B","7C","7D","7E","7F","7G","7H","7I","7O","7R","7T","7U","7V","7W","7Y","7Z","8O","8R","8T","8U","8V","8W","8X","8Y","8Z","9B","9C","9D","9E","9F","9O","9P","9R","9S","9T","A2","A3","A4","A5","A6","A7","A8","A9","BA","BD","BG","BH","BI","BJ","BR","BS","BT","C2","C3","C4","C5","C6","C8","C9","D2","D3","D4","D5","D6","E5","E7","J2","J3","J5","J6","J7","J8","S5","S9","T2","T3","T5","T7","T8","T9","V2","V3","V4","V5","V6","V7","V8","XU","XV","XW","XX","XZ","YI","YJ","YK","YL","YN","YS","YU","Z2","Z3","Z6","Z8","ZS","ZT","ZU","CL","CM","CO","CN","CQ","E3","E4","E6","EK","EL","EM","EN","EO","EP","EQ","ER","ES","ET","EU","EV","EW","EX","EY","EZ","H2","H3","H4","H6","H7","H8","H9","HH","HI","HM","HN","HO","HQ","HR","HT","HU","HV","HZ","JT","JU","JV","JY","JZ","L2","L3","L4","L5","L6","L7","L8","L9","LX","LY","LZ","OM","OS","OD","OJ","OX","OY","P2","P3","P4","P5","P6","P7","P8","P9","PJ","S2","S3","S6","S7","S8","SS","SU","T4","T6","TA","TB","TC","TD","TF","TJ","TL","TN","TR","TS","TT","TU","TY","TZ","UJ","UK","UL","UM","UN","UO","UP","UQ","VP","VQ","VS","VT","VU","VV","VW","VX","XS","XT","YA","YM","ZA","ZB","ZC","ZD","ZE","ZF","ZG","ZH","ZI","ZJ","ZK","ZM","ZN","ZO","ZQ","ZR","JW","JX","AL","KL","NL","WL","GM","GI","GW","GD","GJ","GU","FY","FK","FO","FP","FM","FG","FR","FS","FW","3A","3B","3C","5B","5H","5N","5R","5T","5U","5W","5X","5Z","6W","6Y","7P","7Q","7X","8P","8Q","9A","9G","9H","9J","9K","9L","9M","9N","9Q","9U","9V","9X","9Y","W","K","N","G","M","F","I","B","R"]);
function isElevenMeterIdentity(value: string): boolean {
  const call = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^[KWN][A-Z]?\d/.test(call)) return false;
  const hamPrefix = [...HAM_CALL_PREFIXES].find((prefix) => call.startsWith(prefix) && /^\d/.test(call.slice(prefix.length)));
  return !hamPrefix && /^\d{1,3}[A-Z]/.test(call);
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

    // Publicar el QSO en Live Spot desde el servidor al recibirlo, sin esperar
    // al siguiente pull del navegador. La clave coincide con la del cliente.
    const liveSpots = rows.flatMap((row) => {
      const q = row.payload as Record<string, unknown>;
      const ownCall = normalizeCallsign(q.stationCallsign);
      const remoteCall = normalizeCallsign(q.callsign);
      const date = typeof q.date === "string" ? q.date : "";
      const time = typeof q.time === "string" ? q.time : "";
      const band = typeof q.band === "string" && q.band.trim() ? q.band.trim() : "Sin banda";
      const mode = typeof q.mode === "string" ? q.mode.trim().toUpperCase() : "";
      const frequencyNumber = Number(String(q.frequency || "").trim().replace(",", "."));
      const frequency = Number.isFinite(frequencyNumber) && frequencyNumber > 0 ? frequencyNumber.toFixed(3) : "—";
      const is11mBand = /11\s*metros|11\s*m|27\s*mhz|banda ciudadana|\bcb\b/i.test(band);
      const is11mFrequency = Number.isFinite(frequencyNumber) && frequencyNumber >= 26.965 && frequencyNumber <= 27.999;
      if (!ownCall || !remoteCall || ownCall === remoteCall || !date || !time
        || isElevenMeterIdentity(ownCall) || is11mBand || is11mFrequency) return [];
      const [firstCall, secondCall] = [ownCall, remoteCall].sort((a, b) => a.localeCompare(b));
      const spotKey = [firstCall, secondCall, date, time, band.toLowerCase(), frequency, mode].join("|");
      return [{
        spot_key: spotKey,
        source_qso_id: String(row.client_qso_id),
        callsign: remoteCall,
        station_callsign: ownCall,
        qso_date: date,
        qso_time: time,
        band,
        frequency,
        mode,
        source: "FT8-BRIDGE",
        country: null,
      }];
    });
    if (liveSpots.length) {
      const { error: liveSpotError } = await db.from("live_qso_spots")
        .upsert(liveSpots, { onConflict: "spot_key" });
      if (liveSpotError) {
        console.error("[ft8-bridge-sync] Live Spot publication failed:", liveSpotError.message);
        return json({ ok: false, error: "live_spot_publish_failed" }, 500);
      }
    }
    await db.from("ft8_bridge_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", device.id);
    return json({ ok: true, acceptedIds, acceptedCount: acceptedIds.length, liveSpotCount: liveSpots.length });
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
