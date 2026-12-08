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
      const responses = await Promise.all(groups.map(group => readJson('https://celestrak.org/NORAD/elements/gp.php?GROUP=' + group + '&FORMAT=JSON')));
      const satellites: Array<Record<string, any>> = responses.flatMap(data => Array.isArray(data) ? data : []);
      const unique = Array.from(new Map(satellites.filter(s => Number(s.NORAD_CAT_ID) > 0).map(s => [Number(s.NORAD_CAT_ID), s])).values());
      return res.status(200).json({
        satellites: unique.map(s => ({ name: String(s.OBJECT_NAME || 'SATÉLITE SIN NOMBRE'), norad: Number(s.NORAD_CAT_ID), omm: s })),
        source: 'CelesTrak OMM JSON',
        fetchedAt: new Date().toISOString()
      });
    }
    if (action === 'detail') {
      const norad = Number(req.query?.norad);
      if (!Number.isInteger(norad) || norad < 1 || norad > 999999999) return res.status(400).json({ error: 'Identificador NORAD no válido.' });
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
