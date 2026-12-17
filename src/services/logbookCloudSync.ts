import type { QSO } from '../types';

const tombstoneKey = (callsign: string) => `logbook_qso_deleted_ids_${callsign.trim().toUpperCase()}`;

function readDeletedIds(callsign: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(tombstoneKey(callsign)) || '[]');
    return Array.isArray(value) ? value.filter((id) => typeof id === 'string') : [];
  } catch { return []; }
}

export function addDeletedQsoIds(callsign: string, ids: string[]) {
  if (!callsign || !ids.length) return;
  const next = new Set([...readDeletedIds(callsign), ...ids]);
  try { localStorage.setItem(tombstoneKey(callsign), JSON.stringify(Array.from(next).slice(-2000))); } catch { /* La copia local del log sigue intacta. */ }
}

function is11mRecord(qso: QSO): boolean {
  const band = String(qso.band || '');
  if (/11\s*metros?|11\s*m\b|27\s*mhz|banda ciudadana|\bcb\b/i.test(band)) return true;
  const frequency = Number(String(qso.frequency || '').replace(',', '.'));
  return Number.isFinite(frequency) && frequency >= 26.965 && frequency <= 27.999;
}

export async function syncLogbookQsos(localRecords: QSO[], callsignValue: string, token: string): Promise<{ records: QSO[]; deletedIds: string[]; localRecordIds: string[] }> {
  const callsign = callsignValue.trim().toUpperCase();
  if (!callsign || !token) throw new Error('Falta la identidad activa para sincronizar el archivo.');
  const headers = { 'Content-Type': 'application/json', 'x-identity-token': token, 'x-active-callsign': callsign };
  const get = await fetch('/api/logbook-qsos', { headers, cache: 'no-store' });
  const getBody = await get.json().catch(() => ({}));
  if (!get.ok) throw new Error(getBody.error || 'No se pudo leer el archivo central.');
  if (String(getBody.callsign || '').trim().toUpperCase() !== callsign) throw new Error('El servidor respondió con otro indicativo; se canceló la sincronización.');
  const identityType: 'ham' | '11m' = getBody.identityType === '11m' ? '11m' : 'ham';
  const remote = Array.isArray(getBody.records) ? getBody.records as QSO[] : [];

  // Los QSO con propietario explícito nunca se mueven entre indicativos.
  // Los registros antiguos sin propietario solo se clasifican por banda/frecuencia.
  const local = localRecords.filter((q) => {
    if (!q || !q.id) return false;
    const owner = String(q.stationCallsign || '').trim().toUpperCase();
    if (owner) return owner === callsign && is11mRecord(q) === (identityType === '11m');
    return is11mRecord(q) === (identityType === '11m');
  }).map((q) => ({ ...q, stationCallsign: callsign }));

  const byId = new Map<string, QSO>();
  for (const qso of remote) if (qso?.id) byId.set(qso.id, qso);
  for (const qso of local) {
    const current = byId.get(qso.id);
    const localAt = Date.parse((qso as any).syncUpdatedAt || '') || 0;
    const remoteAt = Date.parse((current as any)?.syncUpdatedAt || '') || 0;
    if (!current || localAt >= remoteAt) byId.set(qso.id, qso);
  }

  const deletedIds = readDeletedIds(callsign);
  const records = Array.from(byId.values()).filter((q) => !deletedIds.includes(q.id));
  const stamped = records.map((q) => ({
    ...q,
    stationCallsign: callsign,
    syncUpdatedAt: (q as any).syncUpdatedAt || new Date().toISOString(),
  }));

  for (let offset = 0; offset < stamped.length; offset += 100) {
    const post = await fetch('/api/logbook-qsos', {
      method: 'POST', headers,
      body: JSON.stringify({ records: stamped.slice(offset, offset + 100), deletedIds: offset === 0 ? deletedIds : [] }),
    });
    const body = await post.json().catch(() => ({}));
    if (!post.ok) throw new Error(body.error || 'No se pudieron guardar los QSO en la nube.');
  }
  if (!stamped.length && deletedIds.length) {
    const post = await fetch('/api/logbook-qsos', { method: 'POST', headers, body: JSON.stringify({ records: [], deletedIds }) });
    const body = await post.json().catch(() => ({}));
    if (!post.ok) throw new Error(body.error || 'No se pudieron sincronizar los QSO eliminados.');
  }
  // Solo se limpian las marcas de borrado cuando todos los envíos terminaron bien.
  try { localStorage.removeItem(tombstoneKey(callsign)); } catch { /* Se reintenta en la próxima sesión. */ }
  return { records: stamped, deletedIds, localRecordIds: local.map((q) => q.id) };
}
