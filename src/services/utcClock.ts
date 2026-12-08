let utcOffsetMs = 0;
export const getUtcNow = (): Date => new Date(Date.now() + utcOffsetMs);
export const syncUtcClock = async (): Promise<boolean> => {
  const startedAt = Date.now();
  try {
    const response = await fetch('/api/utc-time?ts=' + startedAt, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } });
    if (!response.ok) return false;
    const payload = await response.json();
    const serverUtcMs = Number(payload?.utcMs);
    const receivedAt = Date.now();
    if (!Number.isFinite(serverUtcMs) || serverUtcMs < 1) return false;
    utcOffsetMs = serverUtcMs - Math.round((startedAt + receivedAt) / 2);
    return true;
  } catch { return false; }
};
