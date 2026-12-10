import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, WifiOff, X, Pencil, Trash2, Save } from 'lucide-react';
import { deliverEqslJob, EQSL_QUEUE_EVENT, listEqslDeliveryJobs, retryPendingEqslJobs, updateEqslDeliveryJob, removeEqslDeliveryJob, EqslDeliveryJob } from '../services/offlineEqslQueue';

export const PendingEqslDeliveries: React.FC = () => {
  const [jobs, setJobs] = useState<EqslDeliveryJob[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<EqslDeliveryJob | null>(null);
  const [dismissedSignature, setDismissedSignature] = useState(() => localStorage.getItem('logbook_eqsl_pending_notice_dismissed') || '');
  const [error, setError] = useState('');
  const jobsSignature = jobs.map(job => job.id).sort().join('|');
  const refresh = useCallback(() => { void listEqslDeliveryJobs().then(setJobs).catch(error => console.warn('Cola eQSL:', error)); }, []);

  useEffect(() => {
    refresh();
    const onQueue = () => refresh();
    const onOnline = () => { void retryPendingEqslJobs().finally(refresh); };
    window.addEventListener(EQSL_QUEUE_EVENT, onQueue);
    window.addEventListener('online', onOnline);
    const timer = window.setTimeout(onOnline, 1200);
    return () => { window.removeEventListener(EQSL_QUEUE_EVENT, onQueue); window.removeEventListener('online', onOnline); window.clearTimeout(timer); };
  }, [refresh]);

  const retry = async (job: EqslDeliveryJob) => {
    setBusy(job.id); setError('');
    try { await deliverEqslJob(job.id, true); } finally { setBusy(null); refresh(); }
  };
  const save = async () => {
    if (!draft) return;
    const required = ['from','to','date','time','band','frequency','mode'] as const;
    const missing = required.filter(key => !String(draft.cardData[key] ?? '').trim());
    if (missing.length) { setError('Completá los campos obligatorios: ' + missing.join(', ')); return; }
    setBusy(draft.id); setError('');
    try {
      const updated = { ...draft, inboxData: { ...draft.inboxData, from: String(draft.cardData.from), to: String(draft.cardData.to), date: String(draft.cardData.date), band: String(draft.cardData.band), mode: String(draft.cardData.mode) } };
      await updateEqslDeliveryJob(updated); setEditing(null); setDraft(null); refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudieron guardar los cambios.'); }
    finally { setBusy(null); }
  };
  const remove = async (job: EqslDeliveryJob) => {
    if (!window.confirm('¿Eliminar este envío pendiente de la cola? No se borrará el QSO ni la eQSL original.')) return;
    setBusy(job.id); setError('');
    try { await removeEqslDeliveryJob(job.id); refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo eliminar el envío.'); }
    finally { setBusy(null); }
  };
  const field = (label: string, key: string) => <label className="block text-xs font-semibold text-slate-700">{label}<input value={String(draft?.cardData[key] ?? '')} onChange={e => setDraft(prev => prev ? { ...prev, cardData: { ...prev.cardData, [key]: e.target.value } } : prev)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900" /></label>;

  if (!jobs.length || dismissedSignature === jobsSignature) return null;
  const attention = jobs.filter(job => job.status === 'needs_confirmation');
  return <section role="status" aria-live="polite" className="mx-3 mb-3 rounded-xl border border-amber-400/50 bg-amber-50 p-3 text-slate-900 shadow-sm">
    <div className="flex items-start justify-between gap-2"><div className="flex items-center gap-2 font-bold text-sm"><AlertTriangle className="h-5 w-5 text-amber-600" /> {jobs.length} eQSL pendiente(s) de entrega</div><button type="button" onClick={() => { localStorage.setItem('logbook_eqsl_pending_notice_dismissed', jobsSignature); setDismissedSignature(jobsSignature); }} aria-label="Cerrar aviso de eQSL pendientes" title="Cerrar aviso" className="shrink-0 rounded-full p-1 text-slate-600 hover:bg-amber-100"><X className="h-5 w-5" /></button></div>
    <p className="mt-1 text-xs text-slate-700">{attention.length ? 'Hay envíos que requieren revisión. Podés corregir sus datos o retirar el envío.' : 'Se conservaron en este dispositivo y se enviarán automáticamente cuando vuelva la conexión.'}</p>
    {error && <p className="mt-2 rounded bg-red-100 p-2 text-xs text-red-800">{error}</p>}
    {!navigator.onLine && <p className="mt-2 flex items-center gap-1 text-xs text-slate-600"><WifiOff className="h-3.5 w-3.5" /> Sin conexión: tus eQSL siguen guardadas.</p>}
    <ul className="mt-2 space-y-2">{jobs.map(job => <li key={job.id} className="rounded-lg bg-white/80 p-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2"><span><strong>{job.inboxData.from}</strong> → <strong>{job.inboxData.to}</strong><span className="block text-slate-600">{job.lastError || (job.status === 'needs_confirmation' ? 'Requiere revisión' : 'Esperando conexión')}</span></span>
      <div className="flex flex-wrap gap-1">
        {job.status === 'needs_confirmation' && <button type="button" disabled={!navigator.onLine || busy === job.id} onClick={() => void retry(job)} className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-2 font-bold text-slate-950 disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5" /> Reintentar</button>}
        <button type="button" onClick={() => { setDraft({ ...job, cardData: { ...job.cardData } }); setEditing(job.id); setError(''); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-2 font-bold"><Pencil className="h-3.5 w-3.5" /> Corregir</button>
        <button type="button" disabled={busy === job.id} onClick={() => void remove(job)} className="inline-flex items-center gap-1 rounded-lg border border-red-300 px-2 py-2 font-bold text-red-700"><Trash2 className="h-3.5 w-3.5" /> Eliminar envío</button>
      </div></div>
      {editing === job.id && draft && <div className="mt-3 grid grid-cols-2 gap-2">
        {field('Indicativo emisor','from')}{field('Indicativo destinatario','to')}{field('Fecha','date')}{field('Hora UTC','time')}{field('Banda','band')}{field('Frecuencia','frequency')}{field('Modo','mode')}{field('RST enviado','rstSent')}{field('RST recibido','rstRcvd')}{field('QTH','qth')}{field('Grid locator','grid')}
        <div className="col-span-2 flex gap-2"><button type="button" disabled={busy === job.id} onClick={() => void save()} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 font-bold text-white"><Save className="h-4 w-4"/> Guardar corrección</button><button type="button" onClick={() => { setEditing(null); setDraft(null); }} className="rounded-lg border px-3 py-2">Cancelar</button></div>
      </div>}
    </li>)}</ul>
  </section>;
};
