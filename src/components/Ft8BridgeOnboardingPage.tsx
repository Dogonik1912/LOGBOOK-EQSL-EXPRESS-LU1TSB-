import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Download, RadioTower, Settings2, Wifi } from 'lucide-react';
import { supabase } from '../services/supabaseClient';

const steps = [
  { title: 'Instalá FT8 Bridge', body: 'Descargá el instalador para Windows 10/11, ejecutalo y aceptá la instalación. Al finalizar, FT8 Bridge se abrirá y esta guía te ayudará a completar la conexión.', icon: Download },
  { title: 'Abrí LogBook', body: 'Iniciá sesión en LOGBOOK eQSL EXPRESS con el indicativo que vas a utilizar para tus contactos FT8. La identidad debe estar validada en el chat de LogBook desde este mismo navegador.', icon: RadioTower },
  { title: 'Vinculá los dos programas', body: 'En el panel FT8 Bridge de LogBook generá un código de vinculación. Escribí ese código en FT8 Bridge dentro de Windows. El código es de un solo uso y vence a los 10 minutos.', icon: CheckCircle2 },
  { title: 'Configurá JTDX o WSJT-X', body: 'En el programa FT8, activá el envío UDP hacia 127.0.0.1, puerto 2237. Mantené FT8 Bridge abierto mientras utilizás JTDX o WSJT-X.', icon: Settings2 },
  { title: 'Realizá un QSO de prueba', body: 'Hacé un contacto FT8 de prueba. Confirmá que FT8 Bridge lo reciba y lo envíe al servidor. Esta página comprobará automáticamente la conexión y la recepción del QSO.', icon: Wifi },
];

type Verification = {
  paired: boolean;
  bridgeConnected: boolean;
  lastSeenAt: string | null;
  lastSyncAt: string | null;
  hasSyncedQso: boolean;
  verified: boolean;
};

