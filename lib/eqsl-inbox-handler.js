import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const BUCKET = 'eqsl-private';
import { sendEqslPush } from '../api/push-subscription.js';

const clean = (v, max = 80) => String(v ?? '').trim().slice(0, max);
const json = (res, status, body) => res.status(status).json(body);
const CALL_RE = /^[A-Z0-9][A-Z0-9/ _-]{2,39}$/;
const HAM_CALL_RE = /^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(?:\/[A-Z0-9]{1,5})?$/;
const CB_CALL_RE = /^(?:DOGON1K|[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4})$/;
const SUPPORTED_SHARE_LANGUAGES = new Set(['es','en','pt','pt-br','fr','de','it','nl','pl','ru','uk','zh','ja','ko','ar','hi','tr','sv','no','da','fi','cs','el','ro','hu','id','th']);
const is11mBand = (band) => /11\s*metros|11m|27\s*mhz|banda ciudadana|\bcb\b/i.test(String(band || ''));
const stationType = (value) => CB_CALL_RE.test(String(value || '').trim().toUpperCase()) ? '11m' : HAM_CALL_RE.test(String(value || '').trim().toUpperCase()) ? 'ham' : '';

function config() {
  const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '';
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';
  if (!supabaseUrl || !supabaseKey) throw new Error('EQSL_INBOX_AUTH_NOT_CONFIGURED');
  if (!secretKey) throw new Error('EQSL_INBOX_STORAGE_NOT_CONFIGURED');
  const client = createClient(supabaseUrl, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return { supabaseUrl, supabaseKey, admin: client, storage: client.storage.from(BUCKET) };
}

async function resolveIdentity(identityToken, cfg) {
  if (!/^[0-9a-f-]{36}$/i.test(String(identityToken || ''))) return '';
  const response = await fetch(cfg.supabaseUrl + '/rest/v1/rpc/resolve_community_callsign', {
    method: 'POST',
    headers: { apikey: cfg.supabaseKey, Authorization: 'Bearer ' + cfg.supabaseKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: identityToken }),
  });
  if (!response.ok) return '';
  const value = await response.json();
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

async function resolveActiveIdentity(identityToken, requestedCallsign, cfg) {
  const root = await resolveIdentity(identityToken, cfg);
  if (!root || root === 'LU1TSB/4RC978') return '';
  const { data, error } = await cfg.admin.rpc('community_account_identities', { p_token: identityToken });
  if (error || !Array.isArray(data)) return '';
  const allowed = data.map((item) => String(item?.callsign || '').trim().toUpperCase()).filter(Boolean);
  const requested = clean(requestedCallsign, 40).toUpperCase();
  return requested && allowed.includes(requested) ? requested : (allowed.includes(root) ? root : '');
}

function inboxPath(callsign) {
  const key = createHash('sha256').update(callsign.trim().toUpperCase()).digest('hex');
  return 'eqsl-inboxes/' + key + '.json';
}

export async function readInboxExact(callsign, cfg) {
  try {
    const { data, error } = await cfg.storage.download(inboxPath(callsign));
    if (error || !data) return [];
    const value = JSON.parse(await data.text());
    return Array.isArray(value?.items) ? value.items : [];
  } catch { return []; }
}

async function readInbox(callsign, cfg) {
  return readInboxExact(callsign, cfg);
}

async function writeInbox(callsign, items, cfg) {
  const { error } = await cfg.storage.upload(inboxPath(callsign), JSON.stringify({ callsign, items: items.slice(0, 250) }), {
    contentType: 'application/json', upsert: true,
  });
  if (error) throw error;
}

export async function archiveReceivedCard(id, recipient, senderStation, expectedType, cfg) {
  const { data, error } = await cfg.storage.download('eqsl-shares/' + id + '.json');
  if (error || !data) throw new Error('No se pudo recuperar la tarjeta eQSL original para archivarla.');
  const record = JSON.parse(await data.text());
  const card = record?.card;
  if (!card || String(card.to || '').trim().toUpperCase() !== recipient ||
      String(card.from || '').trim().toUpperCase() !== senderStation ||
      stationType(card.from) !== expectedType || stationType(card.to) !== expectedType) {
    throw new Error('La tarjeta eQSL no coincide con las estaciones de la entrega.');
  }
  const { data: existing, error: existingError } = await cfg.admin.from('community_profile_eqsl_gallery')
    .select('is_visible,received_at')
    .eq('recipient_callsign', recipient)
    .eq('source_share_id', id)
    .maybeSingle();
  if (existingError) throw existingError;
  const archiveRow = {
    recipient_callsign: recipient,
    sender_callsign: senderStation,
    station_type: expectedType,
    source_share_id: id,
    card,
    is_visible: existing?.is_visible ?? true,
    ...(existing?.received_at ? { received_at: existing.received_at } : {}),
  };
  const { error: archiveError } = await cfg.admin.from('community_profile_eqsl_gallery').upsert(
    archiveRow, { onConflict: 'recipient_callsign,source_share_id' }
  );
  if (archiveError) throw archiveError;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const cfg = config();
    if (req.method === 'GET') {
      const identityToken = clean(req.headers['x-identity-token'], 64);
      const callsign = await resolveActiveIdentity(identityToken, req.headers['x-active-callsign'], cfg);
      if (!callsign) return json(res, 401, { error: 'Verificá primero tu señal distintiva en este dispositivo.' });
      const mailbox = callsign;
      const items = await readInbox(callsign, cfg);
      const unread = items.filter(item => !item.readAt).length;
      const pendingReplies = unread;
      if (String(req.query?.count || '') === '1') return json(res, 200, { callsign, pendingReplies, unread });
      if (String(req.query?.peek || '') === '1') return json(res, 200, { callsign, items: items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))), unread, pendingReplies });
      const marked = items.map(item => item.readAt ? item : { ...item, readAt: new Date().toISOString() });
      if (unread) await writeInbox(mailbox, marked, cfg);
      return json(res, 200, { callsign, items: marked.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))), unread: 0, pendingReplies: 0 });
    }
    if (req.method === 'POST') {
      const sender = await resolveActiveIdentity(clean(req.body?.token, 64), req.body?.callsign, cfg);
      if (!sender || sender !== clean(req.body?.callsign, 40).toUpperCase() || sender === 'LU1TSB/4RC978') {
        return json(res, 401, { error: 'La identidad de este dispositivo no pudo verificarse.' });
      }
      const action = clean(req.body?.action, 32);
      if (action === 'delete-gallery') {
        const targetId = clean(req.body?.id, 24);
        if (!/^[a-f0-9]{12,24}$/i.test(targetId)) return json(res, 400, { error: 'Identificador eQSL inválido.' });
        const { data, error } = await cfg.admin.from('community_profile_eqsl_gallery')
          .update({ is_visible: false })
          .eq('recipient_callsign', sender)
          .eq('source_share_id', targetId)
          .select('source_share_id');
        if (error) throw error;
        if (!Array.isArray(data) || data.length === 0) return json(res, 404, { error: 'No se encontró esa eQSL en tu galería.' });
        return json(res, 200, { ok: true, removed: data.length });
      }
      if (action === 'delete' || action === 'delete-all') {
        const aliases = [sender];
        const targetId = clean(req.body?.id, 24);
        if (action === 'delete' && !/^[a-f0-9]{12,24}$/i.test(targetId)) {
          return json(res, 400, { error: 'Identificador eQSL inválido.' });
        }
        let removed = 0;
        // Limpiar cada alias vinculado evita que una tarjeta reaparezca desde otro buzón equivalente.
        for (const alias of aliases) {
          const aliasItems = await readInboxExact(alias, cfg);
          const remaining = action === 'delete-all'
            ? []
            : aliasItems.filter(item => {
                if (item.id === targetId) { removed += 1; return false; }
                return true;
              });
          if (action === 'delete-all') removed += aliasItems.length;
          if (remaining.length !== aliasItems.length) await writeInbox(alias, remaining, cfg);
        }
        return json(res, 200, { ok: true, removed, unread: (await readInbox(sender, cfg)).filter(item => !item.readAt).length });
      }
      if (action === 'mark-answered') {
        const originalId = clean(req.body?.id, 24);
        const ownItems = await readInbox(sender, cfg);
        const original = ownItems.find(item => item.id === originalId && !item.isResponse);
        if (!original) return json(res, 404, { error: 'No se encontró la eQSL original en tu buzón.' });
        if (!original.answeredAt) {
          original.answeredAt = new Date().toISOString();
          await writeInbox(sender, ownItems, cfg);
        }
        return json(res, 200, { ok: true, pendingReplies: ownItems.filter(item => !item.isResponse && !item.answeredAt).length });
      }
      const recipient = clean(req.body?.to, 40).toUpperCase();
      const senderStation = clean(req.body?.from, 40).toUpperCase();
      const band = clean(req.body?.band, 24);
      const id = clean(req.body?.id, 24);
      if (senderStation !== sender) return json(res, 403, { error: 'La estación emisora debe coincidir con el indicativo activo verificado.' });
      if (!CALL_RE.test(recipient) || !/^[a-f0-9]{12,24}$/i.test(id)) return json(res, 400, { error: 'Destinatario o identificador eQSL inválido.' });
      const expectedType = is11mBand(band) ? '11m' : 'ham';
      if (stationType(sender) !== expectedType || stationType(senderStation) !== expectedType || stationType(recipient) !== expectedType) {
        return json(res, 422, { error: 'No se permite enviar eQSL entre radioafición y 11 metros. Verificá las señales distintivas y la categoría de la banda.' });
      }
      if (recipient === 'LU1TSB/4RC978') return json(res, 403, { error: 'La identidad técnica no recibe eQSL ordinarias.' });
      const mailbox = recipient;
      const items = await readInbox(recipient, cfg);
      await archiveReceivedCard(id, recipient, senderStation, expectedType, cfg);
      if (!items.some(item => item.id === id)) {
        items.unshift({
          id,
          from: /11\s*metros|11m|27\s*mhz|banda ciudadana|\bcb\b/i.test(clean(req.body?.band, 24))
            ? (clean(req.body?.from, 40).toUpperCase() || sender)
            : sender,
          to: recipient,
          isResponse: Boolean(req.body?.isResponse),
          date: clean(req.body?.date, 10),
          band: clean(req.body?.band, 24),
          mode: clean(req.body?.mode, 16),
          ...(SUPPORTED_SHARE_LANGUAGES.has(clean(req.body?.language, 8).toLowerCase()) ? { language: clean(req.body?.language, 8).toLowerCase() } : {}),
          createdAt: new Date().toISOString(),
          readAt: null,
        });
        await writeInbox(mailbox, items, cfg);
        // Best-effort push only to the exact recipient identity mailbox.
        try { await sendEqslPush(recipient, { ...items[0], unreadCount: items.filter(item => !item.readAt).length }); } catch { /* No interrumpir la entrega de la eQSL si falla el push. */ }
      }
      return json(res, 201, { ok: true });
    }
    res.setHeader('Allow', 'GET, POST');
    return json(res, 405, { error: 'Método no permitido.' });
  } catch (error) {
    const message = String(error?.message || '');
    const missingConfig = message.includes('NOT_CONFIGURED');
    return json(res, missingConfig ? 503 : 500, { error: missingConfig ? 'El buzón necesita configuración del almacenamiento y de la verificación de identidad.' : 'No se pudo consultar el buzón eQSL.' });
  }
}
