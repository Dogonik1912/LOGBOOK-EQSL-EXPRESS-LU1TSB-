import { createClient } from '@supabase/supabase-js';

const clean = (value, max = 160) => String(value ?? '').trim().slice(0, max);
const json = (res, status, body) => res.status(status).json(body);
const is11mBand = (value) => /11\s*metros?|11\s*m\b|27\s*mhz|banda ciudadana|\bcb\b/i.test(String(value || ''));
const isReciprocal = (qso) => /Respuesta recíproca a eQSL recibida de/i.test(`${qso?.notes || ''} ${qso?.adifComment || ''} ${qso?.adifNotes || ''}`);

function getAdmin() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '';
  if (!url || !key) throw new Error('LOGBOOK_QSO_SYNC_NOT_CONFIGURED');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function resolveIdentity(admin, token, active) {
  if (!/^[0-9a-f-]{36}$/i.test(token) || !active) return null;
  const { data, error } = await admin.rpc('community_account_identities', { p_token: token });
  if (error || !Array.isArray(data)) return null;
  return data.find((item) => clean(item?.callsign, 40).toUpperCase() === active) || null;
}

function profileContactKey(qso, owner) {
  const remote = clean(qso?.callsign, 40).toUpperCase();
  const date = clean(qso?.date, 10);
  const rawTime = clean(qso?.time || qso?.adifTimeOn, 20);
  const match = rawTime.match(/^(\\d{2}):(\\d{2})/) || rawTime.match(/^(\\d{2})(\\d{2})/);
  const time = match ? `${match[1]}:${match[2]}` : '';
  const band = clean(qso?.band, 80);
  const frequency = Number(String(qso?.frequency || '').replace(',', '.'));
  const mode = clean(qso?.mode, 40).toUpperCase();
  if (!remote || !date || !time || !band || !Number.isFinite(frequency) || frequency <= 0 || !mode) return '';
  const sorted = [owner, remote].sort((a, b) => a.localeCompare(b));
  return [sorted[0], sorted[1], date, time, band.toLowerCase(), frequency.toFixed(3), mode].join('|');
}

