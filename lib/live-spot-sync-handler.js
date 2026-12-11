import { createClient } from '@supabase/supabase-js';

const json = (res, status, body) => res.status(status).json(body);
const clean = (value, max = 160) => String(value ?? '').trim().slice(0, max);

function getAdmin() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '';
  if (!url || !key) throw new Error('LIVE_SPOT_SYNC_NOT_CONFIGURED');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { error: 'Método no permitido.' });
  }
  try {
    const admin = getAdmin();
    const token = clean(req.headers['x-identity-token'], 64);
    const active = clean(req.headers['x-active-callsign'], 40).toUpperCase();
    if (!/^[0-9a-f-]{36}$/i.test(token) || !active) return json(res, 401, { error: 'Identidad no verificada.' });
    const { data: identities, error: identityError } = await admin.rpc('community_account_identities', { p_token: token });
    const activeIdentity = Array.isArray(identities) ? identities.find(item => clean(item?.callsign, 40).toUpperCase() === active) : null;
    if (identityError || !activeIdentity) {
      return json(res, 403, { error: 'La identidad activa no pertenece a esta cuenta.' });
    }
    const qsoId = clean(req.body?.qsoId, 128);
    if (!qsoId) return json(res, 400, { error: 'Falta el identificador del QSO.' });
    const oldSpotKey = clean(req.body?.oldSpotKey, 600);
    const spot = req.body?.spot && typeof req.body.spot === 'object' ? req.body.spot : null;
    if (spot && clean(spot.station_callsign, 40).toUpperCase() !== active) return json(res, 403, { error: 'El QSO no pertenece a la identidad activa.' });
    if (spot && (!clean(spot.spot_key, 600) || !clean(spot.callsign, 40) || !clean(spot.qso_date, 20) || !clean(spot.qso_time, 20))) {
      return json(res, 400, { error: 'Los datos del QSO están incompletos.' });
    }
    if (spot) {
      const mhz = Number(String(spot.frequency || '').replace(',', '.'));
      const band = clean(spot.band, 80).toLowerCase();
      const bandIs11m = /11\\s*metros|11\\s*m|27\\s*mhz|banda ciudadana|\\bcb\\b/.test(band);
      const frequencyIs11m = Number.isFinite(mhz) && mhz >= 26.965 && mhz <= 27.999;
      if (activeIdentity.identity_type === '11m' ? !frequencyIs11m : (bandIs11m || frequencyIs11m)) {
        return json(res, 422, { error: 'La banda o frecuencia no corresponde al tipo de identidad activa.' });
      }
    }
    const { error: removeError } = await admin.from('live_qso_spots').delete()
      .eq('station_callsign', active).eq('source_qso_id', qsoId);
    if (removeError) throw removeError;
    if (oldSpotKey) {
      const { error } = await admin.from('live_qso_spots').delete().eq('spot_key', oldSpotKey).eq('station_callsign', active);
      if (error) throw error;
    }
    if (spot) {
      const { error } = await admin.from('live_qso_spots').upsert({
        ...spot,
        station_callsign: active,
        source_qso_id: qsoId,
        created_at: new Date().toISOString(),
      }, { onConflict: 'station_callsign,source_qso_id' });
      if (error) throw error;
    }
    return json(res, 200, { ok: true, updated: Boolean(spot), removedPrevious: Boolean(oldSpotKey) });
  } catch (error) {
    const message = String(error?.message || '');
    console.error('[live-spot-sync] failed:', message);
    return json(res, message.includes('NOT_CONFIGURED') ? 503 : 500, { error: 'No se pudo sincronizar el QSO en Live Spot.' });
  }
}
