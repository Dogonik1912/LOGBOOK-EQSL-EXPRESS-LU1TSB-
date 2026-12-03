import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const url = Deno.env.get("SUPABASE_URL")!;
const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
  ?? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}")["default"];
const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
async function validate(callsign: string, token: string, room: string) {
  if (!/^[0-9a-f-]{36}$/i.test(token)) throw new Error("invalid_device_token");
  const { data: authorized, error: authError } = await admin.rpc("community_identity_authorized", {
    p_callsign: callsign, p_token: token,
  });
  if (authError) throw new Error("identity_check_failed");
  if (authorized !== true) throw new Error("identity_mismatch");

  const { data: identities, error: identityError } = await admin
    .from("community_account_identities").select("identity_type").ilike("callsign", callsign);
  if (identityError) throw new Error("identity_check_failed");
  if ((identities ?? []).length && !(identities ?? []).some((row) => row.identity_type === room)) {
    throw new Error("wrong_room");
  }
  if (!(identities ?? []).length && ((room === "11m") !== /^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$/.test(callsign))) {
    throw new Error("wrong_room");
  }
  const { data: roomBlocks, error: roomBlockError } = await admin
    .from("lb_voice_room_blocks").select("callsign").eq("room_key", room)
    .ilike("callsign", callsign).or("expires_at.is.null,expires_at.gt."+new Date().toISOString()).limit(1);
  if (roomBlockError) throw new Error("identity_check_failed");
  if (roomBlocks?.length) throw new Error("blocked");
  return { ok: true };
}