export const Ft8BridgeOnboardingPage: React.FC = () => {
  const [step, setStep] = useState(0);
  const [installerReady, setInstallerReady] = useState(false);
  const [installerStarted, setInstallerStarted] = useState(() => localStorage.getItem('ft8_bridge_installer_started') === '1');
  const [verification, setVerification] = useState<Verification | null>(null);
  const [statusMessage, setStatusMessage] = useState('Comprobando la vinculación con LogBook…');

  useEffect(() => {
    let active = true;
    const checkInstaller = async () => {
      if (!supabase) return;
      try {
        const { data, error } = await supabase.storage.from('ft8-bridge-downloads')
          .list('', { search: 'LogBook-FT8-Bridge-Setup-Windows.exe' });
        if (active && !error) setInstallerReady(Boolean(data?.some((file) => file.name === 'LogBook-FT8-Bridge-Setup-Windows.exe')));
      } catch { /* La descarga permanece deshabilitada si no se puede verificar el archivo. */ }
    };
    void checkInstaller();
    const interval = window.setInterval(() => void checkInstaller(), 30000);
    return () => { active = false; window.clearInterval(interval); };
  }, []);

  useEffect(() => {
    let active = true;
    const checkStatus = async () => {
      const callsign = (localStorage.getItem('community_chat_sd') || localStorage.getItem('user_callsign') || '').trim().toUpperCase();
      const identityToken = (localStorage.getItem('community_chat_identity_token') || '').trim();
      if (!callsign || !identityToken) {
        if (active) {
          setVerification(null);
          setStatusMessage('Primero abrí LogBook, iniciá sesión y validá tu indicativo. Después regresá a esta guía.');
        }
        return;
      }
      if (!supabase) {
        if (active) setStatusMessage('La conexión segura con Supabase no está disponible en este momento.');
        return;
      }
      try {
        const { data, error } = await supabase.functions.invoke('ft8-bridge-sync', {
          body: { action: 'status', callsign, identityToken },
        });
        if (error) throw error;
        if (!data?.ok) throw new Error(data?.error || 'No se pudo verificar el estado de FT8 Bridge.');
        if (!active) return;
        const next: Verification = {
          paired: Boolean(data.paired),
          bridgeConnected: Boolean(data.bridgeConnected),
          lastSeenAt: typeof data.lastSeenAt === 'string' ? data.lastSeenAt : null,
          lastSyncAt: typeof data.lastSyncAt === 'string' ? data.lastSyncAt : null,
          hasSyncedQso: Boolean(data.hasSyncedQso),
          verified: Boolean(data.verified),
        };
        setVerification(next);
        setStatusMessage(next.verified
          ? 'Conexión y sincronización real verificadas por el servidor.'
          : !next.paired
            ? 'Todavía no hay un Bridge vinculado a este indicativo.'
            : !next.bridgeConnected
              ? 'Bridge vinculado. Esperando una comunicación reciente desde Windows…'
              : 'Bridge conectado. Esperando que el servidor reciba el primer QSO FT8…');
        if (next.verified) setStep(4);
      } catch (error) {
        if (active) setStatusMessage(error instanceof Error ? error.message : 'No se pudo consultar el estado de sincronización.');
      }
    };
    void checkStatus();
    const interval = window.setInterval(() => void checkStatus(), 10000);
    const onResume = () => void checkStatus();
    window.addEventListener('online', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('online', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, []);

  const current = steps[step];
  const currentTitle = step === 0 && installerStarted ? 'FT8 Bridge ya está instalado' : current.title;
  const currentBody = step === 0 && installerStarted ? 'No necesitás descargar ni instalarlo otra vez. Dejá FT8 Bridge instalado en Windows y continuá con el siguiente paso para vincularlo con LogBook.' : current.body;
  const Icon = current.icon;
  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100">
      <div className="mx-auto max-w-3xl">
        <header className="mb-6 rounded-2xl border border-cyan-400/30 bg-gradient-to-br from-slate-900 to-blue-950 p-6">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-cyan-300">Asistencia de instalación</p>
          <h1 className="mt-2 text-3xl font-black">LOGBOOK FT8 BRIDGE</h1>
          <p className="mt-3 text-sm leading-6 text-slate-300">Conectá JTDX o WSJT-X con LOGBOOK eQSL EXPRESS. Seguí los pasos en orden. La integración solo se confirmará cuando el servidor compruebe una conexión reciente y un QSO recibido.</p>
        </header>

        {verification?.verified ? (
          <section className="rounded-2xl border border-emerald-400/50 bg-emerald-950/60 p-6 text-center shadow-xl" role="status" aria-live="polite">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-300" />
            <h2 className="mt-3 text-xl font-black text-emerald-100">¡Todo listo! FT8 Bridge está conectado y sincronizando con LOGBOOK eQSL EXPRESS. Ya podés disfrutar del sistema integrado.</h2>
            <p className="mt-3 text-sm text-emerald-200">Verificación confirmada por el servidor · {verification.lastSyncAt ? new Date(verification.lastSyncAt).toLocaleString() : 'sin fecha disponible'}</p>
          </section>
        ) : (
          <>
            <section className="mb-4 rounded-xl border border-slate-700 bg-slate-900 p-4">
              <div className="mb-3 flex items-center justify-between text-xs text-slate-400">
                <span>Paso {step + 1} de {steps.length}</span>
                <span>{Math.round(((step + 1) / steps.length) * 100)}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-700">
                <div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: ((step + 1) / steps.length * 100) + '%' }} />
              </div>
              <div className="mt-5 flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-cyan-950 text-cyan-200"><Icon className="h-5 w-5" /></span>
                <h2 className="text-lg font-bold">{currentTitle}</h2>
              </div>
              <p className="mt-4 text-sm leading-6 text-slate-300">{currentBody}</p>
              {step === 0 && !installerStarted && (installerReady
                ? <a href="https://dldbyqdrxprvwgbezixw.supabase.co/storage/v1/object/public/ft8-bridge-downloads/LogBook-FT8-Bridge-Setup-Windows.exe"
                    onClick={() => { localStorage.setItem('ft8_bridge_installer_started', '1'); setInstallerStarted(true); }}
                    className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-sm font-bold text-white hover:bg-cyan-500">
                    <Download className="h-4 w-4" /> Descargar instalador Windows
                  </a>
                : <p className="mt-4 text-sm text-slate-400">La descarga del instalador todavía no está disponible.</p>)}
              {step === 0 && !installerStarted && <button type="button" onClick={() => { localStorage.setItem('ft8_bridge_installer_started', '1'); setInstallerStarted(true); }} className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-emerald-500/60 px-4 py-2 text-sm font-semibold text-emerald-300 hover:bg-emerald-950">Ya tengo FT8 Bridge instalado</button>}
              {step === 0 && installerStarted && <p className="mt-4 text-sm text-emerald-300">Instalación reconocida. No necesitás volver a descargarlo ni instalarlo; continuá con el paso siguiente.</p>}
              {(step === 2 || step === 3) && <a href="/?ft8-bridge=1#ft8-bridge-panel" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-cyan-700 px-4 py-2 text-sm font-bold text-white hover:bg-cyan-600">Abrir el panel de vinculación de LogBook <ArrowRight className="h-4 w-4" /></a>}
              <div className="mt-6 flex items-center justify-between gap-3">
                <button type="button" onClick={() => setStep((value) => Math.max(0, value - 1))} disabled={step === 0} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-600 px-4 py-2 text-sm font-semibold text-slate-200 disabled:opacity-40"><ArrowLeft className="h-4 w-4" /> Anterior</button>
                <button type="button" onClick={() => setStep((value) => Math.min(steps.length - 1, value + 1))} disabled={step === steps.length - 1} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-sm font-bold text-white hover:bg-cyan-500 disabled:opacity-40">Siguiente <ArrowRight className="h-4 w-4" /></button>
              </div>
            </section>
            <section className="rounded-xl border border-slate-700 bg-slate-900 p-4" aria-live="polite">
              <h3 className="font-bold">Comprobación automática</h3>
              <p className="mt-2 text-sm text-slate-300">{statusMessage}</p>
              {verification && <ul className="mt-3 space-y-1 text-xs text-slate-400">
                <li>Vinculado: {verification.paired ? 'Sí' : 'Todavía no'}</li>
                <li>Bridge activo en los últimos 2 minutos: {verification.bridgeConnected ? 'Sí' : 'No'}</li>
                <li>QSO recibido por el servidor: {verification.hasSyncedQso ? 'Sí' : 'No'}</li>
              </ul>}
            </section>
          </>
        )}
        <p className="mt-5 text-center text-xs text-slate-500">LOGBOOK eQSL EXPRESS · Asistencia FT8 Bridge</p>
      </div>
    </main>
  );
};
