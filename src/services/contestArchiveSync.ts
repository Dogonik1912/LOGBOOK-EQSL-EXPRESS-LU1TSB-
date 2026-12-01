export interface ContestArchiveRecord {
  id: string;
  name: string;
  type: string;
  finishedAt: string;
  stationCallsign?: string;
  stationType?: 'ham' | '11m';
  updatedAt?: string;
  deletedAt?: string | null;
  config?: Record<string, unknown>;
  qsos?: unknown[];
}

const endpoint = '/api/contest-archives';
const identityToken = () => (localStorage.getItem('community_chat_identity_token') || '').trim();

async function request<T>(method: 'GET' | 'POST', body?: Record<string, unknown>): Promise<T> {
  const token = identityToken();
  if (!token) throw new Error('La identidad de LogBook no está validada en este dispositivo.');
  const response = await fetch(endpoint, {
    method,
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'x-identity-token': token },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result?.ok === false) throw new Error(String(result?.error || 'No se pudo sincronizar el archivo de concursos.'));
  return result as T;
}

export async function fetchContestArchives(): Promise<ContestArchiveRecord[]> {
  const result = await request<{ ok: boolean; logs: ContestArchiveRecord[] }>('GET');
  return Array.isArray(result.logs) ? result.logs : [];
}

export async function saveContestArchives(logs: ContestArchiveRecord[]): Promise<void> {
  if (!logs.length) return;
  await request<{ ok: boolean; saved: number; skipped: number }>('POST', { action: 'upsert', logs });
}

export async function deleteContestArchive(id: string): Promise<void> {
  await request<{ ok: boolean; deletedAt: string }>('POST', { action: 'delete', id });
}
