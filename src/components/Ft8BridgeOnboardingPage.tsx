import React from 'react';
import { ArrowRight, CheckCircle2, Download, RadioTower, Settings2, Wifi } from 'lucide-react';

const steps = [
  { title: 'Instalá FT8 Bridge', body: 'Descargá el instalador para Windows 10/11, ejecutalo y aceptá la instalación. Al finalizar, FT8 Bridge se abrirá y esta guía te ayudará a completar la conexión.' , icon: Download },
  { title: 'Abrí LogBook', body: 'Iniciá sesión en LOGBOOK eQSL EXPRESS con el indicativo que vas a utilizar para tus contactos FT8. La identidad debe estar validada en el chat de LogBook.', icon: RadioTower },
  { title: 'Vinculá los dos programas', body: 'En el panel FT8 Bridge de LogBook generá un código de vinculación. Escribí ese código en FT8 Bridge dentro de Windows. El código es de un solo uso y vence a los 10 minutos.', icon: CheckCircle2 },
  { title: 'Configurá JTDX o WSJT-X', body: 'En el programa FT8, activá el envío UDP hacia 127.0.0.1, puerto 2237. Mantené FT8 Bridge abierto mientras utilizás JTDX o WSJT-X.', icon: Settings2 },
  { title: 'Comprobá la sincronización', body: 'Realizá un QSO de prueba. Confirmá que FT8 Bridge lo reciba y que LogBook lo importe. Si no aparece, revisá el puerto UDP y el estado de conexión antes de continuar.', icon: Wifi },
];

export const Ft8BridgeOnboardingPage: React.FC = () => {
  const installerUrl = 'https://dldbyqdrxprvwgbezixw.supabase.co/storage/v1/object/public/ft8-bridge-downloads/LogBook-FT8-Bridge-Setup-Windows.exe';
  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100">
      <div className="mx-auto max-w-3xl">
        <header className="mb-8 rounded-2xl border border-cyan-400/30 bg-gradient-to-br from-slate-900 to-blue-950 p-6">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-cyan-300">Asistencia de instalación</p>
          <h1 className="mt-2 text-3xl font-black">LOGBOOK FT8 BRIDGE</h1>
          <p className="mt-3 text-sm leading-6 text-slate-300">Conectá JTDX o WSJT-X con LOGBOOK eQSL EXPRESS. Seguí los pasos en orden; la integración solo se confirmará cuando el servidor compruebe una sincronización real.</p>
        </header>
        <section className="space-y-3">
          {steps.map((step, index) => {
            const Icon = step.icon;
            return <article key={step.title} className="rounded-xl border border-slate-700 bg-slate-900 p-4">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cyan-950 text-sm font-black text-cyan-200">{index + 1}</span>
                <Icon className="h-5 w-5 text-cyan-300" />
                <h2 className="font-bold">{step.title}</h2>
              </div>
              <p className="mt-3 text-sm leading-6 text-slate-300">{step.body}</p>
              {index === 0 && <a href={installerUrl} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-sm font-bold text-white hover:bg-cyan-500">
                <Download className="h-4 w-4" /> Descargar instalador Windows
              </a>}
            </article>;
          })}
        </section>
        <div className="mt-6 rounded-xl border border-amber-400/30 bg-amber-950/30 p-4 text-sm leading-6 text-amber-100">
          <strong>Importante:</strong> no se mostrará el aviso de integración exitosa por completar esta guía. Primero debe confirmarse en el servidor que el Bridge está emparejado, conectado y que una sincronización real fue recibida.
        </div>
        <a href="/#ft8-bridge-panel" className="mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 font-bold text-white hover:bg-emerald-500">
          Abrir LogBook y continuar con la vinculación <ArrowRight className="h-5 w-5" />
        </a>
        <p className="mt-5 text-center text-xs text-slate-500">LOGBOOK eQSL EXPRESS · Asistencia FT8 Bridge</p>
      </div>
    </main>
  );
};
