import handleEqslShare from '../lib/eqsl-share-handler.js';
import handleAssistant from '../lib/logbook-assistant-handler.js';
import handlePatentShare from '../lib/patent-share-handler.js';
import handleLiveSpotSync from '../lib/live-spot-sync-handler.js';

export default async function handler(req: any, res: any) {
  const route = String(req.query?.__route || '');
  if (route === 'eqsl-share') return handleEqslShare(req, res);
  if (route === 'live-spot-sync') return handleLiveSpotSync(req, res);
  if (route === 'eqsl-inbox') {
    req.query = { ...req.query, __route: 'inbox' };
    return handleEqslShare(req, res);
  }
  if (route === 'assistant') {
    req.query = { ...req.query, __route: '' };
    return handleAssistant(req, res);
  }
  if (route === 'llota-references') {
    req.query = { ...req.query, __route: 'llota-references' };
    return handleAssistant(req, res);
  }
  if (route === 'patent-share') return handlePatentShare(req, res);
  res.setHeader('Allow', 'GET, POST');
  return res.status(404).json({ error: 'Ruta API no encontrada.' });
}