async function vapidKeys() {
  const { data, error } = await admin.rpc("lb_voice_vapid_keys");
  if (error || !data?.[0]?.public_key || !data?.[0]?.private_key) throw new Error("push_keys_unavailable");
  return data[0] as { public_key: string; private_key: string };
}
async function sendRoomPush(room: string, speaker: string, speakerToken: string) {
  const keys = await vapidKeys();
  webpush.setVapidDetails("mailto:admin@logbook-eqsl-express.app", keys.public_key, keys.private_key);
  const { data: rows, error } = await admin.from("lb_voice_push_subscriptions")
    .select("id,callsign,device_token,endpoint,p256dh,auth_secret")
    .eq("room_key", room).eq("enabled", true);
  if (error) throw error;
  const results = await Promise.allSettled((rows ?? [])
    .filter((row) => row.device_token !== speakerToken && row.callsign !== speaker)
    .map(async (row) => {
      try {
        await webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth_secret } },
          JSON.stringify({ title: "LB COMUNICACION", body: speaker + " está transmitiendo en " + (room === "ham" ? "Radioaficionados" : "11 Metros"), tag: "lb-voice-" + room, url: "/?open_lb_comunica=" + room }),
          { TTL: 45 }
        );
      } catch (err) {
        const status = Number((err as { statusCode?: number })?.statusCode || 0);
        if (status === 404 || status === 410) {
          await admin.from("lb_voice_push_subscriptions").delete().eq("id", row.id);
        }
        throw err;
      }
    }));
  return { sent: results.filter((r) => r.status === "fulfilled").length };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, reason: "method_not_allowed" }, 405);
  try {
    const body = await req.json();
    const action = String(body.action || "");
    // Reject stale clients that still send archive/consent requests before identity validation
    // so the retired 20-second history poll cannot create database traffic.
    if (["scheduled_cleanup", "consent_status", "consent", "upload", "save_preferences", "list",
      "mark_listened", "delete_personal_recording", "delete_recording"].includes(action)) {
      return json({ ok: false, reason: "audio_history_removed" }, 410);
    }
    const callsign = String(body.callsign || "").trim().toUpperCase();
    const token = String(body.device_token || "");
    const room = String(body.room || "");
    if (!callsign || !token || !["ham", "11m"].includes(room)) return json({ ok: false, reason: "invalid_request" }, 400);

    // queue valida identidad, sanciones, sala y muteo dentro de la RPC atómica.
    // Evitamos repetir aquí las mismas consultas antes de adquirir el turno.
    if (action !== "queue" && action !== "ice") await validate(callsign, token, room);

    if (action === "echo") {
      if (callsign !== "LU1TSB" || room !== "ham") return json({ ok: false, reason: "admin_only" }, 403);
      const audioBase64 = String(body.audio_base64 || "");
      const mime = String(body.mime_type || "").split(";")[0];
      const duration = Number(body.duration_ms);
      const byteLength = Number(body.byte_length);
      const expectedHash = String(body.sha256 || "").toLowerCase();
      if (!audioBase64 || audioBase64.length > 1_200_000
        || !/^[A-Za-z0-9+/]+={0,2}$/.test(audioBase64)
        || !["audio/webm", "audio/ogg", "audio/mp4"].includes(mime)
        || !Number.isFinite(duration) || duration < 500 || duration > 10000
        || !Number.isInteger(byteLength) || byteLength < 1 || byteLength > 900000
        || !/^[a-f0-9]{64}$/.test(expectedHash)) {
        return json({ ok: false, reason: "invalid_echo_audio" }, 400);
      }
      let audioBytes: Uint8Array;
      try { audioBytes = Uint8Array.from(atob(audioBase64), (character) => character.charCodeAt(0)); }
      catch { return json({ ok: false, reason: "invalid_echo_encoding" }, 400); }
      if (audioBytes.byteLength !== byteLength) return json({ ok: false, reason: "echo_size_mismatch" }, 400);
      const digest = await crypto.subtle.digest("SHA-256", audioBytes);
      const actualHash = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
      if (actualHash !== expectedHash) return json({ ok: false, reason: "echo_integrity_mismatch" }, 400);
      return json({
        ok: true, audio_base64: audioBase64, mime_type: mime, duration_ms: duration,
        byte_length: audioBytes.byteLength, sha256: actualHash, echoed_at: new Date().toISOString(),
      });
    }

    if (action === "push_public_key") {
      const keys = await vapidKeys();
      return json({ ok: true, public_key: keys.public_key });
    }
    if (action === "push_status") {
      const { data, error } = await admin.from("lb_voice_push_subscriptions").select("id,endpoint").eq("device_token", token).eq("room_key", room).eq("enabled", true).limit(1);
      if (error) throw error;
      return json({ ok: true, enabled: !!data?.length, endpoint: data?.[0]?.endpoint || null });
    }
    if (action === "push_subscribe") {
      const sub = body.subscription || {};
      const endpoint = String(sub.endpoint || "");
      const p256dh = String(sub.keys?.p256dh || "");
      const authSecret = String(sub.keys?.auth || "");
      if (!endpoint.startsWith("https://") || !p256dh || !authSecret) return json({ ok: false, reason: "invalid_subscription" }, 400);
      const { error } = await admin.from("lb_voice_push_subscriptions").upsert({
        callsign, room_key: room, device_token: token, endpoint, p256dh, auth_secret: authSecret, enabled: true, updated_at: new Date().toISOString()
      }, { onConflict: "endpoint,room_key" });
      if (error) throw error;
      return json({ ok: true, enabled: true });
    }
    if (action === "push_test") {
      const { data: rows, error } = await admin.from("lb_voice_push_subscriptions")
        .select("id,endpoint,p256dh,auth_secret").eq("device_token", token)
        .eq("room_key", room).eq("enabled", true).limit(1);
      if (error) throw error;
      const row = rows?.[0];
      if (!row) return json({ ok: false, reason: "push_subscription_not_found" }, 404);
      const keys = await vapidKeys();
      webpush.setVapidDetails("mailto:admin@logbook-eqsl-express.app", keys.public_key, keys.private_key);
      try {
        await webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth_secret } },
          JSON.stringify({ title: "LB COMUNICACION · Prueba", body: "Las notificaciones de " + (room === "ham" ? "Radioaficionados" : "11 Metros") + " llegan correctamente a este dispositivo.", tag: "lb-voice-test-" + room, url: "/?open_lb_comunica=" + room }),
          { TTL: 60 }
        );
      } catch (err) {
        const status = Number((err as { statusCode?: number })?.statusCode || 0);
        if (status === 404 || status === 410) await admin.from("lb_voice_push_subscriptions").delete().eq("id", row.id);
        throw new Error(status === 404 || status === 410 ? "push_subscription_expired" : "push_delivery_failed");
      }
      return json({ ok: true, sent: 1 });
    }

    if (action === "push_unsubscribe") {
      const endpoint = String(body.endpoint || "");
      if (endpoint) {
        const { error } = await admin.from("lb_voice_push_subscriptions").update({ enabled: false, updated_at: new Date().toISOString() })
          .eq("endpoint", endpoint).eq("device_token", token).eq("room_key", room);
        if (error) throw error;
      }
      return json({ ok: true, enabled: false });
    }

    if (action === "ice") {
      const turnixToken = (Deno.env.get("TURNIX_API_TOKEN") || "").trim();
      if (!turnixToken) {
        console.error("lb-voice Turnix: TURNIX_API_TOKEN is missing from Supabase Edge Function secrets");
      }
      if (turnixToken) {
        try {
          const clientIp = (
            req.headers.get("cf-connecting-ip")
            || req.headers.get("x-real-ip")
            || req.headers.get("x-forwarded-for")?.split(",")[0]
            || ""
          ).trim();
          const turnixHeaders: Record<string, string> = {
            "Authorization": "Bearer " + turnixToken,
            "Content-Type": "application/json",
          };
          if (clientIp && /^[0-9a-f:.]+$/i.test(clientIp)) {
            turnixHeaders["X-TURN-CLIENT-IP"] = clientIp;
          }
          const safeCallsign = callsign.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48) || "operator";
          const turnixResponse = await fetch("https://turnix.io/api/v1/credentials/ice", {
            method: "POST",
            headers: turnixHeaders,
            body: JSON.stringify({ ttl: 3600, room: "lb-comunica-" + room, initiator_client: safeCallsign }),
            signal: AbortSignal.timeout(10_000),
          });
          if (turnixResponse.ok) {
            const turnixData = await turnixResponse.json();
            const turnServers = Array.isArray(turnixData?.iceServers)
              ? turnixData.iceServers.filter((server: RTCIceServer) => {
                  const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls];
                  return !!server?.username && !!server?.credential
                    && urls.some((value: unknown) => typeof value === "string" && /^turns?:/i.test(value));
                })
              : [];
            if (Array.isArray(turnixData?.iceServers) && turnServers.length > 0) {
              console.info("lb-voice Turnix: valid TURN credentials received", {
                turnServers: turnServers.length,
                expiresAt: turnixData.expiresAt || null,
              });
              return json({
                ok: true,
                iceServers: turnixData.iceServers,
                expiresAt: turnixData.expiresAt || null,
                turnConfigured: true,
                turnProvider: "Turnix",
              });
            }
            console.error("lb-voice Turnix: response did not contain authenticated TURN URLs");
          } else {
            console.error("lb-voice Turnix credentials unavailable:", turnixResponse.status);
          }
        } catch (turnixError) {
          console.error("lb-voice Turnix request failed:", turnixError instanceof Error ? turnixError.message : "request_failed");
        }
      }
      const meteredHost = (Deno.env.get("METERED_APP_HOST") || "").trim();
      const meteredKey = (Deno.env.get("METERED_TURN_API_KEY") || "").trim();
      if (meteredHost && meteredKey) {
        const response = await fetch("https://" + meteredHost + "/api/v1/turn/credentials?apiKey=" + encodeURIComponent(meteredKey));
        if (!response.ok) throw new Error("turn_provider_unavailable");
        const provided = await response.json();
        if (Array.isArray(provided) && provided.length) {
          return json({ ok: true, iceServers: provided, turnConfigured: true, turnProvider: "Metered Open Relay" });
        }
        throw new Error("turn_credentials_invalid");
      }
      const urls = (Deno.env.get("LB_TURN_URLS") || "").split(",").map((v) => v.trim()).filter(Boolean);
      const username = Deno.env.get("LB_TURN_USERNAME") || "";
      const credential = Deno.env.get("LB_TURN_CREDENTIAL") || "";
      const iceServers: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
      if (urls.length && username && credential) iceServers.push({ urls, username, credential });
      return json({ ok: true, iceServers, turnConfigured: iceServers.length > 1, turnProvider: iceServers.length > 1 ? "custom" : null });
    }

    if (action === "queue_push") {
      const { data, error } = await admin.rpc("lb_voice_queue_action", {
        p_callsign: callsign, p_token: token, p_room: room, p_action: "state",
      });
      if (error) throw error;
      if (data?.status === "transmitting" && data?.active_callsign === callsign && data?.active_until) {
        EdgeRuntime.waitUntil((async () => {
          try {
            const { data: claimed, error: claimError } = await admin.from("lb_voice_push_dispatch")
              .insert({ room_key: room, active_until: data.active_until }).select("id").maybeSingle();
            if (!claimError && claimed?.id) await sendRoomPush(room, callsign, token);
            else if (claimError && !String(claimError.code || "").includes("23505")) {
              console.error("lb-voice push dispatch:", claimError.message || "dispatch_claim_failed");
            }
          } catch (pushError) {
            console.error("lb-voice push:", pushError instanceof Error ? pushError.message : "push_failed");
          }
        })());
      }
      return json({ ok: true });
    }

    if (action === "queue") {
      const queueAction = String(body.queue_action || "");
      const rawLeaseId = String(body.lease_id || "");
      const leaseId = /^[0-9a-f-]{36}$/i.test(rawLeaseId) ? rawLeaseId : null;
      const { data, error } = await admin.rpc("lb_voice_queue_action", {
        p_callsign: callsign, p_token: token, p_room: room, p_action: queueAction,
        p_lease_id: leaseId, p_legacy: false,
      });
      if (error) throw error;
      if (data?.status === "transmitting" && data?.active_until && data?.active_callsign) {
        // La concesión del turno se devuelve inmediatamente. El envío push no
        // debe retrasar la apertura del micrófono ni la activación del PTT.
        EdgeRuntime.waitUntil((async () => {
          try {
            const { data: claimed, error: claimError } = await admin.from("lb_voice_push_dispatch")
              .insert({ room_key: room, active_until: data.active_until }).select("id").maybeSingle();
            if (!claimError && claimed?.id) {
              await sendRoomPush(room, String(data.active_callsign), token);
            } else if (claimError && !String(claimError.code || "").includes("23505")) {
              console.error("lb-voice push dispatch:", claimError.message || "dispatch_claim_failed");
            }
          } catch (pushError) {
            console.error("lb-voice push:", pushError instanceof Error ? pushError.message : "push_failed");
          }
        })());
      }
      return json(data);
    }

    if (action === "moderate") {
      if (!isRoomAdmin) return json({ ok: false, reason: "admin_only" }, 403);
      const target = String(body.target_callsign || "").trim().toUpperCase();
      const moderation = String(body.moderation || "");
      if (!target || target.length > 48 || target === callsign) return json({ ok: false, reason: "invalid_target" }, 400);
      if (moderation === "mute_temp" || moderation === "mute_permanent") {
        const minutes = moderation === "mute_permanent" ? 52560000 : Math.max(1, Math.min(10080, Number(body.duration_minutes) || 5));
        const expiresAt = new Date(Date.now() + minutes * 60 * 1000).toISOString();
        const { error } = await admin.from("lb_voice_mutes").upsert({
          room_key: room, callsign: target, expires_at: expiresAt, created_by: callsign, created_at: new Date().toISOString()
        }, { onConflict: "room_key,callsign" });
        if (error) throw error;
        return json({ ok: true, moderation, target, expires_at: expiresAt });
      }
      if (moderation === "unmute") {
        const { error } = await admin.from("lb_voice_mutes").delete().eq("room_key", room).ilike("callsign", target);
        if (error) throw error;
        return json({ ok: true, moderation, target });
      }
      if (moderation === "block") {
        const { error } = await admin.from("lb_voice_room_blocks").upsert({
          room_key: room, callsign: target, blocked_by: callsign, created_at: new Date().toISOString(), expires_at: null
        }, { onConflict: "room_key,callsign" });
        if (error) throw error;
        return json({ ok: true, moderation, target });
      }
      if (moderation === "unblock") {
        const { error } = await admin.from("lb_voice_room_blocks").delete().eq("room_key", room).ilike("callsign", target);
        if (error) throw error;
        return json({ ok: true, moderation, target });
      }
      return json({ ok: false, reason: "invalid_moderation" }, 400);
    }

    return json({ ok: false, reason: "unknown_action" }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "internal_error";
    const status = ["identity_mismatch", "wrong_room", "blocked", "muted", "invalid_device_token"].includes(message) ? 403 : 500;
    console.error("lb-voice:", message);
    return json({ ok: false, reason: message }, status);
  }
});
