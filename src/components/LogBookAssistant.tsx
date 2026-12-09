import { assistantAppMap } from '../generated/assistant-app-map';
import React, { useEffect, useRef, useState } from 'react';
import { Bot, Mic, MicOff, Send, X, Loader2, Trash2, Minus } from 'lucide-react';
import { supabase } from '../services/supabaseClient';

type ChatMessage = { id: string; role: 'user' | 'assistant'; text: string; createdAt: string };
type AssistantLearning = { id: string; question: string; answer: string; section: string; savedAt: string };
const MAX_QUESTION_CHARS = 300;

export function LogBookAssistant({ section }: { section: string }) {
  const [open, setOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [buttonSeen, setButtonSeen] = useState(() => {
    const callsign = (localStorage.getItem('community_chat_sd') || localStorage.getItem('user_callsign') || 'device').trim().toUpperCase();
    return localStorage.getItem('logbook_assistant_button_seen_v1:' + callsign) === '1';
  });
  const markAssistantButtonSeen = () => {
    const callsign = (localStorage.getItem('community_chat_sd') || localStorage.getItem('user_callsign') || 'device').trim().toUpperCase();
    try { localStorage.setItem('logbook_assistant_button_seen_v1:' + callsign, '1'); } catch { /* La preferencia permanece en memoria durante esta sesión. */ }
    setButtonSeen(true);
  };
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('logbook_assistant_messages') || '[]');
      return Array.isArray(saved) ? saved.filter(item => item && (item.role === 'user' || item.role === 'assistant') && typeof item.text === 'string').slice(-40).map(item => ({ id: String(item.id || crypto.randomUUID()), role: item.role, text: item.text, createdAt: String(item.createdAt || new Date().toISOString()) })) : [];
    } catch { return []; }
  });
  const [memorySyncStatus, setMemorySyncStatus] = useState<'local' | 'syncing' | 'synced'>('local');
  const memorySyncGenerationRef = useRef(0);
  const getAssistantClearMarkerKey = () => 'logbook_assistant_history_cleared_v1:' + (getValidatedIdentity().callsign || 'device');
  const [learnings, setLearnings] = useState<AssistantLearning[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('logbook_assistant_learnings') || '[]');
      return Array.isArray(saved) ? saved.filter(item => item && typeof item.id === 'string' && typeof item.question === 'string' && typeof item.answer === 'string').slice(-6) : [];
    } catch { return []; }
  });
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [notice, setNotice] = useState('');
  const [guidedMode, setGuidedMode] = useState(false);
  const [guidedTask, setGuidedTask] = useState('');
  const [guidedStep, setGuidedStep] = useState(0);
  const [guidedTarget, setGuidedTarget] = useState<{ key: string; instruction: string; event: 'input' | 'change' | 'click' } | null>(null);
  const avatarVideoRef = useRef<HTMLVideoElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const language = typeof window !== 'undefined' ? (localStorage.getItem('app_language') || navigator.language || 'es') : 'es';

  const getValidatedIdentity = () => ({
    callsign: (localStorage.getItem('community_chat_sd') || localStorage.getItem('user_callsign') || '').trim().toUpperCase(),
    token: (localStorage.getItem('community_chat_identity_token') || '').trim(),
  });

  const saveLocalAssistantCopy = (nextMessages: ChatMessage[], nextLearnings: AssistantLearning[]) => {
    try {
      localStorage.setItem('logbook_assistant_messages', JSON.stringify(nextMessages.slice(-40)));
      localStorage.setItem('logbook_assistant_learnings', JSON.stringify(nextLearnings.slice(-6)));
    } catch { /* La copia remota sigue siendo la fuente compartida entre dispositivos. */ }
  };

  const loadSharedAssistantMemory = async () => {
    if (!supabase || !navigator.onLine) { setMemorySyncStatus('local'); return; }
    const identity = getValidatedIdentity();
    if (!identity.callsign || !identity.token) { setMemorySyncStatus('local'); return; }
    const syncGeneration = memorySyncGenerationRef.current;
    if (localStorage.getItem(getAssistantClearMarkerKey())) {
      setMessages([]);
      setLearnings([]);
      const cleared = await saveSharedAssistantMemory([], []);
      if (cleared) {
        try { localStorage.removeItem(getAssistantClearMarkerKey()); } catch { /* Se reintentará en la próxima sincronización. */ }
      }
      return;
    }
    setMemorySyncStatus('syncing');
    try {
      const { data, error } = await supabase.rpc('logbook_assistant_memory_get', {
        p_callsign: identity.callsign,
        p_token: identity.token,
      });
      if (syncGeneration !== memorySyncGenerationRef.current) return;
      if (error || !data?.ok) { setMemorySyncStatus('local'); return; }
      const sharedMessages = Array.isArray(data.messages) ? data.messages
        .filter((item: any) => item && (item.role === 'user' || item.role === 'assistant') && typeof item.text === 'string')
        .map((item: any) => ({ id: String(item.id || crypto.randomUUID()), role: item.role, text: String(item.text), createdAt: String(item.createdAt || new Date().toISOString()) })) as ChatMessage[] : [];
      const localMessages = (() => { try { const saved = JSON.parse(localStorage.getItem('logbook_assistant_messages') || '[]'); return Array.isArray(saved) ? saved.filter((item: any) => item && (item.role === 'user' || item.role === 'assistant') && typeof item.text === 'string').map((item: any) => ({ id: String(item.id || crypto.randomUUID()), role: item.role, text: String(item.text), createdAt: String(item.createdAt || new Date().toISOString()) })) as ChatMessage[] : []; } catch { return []; } })();
      const mergedMessages = [...new Map([...sharedMessages, ...localMessages].map(item => [item.id, item])).values()]
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-40);
      const sharedLearnings = Array.isArray(data.learnings) ? data.learnings
        .filter((item: any) => item && typeof item.id === 'string' && typeof item.question === 'string' && typeof item.answer === 'string') as AssistantLearning[] : [];
      const localLearnings = (() => { try { const saved = JSON.parse(localStorage.getItem('logbook_assistant_learnings') || '[]'); return Array.isArray(saved) ? saved.filter((item: any) => item && typeof item.id === 'string' && typeof item.question === 'string' && typeof item.answer === 'string') as AssistantLearning[] : []; } catch { return []; } })();
      const mergedLearnings = [...new Map([...sharedLearnings, ...localLearnings].map(item => [item.id, item])).values()]
        .sort((a, b) => a.savedAt.localeCompare(b.savedAt)).slice(-6);
      setMessages(mergedMessages);
      setLearnings(mergedLearnings);
      saveLocalAssistantCopy(mergedMessages, mergedLearnings);
      setMemorySyncStatus('synced');
      const hasUnsyncedMessages = mergedMessages.some(item => !sharedMessages.some(remote => remote.id === item.id));
      const hasUnsyncedLearnings = mergedLearnings.some(item => !sharedLearnings.some(remote => remote.id === item.id));
      if (hasUnsyncedMessages || hasUnsyncedLearnings) {
        void saveSharedAssistantMemory(mergedMessages, mergedLearnings);
      }
    } catch (error) {
      setMemorySyncStatus('local');
      console.warn('No se pudo sincronizar ahora la memoria de Mónica:', error);
    }
  };

  const saveSharedAssistantMemory = async (nextMessages: ChatMessage[], nextLearnings: AssistantLearning[]) => {
    saveLocalAssistantCopy(nextMessages, nextLearnings);
    if (!supabase || !navigator.onLine) { setMemorySyncStatus('local'); return false; }
    const identity = getValidatedIdentity();
    if (!identity.callsign || !identity.token) { setMemorySyncStatus('local'); return false; }
    setMemorySyncStatus('syncing');
    try {
      const { data, error } = await supabase.rpc('logbook_assistant_memory_save', {
        p_callsign: identity.callsign,
        p_token: identity.token,
        p_messages: nextMessages.slice(-40),
        p_learnings: nextLearnings.slice(-6),
      });
      if (error || !data?.ok) {
        setMemorySyncStatus('local');
        console.warn('No se pudo guardar la memoria compartida de Mónica:', error || data?.reason);
        return false;
      }
      setMemorySyncStatus('synced');
      return true;
    } catch (error) {
      setMemorySyncStatus('local');
      console.warn('No se pudo guardar la memoria compartida de Mónica:', error);
      return false;
    }
  };

  useEffect(() => {
    if (!open) return;
    let active = true;
    const sync = async () => { if (active) await loadSharedAssistantMemory(); };
    const handleVisibility = () => { if (document.visibilityState === 'visible') void sync(); };
    void sync();
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      active = false;
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [open]);

  useEffect(() => () => {
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      try { if (recorder.state !== 'inactive') recorder.stop(); } catch { /* already stopped */ }
    }
    streamRef.current?.getTracks().forEach(track => track.stop());
    if (open && typeof window !== 'undefined') window.speechSynthesis?.cancel();
  }, [open]);

  useEffect(() => {
    const video = avatarVideoRef.current;
    if (!video) return;
    if (open && isSpeaking) {
      if (video.ended) video.currentTime = 0;
      void video.play().catch(() => { /* El audio de Mónica sigue funcionando aunque el navegador bloquee el vídeo. */ });
    } else {
      video.pause();
      if (video.currentTime > 0) video.currentTime = 0;
    }
  }, [open, isSpeaking]);

  const clearAssistantHistory = async () => {
    if (!window.confirm('¿Borrar toda la conversación y los aprendizajes de Mónica?')) return;
    setBusy(true);
    memorySyncGenerationRef.current += 1;
    try { localStorage.setItem(getAssistantClearMarkerKey(), new Date().toISOString()); } catch { /* La limpieza local se mantiene; se reintentará si se puede persistir. */ }
    setNotice('');
    setInput('');
    setGuidedMode(false);
    setGuidedTask('');
    setGuidedStep(0);
    setGuidedTarget(null);
    setIsSpeaking(false);
    window.speechSynthesis?.cancel();
    setMessages([]);
    setLearnings([]);
    const saved = await saveSharedAssistantMemory([], []);
    if (saved) {
      try { localStorage.removeItem(getAssistantClearMarkerKey()); } catch { /* La próxima sincronización volverá a confirmar el borrado. */ }
    }
    setMemorySyncStatus(saved ? 'synced' : 'local');
    setBusy(false);
  };

  const getFieldContext = () => {
    const active = document.activeElement as HTMLElement | null;
    if (!active || !['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) return '';
    const label = active.id ? Array.from(document.querySelectorAll('label[for]')).find((item) => (item as HTMLLabelElement).htmlFor === active.id)?.textContent : '';
    return [active.getAttribute('aria-label'), label, active.getAttribute('placeholder')].filter(Boolean).join(' · ').replace(/\s+/g, ' ').slice(0, 180);
  };

  // Lee la interfaz realmente visible, sin recoger valores privados ni pulsar controles.
  // Esto permite a Mónica adaptarse a secciones y botones existentes sin enseñar cada recorrido a mano.
  const getLiveUiContext = () => {
    const visible = (element: Element) => {
      const node = element as HTMLElement;
      const style = window.getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    const clean = (value: string | null | undefined) => (value || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    const headings = Array.from(document.querySelectorAll('h1,h2,h3,[role="heading"]'))
      .filter(visible).map(node => clean(node.textContent)).filter(Boolean).slice(-18);
    const describeControl = (node: Element) => {
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();
      const text = clean(el.innerText || el.textContent);
      const labelNode = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
      const label = clean(labelNode?.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || (el as HTMLInputElement).placeholder);
      const type = clean(el.getAttribute('type'));
      const expanded = el.getAttribute('aria-expanded');
      const disabled = (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true';
      const target = clean(el.getAttribute('data-assistant-target'));
      const order = clean(el.getAttribute('data-assistant-guided-order'));
      const selected = el instanceof HTMLSelectElement ? clean(el.selectedOptions[0]?.textContent) : '';
      const filled = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? Boolean(el.value.trim()) : false;
      return [tag, type, label || text, selected ? 'selected=' + selected : '', filled ? 'completed' : '', order ? 'step=' + order : '', expanded ? 'expanded=' + expanded : '', disabled ? 'disabled' : '', target ? 'target=' + target : ''].filter(Boolean).join(': ');
    };
    const controls = Array.from(document.querySelectorAll('button,[role="button"],a[href],input,select,textarea,[role="tab"],[role="menuitem"]'))
      .filter(visible).map(describeControl).filter(Boolean).slice(-70);
    // Los campos de formularios se enumeran aparte y en orden DOM; esto permite continuar
    // por el siguiente campo pendiente sin depender de que el modelo recuerde nombres de botones.
    const formControls = Array.from(document.querySelectorAll('input:not([type="hidden"]),select,textarea'))
      .filter(visible).map(describeControl).filter(Boolean).slice(0, 35);
    return ('Títulos visibles: ' + headings.join(' | ') + '\nCampos de formulario visibles en orden: ' + (formControls.join(' | ') || 'ninguno') + '\nControles visibles (solo lectura): ' + controls.join(' | ')).slice(0, 9500);
  };

  // Recupera módulos de toda la aplicación según la consulta, en vez de enviar siempre
  // el mismo fragmento inicial del mapa (que dejaba fuera apartados posteriores).
  const getRelevantAssistantMap = (question: string) => {
    const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const stopWords = new Set(['como','para','quiero','puedo','hacer','donde','esta','este','eso','una','uno','del','las','los','por','que','con','sin','desde','sobre','ayuda','app','logbook']);
    const tokens = [...new Set(normalize(question + ' ' + section).match(/[a-z0-9]{3,}/g) || [])].filter(token => !stopWords.has(token));
    const lines = assistantAppMap.split('\n');
    const fixed = lines.filter(line => /^(MAPA FUNCIONAL|Inventario:|Accesos a la asistencia|Regla:)/.test(line));
    const entries = lines.filter(line => line.includes(' [') && line.includes(' | '));
    const ranked = entries.map((line, index) => {
      const normalizedLine = normalize(line);
      let score = 0;
      for (const token of tokens) {
        if (normalizedLine.includes(token)) score += token.length >= 7 ? 4 : 2;
      }
      const sectionTokens = normalize(section).match(/[a-z0-9]{3,}/g) || [];
      if (sectionTokens.some(token => normalizedLine.includes(token))) score += 3;
      return { line, score, index };
    }).filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, 18);
    const selected = ranked.map(item => item.line);
    const context = [
      ...fixed,
      'MÓDULOS MÁS RELACIONADOS CON LA CONSULTA ACTUAL (recuperados del inventario completo):',
      ...(selected.length ? selected : entries.slice(0, 8)),
      'El inventario completo se analiza en cada consulta; estos son los nodos priorizados para esta pregunta.'
    ].join('\n');
    return context.slice(0, 17500);
  };

  // La voz recibe una versión fonética separada: nunca modifica el texto visible ni los valores guardados.
  const normalizeTechnicalSpeech = (value: string, languageCode: string) => {
    const lang = languageCode.toLowerCase().replace('_', '-').split('-')[0];
    const pronunciations: Record<string, Record<string, string>> = {
      es: { DIGITALVOICE: 'digital voice', FT8: 'efe te ocho', ADIF: 'a dif', FREEDV: 'free de vi', JTDX: 'ye te de equis', 'WSJT-X': 'doble u ese jota te equis' },
      en: { DIGITALVOICE: 'digital voice', FT8: 'F T eight', ADIF: 'A diff', FREEDV: 'free D V', JTDX: 'J T D X', 'WSJT-X': 'W S J T X' },
      pt: { DIGITALVOICE: 'digital voice', FT8: 'efe tê oito', ADIF: 'a dif', FREEDV: 'free dê vê', JTDX: 'jota tê dê xis' },
      fr: { DIGITALVOICE: 'digital voice', FT8: 'effe té huit', ADIF: 'a dif', FREEDV: 'free dé vé' },
      de: { DIGITALVOICE: 'digital voice', FT8: 'eff te acht', ADIF: 'a dif', FREEDV: 'free dee fau' },
    };
    const dictionary = pronunciations[lang] || pronunciations.en;
    return Object.entries(dictionary).sort((a, b) => b[0].length - a[0].length)
      .reduce((spokenText, [term, spoken]) => spokenText.replace(new RegExp('\\b' + term + '\\b', 'gi'), spoken), value);
  };

  const speechLanguageTags: Record<string, string> = {
    es: 'es-ES', en: 'en-US', pt: 'pt-PT', 'pt-br': 'pt-BR', fr: 'fr-FR',
    de: 'de-DE', it: 'it-IT', nl: 'nl-NL', pl: 'pl-PL', ru: 'ru-RU',
    uk: 'uk-UA', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', ar: 'ar-SA',
    hi: 'hi-IN', tr: 'tr-TR', sv: 'sv-SE', no: 'nb-NO', da: 'da-DK',
    fi: 'fi-FI', cs: 'cs-CZ', el: 'el-GR', ro: 'ro-RO', hu: 'hu-HU',
    id: 'id-ID', th: 'th-TH',
  };

  const speak = async (message: ChatMessage | string) => {
    // La voz reproduce el texto mostrado, dividido en un máximo de tres tramos consecutivos.
    setIsSpeaking(false);
    if (!('speechSynthesis' in window)) {
      setNotice('Este dispositivo no dispone de voz sintetizada. Podés leer la respuesta de Mónica en pantalla.');
      return;
    }
    const synthesis = window.speechSynthesis;
    synthesis.cancel();
    // En Android/Chrome la lista de voces puede llegar después de abrir la app.
    let voices = synthesis.getVoices();
    if (!voices.length) {
      await new Promise<void>((resolve) => {
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          synthesis.removeEventListener('voiceschanged', finish);
          resolve();
        };
        synthesis.addEventListener('voiceschanged', finish, { once: true });
        window.setTimeout(finish, 900);
      });
      voices = synthesis.getVoices();
    }
    const selectedLanguage = language.toLowerCase().replace('_', '-');
    const lang = selectedLanguage.split('-')[0];
    const speechTag = speechLanguageTags[selectedLanguage] || speechLanguageTags[lang] || 'en-US';
    const matchingLanguage = voices.filter(voice => voice.lang.toLowerCase().split(/[-_]/)[0] === lang);
    const feminineNames = /\b(ana|anna|ava|carmen|elena|helena|laura|lucia|lucía|monica|mónica|paulina|sabina|samantha|sofia|sofía|victoria|zira|katja|hedda|hazel|susan|eva|julia|female|woman)\b/i;
    const selectedVoice = matchingLanguage.find(voice => feminineNames.test(voice.name))
      || matchingLanguage.find(voice => /female|femenin|woman/i.test(String((voice as any).gender || '')))
      || matchingLanguage.find(voice => voice.default)
      || matchingLanguage[0];

    const fullText = normalizeTechnicalSpeech((typeof message === 'string' ? message : message.text).replace(/\*/g, ''), lang);
    const sentences = fullText.match(/[^.!?。！？]+[.!?。！？]+|[^.!?。！？]+$/g) || [fullText];
    const chunks: string[] = [];
    let current = '';
    const maxChunkLength = 1000;
    for (const sentence of sentences) {
      const part = sentence.trim();
      if (!part) continue;
      if (part.length > maxChunkLength) {
        if (current) { chunks.push(current.trim()); current = ''; }
        const words = part.split(/\s+/);
        let fragment = '';
        for (const word of words) {
          if (fragment && (fragment + ' ' + word).length > maxChunkLength) {
            chunks.push(fragment);
            fragment = word;
          } else {
            fragment += (fragment ? ' ' : '') + word;
          }
        }
        if (fragment) current = fragment;
      } else if (current && (current + ' ' + part).length > maxChunkLength) {
        chunks.push(current.trim());
        current = part;
      } else {
        current += (current ? ' ' : '') + part;
      }
    }
    if (current.trim()) chunks.push(current.trim());
    const speechChunks = chunks.slice(0, 3);
    if (!speechChunks.length) return;
    if (chunks.length > 3) {
      speechChunks[2] = speechChunks[2].replace(/[.!?…]*$/, '') + '. El resto de la explicación queda escrito en pantalla.';
    }
    speechChunks.forEach((chunk, index) => {
      const utterance = new SpeechSynthesisUtterance(chunk);
      utterance.lang = speechTag;
      utterance.rate = 0.94;
      if (selectedVoice) utterance.voice = selectedVoice;
      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => {
        if (index === speechChunks.length - 1) setIsSpeaking(false);
      };
      utterance.onerror = () => {
        setIsSpeaking(false);
        synthesis.cancel();
      };
      synthesis.speak(utterance);
    });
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

  const startGuidedHelp = () => {
    const task = [...messages].reverse().find(item => item.role === 'user')?.text || '';
    setGuidedTask(task);
    setGuidedStep(0);
    setGuidedMode(true);
    setGuidedTarget(null);
    setNotice('Mónica va a acompañarte paso a paso para: ' + task + '. No realizará acciones de borrado ni modificará contactos.');
    void sendText('Acompañame paso a paso para cumplir exactamente esta tarea: ' + task + '. No cambies el objetivo ni lo confundas con borrar o eliminar QSO. Indicame una sola acción por vez y esperá mi confirmación.', false, true, task, 0);
  };

  const continueGuidedHelp = (completed: boolean) => {
    const nextStep = completed ? Math.min(20, guidedStep + 1) : guidedStep;
    if (completed) {
      setGuidedTarget(null);
      setGuidedStep(nextStep);
    }
    const prompt = completed
      ? 'Ya completé el paso anterior. Indicame solamente el siguiente paso, de a una acción por vez. No repitas el paso que acabo de confirmar.'
      : 'No pude completar el paso anterior. Ayudame a resolver ese obstáculo con una sola indicación concreta y esperá mi confirmación. Conservá el mismo paso y no reinicies la tarea.';
    void sendText(prompt, false, false, undefined, nextStep);
  };

  useEffect(() => {
    if (!open || !guidedMode || !guidedTarget) return;
    const target = document.querySelector<HTMLElement>(`[data-assistant-target="${guidedTarget.key}"]`);
    if (!target) {
      setNotice('Llegué al Archivo de log, pero no encuentro el control esperado en esta versión. No voy a pulsar ningún otro elemento.');
      return;
    }
    const highlight = target.matches('input[type="file"]') ? target.closest<HTMLElement>('label') || target : target;
    highlight.classList.add('lb-assistant-highlight');
    highlight.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setNotice(guidedTarget.instruction);
    // Al señalar el control, Mónica se repliega sin cerrarse. El botón flotante
    // conserva el chat y permite volver a abrirlo para resolver dudas del mismo paso.
    setIsMinimized(true);
    const onAction = () => {
      if (guidedTarget.event === 'input' && target instanceof HTMLInputElement && !target.value.trim()) return;
      if (guidedTarget.key === 'qso-mode' && target instanceof HTMLSelectElement) {
        if (target.value !== 'DIGITALVOICE') return;
        setGuidedStep(3);
        setGuidedTarget(null);
        setNotice('Modo DIGITALVOICE seleccionado.');
        return;
      }
      if (guidedTarget.key === 'archive-export-adif' && guidedTarget.event === 'click') setGuidedStep(2);
      setNotice(guidedTarget.event === 'click'
        ? 'Detecté que pulsaste Exportar ADIF. Comprobá que el archivo .adi aparezca en las descargas; la página no puede confirmar que el navegador lo haya guardado.'
        : guidedTarget.event === 'change'
          ? 'Detecté que seleccionaste el archivo. Esperá el aviso de importación de LogBook antes de continuar.'
          : 'Detecté que escribiste en el buscador y se aplicó el filtro. Revisá los resultados visibles.');
    };
    target.addEventListener(guidedTarget.event, onAction);
    return () => {
      target.removeEventListener(guidedTarget.event, onAction);
      highlight.classList.remove('lb-assistant-highlight');
    };
  }, [open, guidedMode, guidedTarget]);

  const navigateToRelevantSection = () => {
    // Navegación limitada a encabezados de sección; nunca acciona controles de datos.
    const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    const source = (guidedTask || [...messages].reverse().find(item => item.role === 'user')?.text || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const asksDeleteQso = /\b(borr(ar|e|ado)?|elimin(ar|e|ado)?|quit(ar|e))\b/.test(source)
      && /\b(qso|contacto|registro)\b/.test(source);
    const asksArchive = /\barchivo de log\b/.test(source)
      || /\b(export(ar|acion)|descargar)\b/.test(source)
      || (/\b(import(ar|acion)|cargar)\b/.test(source) && /\b(adif|archivo)\b/.test(source))
      || asksDeleteQso;

    type NavigationTarget = { keys: string[]; labels: string[]; parentLabels?: string[] };
    const destinations: NavigationTarget[] = [
      ...(asksArchive ? [{ keys: ['archivo de log', 'adif', 'exportar', 'qso', 'contacto', 'registro'], labels: ['ARCHIVO DE LOG'], parentLabels: ['LIBRO DE GUARDIA'] }] : []),
      { keys: ['ft8 bridge', 'ft8-jtdx', 'jtdx'], labels: ['LIBRO DE GUARDIA'] },
      { keys: ['eqsl', 'tarjeta electronica', 'tarjetas recibidas'], labels: ['EQSL POST'] },
      { keys: ['digitalvoice', 'digital voice', 'freedv', 'modo digital'], labels: ['LIBRO DE GUARDIA'] },
      { keys: ['libro de guardia', 'nuevo qso', 'registrar qso', 'contacto', 'qso'], labels: ['LIBRO DE GUARDIA'] },
      { keys: ['lb comunicacion', 'comunicacion', 'ptt', 'sala de voz', 'microfono', 'modulacion'], labels: ['LB MODULACION'] },
      { keys: ['eventos', 'concursos', 'agenda'], labels: ['EVENTOS Y CONCURSOS'] },
      { keys: ['distancia', 'grid locator', 'maidenhead'], labels: ['CALCULADOR DE DISTANCIA'] },
      { keys: ['morse', 'cw'], labels: ['DECODIFICADOR MORSE (CW)'] },
      { keys: ['sdr'], labels: ['SDR'] },
      { keys: ['propagacion', 'spots dx', 'centro de propagacion'], labels: ['CENTRO DE PROPAGACION MUNDIAL'] },
      { keys: ['patente', 'patentes'], labels: ['GENERADOR DE PATENTES'] },
      { keys: ['directorio', 'buscar usuario', 'perfil de usuario'], labels: ['DIRECTORIO DE USUARIOS'] },
      { keys: ['chat comunitario', 'chat express', 'chat'], labels: ['CHAT EXPRESS'] },
      { keys: ['satelital', 'satellite', 'satellite center'], labels: ['SATELITAL'] },
      { keys: ['spot en vivo', 'live spot', 'spots en vivo'], labels: ['SPOT EN VIVO'] },
    ];
    const destination = destinations.find(item => item.keys.some(key => source.includes(key)));
    if (!destination) {
      setNotice('Decime el nombre de la función o qué querés hacer. Voy a identificar su sección sin tocar otros controles.');
      return;
    }

    const findSectionToggle = (labels: string[], root: ParentNode = document) => {
      const controls = Array.from(root.querySelectorAll<HTMLButtonElement>('button.lb-main-section-toggle[aria-expanded]'));
      return controls.find(control => {
        const title = control.querySelector('.lb-main-section-title')?.textContent
          || control.getAttribute('aria-label')
          || control.innerText;
        const actual = normalize(title);
        return labels.some(label => actual === normalize(label) || actual.includes(normalize(label)));
      });
    };
    const openSection = (control: HTMLButtonElement) => {
      if (control.getAttribute('aria-expanded') !== 'true') control.click();
      control.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    const guideArchiveControl = () => {
      const wantsImport = /\b(import(ar|acion)|cargar)\b/.test(source) && /\b(adif|archivo)\b/.test(source);
      const wantsExport = /\b(export(ar|acion)|descargar)\b/.test(source);
      const wantsSearch = /\b(buscar|encontrar|localizar|hallar)\b/.test(source) && /\b(qso|contacto|indicativo|corresponsal)\b/.test(source);
      if (wantsImport) setGuidedTarget({ key: 'archive-import-adif', instruction: 'Este es el control correcto. Tocá «Importar ADIF» y elegí el archivo .adi o .adif. Mónica detectará la selección; no elegirá el archivo por vos.', event: 'change' });
      else if (wantsExport) setGuidedTarget({ key: 'archive-export-adif', instruction: 'Este es el control correcto. Tocá «Exportar ADIF» para generar el archivo .adi. Mónica detectará el toque; después comprobá que el navegador lo haya guardado.', event: 'click' });
      else if (wantsSearch) setGuidedTarget({ key: 'archive-search', instruction: 'Escribí aquí el indicativo o nombre del corresponsal. Mónica detectará la búsqueda y podrás revisar los resultados filtrados.', event: 'input' });
      else setNotice('Ya abrí el Archivo de log. Decime si querés importar, exportar o buscar un contacto y te señalaré ese control exacto.');
    };

    if (destination.parentLabels?.length) {
      const parent = findSectionToggle(destination.parentLabels);
      if (!parent) {
        setNotice('Identifiqué el Archivo de log, pero el Libro de Guardia no está disponible en esta pantalla. No toqué ningún otro control.');
        return;
      }

      const shell = parent.closest<HTMLElement>('.lb-main-section-shell');
      if (!shell) {
        setNotice('Encontré el Libro de Guardia, pero no pude identificar su contenedor de forma segura. No toqué otros controles.');
        return;
      }

      let finished = false;
      let shellObserver: MutationObserver | null = null;
      let fallbackTimer: number | null = null;
      const cleanup = () => {
        shellObserver?.disconnect();
        if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      };
      const fail = () => {
        if (finished) return;
        finished = true;
        cleanup();
        setNotice('El Libro de Guardia está abierto, pero el Archivo de log todavía no aparece en esta vista. No toqué otros controles ni modifiqué tus contactos.');
      };
      const locateArchive = () => {
        if (finished || !shell.isConnected) return;
        const target = findSectionToggle(destination.labels, shell);
        if (target) {
          finished = true;
          cleanup();
          openSection(target);
          setNotice('Encontré y abrí el Archivo de log. No se modificó ni eliminó ningún contacto.');
          if (guidedMode) { setGuidedStep(1); guideArchiveControl(); setIsMinimized(true); }
          return;
        }
        // Activar el montaje diferido si el marcador está disponible.
        const archiveHost = shell.querySelector<HTMLElement>('[data-assistant-target="log-archive"]');
        if (archiveHost) archiveHost.scrollIntoView({ behavior: 'auto', block: 'center' });
      };

      // Observar el contenedor completo desde antes de expandirlo. Así no dependemos
      // del orden en que React exponga el marcador y monte LiveLog.
      shellObserver = new MutationObserver(locateArchive);
      shellObserver.observe(shell, { childList: true, subtree: true });
      fallbackTimer = window.setTimeout(fail, 10000);
      openSection(parent);
      locateArchive();
      return;
    }

    const target = findSectionToggle(destination.labels);
    if (!target) {
      setNotice('Reconocí la sección que necesitás, pero no está disponible en esta pantalla. No accioné ningún botón ajeno; puedo guiarte paso a paso.');
      return;
    }
    openSection(target);
    const isDigitalVoice = /\\b(digitalvoice|digital voice|freedv|modo digital)\\b/.test(source);
    if (asksArchive) { setGuidedStep(1); guideArchiveControl(); }
    else if (isDigitalVoice) {
      setTimeout(() => {
        const modeSelect = document.querySelector<HTMLSelectElement>('[data-assistant-target="qso-mode"]');
        if (!modeSelect) {
          setNotice('Abrí «LIBRO DE GUARDIA» para mostrar el formulario de QSO.');
          return;
        }
        if (!Array.from(modeSelect.options).some(option => option.value === 'DIGITALVOICE')) {
          setNotice('DIGITALVOICE no está disponible en la identidad de 11 metros. Está incluido en los modos de Radioafición.');
          return;
        }
        setGuidedStep(1);
        setGuidedTarget({ key: 'qso-mode', instruction: 'En «Modo», seleccioná «DIGITALVOICE».', event: 'change' });
      }, 250);
    } else setNotice('Te llevé a la sección correcta. Seguimos desde ahí, una acción por vez.');
    if (guidedMode) setIsMinimized(true);
  };

  const sendText = async (value: string, fromTranscription = false, forceGuided = false, taskOverride?: string, guidedStepOverride?: number) => {
    const question = value.trim();
    if (!question || (busy && !fromTranscription)) return;
    if (question.length > MAX_QUESTION_CHARS) { await prepareShortQuestion(question); return; }
    setInput('');
    setNotice('');
    const userMessage: ChatMessage = { id: crypto.randomUUID(), role: 'user', text: question, createdAt: new Date().toISOString() };
    const next = [...messages, userMessage].slice(-40);
    setMessages(next);
    saveLocalAssistantCopy(next, learnings);
    setBusy(true);
    try {
      const asksWeather = /\b(tiempo|clima|pron[oó]stico|temperatura|humedad|lluvia|tormenta|viento|sensaci[oó]n t[eé]rmica)\b/i.test(question);
      if (asksWeather) {
        if (!navigator.geolocation) throw new Error('Este navegador no ofrece ubicación. Podés activar la ubicación o escribir tu localidad.');
        setNotice('Necesito permiso de ubicación para consultar el tiempo de tu zona…');
        const position = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 });
        });
        const weatherResponse = await fetch('/api/logbook-assistant', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'weather', latitude: position.coords.latitude, longitude: position.coords.longitude, language }),
        });
        const weatherData = await weatherResponse.json();
        if (!weatherResponse.ok) throw new Error(weatherData.error || 'No se pudo consultar el tiempo.');
        const weatherAnswer = String(weatherData.answer || '').trim();
        if (!weatherAnswer) throw new Error('No recibí datos meteorológicos.');
        setNotice('');
        const weatherMessage: ChatMessage = { id: crypto.randomUUID(), role: 'assistant', text: weatherAnswer, createdAt: new Date().toISOString() };
        const weatherMessages = [...next, weatherMessage].slice(-40);
        setMessages(weatherMessages);
        void saveSharedAssistantMemory(weatherMessages, learnings);
        speak(weatherMessage);
        return;
      }
      const learnedContext = JSON.stringify(learnings.slice(-6));
      const response = await fetch('/api/logbook-assistant', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'chat', section, fieldContext: getFieldContext(), uiContext: getLiveUiContext(), appMapContext: getRelevantAssistantMap(question), language, message: question, guidedMode: guidedMode || forceGuided, guidedTask: taskOverride || guidedTask, guidedStep: guidedStepOverride ?? guidedStep, history: messages.slice(-6).map(item => ({ role: item.role, text: item.text.replace(/\*/g, '').slice(0, 1200) })), learnedContext: learnedContext.slice(0, 900) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo obtener una respuesta.');
      const answer = String(data.answer || '').trim();
      if (!answer) throw new Error('El asistente no devolvió una respuesta.');
      const assistantMessage: ChatMessage = { id: crypto.randomUUID(), role: 'assistant', text: answer, createdAt: new Date().toISOString() };
      const completedMessages = [...next, assistantMessage].slice(-40);
      const previousAssistant = [...messages].reverse().find(item => item.role === 'assistant');
      const previousAssistantAskedResolution = Boolean(previousAssistant && /\bse resolvio tu duda\b/i.test(previousAssistant.text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()));
      const acknowledgement = /^(?:si|claro que si|por supuesto|desde luego|efectivamente|correcto|exacto|asi es|totalmente|obviamente|sin duda|ok(?:ay)?|vale|dale|perfecto|claro|gracias|muchas gracias)(?:\s+gracias)?[ 😊👍❤️.!]*$/i.test(question.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[¿?¡!.,;:]+/g, ' ').replace(/\s+/g, ' ').trim());
      let updatedLearnings = learnings;
      if (previousAssistantAskedResolution && acknowledgement && previousAssistant) {
        const previousAssistantIndex = messages.lastIndexOf(previousAssistant);
        const resolvedQuestion = [...messages.slice(0, previousAssistantIndex)].reverse().find(item => item.role === 'user');
        if (resolvedQuestion) {
          const learned: AssistantLearning = { id: crypto.randomUUID(), question: resolvedQuestion.text, answer: previousAssistant.text, section, savedAt: new Date().toISOString() };
          updatedLearnings = [...learnings.filter(item => item.question !== learned.question), learned].slice(-6);
        }
      }
      setMessages(completedMessages);
      setLearnings(updatedLearnings);
      void saveSharedAssistantMemory(completedMessages, updatedLearnings);
      speak(assistantMessage);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'No se pudo conectar con el asistente.');
    } finally { setBusy(false); }
  };

  const transcribeAudio = async (blob: Blob) => {
    if (!blob.size) { setNotice('No se recibió audio. Probá otra vez.'); return; }
    if (blob.size > 3 * 1024 * 1024) { setNotice('El audio supera el límite de 3 MB. Hablá en mensajes más breves.'); return; }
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

  const greetingByLanguage: Record<string, string> = {
    es: 'Hola, soy Mónica, ¿en qué puedo ayudarte?',
    en: 'Hello, I’m Monica. How can I help you?',
    pt: 'Olá, sou a Mónica. Em que posso ajudar?',
    'pt-br': 'Olá, sou a Mônica. Como posso ajudar?',
    fr: 'Bonjour, je suis Monica. Comment puis-je vous aider ?',
    de: 'Hallo, ich bin Monica. Wie kann ich dir helfen?',
    it: 'Ciao, sono Monica. Come posso aiutarti?',
    nl: 'Hallo, ik ben Monica. Waarmee kan ik je helpen?',
    pl: 'Cześć, jestem Monica. W czym mogę pomóc?',
    ru: 'Здравствуйте, я Моника. Чем могу вам помочь?',
    uk: 'Вітаю, я Моніка. Чим можу вам допомогти?',
    zh: '你好，我是莫妮卡。有什么可以帮你？',
    ja: 'こんにちは、モニカです。どのようなお手伝いができますか？',
    ko: '안녕하세요, 저는 모니카예요. 무엇을 도와드릴까요?',
    ar: 'مرحبًا، أنا مونيكا. كيف يمكنني مساعدتك؟',
    hi: 'नमस्ते, मैं मोनिका हूँ। मैं आपकी कैसे मदद कर सकती हूँ?',
    tr: 'Merhaba, ben Monica. Size nasıl yardımcı olabilirim?',
    sv: 'Hej, jag heter Monica. Vad kan jag hjälpa dig med?',
    no: 'Hei, jeg heter Monica. Hva kan jeg hjelpe deg med?',
    da: 'Hej, jeg hedder Monica. Hvad kan jeg hjælpe dig med?',
    fi: 'Hei, olen Monica. Miten voin auttaa?',
    cs: 'Dobrý den, jsem Monica. Jak vám mohu pomoci?',
    el: 'Γεια σας, είμαι η Μόνικα. Πώς μπορώ να σας βοηθήσω;',
    ro: 'Bună, sunt Monica. Cu ce te pot ajuta?',
    hu: 'Szia, Monica vagyok. Miben segíthetek?',
    id: 'Halo, saya Monica. Ada yang bisa saya bantu?',
    th: 'สวัสดีค่ะ ฉันชื่อโมนิกา มีอะไรให้ช่วยไหมคะ?',
  };
  const greetingLanguage = language.toLowerCase().replace('_', '-');
  const greeting = greetingByLanguage[greetingLanguage] || greetingByLanguage[greetingLanguage.split('-')[0]] || greetingByLanguage.es;

  return (
    <>
      <style>{'@keyframes lbRedGreenFlash{0%,49%{background-color:#dc2626;border-color:#fecaca;color:#fff;box-shadow:0 0 14px #ef4444,0 0 26px #ef4444aa}50%,100%{background-color:#16a34a;border-color:#bbf7d0;color:#fff;box-shadow:0 0 14px #22c55e,0 0 26px #22c55eaa}@keyframes lbAssistantPulse{0%,100%{outline-color:#22d3ee;box-shadow:0 0 0 3px #22d3ee55,0 0 22px #22d3ee99}50%{outline-color:#facc15;box-shadow:0 0 0 5px #facc1577,0 0 28px #facc15bb}}.lb-assistant-highlight{position:relative!important;z-index:60!important;outline:3px solid #22d3ee!important;outline-offset:4px!important;animation:lbAssistantPulse 1.1s ease-in-out infinite!important;border-radius:10px!important}'}</style>
      <button type="button" onClick={() => { markAssistantButtonSeen(); setOpen(true); setIsMinimized(false); speak(greeting); }} aria-label="Abrir asistencia virtual de LogBook" title="Asistencia virtual"
        style={buttonSeen ? undefined : {animation:"lbRedGreenFlash 0.8s steps(1,end) infinite"}} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-cyan-300 bg-gradient-to-r from-cyan-950 via-sky-900 to-blue-900 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-cyan-300">
        <Bot className="h-5 w-5" /> <span>ASISTENCIA VIRTUAL</span>
      </button>
      {open && isMinimized && <button type="button" onClick={() => setIsMinimized(false)} aria-label="Volver a abrir a Mónica y continuar la guía" title="Continuar con Mónica" className="fixed bottom-4 right-4 z-[181] inline-flex items-center gap-2 rounded-full border-2 border-cyan-300 bg-slate-950 px-4 py-3 text-sm font-bold text-cyan-100 shadow-2xl shadow-cyan-950/60 ring-2 ring-cyan-400/30 hover:bg-slate-800 focus:outline-none focus:ring-4 focus:ring-cyan-300"><Bot className="h-5 w-5" /><span>Mónica · Continuar guía</span></button>}
      {open && !isMinimized && <div className="fixed inset-0 z-[180] flex items-end justify-center bg-black/70 p-2 sm:items-center sm:p-4" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) { setIsMinimized(true); } }}>
        <section role="dialog" aria-modal="true" aria-label="Mónica, asistenta virtual de LogBook" className="flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-cyan-300/50 bg-slate-950 text-white shadow-2xl">
          <header className="flex items-center justify-between gap-3 border-b border-slate-700 bg-slate-900 px-4 py-3">
            <div className="flex items-center gap-2"><Bot className="h-5 w-5 text-cyan-300" /><div><h2 className="text-sm font-black text-cyan-100">Mónica · Asistenta LogBook</h2><p className="text-[10px] text-slate-400">Apartado: {section}</p><p className={`text-[10px] ${memorySyncStatus === "synced" ? "text-emerald-300" : memorySyncStatus === "syncing" ? "text-cyan-300" : "text-amber-300"}`}>{memorySyncStatus === "synced" ? "Memoria sincronizada entre dispositivos" : memorySyncStatus === "syncing" ? "Sincronizando memoria…" : "Memoria local · sincronización pendiente"}</p></div></div>
            <button type="button" onClick={() => setIsMinimized(true)} aria-label="Minimizar Mónica y continuar en la página" title="Minimizar y seguir en la página" className="rounded-lg p-2 text-cyan-200 hover:bg-slate-800"><Minus className="h-5 w-5" /></button>
            <button type="button" onClick={() => void clearAssistantHistory()} disabled={busy} className="inline-flex items-center gap-1 rounded-lg border border-red-500/50 px-2 py-2 text-xs font-semibold text-red-200 hover:bg-red-950 disabled:opacity-50"><Trash2 className="h-4 w-4" /> Borrar historial</button>
            <button type="button" onClick={() => { setOpen(false); setIsMinimized(false); setIsSpeaking(false); setGuidedTarget(null); window.speechSynthesis?.cancel(); }} aria-label="Cerrar asistente" className="rounded-lg p-2 text-slate-300 hover:bg-slate-800"><X className="h-5 w-5" /></button>
          </header>
          <div className="border-b border-slate-800 px-4 py-2 text-[11px] text-slate-400">Consultas por escrito o por voz · Respuestas siempre por escrito y por audio</div>
          <div className="flex flex-col items-center border-b border-slate-800 bg-slate-950 px-4 py-3">
            <video
              ref={avatarVideoRef}
              src="/monica-speaking.mp4"
              muted
              playsInline
              loop
              preload="metadata"
              aria-label="Animación de Mónica"
              className="h-auto w-full max-w-[240px] rounded-xl border border-cyan-300/30 bg-slate-900 object-cover shadow-lg"
            />
            <p className={`mt-1 text-[10px] ${isSpeaking ? 'text-cyan-300' : 'text-slate-500'}`} aria-live="polite">{isSpeaking ? 'Mónica está hablando…' : 'Mónica'}</p>
          </div>
          <div className="min-h-40 flex-1 space-y-3 overflow-y-auto px-4 py-3" aria-live="polite">
            {messages.length === 0 && <p className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm text-slate-200">{greeting}</p>}
            {messages.map((message, index) => <React.Fragment key={message.id || index}>
              <div className={message.role === 'user' ? 'ml-8 rounded-xl bg-cyan-950/70 p-3 text-sm text-cyan-50' : 'mr-5 rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm leading-relaxed text-slate-100'}>{message.text.replace(/\*/g, '')}</div>
              {message.role === 'assistant' && index === messages.length - 1 && <div className="mr-5 flex flex-wrap gap-2">
                {!guidedMode ? <button type="button" onClick={startGuidedHelp} disabled={busy} className="rounded-lg border border-emerald-400/60 bg-emerald-950 px-3 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-900 disabled:opacity-50">Acompañame paso a paso</button> : <>
                  {guidedStep < 20 && <button type="button" onClick={() => continueGuidedHelp(true)} disabled={busy} className="rounded-lg border border-emerald-400/60 bg-emerald-950 px-3 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-900 disabled:opacity-50">Ya hice este paso</button>}
                  {guidedStep < 20 && <button type="button" onClick={() => continueGuidedHelp(false)} disabled={busy} className="rounded-lg border border-amber-400/60 bg-amber-950 px-3 py-2 text-xs font-bold text-amber-100 hover:bg-amber-900 disabled:opacity-50">Necesito ayuda</button>}
                  {guidedStep === 0 && <button type="button" onClick={navigateToRelevantSection} disabled={busy} className="rounded-lg border border-cyan-400/60 bg-cyan-950 px-3 py-2 text-xs font-bold text-cyan-100 hover:bg-cyan-900 disabled:opacity-50">Llevame al apartado</button>}
                  <button type="button" onClick={() => { setGuidedMode(false); setNotice('Acompañamiento finalizado. Podés volver a iniciarlo cuando quieras.'); }} className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200">Terminar guía</button>
                </>}
              </div>}
            </React.Fragment>)}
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
