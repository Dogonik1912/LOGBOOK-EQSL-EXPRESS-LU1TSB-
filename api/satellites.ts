type Req = { method?: string; query?: Record<string, any> };
type Res = { setHeader(name: string, value: string): void; status(code: number): Res; json(value: unknown): void };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
async function readJson(url: string) {
  const response = await fetch(url, { headers: { 'User-Agent': 'LogBook-eQSL-Express-SATELITAL/1.0', Accept: 'application/json' } });
  if (!response.ok) throw new Error('Fuente satelital respondió HTTP ' + response.status);
  return response.json();
}
export default async function handler(req: Req, res: Res) {
  Object.entries(CORS).forEach(([key, value]) => res.setHeader(key, value));
  res.setHeader('Cache-Control', 'public, s-maxage=7200, stale-while-revalidate=3600');
  if (req.method === 'OPTIONS') return res.status(204).json({});
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método no permitido.' });
  const action = String(req.query?.action || 'list');
  try {
    if (action === 'list') {
      const groups = ['amateur', 'stations'];
      const responses = await Promise.all(groups.map(async group => {
        const url = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=' + group + '&FORMAT=TLE';
        const response = await fetch(url, { headers: { 'User-Agent': 'LogBook-eQSL-Express-SATELITAL/1.0' } });
        if (!response.ok) throw new Error('CelesTrak ' + group + ': HTTP ' + response.status);
        return response.text();
      }));
      const satellites: Array<{ name: string; line1: string; line2: string; norad: number }> = [];
      for (const raw of responses) {
        const lines = raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        for (let i = 0; i + 2 < lines.length; i++) {
          if (lines[i + 1].startsWith('1 ') && lines[i + 2].startsWith('2 ')) {
            const norad = Number(lines[i + 1].slice(2, 7));
            if (Number.isFinite(norad)) satellites.push({ name: lines[i].replace(/^0\s*/, '').trim(), line1: lines[i + 1], line2: lines[i + 2], norad });
            i += 2;
          }
        }
      }
      const unique = Array.from(new Map(satellites.map(s => [s.norad, s])).values());
      return res.status(200).json({ satellites: unique, source: 'CelesTrak', fetchedAt: new Date().toISOString() });
    }
    if (action === 'detail') {
      const norad = Number(req.query?.norad);
      if (!Number.isInteger(norad) || norad < 1 || norad > 99999) return res.status(400).json({ error: 'Identificador NORAD no válido.' });
      const [satellites, transmitters] = await Promise.all([
        readJson('https://db.satnogs.org/api/satellites/?norad_cat_id=' + norad + '&format=json'),
        readJson('https://db.satnogs.org/api/transmitters/?satellite__norad_cat_id=' + norad + '&format=json'),
      ]);
      return res.status(200).json({ satellite: Array.isArray(satellites) ? satellites[0] || null : null, transmitters: Array.isArray(transmitters) ? transmitters : [], source: 'SatNOGS DB · CC BY-SA 4.0' });
    }
    return res.status(400).json({ error: 'Acción desconocida.' });
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : 'No se pudo consultar el catálogo satelital.' });
  }
}
