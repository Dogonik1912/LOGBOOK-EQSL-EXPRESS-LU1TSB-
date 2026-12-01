import { createClient } from '@supabase/supabase-js';

const json = (res, status, body) => res.status(status).json(body);
const clean = (value, max = 128) => String(value ?? '').trim().slice(0, max).toUpperCase();
const HAM_CALL_RE = /^[A-Z0-9]{1,3}[0-9][A-Z0-9]{1,7}(?:\/[A-Z0-9]{1,5})?$/;
const CB_CALL_RE = /^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$/;
const stationType = (call) => CB_CALL_RE.test(call) ? '11m' : HAM_CALL_RE.test(call) ? 'ham' : '';

function client() {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '';
  if (!url || !key) throw new Error('CONTEST_ARCHIVE_NOT_CONFIGURED');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function authenticate(admin, req) {
  const token = String(req.headers['x-identity-token'] || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)) {
    return { error: 'Identidad no validada.', status: 401 };
  }
  const { data: root, error } = await admin.rpc('resolve_community_callsign', { p_token: token });
  const owner = clean(root, 40);
  if (error || !owner) return { error: 'No se pudo verificar la identidad de LogBook.', status: 401 };
  return { token, owner };
}

function normalizeLog(log, owner, allowed) {
  if (!log || typeof log !== 'object' || Array.isArray(log)) throw new Error('Registro de concurso no válido.');
  const id = String(log.id || '').trim().slice(0, 128);
  const name = String(log.name || '').trim().slice(0, 160);
  if (!id || !name) throw new Error('El log debe tener identificador y nombre.');
  const qsos = Array.isArray(log.qsos) ? log.qsos : [];
  if (qsos.length > 20000) throw new Error('El log supera el límite de contactos.');
  const archivedQsoIs11m = (qso) => {
    const qsoBand = String(qso?.band || '').trim().toLowerCase();
    const qsoFrequency = Number(String(qso?.frequency || '').replace(',', '.'));
    return qsoBand === '11 metros' || qsoBand === '11m' || (Number.isFinite(qsoFrequency) && qsoFrequency >= 26.965 && qsoFrequency <= 27.999);
  };
  const inferredType = qsos.length ? (qsos.some(archivedQsoIs11m) ? '11m' : 'ham') : stationType(owner);
  const inferredStation = Array.from(allowed).find((call) => stationType(call) === inferredType) || owner;
  const station = clean(log.stationCallsign || qsos.find(q => q?.stationCallsign)?.stationCallsign || inferredStation, 40);
  const type = stationType(station);
  if (!type || !allowed.has(station)) throw new Error('La identidad emisora no pertenece a esta cuenta.');
  for (const qso of qsos) {
    const qsoStation = clean(qso?.stationCallsign || station, 40);
    if (qsoStation !== station) throw new Error('El log contiene contactos de otra identidad. Se mantuvo separado y no se sincronizó.');
    const qsoBand = String(qso?.band || '').trim().toLowerCase();
    const qsoFrequency = Number(String(qso?.frequency || '').replace(',', '.'));
    const qsoIs11m = qsoBand === '11 metros' || qsoBand === '11m' || (Number.isFinite(qsoFrequency) && qsoFrequency >= 26.965 && qsoFrequency <= 27.999);
    if (type === '11m' && !qsoIs11m) {
      throw new Error('El log 11m contiene una frecuencia que no corresponde a esa banda.');
    }
    if (type === 'ham' && qsoIs11m) {
      throw new Error('El log de radioafición contiene un QSO de 11 metros. Se rechazó para mantener las dos listas separadas.');
    }
  }
  const updatedAt = new Date(log.updatedAt || log.finishedAt || Date.now());
  if (Number.isNaN(updatedAt.getTime())) throw new Error('Fecha de actualización del log no válida.');
  return {
    owner_callsign: owner,
    log_id: id,
    station_callsign: station,
    station_type: type,
    payload: { ...log, id, name, stationCallsign: station, stationType: type },
    client_updated_at: updatedAt.toISOString(),
    deleted_at: null,
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return json(res, 405, { error: 'Método no permitido.' });
  }

  try {
    const admin = client();
    const identity = await authenticate(admin, req);
    if (identity.error) return json(res, identity.status, { error: identity.error });
    const { token, owner } = identity;
    const { data: identityRows, error: identitiesError } = await admin.rpc('community_account_identities', { p_token: token });
    if (identitiesError) throw identitiesError;
    const allowed = new Set((Array.isArray(identityRows) ? identityRows : []).map(row => clean(row?.callsign, 40)).filter(Boolean));
    allowed.add(owner);

    if (req.method === 'GET') {
      const { data, error } = await admin.rpc('logbook_contest_archives_list', { p_owner_callsign: owner });
      if (error) throw error;
      const logs = (data || []).filter(row => allowed.has(clean(row.station_callsign, 40))).map(row => ({
        ...(row.payload || {}),
        id: row.log_id,
        stationCallsign: row.station_callsign,
        stationType: row.station_type,
        updatedAt: row.client_updated_at,
        deletedAt: row.deleted_at,
      }));
      return json(res, 200, { ok: true, ownerCallsign: owner, logs });
    }

    const action = String(req.body?.action || '');
    const requestedOwner = clean(req.body?.ownerCallsign, 40);
    if (requestedOwner && requestedOwner !== owner) return json(res, 409, { error: 'La cuenta activa cambió. Se protegieron los logs locales de la otra cuenta.' });
    if (action === 'upsert') {
      const input = Array.isArray(req.body?.logs) ? req.body.logs.slice(0, 100) : [];
      const bytes = Buffer.byteLength(JSON.stringify(input), 'utf8');
      if (bytes > 3500000) return json(res, 413, { error: 'El lote de logs supera el tamaño permitido.' });
      const rows = input.map(log => normalizeLog(log, owner, allowed));
      let saved = 0, skipped = 0;
      for (const row of rows) {
        const { data: didSave, error } = await admin.rpc('logbook_contest_archive_upsert', {
          p_owner_callsign: row.owner_callsign,
          p_log_id: row.log_id,
          p_station_callsign: row.station_callsign,
          p_station_type: row.station_type,
          p_payload: row.payload,
          p_client_updated_at: row.client_updated_at,
        });
        if (error) throw error;
        if (didSave === true) saved++; else skipped++;
      }
      return json(res, 200, { ok: true, saved, skipped });
    }

    if (action === 'delete') {
      const id = String(req.body?.id || '').trim().slice(0, 128);
      if (!id) return json(res, 400, { error: 'Falta el identificador del log.' });
      const { data: deletedAt, error } = await admin.rpc('logbook_contest_archive_delete', { p_owner_callsign: owner, p_log_id: id });
      if (error) throw error;
      return json(res, 200, { ok: true, deletedAt: deletedAt || null });
    }
    return json(res, 400, { error: 'Acción no válida.' });
  } catch (error) {
    console.error('[contest-archives] sync failed:', error?.message || error);
    return json(res, 503, { error: 'No se pudo sincronizar el archivo de concursos.' });
  }
}