function makePublicSpot(qso, active, identityType) {
  if (!qso || isReciprocal(qso)) return null;
  const remote = clean(qso.callsign, 40).toUpperCase();
  const own = clean(qso.stationCallsign || active, 40).toUpperCase();
  const date = clean(qso.date, 20);
  const rawTime = clean(qso.time || qso.adifTimeOn, 20);
  const timeMatch = rawTime.match(/^(\\d{2}):(\\d{2})(?::(\\d{2}))?$/);
  const compact = rawTime.match(/^(\\d{2})(\\d{2})(\\d{2})?$/);
  const time = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}${timeMatch[3] ? ':' + timeMatch[3] : ''}`
    : compact ? `${compact[1]}:${compact[2]}${compact[3] ? ':' + compact[3] : ''}` : '';
  const band = clean(qso.band, 80);
  const mhz = Number(String(qso.frequency || '').replace(',', '.'));
  const freq11m = Number.isFinite(mhz) && mhz >= 26.965 && mhz <= 27.999;
  if (!remote || remote === own || !date || !time || own !== active) return null;
  if (identityType === '11m' ? !freq11m : (is11mBand(band) || freq11m)) return null;
  const frequency = Number.isFinite(mhz) && mhz > 0 ? mhz.toFixed(3) : '—';
  const mode = clean(qso.mode, 40).toUpperCase();
  const key = [own, remote, date, time, band.toLowerCase(), frequency, mode].sort((a,b)=>a.localeCompare(b));
  return {
    spot_key: [own < remote ? own : remote, own < remote ? remote : own, date, time, band.toLowerCase(), frequency, mode].join('|'),
    source_qso_id: clean(qso.id, 128),
    callsign: remote,
    station_callsign: own,
    qso_date: date,
    qso_time: time,
    band,
    frequency,
    mode,
    country: clean(qso.country, 100) || null,
    source: /Importado desde LogBook FT8 Bridge|FT8-JTDX-Logbook/i.test(`${qso.notes || ''} ${qso.adifComment || ''}`) ? 'FT8-JTDX-Logbook'
      : qso.satelliteName || /QSO vía satélite/i.test(`${qso.notes || ''} ${qso.adifComment || ''}`) ? 'SATELITAL'
      : /LB MODULACION/i.test(`${qso.notes || ''} ${qso.adifComment || ''}`) ? 'LB-COMUNICACION' : 'LOGBOOK',
    ...(qso.llotaReference ? { llota_reference: clean(qso.llotaReference, 80), llota_reference_name: clean(qso.llotaReferenceName, 160) || null } : {}),
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const admin = getAdmin();
    const token = clean(req.headers['x-identity-token'], 64);
    const active = clean(req.headers['x-active-callsign'], 40).toUpperCase();
    const identity = await resolveIdentity(admin, token, active);
    if (!identity) return json(res, 403, { error: 'La identidad activa no pertenece a esta cuenta.' });
    const identityType = identity.identity_type === '11m' ? '11m' : 'ham';

    if (req.method === 'GET') {
      const data = [];
      for (let offset = 0; ; offset += 1000) {
        const { data: page, error } = await admin.from('logbook_qsos')
          .select('client_qso_id,payload,client_updated_at,server_received_at')
          .eq('callsign', active).is('deleted_at', null)
          .order('client_updated_at', { ascending: true })
          .order('client_qso_id', { ascending: true })
          .range(offset, offset + 999);
        if (error) throw error;
        data.push(...(page || []));
        if (!page || page.length < 1000) break;
      }
      return json(res, 200, { callsign: active, identityType, records: data.map((row) => ({
        ...row.payload, id: row.client_qso_id,
        syncUpdatedAt: row.payload?.syncUpdatedAt || row.client_updated_at,
        stationCallsign: row.payload?.stationCallsign || active,
      })) });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return json(res, 405, { error: 'Método no permitido.' });
    }
    const records = Array.isArray(req.body?.records) ? req.body.records.slice(0, 100) : [];
    const deletedIds = Array.isArray(req.body?.deletedIds) ? req.body.deletedIds.slice(0, 200).map((id) => clean(id,128)).filter(Boolean) : [];
    const ids = records.map((q) => clean(q?.id,128)).filter(Boolean);
    const existing = ids.length ? await admin.from('logbook_qsos')
      .select('client_qso_id,client_updated_at,payload').eq('callsign', active).in('client_qso_id', ids) : { data: [], error: null };
    if (existing.error) throw existing.error;
    const existingById = new Map((existing.data || []).map((row) => [row.client_qso_id, row]));
    const rows = [];
    const published = [];
    const changedIds = new Set();
    const staleContactKeys = new Set();
    for (const raw of records) {
      const id = clean(raw?.id,128);
      if (!id) continue;
      const station = clean(raw.stationCallsign || active,40).toUpperCase();
      if (station !== active) continue;
      const freq = Number(String(raw.frequency || '').replace(',', '.'));
      const frequencyIs11m = Number.isFinite(freq) && freq >= 26.965 && freq <= 27.999;
      if (identityType === '11m' ? !frequencyIs11m : (is11mBand(raw.band) || frequencyIs11m)) continue;
      const incomingAt = Date.parse(raw.syncUpdatedAt || '') || Date.now();
      const current = existingById.get(id);
      const spot = makePublicSpot({ ...raw, id, stationCallsign: active }, active, identityType);
      if (spot) published.push(spot);
      if (current && incomingAt <= Date.parse(current.client_updated_at || '') ) continue;
      if (current?.payload) {
        const oldContactKey = profileContactKey(current.payload, active);
        const newContactKey = profileContactKey(raw, active);
        if (oldContactKey && oldContactKey !== newContactKey) staleContactKeys.add(oldContactKey);
      }
      const payload = { ...raw, id, stationCallsign: active, syncUpdatedAt: new Date(incomingAt).toISOString() };
      rows.push({ callsign: active, client_qso_id: id, payload, client_updated_at: payload.syncUpdatedAt, server_received_at: new Date().toISOString(), deleted_at: null });
      changedIds.add(id);
    }
    if (rows.length) {
      const { error } = await admin.from('logbook_qsos').upsert(rows, { onConflict: 'callsign,client_qso_id' });
      if (error) throw error;
    }
    if (published.length) {
      const sourceIds = published.map((spot) => spot.source_qso_id).filter(Boolean);
      const existingSpotIds = new Set();
      for (let i=0; i<sourceIds.length; i+=100) {
        const { data, error } = await admin.from('live_qso_spots').select('source_qso_id')
          .eq('station_callsign', active).in('source_qso_id', sourceIds.slice(i,i+100));
        if (error) throw error;
        (data || []).forEach((row) => existingSpotIds.add(row.source_qso_id));
      }
      const toPublish = published.filter((spot) => !existingSpotIds.has(spot.source_qso_id) || changedIds.has(spot.source_qso_id));
      for (let i=0; i<toPublish.length; i+=50) {
        const { error: spotError } = await admin.from('live_qso_spots').upsert(toPublish.slice(i,i+50), { onConflict: 'station_callsign,source_qso_id' });
        if (spotError) throw spotError;
      }
    }
    if (deletedIds.length) {
      const { data: deletedRows, error: deletedRowsError } = await admin.from('logbook_qsos')
        .select('client_qso_id,payload').eq('callsign', active).in('client_qso_id', deletedIds);
      if (deletedRowsError) throw deletedRowsError;
      for (const row of deletedRows || []) {
        const key = profileContactKey(row.payload, active);
        if (key) staleContactKeys.add(key);
      }
      const { error } = await admin.from('logbook_qsos').update({ deleted_at: new Date().toISOString(), server_received_at: new Date().toISOString() })
        .eq('callsign', active).in('client_qso_id', deletedIds);
      if (error) throw error;
      const { error: spotDeleteError } = await admin.from('live_qso_spots').delete().eq('station_callsign', active).in('source_qso_id', deletedIds);
      if (spotDeleteError) throw spotDeleteError;
    }
    if (staleContactKeys.size) {
      const keys = Array.from(staleContactKeys);
      for (let offset = 0; offset < keys.length; offset += 100) {
        const { error: contactDeleteError } = await admin.from('community_profile_contacts').delete()
          .eq('owner_callsign', active).in('qso_key', keys.slice(offset, offset + 100));
        if (contactDeleteError) throw contactDeleteError;
      }
    }
    return json(res, 200, { ok: true, callsign: active, saved: rows.length, deleted: deletedIds.length, published: published.length });
  } catch (error) {
    console.error('[logbook-qso-sync] failed:', String(error?.message || error));
    return json(res, 500, { error: 'No se pudo sincronizar el archivo de log.' });
  }
}
