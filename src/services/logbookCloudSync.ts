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

export async function syncLogbookQsos(localRecords: QSO[], callsign: string, token: string): Promise<{ records: QSO[]; deletedIds: string[] }> {
  const headers = { 'Content-Type': 'application/json', 'x-identity-token': token, 'x-active-callsign': callsign };
  const get = await fetch('/api/logbook-qsos', { headers, cache: 'no-store' });
  const getBody = await get.json().catch(() => ({}));
  if (!get.ok) throw new Error(getBody.error || 'No se pudo leer el archivo central.');
  const remote = Array.isArray(getBody.records) ? getBody.records as QSO[] : [];
  const local = localRecords.filter((q) => String(q.stationCallsign || callsign).trim().toUpperCase() === callsign)
    .map((q) => ({ ...q, stationCallsign: callsign }));
  const byId = new Map<string, QSO>();
  for (const qso of remote) if (qso?.id) byId.set(qso.id, qso);
  for (const qso of local) {
    if (!qso?.id) continue;
    const current = byId.get(qso.id);
    const localAt = Date.parse((qso as any).syncUpdatedAt || '') || 0;
    const remoteAt = Date.parse((current as any)?.syncUpdatedAt || '') || 0;
    if (!current || !remoteAt || localAt >= remoteAt) byId.set(qso.id, qso);
  }
  const deletedIds = readDeletedIds(callsign);
  const records = Array.from(byId.values()).filter((q) => !deletedIds.includes(q.id));
  const stamped = records.map((q) => ({
    ...q,
    syncUpdatedAt: (q as any).syncUpdatedAt || new Date().toISOString(),
  }));
  for (let offset=0; offset<stamped.length; offset+=100) {
    const post = await fetch('/api/logbook-qsos', {
      method: 'POST', headers,
      body: JSON.stringify({ records: stamped.slice(offset, offset+100), deletedIds: offset === 0 ? deletedIds : [] }),
    });
    const body = await post.json().catch(() => ({}));
    if (!post.ok) throw new Error(body.error || 'No se pudieron guardar los QSO en la nube.');
  }
  if (!stamped.length && deletedIds.length) {
    const post = await fetch('/api/logbook-qsos', { method:'POST', headers, body:JSON.stringify({ records:[], deletedIds }) });
    if (!post.ok) throw new Error('No se pudieron sincronizar los QSO eliminados.');
  }
  try { localStorage.removeItem(tombstoneKey(callsign)); } catch { /* Reintento en próxima sesión si el navegador bloquea el borrado. */ }
  return { records: stamped, deletedIds };
}
