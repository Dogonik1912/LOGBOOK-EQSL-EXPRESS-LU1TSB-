import React, { useState } from 'react';
import { Info, X } from 'lucide-react';

type Props = {
  title: string;
  summary: string;
  steps: string[];
  purpose: string;
  highlight?: string;
};

export const InfoHelpButton: React.FC<Props> = ({ title, summary, steps, purpose, highlight }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Información de ${title}`}
        title={`Ayuda: ${title}`}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-400/70 bg-slate-800 text-slate-100 shadow-sm transition hover:border-cyan-300 hover:bg-slate-700 hover:text-cyan-200 focus:outline-none focus:ring-2 focus:ring-cyan-300"
      >
        <Info className="h-[17px] w-[17px]" aria-hidden="true" />
      </button>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-label={`Ayuda de ${title}`} className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-cyan-300/50 bg-slate-950 p-5 text-white shadow-2xl">
            <div className="mb-3 flex items-start justify-between gap-3">
              <h2 className="text-lg font-black text-cyan-200">{title}</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar ayuda" className="rounded-full p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button>
            </div>
            {highlight && <p className="mb-3 rounded-lg border border-emerald-400/40 bg-emerald-950/50 p-3 text-sm font-semibold text-emerald-100">{highlight}</p>}
            <p className="mb-4 text-sm leading-relaxed text-slate-200">{summary}</p>
            <h3 className="mb-2 text-sm font-bold text-white">¿Cómo se utiliza?</h3>
            <ol className="mb-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-200">
              {steps.map((step, index) => <li key={index}>{step}</li>)}
            </ol>
            <h3 className="mb-2 text-sm font-bold text-white">¿Para qué sirve?</h3>
            <p className="text-sm leading-relaxed text-slate-200">{purpose}</p>
            <div className="mt-5 flex justify-end">
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg bg-cyan-800 px-4 py-2 text-sm font-bold text-white hover:bg-cyan-700">Cerrar</button>
            </div>
          </section>
        </div>
      )}
    </>
  );
};
