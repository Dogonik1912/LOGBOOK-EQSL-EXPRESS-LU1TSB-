import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bot, Mic, MicOff, Send, Volume2, VolumeX, X, Loader2 } from 'lucide-react';

type ChatMessage = { role: 'user' | 'assistant'; text: string };
const MAX_QUESTION_CHARS = 300;

function LogBookAssistant({ section }: { section: string }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(true);
  const [recording, setRecording] = useState(false);
  const [notice, setNotice] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const language = typeof window !== 'undefined' ? (localStorage.getItem('app_language') || navigator.language || 'es') : 'es';

  useEffect(() => () => {
    try { recorderRef.current?.stop(); } catch { /* already stopped */ }
    streamRef.current?.getTracks().forEach(track => track.stop());
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
  }, []);

  const getFieldContext = () => {
    const active = document.activeElement as HTMLElement | null;
    if (!active || !['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) return '';
    const label = active.id ? Array.from(document.querySelectorAll('label[for]')).find((item) => (item as HTMLLabelElement).htmlFor === active.id)?.textContent : '';
    return [active.getAttribute('aria-label'), label, active.getAttribute('placeholder')].filter(Boolean).join(' · ').replace(/\s+/g, ' ').slice(0, 180);
  };

  const speak = (text: string) => {
    if (!speaking || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language;
    utterance.rate = 0.96;
    const voices = window.speechSynthesis.getVoices();
    const lang = language.toLowerCase().split(/[-_]/)[0];
    const feminineNames = /\b(ana|anna|ava|carmen|elena|helena|laura|lucia|lucía|monica|mónica|paulina|sabina|samantha|sofia|sofía|victoria|zira|female|woman)\b/i;
    const matchingLanguage = voices.filter(voice => voice.lang.toLowerCase().startsWith(lang));
    const feminineVoice = matchingLanguage.find(voice => feminineNames.test(voice.name))
      || voices.find(voice => voice.lang.toLowerCase().startsWith(lang) && feminineNames.test(voice.name));
    const selectedVoice = feminineVoice || matchingLanguage.find(voice => voice.default) || matchingLanguage[0];
    if (selectedVoice) utterance.voice = selectedVoice;
    window.speechSynthesis.speak(utterance);
  };

  const prepareShortQuestion = async (value: string) => {
    setBusy(true);
    setNotice('Acortando la pregunta para respetar el límite de 300 caracteres…');
    try {
      const response = await fetch('/api/logbook-assistant', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'reformulate', section, language, message: value }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo reformular la pregunta.');
      const question = String(data.question || '').trim().slice(0, MAX_QUESTION_CHARS);
      if (!question) throw new Error('No se pudo preparar una pregunta más breve.');
      setInput(question);
      setNotice('La pregunta fue reformulada a 300 caracteres o menos. Revisala y pulsá Enviar para confirmarla.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'No se pudo reformular la pregunta.');
    } finally {
      setBusy(false);
    }
  };

  const sendText = async (value: string, fromTranscription = false) => {
    const question = value.trim();
    if (!question || (busy && !fromTranscription)) return;
    if (question.length > MAX_QUESTION_CHARS) { await prepareShortQuestion(question); return; }
    setInput('');
    setNotice('');
    const next = [...messages, { role: 'user' as const, text: question }];
    setMessages(next);
    setBusy(true);
    try {
      let learnedContext = '';
      try { learnedContext = localStorage.getItem('logbook_assistant_learnings') || ''; } catch { /* storage unavailable */ }
      const response = await fetch('/api/logbook-assistant', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'chat', section, fieldContext: getFieldContext(), language, message: question, history: messages.slice(-4), learnedContext: learnedContext.slice(-1800) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo obtener una respuesta.');
      const answer = String(data.answer || '').trim();
      if (!answer) throw new Error('El asistente no devolvió una respuesta.');
      setMessages(current => [...current, { role: 'assistant', text: answer }]);
      try {
        const stored = JSON.parse(localStorage.getItem('logbook_assistant_learnings') || '[]');
        const learnings = Array.isArray(stored) ? stored : [];
        learnings.push({ question, answer, section, savedAt: new Date().toISOString() });
        localStorage.setItem('logbook_assistant_learnings', JSON.stringify(learnings.slice(-6)));
      } catch { /* learning history is optional when local storage is unavailable */ }
      speak(answer);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'No se pudo conectar con el asistente.');
    } finally { setBusy(false); }
  };

  const transcribeAudio = async (blob: Blob) => {
    if (!blob.size) { setNotice('No se recibió audio. Probá otra vez.'); return; }
    if (blob.size > 6 * 1024 * 1024) { setNotice('El audio es demasiado largo. Hablá en mensajes más breves.'); return; }
    setBusy(true);
    setNotice('Transcribiendo audio…');
    try {
      const buffer = await blob.arrayBuffer();
      let binary = '';
      new Uint8Array(buffer).forEach(byte => { binary += String.fromCharCode(byte); });
      const audioBase64 = btoa(binary);
      const response = await fetch('/api/logbook-assistant', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'transcribe', audioBase64, mimeType: blob.type || 'audio/webm', language, section, fieldContext: getFieldContext() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo transcribir el audio.');
      const transcript = String(data.transcript || '').trim();
      if (!transcript) throw new Error('No se reconocieron palabras. Intentá hablar un poco más cerca del micrófono.');
      setNotice('');
      await sendText(transcript, true);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'No se pudo procesar el audio.');
      setBusy(false);
    }
  };

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setNotice('Este navegador no permite grabar audio. Podés escribir tu consulta.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      recorderRef.current = recorder;
      recorder.ondataavailable = event => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => { void transcribeAudio(new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })); };
      recorder.start();
      setRecording(true);
      setNotice('Grabando… pulsá el micrófono otra vez para enviar.');
    } catch {
      setNotice('No se pudo acceder al micrófono. Revisá el permiso del navegador.');
    }
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Abrir asistencia de LogBook" title="Asistencia"
        className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-cyan-300/60 bg-slate-800 px-3 py-2 text-xs font-bold text-cyan-100 shadow-sm hover:bg-slate-700">
        <Bot className="h-4 w-4" /> <span>ASISTENCIA</span>
      </button>
      {open && <div className="fixed inset-0 z-[180] flex items-end justify-center bg-black/70 p-2 sm:items-center sm:p-4" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
        <section role="dialog" aria-modal="true" aria-label="Mónica, asistenta virtual de LogBook" className="flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-cyan-300/50 bg-slate-950 text-white shadow-2xl">
          <header className="flex items-center justify-between gap-3 border-b border-slate-700 bg-slate-900 px-4 py-3">
            <div className="flex items-center gap-2"><Bot className="h-5 w-5 text-cyan-300" /><div><h2 className="text-sm font-black text-cyan-100">Mónica · Asistenta LogBook</h2><p className="text-[10px] text-slate-400">Apartado: {section}</p></div></div>
            <button type="button" onClick={() => { setOpen(false); window.speechSynthesis?.cancel(); }} aria-label="Cerrar asistente" className="rounded-lg p-2 text-slate-300 hover:bg-slate-800"><X className="h-5 w-5" /></button>
          </header>
          <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-2">
            <span className="text-[11px] text-slate-400">Consultas por escrito o por voz</span>
            <label className="inline-flex items-center gap-2 text-xs text-slate-200"><input type="checkbox" checked={speaking} onChange={event => { setSpeaking(event.target.checked); if (!event.target.checked) window.speechSynthesis?.cancel(); }} className="accent-cyan-400" /> <Volume2 className="h-4 w-4" /> Leer respuestas</label>
          </div>
          <div className="min-h-40 flex-1 space-y-3 overflow-y-auto px-4 py-3" aria-live="polite">
            {messages.length === 0 && <p className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm text-slate-200">Hola, soy Mónica, ¿en qué puedo ayudarte? Puedo orientarte en LogBook y aprovechar lo aprendido al resolver consultas anteriores. No puedo cambiar la configuración ni realizar tareas administrativas.</p>}
            {messages.map((message, index) => <div key={index} className={message.role === 'user' ? 'ml-8 rounded-xl bg-cyan-950/70 p-3 text-sm text-cyan-50' : 'mr-5 rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm leading-relaxed text-slate-100'}>{message.text}</div>)}
            {busy && <p className="flex items-center gap-2 text-xs text-cyan-200"><Loader2 className="h-4 w-4 animate-spin" /> Procesando consulta…</p>}
          </div>
          {notice && <p role="status" className="border-t border-amber-800/60 bg-amber-950/50 px-4 py-2 text-xs text-amber-200">{notice}</p>}
          <form onSubmit={event => { event.preventDefault(); void sendText(input); }} className="flex items-end gap-2 border-t border-slate-700 bg-slate-900 p-3">
            <button type="button" disabled={busy} onClick={() => void toggleRecording()} aria-label={recording ? 'Finalizar grabación' : 'Grabar consulta'} className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${recording ? 'bg-red-700 text-white' : 'bg-slate-700 text-cyan-100'} disabled:opacity-50`}>{recording ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}</button>
            <div className="min-w-0 flex-1"><textarea value={input} onChange={event => setInput(event.target.value)} rows={2} placeholder="Escribí tu consulta…" className="max-h-28 min-h-11 w-full resize-y rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none" /><p className={'mt-1 text-right text-[10px] ' + (input.length > MAX_QUESTION_CHARS ? 'text-amber-300' : 'text-slate-500')}>{input.length}/300 caracteres</p></div>
            <button type="submit" disabled={busy || !input.trim()} aria-label="Enviar consulta" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-cyan-700 text-white hover:bg-cyan-600 disabled:opacity-40"><Send className="h-5 w-5" /></button>
          </form>
        </section>
      </div>}
    </>
  );
}

export function AssistantMounts() {
  const [mounts, setMounts] = useState<Array<{ host: HTMLElement; section: string }>>([]);
  useEffect(() => {
    const scan = () => {
      const next: Array<{ host: HTMLElement; section: string }> = [];
      document.querySelectorAll<HTMLElement>('.lb-main-section-toggle[aria-expanded="true"]').forEach(toggle => {
        const toggleTitle = (toggle.innerText || toggle.textContent || '').replace(/\\s+/g, ' ').trim();
        // Los paneles principales Libro de Guardia y Archivo de log son DIV,
        // no SECTION: buscarlos por su contenedor real evita perder el montaje.
        // El Calculador abre un diálogo independiente fuera de su contenedor.
        const panel = /CALCULADOR DE DISTANCIA/i.test(toggleTitle)
          ? document.querySelector<HTMLElement>('[role="dialog"][aria-label="Calculador de distancia"]')
          : toggle.closest<HTMLElement>('.lb-main-section-shell') || toggle.closest<HTMLElement>('section');
        if (!panel) return;
        const rows = panel.querySelectorAll<HTMLElement>('.lb-panel-close-row');
        const row = rows[rows.length - 1];
        if (!row) return;
        const closeButton = row.querySelector<HTMLElement>('.lb-panel-close');
        if (!closeButton) return;
        let host = row.querySelector<HTMLElement>(':scope > .lb-assistant-host');
        if (!host) {
          host = document.createElement('div');
          host.className = 'lb-assistant-host shrink-0 flex min-w-0 items-center';
          host.dataset.assistantHost = 'true';
        }
        row.classList.add('flex', 'items-center', 'justify-end', 'gap-2');
        if (host.parentElement !== row || host.nextElementSibling !== closeButton) {
          row.insertBefore(host, closeButton);
        }
        const section = (toggle.innerText || toggle.textContent || 'LogBook').replace(/\\s+/g, ' ').trim().slice(0, 90);
        if (!next.some(item => item.host === host)) next.push({ host, section });
      });
      document.querySelectorAll<HTMLElement>('.lb-assistant-host').forEach(host => {
        if (!next.some(item => item.host === host)) host.remove();
      });
      setMounts(current => current.length === next.length && current.every((item, index) => item.host === next[index]?.host && item.section === next[index]?.section) ? current : next);
    };
    scan();
    const observer = new MutationObserver(scan);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-expanded', 'class'] });
    return () => observer.disconnect();
  }, []);
  return <>{mounts.map((mount, index) => createPortal(<LogBookAssistant section={mount.section} />, mount.host, String(index)))}</>;
}
