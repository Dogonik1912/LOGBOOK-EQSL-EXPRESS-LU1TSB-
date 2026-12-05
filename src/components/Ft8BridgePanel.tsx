import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Link2, RefreshCw, RadioTower } from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import type { QSO } from '../types';

interface Ft8BridgePanelProps {
  onImportQsos: (qsos: QSO[]) => number;
}

function getLogBookIdentity() {
  const callsign = (localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || localStorage.getItem('user_callsign') || '').trim().toUpperCase();
  const identityToken = (localStorage.getItem('community_chat_identity_token') || '').trim();
  return { callsign, identityToken };
}

export const Ft8BridgePanel: React.FC<Ft8BridgePanelProps> = ({ onImportQsos }) => {
  const [pairCode, setPairCode] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [pullBusy, setPullBusy] = useState(false);
  const [status, setStatus] = useState('Preparado para vincular LogBook FT8 Bridge.');
  const isMobileDevice = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const isWindowsDevice = /Windows NT/i.test(navigator.userAgent);
  const panelRef = useRef<HTMLDetailsElement | null>(null);

  useEffect(() => {
    const revealPanelFromLink = () => {
      if (window.location.hash !== '#ft8-bridge-panel') return;
      const panel = panelRef.current;
      if (!panel) return;
      panel.open = true;
      panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
      panel.classList.add('ring-4', 'ring-amber-300', 'bg-amber-950', 'shadow-2xl', 'animate-pulse');
      window.setTimeout(() => {
        panel.classList.remove('ring-4', 'ring-amber-300', 'bg-amber-950', 'shadow-2xl', 'animate-pulse');
      }, 6500);
      const summary = panel.querySelector('summary');
      if (summary instanceof HTMLElement) summary.focus({ preventScroll: true });
    };
    const frame = window.requestAnimationFrame(revealPanelFromLink);
    window.addEventListener('hashchange', revealPanelFromLink);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('hashchange', revealPanelFromLink);
    };
  }, []);

  const createPairCode = async () => {
    if (!supabase) {
      setStatus('La conexión segura con el servidor no está configurada.');
      return;
    }
    const { callsign, identityToken } = getLogBookIdentity();
    if (!callsign || !identityToken) {
      setStatus('Primero registra y valida tu identidad en el chat de LogBook desde este dispositivo.');
      return;
    }
    setBusy(true);
    setPairCode('');
    setExpiresAt('');
    setStatus('Solicitando un código seguro al servidor…');
    try {
      const { data, error } = await supabase.functions.invoke('ft8-bridge-sync', {
        body: { action: 'create_pair_code', callsign, identityToken },
      });
      if (error) throw new Error(`No se pudo contactar con el servicio de vinculación: ${error.message}`);
      if (!data?.ok || typeof data.code !== 'string') throw new Error(data?.error === 'identity_not_verified' ? 'La identidad de este navegador no está validada. Abrí el chat de LogBook, comprobá tu indicativo y volvé a intentarlo.' : (data?.error || 'El servidor no pudo generar el código.'));
      setPairCode(data.code);
      setExpiresAt(typeof data.expiresAt === 'string' ? new Date(data.expiresAt).toLocaleTimeString() : '');
      setStatus(`Código de vinculación generado para ${data.callsign}. Úsalo una sola vez en FT8 Bridge.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Error inesperado al generar el código. Volvé a intentarlo.');
    } finally {
      setBusy(false);
    }
  };

  const pullInProgress = useRef(false);
  const pullQsos = useCallback(async (showProgress = false) => {
    if (pullInProgress.current) return;
    if (!supabase) {
      if (showProgress) setStatus('No se pudo conectar con el servicio de LogBook FT8 Bridge. Verificá la conexión e intentá nuevamente.');
      return;
    }
    const { callsign, identityToken } = getLogBookIdentity();
    if (!callsign || !identityToken) {
      if (showProgress) setStatus('No encontramos la identidad validada en este navegador. Abrí el chat de LogBook, verificá tu indicativo y volvé a pulsar «Actualizar QSOs».');
      return;
    }

    pullInProgress.current = true;
    setPullBusy(true);
    if (showProgress) setStatus('Consultando en el servidor los QSOs recibidos desde FT8 Bridge…');
    try {
      const rows: Array<{ payload?: unknown }> = [];
      let offset = 0;
      let pages = 0;
      while (true) {
        const { data, error } = await supabase.functions.invoke('ft8-bridge-sync', {
          body: { action: 'pull', callsign, identityToken, offset },
        });
        if (error) throw error;
        if (!data?.ok || !Array.isArray(data.records)) throw new Error(data?.error || 'El servidor no pudo devolver los QSOs FT8. Volvé a intentarlo.');
        rows.push(...data.records);
        pages += 1;
        if (data.nextOffset === null || data.nextOffset === undefined) break;
        if (!Number.isInteger(data.nextOffset) || data.nextOffset <= offset || pages >= 1000)
          throw new Error('La consulta de QSOs FT8 no avanzó correctamente.');
        offset = data.nextOffset;
      }
      const qsos = rows
        .map((row) => row?.payload)
        .filter((item: unknown): item is QSO => Boolean(item && typeof item === 'object'
          && typeof (item as QSO).id === 'string'
          && typeof (item as QSO).callsign === 'string'
          && typeof (item as QSO).date === 'string'
          && typeof (item as QSO).time === 'string'));
      const added = onImportQsos(qsos);
      if (qsos.length === 0) {
        setStatus('Consulta completada: el servidor no tiene QSOs recibidos para este indicativo.');
      } else if (added === 0) {
        setStatus(`Consulta completada: el servidor devolvió ${qsos.length} QSO(s), pero ya estaban cargados en tu LogBook. No había registros nuevos.`);
      } else {
        setStatus(`Sincronización completada: ${added} QSO(s) nuevo(s) importado(s) desde FT8 Bridge.`);
      }
    } catch (error) {
      setStatus(error instanceof Error ? `No se pudo actualizar el libro de guardia: ${error.message}` : 'No se pudo actualizar el libro de guardia. Volvé a intentarlo.');
    } finally {
      pullInProgress.current = false;
      setPullBusy(false);
    }
  }, [onImportQsos]);

  useEffect(() => {
    void pullQsos();
    const onResume = () => { void pullQsos(); };
    const interval = window.setInterval(() => { void pullQsos(); }, 30000);
    window.addEventListener('logbook-app-resumed', onResume);
    window.addEventListener('online', onResume);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('logbook-app-resumed', onResume);
      window.removeEventListener('online', onResume);
    };
  }, [pullQsos]);

  const copyCode = () => {
    if (!pairCode) return;
    if (isMobileDevice) {
      setStatus('Este código debe introducirse en FT8 Bridge abierto en tu PC con Windows. No hace falta copiarlo por WhatsApp: mirá el código en este teléfono y escribilo en la computadora.');
      return;
    }
    if (!isWindowsDevice) {
      setStatus('FT8 Bridge solo funciona en una PC con Windows. Abrí LogBook desde esa computadora para completar la vinculación.');
      return;
    }
    const handoffUrl = `logbookft8bridge://pair?code=${encodeURIComponent(pairCode)}`;
    setStatus('Abriendo FT8 Bridge en esta PC con Windows para completar la vinculación…');
    window.location.href = handoffUrl;
  };

  return (
    <details ref={panelRef} id="ft8-bridge-panel" className="mb-4 rounded-xl border border-slate-700 bg-slate-950 p-3 space-y-3 scroll-mt-4 transition-shadow duration-300">
      <summary className="cursor-pointer list-none text-sm font-semibold text-white">LOGBOOK FT8 BRIDGE</summary>
      <div className="space-y-3 rounded-lg border border-slate-800 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <RadioTower className="h-5 w-5 text-cyan-700" aria-hidden="true" />
          <div>
            <h2 id="ft8-bridge-title" className="font-bold text-slate-900">LogBook FT8 Bridge</h2>
            <p className="text-xs text-slate-600">Abre el programa Windows y mantiene activa la recepción UDP y la sincronización de QSOs.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {isWindowsDevice && (
            <a href="logbookft8bridge://open" onClick={() => setStatus('Solicitando la apertura de FT8 Bridge. Si Windows lo pregunta, autorizá abrir LogBook FT8 Bridge. Si ya está abierto, continuará escuchando UDP y sincronizando.')}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-emerald-400 bg-emerald-950 px-3 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-900">
              <RadioTower className="h-4 w-4" /> Abrir / reactivar FT8 Bridge
            </a>
          )}
          <button type="button" onClick={() => void createPairCode()} disabled={busy || pullBusy}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-cyan-800 px-3 py-2 text-xs font-bold text-white hover:bg-cyan-700 disabled:opacity-50">
            <Link2 className="h-4 w-4" /> Generar código de vinculación
          </button>
          <button type="button" onClick={() => void pullQsos(true)} disabled={busy || pullBusy}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${pullBusy ? 'animate-spin' : ''}`} /> {pullBusy ? 'Consultando…' : 'Actualizar QSOs'}
          </button>
        </div>
      </div>
      {pairCode && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-cyan-50 p-3">
          <span className="font-mono text-2xl font-black tracking-[0.18em] text-cyan-950">{pairCode}</span>
          {isWindowsDevice ? (
            <button type="button" onClick={() => void copyCode()} className="inline-flex min-h-9 items-center gap-1 rounded-md border border-cyan-800/30 bg-white px-3 text-xs font-bold text-cyan-900">
              <Copy className="h-4 w-4" /> Vincular automáticamente en esta PC
            </button>
          ) : isMobileDevice ? (
            <p className="w-full text-sm font-semibold leading-5 text-cyan-950">¡Importante! Estás en el celular. Este código debés escribirlo en FT8 Bridge abierto en tu PC con Windows. No lo pegues en el teléfono ni intentes abrir el programa desde aquí.</p>
          ) : (
            <p className="w-full text-sm font-semibold leading-5 text-cyan-950">FT8 Bridge es exclusivo para PC con Windows. Abrí LogBook desde esa PC para vincular automáticamente.</p>
          )}
          <span className="text-xs text-cyan-900">Vence a las {expiresAt || 'en 10 minutos'} · uso único</span>
        </div>
      )}
      
      <p className="mt-2 text-xs text-slate-300" role="status" aria-live="polite">{status}</p>
      <p className="text-xs leading-5 text-slate-400">Asistencia: <a href="/ft8-bridge" className="font-semibold text-cyan-300 underline">instrucciones de instalación, vinculación y configuración paso a paso</a>.</p>
      </div>
    </details>
  );
};
