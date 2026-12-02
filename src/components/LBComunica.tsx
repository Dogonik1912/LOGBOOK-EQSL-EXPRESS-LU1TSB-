import React, { useEffect, useRef, useState } from 'react';
import { Headphones, Mic, Users, Wifi, X, Volume2, Play, ListMusic, Clock3, Share2, Copy, MessageCircle, Send, Mail } from 'lucide-react';
import { resolveShareLanguage, getInitialAppLanguage, type AppLanguage } from '../services/appLanguage';

// Radio callsigns are spoken with the ICAO/NATO phonetic alphabet in every room
// and language. Q-codes remain localized so the voice reads their local names.
const ICAO_WORDS:Record<string,string>={A:'Alfa',B:'Bravo',C:'Charlie',D:'Delta',E:'Echo',F:'Foxtrot',G:'Golf',H:'Hotel',I:'India',J:'Juliett',K:'Kilo',L:'Lima',M:'Mike',N:'November',O:'Oscar',P:'Papa',Q:'Quebec',R:'Romeo',S:'Sierra',T:'Tango',U:'Uniform',V:'Victor',W:'Whiskey',X:'X-ray',Y:'Yankee',Z:'Zulu'};
const Q_CODE_SAYINGS:Record<string,Record<string,string>>={
  es:{QRZ:'cu erre zeta',QSL:'cu ese ele',QSY:'cu ese i griega'},
  en:{QRZ:'cue are zee',QSL:'cue ess ell',QSY:'cue ess why'},
  pt:{QRZ:'quê erre zê',QSL:'quê esse ele',QSY:'quê esse ípsilon'},
  it:{QRZ:'cu erre zeta',QSL:'cu esse elle',QSY:'cu esse ipsilon'},
  fr:{QRZ:'ku èr zèd',QSL:'ku ès èl',QSY:'ku ès i grec'},
  de:{QRZ:'ku er zet',QSL:'ku es el',QSY:'ku es ypsilon'},
  nl:{QRZ:'kuu er zet',QSL:'kuu es el',QSY:'kuu es ypsilon'},
  pl:{QRZ:'ku er zet',QSL:'ku es el',QSY:'ku es igrek'},
  ru:{QRZ:'ku er ze',QSL:'ku es el',QSY:'ku es y'},
  uk:{QRZ:'ku er zet',QSL:'ku es el',QSY:'ku es i'},
  zh:{QRZ:'Q R Z',QSL:'Q S L',QSY:'Q S Y'},
  ja:{QRZ:'キュー アール ゼット',QSL:'キュー エス エル',QSY:'キュー エス ワイ'},
  ko:{QRZ:'큐 알 지',QSL:'큐 에스 엘',QSY:'큐 에스 와이'},
  ar:{QRZ:'كيو آر زي',QSL:'كيو إس إل',QSY:'كيو إس واي'},
  hi:{QRZ:'क्यू आर ज़ेड',QSL:'क्यू एस एल',QSY:'क्यू एस वाई'},
  tr:{QRZ:'kü er ze',QSL:'kü es el',QSY:'kü es vay'},
  sv:{QRZ:'ku er säta',QSL:'ku ess ell',QSY:'ku ess y'},
  no:{QRZ:'ku er sett',QSL:'ku ess ell',QSY:'ku ess y'},
  da:{QRZ:'ku er sæt',QSL:'ku es ell',QSY:'ku es y'},
  fi:{QRZ:'kuu er zet',QSL:'kuu es äl',QSY:'kuu es yy'},
  cs:{QRZ:'kju er zet',QSL:'kju es el',QSY:'kju es ypsilon'},
  el:{QRZ:'κιου αρ ζεντ',QSL:'κιου ες ελ',QSY:'κιου ες γουάι'},
  ro:{QRZ:'chiu ar zet',QSL:'chiu es el',QSY:'chiu es uai'},
  hu:{QRZ:'kju ár zé',QSL:'kju esz el',QSY:'kju esz ipszilon'},
  id:{QRZ:'kiu ar zet',QSL:'kiu es el',QSY:'kiu es wai'},
  th:{QRZ:'คิว อาร์ ซี',QSL:'คิว เอส แอล',QSY:'คิว เอส วาย'}
};
function prepareRadioSpeech(phrase:string, callsign:string, language:string):string {
  const spelled=String(callsign||'').toUpperCase().replace(/[A-Z]/g,c=>ICAO_WORDS[c]||c).replace(/(\d)/g,' $1 ');
  let result=phrase;
  if(callsign) result=result.split(callsign).join(spelled);
  const lang=String(language||'en').toLowerCase().split('-')[0];
  const sayings=Q_CODE_SAYINGS[lang]||Q_CODE_SAYINGS.en;
  return result.replace(/\b(QRZ|QSL|QSY)\b/gi,code=>sayings[code.toUpperCase()]||code);
}

const RADIO_DIGITS:Record<string,{en:string;es:string}>={0:{en:'zero',es:'cero'},1:{en:'one',es:'uno'},2:{en:'two',es:'dos'},3:{en:'three',es:'tres'},4:{en:'four',es:'cuatro'},5:{en:'five',es:'cinco'},6:{en:'six',es:'seis'},7:{en:'seven',es:'siete'},8:{en:'eight',es:'ocho'},9:{en:'nine',es:'nueve'}};
function speak11mCallsign(callsign:string,language:string):string {
  const spanish=language.toLowerCase().startsWith('es');
  const match=String(callsign||'').toUpperCase().match(/^(\d+)\s*([A-Z]+)\s*(\d+)?$/);
  if(!match) return prepareRadioSpeech(callsign,callsign,language);
  const [,prefix,letters,suffix='']=match;
  const digitWords=(value:string)=>value.split('').map(d=>RADIO_DIGITS[d]?.[spanish?'es':'en']||d).join(' ');
  let prefixWords=digitWords(prefix);
  if(spanish && prefix.length===2){const n=Number(prefix);if(n>=10&&n<=99){const tens=Math.floor(n/10)*10,ones=n%10;const teensEs:Record<number,string>={11:'once',12:'doce',13:'trece',14:'catorce',15:'quince',16:'dieciséis',17:'diecisiete',18:'dieciocho',19:'diecinueve'};const tensEs:Record<number,string>={10:'diez',20:'veinte',30:'treinta',40:'cuarenta',50:'cincuenta',60:'sesenta',70:'setenta',80:'ochenta',90:'noventa'};prefixWords=teensEs[n]||(ones===0?(tensEs[tens]||prefixWords):((tens===20?'veinti'+RADIO_DIGITS[String(ones)].es:tensEs[tens]+' y '+RADIO_DIGITS[String(ones)].es)));}}
  const phonetics=letters.split('').map(c=>spanish&&c==='E'?'Eco':(ICAO_WORDS[c]||c)).join(' ');
  return [prefixWords,phonetics,suffix?digitWords(suffix):''].filter(Boolean).join(' ');
}
function isSpanishRadioCountry(country:string):boolean {
  return /Argentina|Canary Islands|Spain|Chile|Mexico|Uruguay|Paraguay|Peru|Colombia|Venezuela|Ecuador|Bolivia|Cuba|Dominican Republic/i.test(country);
}
function radioCountryName(country:string,language:string):string {
  if(!language.toLowerCase().startsWith('es')) return country;
  const names:Record<string,string>={'United States':'Estados Unidos','United Kingdom':'Reino Unido','Canary Islands':'Islas Canarias','South Africa':'Sudáfrica','Germany':'Alemania','Italy':'Italia','France':'Francia','Spain':'España','Canada':'Canadá','Brazil':'Brasil','Japan':'Japón','Croatia':'Croacia','Finland':'Finlandia','Portugal':'Portugal','Romania':'Rumanía','Argentina':'Argentina','Thailand':'Tailandia','Austria':'Austria','Belgium':'Bélgica','Poland':'Polonia','Netherlands':'Países Bajos'};
  return names[country]||country;
}
// Memoria local de voces: evita que distintas estaciones suenen igual en llamadas consecutivas.
const recentAmbientVoiceUris = new Map<string,string[]>();
function chooseNaturalRadioVoice(voices:SpeechSynthesisVoice[], preferredGender:'male'|'female', allowGenderFallback=true):SpeechSynthesisVoice|undefined {
  const malePattern=/\\bmale\\b|david|mark|guy|daniel|james|george|ryan|christopher|brian|thomas|alexander|jorge|diego|pablo|carlos|miguel|luca|paolo|marco|giorgio|massimo|alessandro|federico|roberto|enrico|franco|stefano/i;
  const femalePattern=/\\bfemale\\b|zira|samantha|victoria|karen|susan|sara|sarah|anna|eva|lucia|monica|paulina|amelie|marie|helena|alice|joana|sofia|sophie|kate|emma|olivia|tessa|moira|fiona|female/i;
  const naturalPattern=/natural|neural|premium|enhanced|wavenet|studio|online/i;
  const key=(voices[0]?.lang||'default').toLowerCase().split(/[-_]/)[0]||'default';
  const recent=recentAmbientVoiceUris.get(key)||[];
  const gendered=voices.filter(v=>(preferredGender==='male'?malePattern:femalePattern).test(v.name+' '+v.voiceURI));
  // Para personajes masculinos no caer nunca en una voz identificada como femenina.
  const nonFemale=voices.filter(v=>!femalePattern.test(v.name+' '+v.voiceURI));
  const preferredPool=gendered.length?gendered:(preferredGender==='male'?nonFemale:voices);
  const preferredNatural=preferredPool.filter(v=>naturalPattern.test(v.name+' '+v.voiceURI));
  const preferredChoices=preferredNatural.length?preferredNatural:preferredPool;
  let choices=preferredChoices.filter(v=>!recent.includes(v.voiceURI));
  // Si no hay otra voz de ese género, usa otra voz disponible antes de repetir.
  if(!choices.length && allowGenderFallback){
    const alternatives=voices.filter(v=>!recent.includes(v.voiceURI));
    const naturalAlternatives=alternatives.filter(v=>naturalPattern.test(v.name+' '+v.voiceURI));
    choices=naturalAlternatives.length?naturalAlternatives:alternatives;
  }
  if(!choices.length) choices=preferredChoices;
  if(!choices.length)return undefined;
  const selected=choices[Math.floor(Math.random()*choices.length)];
  recentAmbientVoiceUris.set(key,[selected.voiceURI,...recent.filter(uri=>uri!==selected.voiceURI)].slice(0,6));
  return selected;
}

import { ShareLanguageSelector } from './ShareLanguageSelector';
import { supabase } from '../services/supabaseClient';
import { flagForCallsign, is11MeterStationIdentifier } from '../services/callsignCountry';
import { InfoHelpButton } from './InfoHelpButton';

type Participant = { callsign: string; status?: string; joinedAt?: string; visible?: boolean };
type Signal = {
  from: string; to: string; callsign: string; sessionId: string;
  kind: 'offer' | 'answer' | 'ice' | 'stop' | 'request';
  description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit;
};
type PeerEntry = { pc: RTCPeerConnection; audio: HTMLAudioElement; iceExpiresAt?: number | null; context?: AudioContext; rf?: GainNode; tone?: BiquadFilterNode; high?: BiquadFilterNode; low?: BiquadFilterNode; gate?: GainNode; analyser?: AnalyserNode; noiseGain?: GainNode; noiseSource?: AudioBufferSourceNode; qrmGain?: GainNode; qrmSource?: AudioBufferSourceNode; gateFrame?: number; disconnectTimer?: ReturnType<typeof setTimeout>; statsTimer?: number; receiverStatsTimer?: number; iceRestartAttempted?: boolean };
type Recording = { id: string; callsign: string; duration_ms: number; mime_type: string; created_at: string; url: string; is_listened?: boolean };
type QueueState = { ok: boolean; status?: 'transmitting' | 'occupied' | 'listening'; active_callsign?: string | null; active_until?: string | null; lease_id?: string | null; queue_position?: number; queue?: { callsign: string }[]; reason?: string };

const createRadioNoise = (ctx: AudioContext, destination: AudioNode) => {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.55;
  const source = ctx.createBufferSource(); source.buffer = buffer; source.loop = true;
  const high = ctx.createBiquadFilter(); high.type = 'highpass'; high.frequency.value = 420; high.Q.value = 0.7;
  const low = ctx.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 3200; low.Q.value = 0.7;
  const gain = ctx.createGain(); gain.gain.value = 0.054;
  source.connect(high); high.connect(low); low.connect(gain); gain.connect(destination); source.start();
  return { source, gain };
};

const createRadioInterference = (ctx: AudioContext, destination: AudioNode) => {
  // A longer, irregular noise bed avoids the obvious five-second repeating dual-tone pattern.
  const duration = 24;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * duration, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let eventEnd = 0;
  let eventLevel = 0;
  let carrierHz = 650 + Math.random() * 1500;
  let phase = 0;
  for (let i = 0; i < data.length; i++) {
    if (i >= eventEnd) {
      const gap = ctx.sampleRate * (0.18 + Math.random() * 1.35);
      eventEnd = i + Math.floor(gap);
      eventLevel = Math.random() < 0.34 ? 0.55 + Math.random() * 0.45 : 0.08 + Math.random() * 0.28;
      carrierHz = 480 + Math.random() * 2050;
      phase = Math.random() * Math.PI * 2;
    }
    const t = i / ctx.sampleRate;
    const fade = Math.min(1, (eventEnd - i) / (ctx.sampleRate * 0.035));
    const slowFlutter = 0.72 + 0.28 * Math.sin(2 * Math.PI * (0.7 + (carrierHz % 13) / 10) * t + phase);
    const carrier = Math.sin(2 * Math.PI * carrierHz * t + phase) * 0.22;
    const sideTone = Math.sin(2 * Math.PI * (carrierHz * (1.18 + (phase % 0.12)) ) * t) * 0.08;
    const hiss = (Math.random() * 2 - 1) * 0.34;
    const crackle = Math.random() > 0.9992 ? (Math.random() * 2 - 1) * 0.9 : 0;
    data[i] = (carrier + sideTone + hiss + crackle) * eventLevel * slowFlutter * fade * 0.16;
  }
  const source = ctx.createBufferSource(); source.buffer = buffer; source.loop = true;
  const high = ctx.createBiquadFilter(); high.type = 'highpass'; high.frequency.value = 430; high.Q.value = 0.65;
  const low = ctx.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 2850; low.Q.value = 0.65;
  const gain = ctx.createGain(); gain.gain.value = 0.075;
  source.connect(high); high.connect(low); low.connect(gain); gain.connect(destination); source.start();
  return { source, gain };
};

const LB_AUDIO_DIAG_KEY = 'lb_comunica_audio_diag_v1';
type LbAudioDiagnostic = { at: string; event: string; details: Record<string, unknown> };
const lbAudioDiagPending: Array<{ callsign: string; room_key: 'ham'|'11m'; device_token: string; event: LbAudioDiagnostic }> = [];
let lbAudioDiagFlushTimer: ReturnType<typeof setTimeout> | null = null;
const flushLbAudioDiagnostics = async () => {
  lbAudioDiagFlushTimer = null;
  if (!supabase || lbAudioDiagPending.length === 0) return;
  const groups = new Map<string, { callsign: string; room_key: 'ham'|'11m'; device_token: string; events: LbAudioDiagnostic[] }>();
  for (const item of lbAudioDiagPending.splice(0, 240)) {
    const key = item.callsign + '|' + item.room_key + '|' + item.device_token;
    const group = groups.get(key) || { callsign: item.callsign, room_key: item.room_key, device_token: item.device_token, events: [] };
    group.events.push(item.event);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    for (let offset = 0; offset < group.events.length; offset += 80) {
      const batch = group.events.slice(offset, offset + 80);
      const { error } = await supabase.functions.invoke('lb-audio-diagnostics', {
        body: { action: 'append', callsign: group.callsign, room_key: group.room_key, device_token: group.device_token, events: batch },
      });
      if (error) {
        lbAudioDiagPending.unshift(...batch.map(event => ({ callsign: group.callsign, room_key: group.room_key, device_token: group.device_token, event })));
      }
    }
  }
  if (lbAudioDiagPending.length > 0 && !lbAudioDiagFlushTimer) {
    lbAudioDiagFlushTimer = setTimeout(() => void flushLbAudioDiagnostics(), 5000);
  }
};
const audioRms = (analyser: AnalyserNode, samples: Uint8Array<ArrayBuffer>) => {
  analyser.getByteTimeDomainData(samples);
  let sum = 0;
  for (let i = 0; i < samples.length; i++) { const value = (samples[i] - 128) / 128; sum += value * value; }
  return Math.sqrt(sum / samples.length);
};
const lbAudioDiag = (event: string, details: Record<string, unknown> = {}) => {
  try {
    const row: LbAudioDiagnostic = { at: new Date().toISOString(), event, details };
    const rows = JSON.parse(localStorage.getItem(LB_AUDIO_DIAG_KEY) || '[]') as Array<Record<string, unknown>>;
    rows.push({ at: row.at, event, ...details });
    localStorage.setItem(LB_AUDIO_DIAG_KEY, JSON.stringify(rows.slice(-300)));
    const callsign = String(details.callsign || readCallsign()).trim().toUpperCase();
    const roomValue = details.room || localStorage.getItem('community_chat_active_room');
    const room_key = roomValue === '11m' ? '11m' : 'ham';
    let device_token = localStorage.getItem('community_chat_identity_token') || '';
    if (!device_token) {
      device_token = crypto.randomUUID();
      localStorage.setItem('community_chat_identity_token', device_token);
    }
    if (callsign && device_token) {
      lbAudioDiagPending.push({ callsign, room_key, device_token, event: row });
      if (lbAudioDiagPending.length > 240) lbAudioDiagPending.splice(0, lbAudioDiagPending.length - 240);
      if (!lbAudioDiagFlushTimer) lbAudioDiagFlushTimer = setTimeout(() => void flushLbAudioDiagnostics(), 1200);
    }
  } catch { /* El diagnóstico nunca debe interrumpir el audio. */ }
};
const summarizeNegotiationSdp = (sdp?: string | null) => {
  if (!sdp) return [];
  const sections: Array<{ media: string; mid: string | null; direction: string | null; lines: string[] }> = [];
  let current: { media: string; mid: string | null; direction: string | null; lines: string[] } | null = null;
  for (const raw of sdp.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('m=')) {
      if (current) sections.push(current);
      current = { media: line.slice(2).split(' ')[0] || 'unknown', mid: null, direction: null, lines: [] };
      if (current.media === 'audio') current.lines.push(line);
      continue;
    }
    if (!current || current.media !== 'audio') continue;
    if (line.startsWith('a=mid:')) current.mid = line.slice(6);
    else if (/^a=(sendrecv|sendonly|recvonly|inactive)$/.test(line)) current.direction = line.slice(2);
    else if (/^a=(rtpmap|fmtp|rtcp-mux|msid|ssrc|setup):?/.test(line)) current.lines.push(line.slice(0, 300));
  }
  if (current) sections.push(current);
  return sections.filter(section => section.media === 'audio');
};
const logWebRtcNegotiation = (pc: RTCPeerConnection, phase: string, peerId: string, sessionId: string, callsign: string, room: string) => {
  try {
    const summarizeDescription = (description: RTCSessionDescription | null) => ({
      type: description?.type || null,
      audio: summarizeNegotiationSdp(description?.sdp),
    });
    const transceivers = pc.getTransceivers().map(transceiver => {
      const sender = transceiver.sender;
      const receiver = transceiver.receiver;
      let senderCodecs: unknown[] = [];
      let receiverCodecs: unknown[] = [];
      try { senderCodecs = (sender.getParameters().codecs || []).map(codec => ({ mimeType: codec.mimeType, clockRate: codec.clockRate, channels: codec.channels ?? null, payloadType: codec.payloadType, parameters: codec.sdpFmtpLine || '' })); } catch {}
      try { receiverCodecs = (receiver.getParameters().codecs || []).map(codec => ({ mimeType: codec.mimeType, clockRate: codec.clockRate, channels: codec.channels ?? null, payloadType: codec.payloadType, parameters: codec.sdpFmtpLine || '' })); } catch {}
      return {
        mid: transceiver.mid,
        direction: transceiver.direction,
        currentDirection: transceiver.currentDirection,
        senderTrackId: sender.track?.id || null,
        senderTrackState: sender.track?.readyState || null,
        receiverTrackId: receiver.track?.id || null,
        receiverTrackState: receiver.track?.readyState || null,
        senderCodecs,
        receiverCodecs,
      };
    });
    lbAudioDiag('webrtc-sdp-diagnostics', {
      room, callsign, peer: peerId.slice(0, 8), session: sessionId.slice(0, 8), phase,
      signalingState: pc.signalingState,
      connectionState: pc.connectionState,
      iceConnectionState: pc.iceConnectionState,
      iceGatheringState: pc.iceGatheringState,
      localDescription: summarizeDescription(pc.localDescription),
      remoteDescription: summarizeDescription(pc.remoteDescription),
      transceivers,
    });
  } catch (error) {
    lbAudioDiag('webrtc-sdp-diagnostics-error', { room, callsign, peer: peerId.slice(0, 8), session: sessionId.slice(0, 8), phase, error: String(error) });
  }
};
// Capture the diagnostic flag at module evaluation, before the installed-PWA
// router or service-worker navigation can normalize the URL. Keep a short-lived
// localStorage copy as well as sessionStorage so same-origin app navigation does
// not silently drop the test mode. The flag expires automatically after 2 hours.
const DIAGNOSTIC_CODEC_MODE_KEY = 'lb_codec_test';
const DIAGNOSTIC_CODEC_EXPIRY_KEY = 'lb_codec_test_expires';
const readDiagnosticCodecRequest = (): string => {
  try {
    const searchMode = new URLSearchParams(window.location.search).get(DIAGNOSTIC_CODEC_MODE_KEY);
    const hash = window.location.hash || '';
    const hashQuery = hash.includes('?') ? new URLSearchParams(hash.slice(hash.indexOf('?') + 1)).get(DIAGNOSTIC_CODEC_MODE_KEY) : null;
    return String(searchMode || hashQuery || '').trim().toLowerCase();
  } catch {
    return '';
  }
};
const INITIAL_DIAGNOSTIC_CODEC_MODE = (() => {
  try {
    if (typeof window === 'undefined') return '';
    const requested = readDiagnosticCodecRequest();
    if (requested === 'off' || requested === '0' || requested === 'false') {
      window.sessionStorage.removeItem(DIAGNOSTIC_CODEC_MODE_KEY);
      window.localStorage.removeItem(DIAGNOSTIC_CODEC_MODE_KEY);
      window.localStorage.removeItem(DIAGNOSTIC_CODEC_EXPIRY_KEY);
      return '';
    }
    if (requested) {
      window.sessionStorage.setItem(DIAGNOSTIC_CODEC_MODE_KEY, requested);
      window.localStorage.setItem(DIAGNOSTIC_CODEC_MODE_KEY, requested);
      window.localStorage.setItem(DIAGNOSTIC_CODEC_EXPIRY_KEY, String(Date.now() + 2 * 60 * 60 * 1000));
      return requested;
    }
    const expiresAt = Number(window.localStorage.getItem(DIAGNOSTIC_CODEC_EXPIRY_KEY) || 0);
    if (expiresAt && Date.now() > expiresAt) {
      window.sessionStorage.removeItem(DIAGNOSTIC_CODEC_MODE_KEY);
      window.localStorage.removeItem(DIAGNOSTIC_CODEC_MODE_KEY);
      window.localStorage.removeItem(DIAGNOSTIC_CODEC_EXPIRY_KEY);
      return '';
    }
    return window.sessionStorage.getItem(DIAGNOSTIC_CODEC_MODE_KEY)
      || window.localStorage.getItem(DIAGNOSTIC_CODEC_MODE_KEY)
      || '';
  } catch {
    return '';
  }
})();
const getDiagnosticCodecMode = (): string => {
  if (INITIAL_DIAGNOSTIC_CODEC_MODE) return INITIAL_DIAGNOSTIC_CODEC_MODE;
  try {
    const requested = readDiagnosticCodecRequest();
    if (requested === 'off' || requested === '0' || requested === 'false') {
      window.sessionStorage.removeItem(DIAGNOSTIC_CODEC_MODE_KEY);
      window.localStorage.removeItem(DIAGNOSTIC_CODEC_MODE_KEY);
      window.localStorage.removeItem(DIAGNOSTIC_CODEC_EXPIRY_KEY);
      return '';
    }
    if (requested) {
      window.sessionStorage.setItem(DIAGNOSTIC_CODEC_MODE_KEY, requested);
      window.localStorage.setItem(DIAGNOSTIC_CODEC_MODE_KEY, requested);
      window.localStorage.setItem(DIAGNOSTIC_CODEC_EXPIRY_KEY, String(Date.now() + 2 * 60 * 60 * 1000));
      return requested;
    }
    const expiresAt = Number(window.localStorage.getItem(DIAGNOSTIC_CODEC_EXPIRY_KEY) || 0);
    if (expiresAt && Date.now() > expiresAt) {
      window.sessionStorage.removeItem(DIAGNOSTIC_CODEC_MODE_KEY);
      window.localStorage.removeItem(DIAGNOSTIC_CODEC_MODE_KEY);
      window.localStorage.removeItem(DIAGNOSTIC_CODEC_EXPIRY_KEY);
      return '';
    }
    return window.sessionStorage.getItem(DIAGNOSTIC_CODEC_MODE_KEY)
      || window.localStorage.getItem(DIAGNOSTIC_CODEC_MODE_KEY)
      || 'pcmu';
  } catch {
    return 'pcmu';
  }
};
// Prueba A/B aislada: añadir ?lb_codec_test=pcmu en ambos dispositivos fuerza
// PCMU (G.711) solo para las negociaciones nuevas de LB COMUNICACION.
// Sin el parámetro, la lista de códecs y el comportamiento normal no cambian.
const applyDiagnosticCodecPreferences = (pc: RTCPeerConnection, callsign: string, room: string, peerId: string, sessionId: string) => {
  const mode = getDiagnosticCodecMode();
  if (mode !== 'pcmu') return;
  try {
    const capabilities = RTCRtpSender.getCapabilities?.('audio')?.codecs || [];
    const pcmu = capabilities.filter(codec => String(codec.mimeType || '').toLowerCase() === 'audio/pcmu');
    const audioTransceivers = pc.getTransceivers().filter(transceiver =>
      transceiver.receiver.track?.kind === 'audio' || transceiver.sender.track?.kind === 'audio'
    );
    if (!pcmu.length || !audioTransceivers.length) {
      lbAudioDiag('codec-test-unavailable', { room, callsign, peer: peerId.slice(0,8), session: sessionId.slice(0,8), mode, pcmuAvailable: pcmu.length > 0, audioTransceivers: audioTransceivers.length, signalingState: pc.signalingState });
      return;
    }
    const applied: Array<{ mid: string | null; direction: RTCRtpTransceiverDirection; senderTrack: string | null }> = [];
    for (const transceiver of audioTransceivers) {
      if (typeof transceiver.setCodecPreferences !== 'function') throw new Error('RTCRtpTransceiver.setCodecPreferences no disponible');
      transceiver.setCodecPreferences(pcmu);
      applied.push({ mid: transceiver.mid, direction: transceiver.direction, senderTrack: transceiver.sender.track?.kind || null });
    }
    lbAudioDiag('codec-test-applied', { room, callsign, peer: peerId.slice(0,8), session: sessionId.slice(0,8), mode, selected: pcmu.map(codec => ({ mimeType: codec.mimeType, clockRate: codec.clockRate, channels: codec.channels ?? null })), transceivers: applied, signalingState: pc.signalingState });
  } catch (error) {
    lbAudioDiag('codec-test-error', { room, callsign, peer: peerId.slice(0,8), session: sessionId.slice(0,8), mode, signalingState: pc.signalingState, error: String(error) });
  }
};

const readCallsign = () => (
  localStorage.getItem('community_chat_active_callsign')
  || localStorage.getItem('community_chat_sd')
  || ''
).trim().toUpperCase();

const radioPreferenceKey = (name: string) => `lb_radio_${name}_${readCallsign() || 'default'}`;
const readRadioPreference = (name: string, fallback: number) => {
  const saved = localStorage.getItem(radioPreferenceKey(name));
  return saved === null ? fallback : Number(saved);
};

const identityTokenForDevice = () => {
  let token = localStorage.getItem('community_chat_identity_token') || '';
  if (!token) {
    token = crypto.randomUUID();
    localStorage.setItem('community_chat_identity_token', token);
  }
  return token;
};

const SuperstarMeter: React.FC<{ level: number; transmitting: boolean }> = ({ level, transmitting }) => {
  const normalized = Math.max(0, Math.min(1, level));
  const needleAngle = (-140 + normalized * 100) * Math.PI / 180;
  const needleX = 160 + Math.cos(needleAngle) * 91;
  const needleY = 108 + Math.sin(needleAngle) * 91;
  return (
    <div className="w-full max-w-[360px] rounded-md border-[5px] border-zinc-500 bg-zinc-900 p-1 shadow-[inset_0_0_14px_#000,0_5px_18px_#0008]">
      <svg viewBox="0 0 320 126" role="img" aria-label="Medidor analógico de aguja móvil estilo Superstar 3900. Escalas curvas SWR, CAL, RF y SIG; lectura de nivel de audio recibido o transmitido, no potencia RF calibrada." className="block w-full">
        <defs>
          <linearGradient id="ss3900-face" x2="0" y2="1"><stop stopColor="#17241b"/><stop offset="1" stopColor="#07110b"/></linearGradient>
          <linearGradient id="ss3900-glass" x2="0" y2="1"><stop stopColor="#fff" stopOpacity=".2"/><stop offset=".42" stopColor="#fff" stopOpacity="0"/><stop offset="1" stopColor="#000" stopOpacity=".2"/></linearGradient>
          <linearGradient id="ss3900-needle" x2="0" y2="1"><stop stopColor="#fff3d0"/><stop offset="1" stopColor="#d74335"/></linearGradient>
        </defs>
        <rect x="2" y="2" width="316" height="122" rx="5" fill="url(#ss3900-face)" stroke="#a8aaa3" strokeWidth="2"/>
        <rect x="12" y="12" width="296" height="99" rx="2" fill="#050b07" stroke="#687466" strokeWidth="1"/>
        <g fill="none" strokeLinecap="round">
          <path d="M24 96 Q160 4 296 96" stroke="#36c98a" strokeWidth="2.2"/>
          <path d="M35 99 Q160 24 285 99" stroke="#a6c96a" strokeWidth="1.8"/>
          <path d="M48 103 Q160 44 272 103" stroke="#36c98a" strokeWidth="1.8"/>
          <path d="M252 71 Q274 80 293 96" stroke="#ef5948" strokeWidth="3"/>
        </g>
        <g stroke="#8acb91" strokeWidth="1.1">
          {Array.from({length:11},(_,i)=>{const angle=(-140+i*10)*Math.PI/180;const x1=160+Math.cos(angle)*82;const y1=108+Math.sin(angle)*82;const x2=160+Math.cos(angle)*94;const y2=108+Math.sin(angle)*94;return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2}/>;})}
        </g>
        <g fontFamily="Arial,sans-serif" fontWeight="bold" textAnchor="middle">
          <text x="34" y="38" fill="#36c98a" fontSize="9" letterSpacing=".7">SWR</text>
          <text x="86" y="26" fill="#36c98a" fontSize="9">1</text><text x="160" y="17" fill="#36c98a" fontSize="9">2</text><text x="234" y="26" fill="#36c98a" fontSize="9">3</text>
          <text x="286" y="44" fill="#ef5948" fontSize="9">CAL</text>
          <text x="40" y="72" fill="#a6c96a" fontSize="9">RF</text>
          <text x="81" y="55" fill="#a6c96a" fontSize="8">0</text><text x="121" y="43" fill="#a6c96a" fontSize="8">2</text><text x="160" y="39" fill="#a6c96a" fontSize="8">4</text><text x="199" y="43" fill="#a6c96a" fontSize="8">6</text><text x="239" y="55" fill="#a6c96a" fontSize="8">8</text><text x="278" y="72" fill="#a6c96a" fontSize="8">10</text>
          <text x="44" y="101" fill="#36c98a" fontSize="9">SIG</text>
          <text x="82" y="87" fill="#36c98a" fontSize="8">S1</text><text x="121" y="76" fill="#36c98a" fontSize="8">S3</text><text x="160" y="72" fill="#36c98a" fontSize="8">S5</text><text x="199" y="76" fill="#36c98a" fontSize="8">S7</text><text x="238" y="87" fill="#36c98a" fontSize="8">S9</text><text x="280" y="101" fill="#ef5948" fontSize="8">+30</text>
        </g>
        <line x1="160" y1="108" x2={needleX} y2={needleY} stroke="url(#ss3900-needle)" strokeWidth="2.7" strokeLinecap="round"/>
        <circle cx="160" cy="108" r="5.5" fill="#c7bda0" stroke="#3b3b35" strokeWidth="2"/>
        <circle cx="160" cy="108" r="1.8" fill="#f5e9c7"/>
        <rect x="12" y="12" width="296" height="99" rx="2" fill="url(#ss3900-glass)" pointerEvents="none"/>
        <text x="160" y="120" textAnchor="middle" fill={transmitting ? "#ff6b55" : "#9fd27c"} fontSize="7" letterSpacing="1">{transmitting ? "TX · AUDIO" : "RX · AUDIO"}</text>
      </svg>
    </div>
  );
};

const RadioKnob: React.FC<{label:string;value:number;onChange:(v:number)=>void}> = ({label,value,onChange}) => {
  const angle=-135+value*2.7;
  return <label className="flex min-w-0 flex-col items-center gap-1 text-center"><span className="max-w-full break-words text-[8px] font-black tracking-[.08em] text-amber-100 drop-shadow-[0_1px_2px_#000] sm:text-[9px] sm:tracking-widest">{label}</span><span className="relative block h-10 w-10 rounded-full sm:h-14 sm:w-14 border border-amber-100/30 bg-[radial-gradient(circle_at_32%_25%,#77736a,#33332f_48%,#090a08)] shadow-[inset_0_2px_5px_#ffffff35,0_5px_8px_#000b]"><span className="absolute inset-1 rounded-full border border-white/10 bg-[conic-gradient(from_220deg,#aaa69c,#292a26,#151612,#77736a)]"/><span className="absolute left-1/2 top-1/2 h-5 w-[3px] origin-[50%_100%] rounded-full bg-amber-200" style={{transform:'translate(-50%,-100%) rotate('+angle+'deg)'}}/><input aria-label={label} type="range" min="0" max="100" value={value} onChange={e=>onChange(Number(e.target.value))} className="absolute inset-0 h-full w-full cursor-pointer opacity-0"/></span><span className="text-[10px] font-black text-amber-100 drop-shadow-[0_1px_2px_#000]">{value}%</span></label>;
};

export const LBComunica: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [backgroundEnabled, setBackgroundEnabled] = useState(false);
  const [rxInLogBook, setRxInLogBook] = useState(() => localStorage.getItem('lb_rx_autostart') !== '0');
  // El control nativo solo existe dentro del APK Android; no mostrarlo en PC ni en la PWA.
  const isAndroidNativeApp = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent) && typeof (window as any).LogBookApp?.startBackgroundAudio === 'function';
  const sessionActive = isOpen || backgroundEnabled || rxInLogBook;
  useEffect(() => { localStorage.setItem('lb_rx_autostart', rxInLogBook ? '1' : '0'); }, [rxInLogBook]);

  const [activeCallsign, setActiveCallsign] = useState(readCallsign);
  const [dogonSelectedRoom, setDogonSelectedRoom] = useState<'ham'|'11m'>(()=>localStorage.getItem('community_chat_active_room')==='11m'?'11m':'ham');
  const isDogonDualAccount = activeCallsign.trim().toUpperCase()==='DOGON1K' || (localStorage.getItem('community_chat_sd')||'').trim().toUpperCase()==='DOGON1K';
  const room: 'ham'|'11m' = isDogonDualAccount ? dogonSelectedRoom : (is11MeterStationIdentifier(activeCallsign) ? '11m' : 'ham');
  const isElevenMeters = room === '11m';
  const roomTitle = isElevenMeters ? '11 METROS' : 'RADIOAFICIONADOS';
  const [deviceToken, setDeviceToken] = useState('');
  useEffect(() => { setDeviceToken(identityTokenForDevice()); }, []);

  // La recuperación/sincronización de identidad puede renovar el token después
  // de montar LB COMUNICACION. Actualizarlo aquí fuerza una nueva sesión Realtime
  // y evita que el dispositivo siga autenticándose con un token obsoleto.
  useEffect(() => {
    const refreshIdentityToken = (event?: Event) => {
      const eventToken = event instanceof CustomEvent
        ? String((event.detail as { token?: string } | undefined)?.token || '')
        : '';
      const nextToken = eventToken || localStorage.getItem('community_chat_identity_token') || '';
      if (nextToken && nextToken !== deviceToken) {
        if (talkingRef.current || beginningRef.current || pttIntentRef.current) void releaseTurn();
        setDeviceToken(nextToken);
      }
    };
    window.addEventListener('community-identity-token-updated', refreshIdentityToken);
    window.addEventListener('storage', refreshIdentityToken);
    return () => {
      window.removeEventListener('community-identity-token-updated', refreshIdentityToken);
      window.removeEventListener('storage', refreshIdentityToken);
    };
  }, [deviceToken]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [connection, setConnection] = useState<'idle'|'connecting'|'connected'|'error'>('idle');
  const [channelGeneration,setChannelGeneration] = useState(0);
  const channelReconnectAttemptRef = useRef(0);
  const [mobileListOpen, setMobileListOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [isTalking, setIsTalking] = useState(false);
  const [isQueued, setIsQueued] = useState(false);
  const [pttPending, setPttPending] = useState(false);
  const pttActionRef = useRef(false);
  const [queuePosition, setQueuePosition] = useState(0);
  const [activeSpeaker, setActiveSpeaker] = useState('');
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [roomTxLimitSeconds, setRoomTxLimitSeconds] = useState(60);
  const [roomTxAdmin, setRoomTxAdmin] = useState(false);
  const [roomTxSaving, setRoomTxSaving] = useState(false);
  const [roomTxNotice, setRoomTxNotice] = useState('');
  const pttMode = 'toggle' as const;
  useEffect(()=>{localStorage.removeItem('lb_comunica_ptt_mode_v2');localStorage.removeItem('lb_comunica_ptt_mode');},[]);
  const pttTouchGestureRef = useRef<{x:number;y:number;timer:ReturnType<typeof setTimeout>|null;cancelled:boolean}|null>(null);
  const [showConsent, setShowConsent] = useState(false);
  const [pttError, setPttError] = useState('');
  const copyAudioDiagnostics = async () => {
    try {
      const rows = JSON.parse(localStorage.getItem(LB_AUDIO_DIAG_KEY) || '[]');
      await navigator.clipboard.writeText(JSON.stringify({ exportedAt:new Date().toISOString(), room, callsign:activeCallsign, device:navigator.userAgent, relayOnly:new URLSearchParams(window.location.search).get('lb_ice_relay')==='1', events:rows }, null, 2));
      setPttError('Diagnóstico copiado. Envíalo para revisar ambos dispositivos.');
    } catch { setPttError('No se pudo copiar el diagnóstico.'); }
  };
  const [shareOpen, setShareOpen] = useState(false);
  const [shareLanguage, setShareLanguage] = useState<'auto' | AppLanguage>('auto');
  const [shareBusy, setShareBusy] = useState(false);
  const [shareNotice, setShareNotice] = useState('');
  const [remoteTalkers, setRemoteTalkers] = useState<string[]>([]);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [archiveUnreadCount, setArchiveUnreadCount] = useState(0);
  const [retentionPolicy, setRetentionPolicy] = useState<'daily'|'7days'|'manual'>('7days');
  const [saveWhenAbsent, setSaveWhenAbsent] = useState(true);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [playingIndex, setPlayingIndex] = useState(-1);
  const [playAll, setPlayAll] = useState(false);
  const [meterLevel, setMeterLevel] = useState(0.08);
  const meterFrameRef = useRef<number | null>(null);
  const [rfGain,setRfGain]=useState(()=>readRadioPreference('rf_gain',100));
  const [micGain,setMicGain]=useState(()=>Number(localStorage.getItem('lb_radio_mic_gain')||70));
  const [squelch,setSquelch]=useState(()=>Number(localStorage.getItem('lb_radio_squelch')||0));
  const [clarifier,setClarifier]=useState(()=>Number(localStorage.getItem('lb_radio_clarifier')||50));
  const [radioVolume,setRadioVolume]=useState(()=>readRadioPreference('volume',100));
  const [radioReceive,setRadioReceive]=useState(()=>localStorage.getItem('lb_radio_receive')!=='0');
  const [audioProfile,setAudioProfile]=useState<'radio'|'clean'>('clean'); // Modo temporal de prueba: audio sin efectos.
  const panelLight = false;
  const channelRef = useRef<any>(null);
  const talkerStatesRef = useRef<Map<string,'Transmitiendo'|'Escuchando'>>(new Map());
  const streamRef = useRef<MediaStream|null>(null);
  const prewarmedMicRef = useRef<MediaStream|null>(null);
  const recorderRef = useRef<MediaRecorder|null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingStartedAtRef = useRef(0);
  const peerMapRef = useRef<Map<string,PeerEntry>>(new Map());

  // Autoplay can be denied until a real user gesture. Retry every live remote
  // audio element synchronously from the next tap/key, without changing its route.
  useEffect(() => {
    if (!sessionActive) return;
    const unlockRemotePlayback = () => {
      for (const [peerKey, entry] of peerMapRef.current) {
        if (entry.pc.connectionState === 'closed' || !entry.audio.srcObject) continue;
        if (entry.context?.state === 'suspended') {
          void entry.context.resume().then(() => {
            lbAudioDiag('rx-audio-context-unlocked', {
              room, callsign: activeCallsign, peer: peerKey.slice(0, peerKey.indexOf(':')),
              contextState: entry.context?.state || 'missing',
            });
          }).catch(error => lbAudioDiag('rx-audio-context-unlock-failed', {
            room, callsign: activeCallsign, peer: peerKey.slice(0, peerKey.indexOf(':')),
            error: String(error).slice(0, 140),
          }));
        }
        if (entry.audio.paused) {
          void entry.audio.play().then(() => {
            lbAudioDiag('audio-play-unlocked', {
              room, callsign: activeCallsign, peer: peerKey.slice(0, peerKey.indexOf(':')),
              paused: entry.audio.paused, readyState: entry.audio.readyState,
              contextState: entry.context?.state || 'direct',
            });
          }).catch(error => lbAudioDiag('audio-play-unlock-failed', {
            room, callsign: activeCallsign, peer: peerKey.slice(0, peerKey.indexOf(':')),
            name: error?.name || 'Error', error: String(error?.message || error).slice(0, 140),
          }));
        }
      }
    };
    document.addEventListener('pointerdown', unlockRemotePlayback, true);
    document.addEventListener('keydown', unlockRemotePlayback, true);
    return () => {
      document.removeEventListener('pointerdown', unlockRemotePlayback, true);
      document.removeEventListener('keydown', unlockRemotePlayback, true);
    };
  }, [sessionActive, activeCallsign, room]);
  const requestedTalkersRef = useRef<Set<string>>(new Set());
  const squelchRef=useRef(squelch);
  const audioProfileRef=useRef(audioProfile);
  const micContextRef=useRef<AudioContext|null>(null);
  const txTrackDiagContextRef=useRef<AudioContext|null>(null);
  const txTrackDiagFrameRef=useRef<number|null>(null);
  const micGainRef=useRef<GainNode|null>(null);
  const processedMicRef=useRef<MediaStream|null>(null);
  const pendingIceRef = useRef<Map<string,RTCIceCandidateInit[]>>(new Map());
  const sessionRef = useRef('');
  const talkingRef = useRef(false);
  const beginningRef = useRef(false);
  const turnCancelledRef = useRef(false);
  const pttIntentRef = useRef(false);
  const activeLeaseRef = useRef<string|null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement|null>(null);
  const playbackObjectUrlRef = useRef<string>('');
  const playbackRequestRef = useRef(0);
  const playbackContextRef = useRef<AudioContext|null>(null);
  const playbackNodesRef = useRef<{tone:BiquadFilterNode;high:BiquadFilterNode;low:BiquadFilterNode;compressor:DynamicsCompressorNode;gate:GainNode;rf:GainNode;analyser:AnalyserNode;noiseGain:GainNode;noiseSource:AudioBufferSourceNode;qrmGain:GainNode;qrmSource:AudioBufferSourceNode;gateFrame:number|null}>({} as any);
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }]);
  const iceServersExpiresAtRef = useRef<number|null>(null);
  const iceConfigFailureRef = useRef('');

  useEffect(()=>{
    if(!isOpen||!audioPlayerRef.current)return;
    const player=audioPlayerRef.current;
    player.crossOrigin='anonymous';
    const Ctor=window.AudioContext||(window as any).webkitAudioContext;
    if(!Ctor)return;
    let ctx:AudioContext;
    try{
      ctx=new Ctor();
      const source=ctx.createMediaElementSource(player);
      const high=ctx.createBiquadFilter();high.type='highpass';high.Q.value=.707;
      const low=ctx.createBiquadFilter();low.type='lowpass';low.Q.value=.707;
      const tone=ctx.createBiquadFilter();tone.type='peaking';tone.Q.value=.85;
      const compressor=ctx.createDynamicsCompressor();compressor.attack.value=.012;compressor.release.value=.22;
      const analyser=ctx.createAnalyser();analyser.fftSize=512;
      const gate=ctx.createGain();gate.gain.value=1;const rf=ctx.createGain();
      source.connect(high);high.connect(low);low.connect(tone);tone.connect(compressor);compressor.connect(analyser);analyser.connect(gate);gate.connect(rf);
      const noise=createRadioNoise(ctx,rf);const qrm=createRadioInterference(ctx,rf);rf.connect(ctx.destination);
      playbackContextRef.current=ctx;
      playbackNodesRef.current={tone,high,low,compressor,gate,rf,analyser,noiseGain:noise.gain,noiseSource:noise.source,qrmGain:qrm.gain,qrmSource:qrm.source,gateFrame:null};
    }catch{playbackContextRef.current=null;}
    return ()=>{
      const nodes=playbackNodesRef.current;
      if(nodes.gateFrame!==null&&nodes.gateFrame!==undefined)cancelAnimationFrame(nodes.gateFrame);
      try{nodes.noiseSource?.stop();nodes.noiseSource?.disconnect();nodes.noiseGain?.disconnect();nodes.qrmSource?.stop();nodes.qrmSource?.disconnect();nodes.qrmGain?.disconnect();}catch{}
      player.pause();player.removeAttribute('src');player.load();
      playbackRequestRef.current++;
      if(playbackObjectUrlRef.current){URL.revokeObjectURL(playbackObjectUrlRef.current);playbackObjectUrlRef.current='';}
      void playbackContextRef.current?.close().catch(()=>{});
      playbackContextRef.current=null;playbackNodesRef.current={} as any;
    };
  },[isOpen]);
  useEffect(()=>{
    const ctx=playbackContextRef.current;const n=playbackNodesRef.current;
    if(!ctx||!n?.tone)return;
    const now=ctx.currentTime;
    n.high.frequency.setTargetAtTime(audioProfile==='radio'?220:10,now,.08);
    n.low.frequency.setTargetAtTime(audioProfile==='radio'?3400:20000,now,.08);
    n.tone.frequency.setTargetAtTime(1450+(clarifier-50)*12,now,.08);
    n.tone.gain.setTargetAtTime(audioProfile==='radio'?1.2+((clarifier-50)/50)*1.2:0,now,.08);
    n.compressor.threshold.setTargetAtTime(audioProfile==='radio'?-20:0,now,.08);
    n.compressor.knee.setTargetAtTime(audioProfile==='radio'?24:0,now,.08);
    n.compressor.ratio.setTargetAtTime(audioProfile==='radio'?1.6:1,now,.08);
    n.rf.gain.setTargetAtTime(radioReceive?Math.max(0.32,(rfGain/100)*(radioVolume/100)):0.32,now,.04);
    n.noiseGain.gain.setTargetAtTime(audioProfile==='radio'?((room === '11m')?0.070:0.054)-(squelch/100)*((room === '11m')?0.00034:0.00030):0,now,.18);
    n.qrmGain.gain.setTargetAtTime(audioProfile==='radio'?((room === '11m')?0.135:0.12):0,now,.2);
    if(n.gateFrame!==null)cancelAnimationFrame(n.gateFrame);
    const samples=new Uint8Array(n.analyser.fftSize);
    let voiceOpen=false;
    const updateGate=()=>{if(playbackContextRef.current!==ctx)return;n.analyser.getByteTimeDomainData(samples);let sum=0;for(let i=0;i<samples.length;i++){const v=(samples[i]-128)/128;sum+=v*v;}const rms=Math.sqrt(sum/samples.length);const threshold=0.0015+(squelch/100)*.018;if(squelch<=0)voiceOpen=true;else if(voiceOpen?rms<threshold*.85:rms>threshold*1.15)voiceOpen=!voiceOpen;n.gate.gain.setTargetAtTime(voiceOpen?1:0.32,ctx.currentTime,voiceOpen?0.02:0.18);
      n.noiseGain.gain.setTargetAtTime(audioProfile==='radio'?(voiceOpen?((room === '11m')?0.028:0.022):Math.max((room === '11m')?0.034:0.027,((room === '11m')?0.080:0.066)-squelch*((room === '11m')?0.00034:0.00030))):0,ctx.currentTime,voiceOpen?0.08:0.35);
      n.qrmGain.gain.setTargetAtTime(audioProfile==='radio'?(voiceOpen?((room === '11m')?0.052:0.045):((room === '11m')?0.135:0.12)):0,ctx.currentTime,voiceOpen?0.12:0.3);
      n.gateFrame=requestAnimationFrame(updateGate);};
    n.gateFrame=requestAnimationFrame(updateGate);
  },[audioProfile,rfGain,squelch,clarifier,radioVolume,radioReceive,isOpen,activeCallsign,room]);
  useEffect(()=>{squelchRef.current=squelch;},[squelch]);
  useEffect(()=>{audioProfileRef.current=audioProfile;},[audioProfile]);
  // Llamadas de estaciones ficticias desactivadas: prueba de comunicación real.

  // Las llamadas de estaciones ficticias quedan desactivadas para probar la comunicación real.

  // Continuous static, QRM and QRN in both rooms; it ducks while an operator transmits.
  useEffect(()=>{
    if(!sessionActive || connection!=='connected' || audioProfile!=='radio') return;
    const Ctor=window.AudioContext||(window as any).webkitAudioContext;
    if(!Ctor) return;
    let ctx:AudioContext;
    try{ctx=new Ctor();}catch{return;}
    const noise=createRadioNoise(ctx,ctx.destination);
    const qrm=createRadioInterference(ctx,ctx.destination);
    let timer:number|null=null;
    const update=()=>{
      const state=channelRef.current?.presenceState?.()||{};
      const peers=Object.values(state).flat() as Participant[];
      const transmitting=isTalking||!!activeSpeaker||remoteTalkers.length>0||peers.some(p=>p.status==='Transmitiendo');
      const localLevel=Math.max(0.05,Math.min(1,(radioVolume/100)*(rfGain/100)))*(radioReceive?1:0.35);
      const duck=transmitting?0.22:1;
      const eleven=(room === '11m');
      noise.gain.gain.setTargetAtTime((eleven?0.052:0.046)*localLevel*duck,ctx.currentTime,0.18);
      qrm.gain.gain.setTargetAtTime((eleven?0.092:0.078)*localLevel*duck,ctx.currentTime,0.22);
    };
    void ctx.resume();update();timer=window.setInterval(update,300);
    return ()=>{if(timer)clearInterval(timer);try{noise.source.stop();qrm.source.stop();noise.source.disconnect();qrm.source.disconnect();noise.gain.disconnect();qrm.gain.disconnect();}catch{}void ctx.close().catch(()=>{});};
  },[sessionActive,connection,audioProfile,isTalking,activeSpeaker,remoteTalkers.length,participants,activeCallsign,radioVolume,rfGain,radioReceive,room]);

  // Distant environmental dog barks: local ambience only, never sent or recorded.
  useEffect(()=>{
    if(!sessionActive || connection!=='connected' || audioProfile!=='radio' || isTalking || activeSpeaker || remoteTalkers.length) return;
    const Ctor=window.AudioContext||(window as any).webkitAudioContext;
    if(!Ctor) return;
    let ctx:AudioContext;
    try{ctx=new Ctor();}catch{return;}
    let cancelled=false;
    let timer:ReturnType<typeof setTimeout>|null=null;
    const bark=()=>{
      if(cancelled||document.hidden||isTalking||activeSpeaker||remoteTalkers.length){schedule(18000+Math.random()*30000);return;}
      const now=ctx.currentTime;
      const duration=.24+Math.random()*.12;
      const length=Math.ceil(ctx.sampleRate*duration);
      const buffer=ctx.createBuffer(1,length,ctx.sampleRate);
      const data=buffer.getChannelData(0);
      for(let i=0;i<length;i++){
        const t=i/length;
        const envelope=Math.pow(Math.sin(Math.PI*t),1.3)*(1-t*.45);
        data[i]=(Math.random()*2-1)*envelope;
      }
      const source=ctx.createBufferSource();source.buffer=buffer;
      const band=ctx.createBiquadFilter();band.type='bandpass';band.frequency.value=520+Math.random()*260;band.Q.value=.7;
      const low=ctx.createBiquadFilter();low.type='lowpass';low.frequency.value=1450;
      const gain=ctx.createGain();gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(.018+Math.random()*.008,now+.035);gain.gain.exponentialRampToValueAtTime(.0001,now+duration);
      source.connect(band);band.connect(low);low.connect(gain);gain.connect(ctx.destination);
      source.start(now);source.stop(now+duration+.02);
      source.onended=()=>{try{source.disconnect();band.disconnect();low.disconnect();gain.disconnect();}catch{}};
      // Occasionally a second, slightly quieter bark follows the first.
      if(Math.random()<.58){
        const delay=.28+Math.random()*.42;
        timer=setTimeout(()=>{if(!cancelled)barkSingle();},delay*1000);
      }else schedule(55000+Math.random()*95000);
    };
    const barkSingle=()=>{
      if(cancelled||ctx.state==='closed')return;
      const now=ctx.currentTime,duration=.20+Math.random()*.13,length=Math.ceil(ctx.sampleRate*duration);
      const buffer=ctx.createBuffer(1,length,ctx.sampleRate),data=buffer.getChannelData(0);
      for(let i=0;i<length;i++){const t=i/length;data[i]=(Math.random()*2-1)*Math.pow(Math.sin(Math.PI*t),1.35);}
      const source=ctx.createBufferSource();source.buffer=buffer;
      const band=ctx.createBiquadFilter();band.type='bandpass';band.frequency.value=480+Math.random()*300;band.Q.value=.75;
      const low=ctx.createBiquadFilter();low.type='lowpass';low.frequency.value=1350;
      const gain=ctx.createGain();gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(.013+Math.random()*.006,now+.03);gain.gain.exponentialRampToValueAtTime(.0001,now+duration);
      source.connect(band);band.connect(low);low.connect(gain);gain.connect(ctx.destination);source.start(now);source.stop(now+duration+.02);
      source.onended=()=>{try{source.disconnect();band.disconnect();low.disconnect();gain.disconnect();}catch{}};
      schedule(65000+Math.random()*105000);
    };
    const schedule=(delay:number)=>{if(!cancelled)timer=setTimeout(bark,delay);};
    schedule(35000+Math.random()*55000);
    return ()=>{cancelled=true;if(timer)clearTimeout(timer);void ctx.close().catch(()=>{});};
  },[sessionActive,connection,audioProfile,isTalking,activeSpeaker,remoteTalkers.length]);

  useEffect(()=>{localStorage.setItem('lb_radio_audio_profile',audioProfile);},[audioProfile]);
  useEffect(()=>{localStorage.setItem(radioPreferenceKey('rf_gain'),String(rfGain));localStorage.setItem(radioPreferenceKey('volume'),String(radioVolume));localStorage.setItem('lb_radio_mic_gain',String(micGain));localStorage.setItem('lb_radio_squelch',String(squelch));localStorage.setItem('lb_radio_clarifier',String(clarifier));},[rfGain,micGain,squelch,clarifier,radioVolume]);
  useEffect(()=>{localStorage.setItem('lb_radio_receive',radioReceive?'1':'0');},[radioReceive]);
  useEffect(()=>{localStorage.setItem('lb_radio_panel_light',panelLight?'1':'0');},[panelLight]);
  useEffect(()=>{localStorage.setItem('lb_comunica_ptt_mode_v2',pttMode);localStorage.setItem('lb_comunica_ptt_mode',pttMode);},[pttMode]);
  useEffect(()=>{if(micGainRef.current)micGainRef.current.gain.setTargetAtTime(micGain/70,micGainRef.current.context.currentTime,.04);for(const entry of peerMapRef.current.values()){if(entry.rf)entry.rf.gain.setTargetAtTime(radioReceive?Math.max(0.32,(rfGain/100)*(radioVolume/100)):0.32,entry.context?.currentTime||0,.04);if(entry.noiseGain)entry.noiseGain.gain.setTargetAtTime(audioProfile==='radio'?(isElevenMeters?0.070:0.054)-(squelch/100)*(isElevenMeters?0.00034:0.00030):0,entry.context?.currentTime||0,.18);if(entry.qrmGain)entry.qrmGain.gain.setTargetAtTime(audioProfile==='radio'?(isElevenMeters?0.135:0.12):0,entry.context?.currentTime||0,.2);if(entry.tone){entry.tone.frequency.setTargetAtTime(1450+(clarifier-50)*12,entry.context?.currentTime||0,.08);entry.tone.gain.setTargetAtTime(audioProfile==='radio'?1.2+((clarifier-50)/50)*1.2:0,entry.context?.currentTime||0,.08);}if(entry.high)entry.high.frequency.setTargetAtTime(audioProfile==='radio'?220:10,entry.context?.currentTime||0,.08);if(entry.low)entry.low.frequency.setTargetAtTime(audioProfile==='radio'?3400:20000,entry.context?.currentTime||0,.08);}},[rfGain,micGain,squelch,clarifier,radioVolume,radioReceive,audioProfile,activeCallsign]);



  const api = async (action: string, extra: Record<string,unknown> = {}) => {
    if (!supabase) throw new Error('Supabase no está configurado.');
    const { data, error } = await supabase.functions.invoke('lb-voice', {
      body: { action, callsign: activeCallsign, device_token: deviceToken, room, ...extra },
    });
    if (error) throw error;
    if (!data?.ok) throw new Error(data?.reason || 'No se pudo completar la operación.');
    return data;
  };

  const saveRoomTxLimit = async (nextSeconds:number) => {
    if (!roomTxAdmin || !supabase || !deviceToken) return;
    setRoomTxSaving(true);
    setPttError('');
    try {
      const {data,error} = await supabase.rpc('lb_voice_set_room_tx_limit',{
        p_callsign:activeCallsign,p_token:deviceToken,p_room:room,p_seconds:nextSeconds,
      });
      if(error) throw error;
      if(!data?.ok) throw new Error(data?.reason==='admin_required'?'Solo el administrador de esta sala puede cambiar el tiempo.':'No se pudo guardar el tiempo máximo.');
      const seconds=Number(data.max_tx_seconds);
      setRoomTxLimitSeconds(seconds);
      const notice='El administrador modificó el tiempo a: '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
      setRoomTxNotice(notice);
      const activeChannel=channelRef.current;
      if(activeChannel) {
        const status=await activeChannel.send({type:'broadcast',event:'room-settings',payload:{room,max_tx_seconds:seconds,updated_by:activeCallsign}});
        if(status!=='ok') console.warn('LB COMUNICACION tiempo máximo: aviso no confirmado',status);
      }
    } catch(error) {
      setPttError(error instanceof Error?error.message:'No se pudo guardar el tiempo máximo.');
    } finally {
      setRoomTxSaving(false);
    }
  };

  const sendSignal = async (payload: Signal) => {
    lbAudioDiag('signal-send', { kind:payload.kind, room, to:payload.to.slice(0,8), session:payload.sessionId.slice(0,8) });
    const channel = channelRef.current;
    if (!channel) throw new Error('Canal de señalización no disponible.');
    let lastStatus = 'error';
    for (let attempt = 0; attempt < 3; attempt++) {
      lastStatus = await channel.send({ type: 'broadcast', event: 'signal', payload });
      if (lastStatus === 'ok') { lbAudioDiag('signal-send-ok', { kind:payload.kind, room, attempt:attempt+1 }); return; }
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
    }
    lbAudioDiag('signal-send-failed', { kind:payload.kind, room, status:lastStatus });
    throw new Error('No se pudo entregar la señal WebRTC (' + lastStatus + ').');
  };

  const closePeer = (key: string) => {
    const entry = peerMapRef.current.get(key);
    if (!entry) return;
    if (entry.disconnectTimer) clearTimeout(entry.disconnectTimer);
    if (entry.statsTimer !== undefined) window.clearInterval(entry.statsTimer);
    if (entry.receiverStatsTimer !== undefined) window.clearInterval(entry.receiverStatsTimer);
    entry.disconnectTimer = undefined;
    entry.statsTimer = undefined;
    entry.receiverStatsTimer = undefined;
    entry.pc.ontrack = null;
    entry.pc.onicecandidate = null;
    entry.pc.oniceconnectionstatechange = null;
    entry.pc.onconnectionstatechange = null;
    entry.pc.onsignalingstatechange = null;
    entry.pc.close();
    if(entry.gateFrame)cancelAnimationFrame(entry.gateFrame);
    try{entry.noiseSource?.stop();entry.noiseSource?.disconnect();entry.noiseGain?.disconnect();entry.qrmSource?.stop();entry.qrmSource?.disconnect();entry.qrmGain?.disconnect();}catch{}
    void entry.context?.close().catch(()=>{});
    entry.audio.pause();
    entry.audio.srcObject = null;
    entry.audio.remove();
    peerMapRef.current.delete(key);
    pendingIceRef.current.delete(key);
  };

  const closeAllPeers = () => {
    Array.from(peerMapRef.current.keys()).forEach(closePeer);
    setRemoteTalkers([]);
  };

  const createPeer = async (peerId: string, sessionId: string, callsign: string): Promise<RTCPeerConnection> => {
    const key = peerId + ':' + sessionId;
    const old = peerMapRef.current.get(key);
    if (old) return old.pc;
    const connectionIceServers = iceServersRef.current;
    let iceExpiresAt: number | null = iceServersExpiresAtRef.current;
    const relayOnly = new URLSearchParams(window.location.search).get('lb_ice_relay') === '1';
    // Add ?lb_ice_relay=1 to force TURN for an isolated connectivity test.
    const pc = new RTCPeerConnection({ iceServers: connectionIceServers, iceTransportPolicy: relayOnly ? 'relay' : 'all' });
    const codecTestMode = getDiagnosticCodecMode();
    lbAudioDiag('codec-test-mode-state', {
      room, callsign, peer: peerId.slice(0,8), session: sessionId.slice(0,8),
      mode: codecTestMode || 'off',
      urlHasQuery: window.location.search.includes('lb_codec_test'),
      urlHasHash: window.location.hash.includes('lb_codec_test'),
      sessionStored: window.sessionStorage.getItem(DIAGNOSTIC_CODEC_MODE_KEY) || '',
      localStored: window.localStorage.getItem(DIAGNOSTIC_CODEC_MODE_KEY) || '',
      expiresAt: Number(window.localStorage.getItem(DIAGNOSTIC_CODEC_EXPIRY_KEY) || 0) || null,
    });
    if (codecTestMode === 'pcmu') lbAudioDiag('codec-test-mode-detected', { room, callsign, peer: peerId.slice(0,8), session: sessionId.slice(0,8), mode: codecTestMode });
    const audio = new Audio();
    audio.autoplay = true;
    audio.setAttribute('autoplay', '');
    audio.setAttribute('playsinline', '');
    audio.muted = false;
    audio.defaultMuted = false;
    audio.volume = 1;
    audio.preload = 'auto';
    audio.style.position = 'fixed';
    audio.style.width = '1px';
    audio.style.height = '1px';
    audio.style.opacity = '0';
    audio.style.pointerEvents = 'none';
    document.body.appendChild(audio);
    pc.ontrack = (event) => {
      const remote=event.streams[0]||new MediaStream([event.track]);
      const remoteStreamTrackIds=remote.getAudioTracks().map(track=>track.id);
      lbAudioDiag('remote-track-stream-map', { room, callsign, kind:event.track.kind, trackId:event.track.id, receiverTrackId:event.receiver.track?.id||null, readyState:event.track.readyState, muted:event.track.muted, streamCount:event.streams.length, streamId:remote.id, streamTrackIds:remoteStreamTrackIds, streamContainsEventTrack:remoteStreamTrackIds.includes(event.track.id), peer:peerId.slice(0,8), session:sessionId.slice(0,8) });
      lbAudioDiag('remote-track', { room, callsign, kind:event.track.kind, readyState:event.track.readyState, muted:event.track.muted, streams:event.streams.length, peer:peerId.slice(0,8), session:sessionId.slice(0,8) });
      event.track.onmute = () => lbAudioDiag('remote-track-muted', { room, callsign });
      event.track.onunmute = () => lbAudioDiag('remote-track-unmuted', { room, callsign });
      let isolatedRxFilterTest='';
      try {
        const Ctor=window.AudioContext||(window as any).webkitAudioContext;
        if(!Ctor)throw new Error('Web Audio no disponible');
        const ctx:AudioContext=new Ctor();
        const source=ctx.createMediaStreamSource(remote);
        // Medición pasiva de la pista exacta del receiver, separada del stream que alimenta RX.
        const rawRemoteTrackStream=new MediaStream([event.track]);
        const rawRemoteTrackSource=ctx.createMediaStreamSource(rawRemoteTrackStream);
        const rawRemoteTrackAnalyser=ctx.createAnalyser();rawRemoteTrackAnalyser.fftSize=1024;
        rawRemoteTrackSource.connect(rawRemoteTrackAnalyser);
        const rawRemoteProbeMute=ctx.createGain();rawRemoteProbeMute.gain.value=0;
        rawRemoteTrackAnalyser.connect(rawRemoteProbeMute);rawRemoteProbeMute.connect(ctx.destination);
        const inputAnalyser=ctx.createAnalyser();inputAnalyser.fftSize=512;source.connect(inputAnalyser);
        // Rama de medición silenciosa: mantiene activo el analizador de entrada sin alterar el audio RX.
        const inputProbeMute=ctx.createGain();inputProbeMute.gain.value=0;inputAnalyser.connect(inputProbeMute);inputProbeMute.connect(ctx.destination);
        const receiver=event.receiver;
        const receiverStatsTimer=window.setInterval(()=>{
          if(pc.connectionState!=='connected')return;
          void receiver.getStats().then(report=>{
            for(const stat of report.values()){
              if(stat.type==='inbound-rtp'&&((stat as any).kind==='audio'||(stat as any).mediaType==='audio')){
                const inbound=stat as any;
                const codec=inbound.codecId?report.get(inbound.codecId) as any:null;
                lbAudioDiag('rtp-receiver-track-stats',{room,callsign,peer:peerId.slice(0,8),trackId:event.track.id,trackMuted:event.track.muted,trackReadyState:event.track.readyState,receiverTrackId:receiver.track?.id||null,bytesReceived:inbound.bytesReceived??0,packetsReceived:inbound.packetsReceived??0,packetsLost:inbound.packetsLost??0,packetsDiscarded:inbound.packetsDiscarded??null,jitter:inbound.jitter??null,jitterBufferTarget:inbound.jitterBufferTarget??null,jitterBufferMinimumDelay:inbound.jitterBufferMinimumDelay??null,jitterBufferFlushes:inbound.jitterBufferFlushes??null,fecPacketsReceived:inbound.fecPacketsReceived??null,fecPacketsDiscarded:inbound.fecPacketsDiscarded??null,lastPacketReceivedTimestamp:inbound.lastPacketReceivedTimestamp??null,estimatedPlayoutTimestamp:inbound.estimatedPlayoutTimestamp??null,headerBytesReceived:inbound.headerBytesReceived??null,payloadBytesReceived:inbound.payloadBytesReceived??null,audioLevel:inbound.audioLevel??null,totalAudioEnergy:inbound.totalAudioEnergy??null,totalSamplesDuration:inbound.totalSamplesDuration??null,totalSamplesReceived:inbound.totalSamplesReceived??null,concealedSamples:inbound.concealedSamples??null,silentConcealedSamples:inbound.silentConcealedSamples??null,jitterBufferEmittedCount:inbound.jitterBufferEmittedCount??null,jitterBufferDelay:inbound.jitterBufferDelay??null,decoderImplementation:inbound.decoderImplementation??null,codecId:inbound.codecId??null,codecMimeType:codec?.mimeType??null,codecPayloadType:codec?.payloadType??null,codecClockRate:codec?.clockRate??null,codecChannels:codec?.channels??null,codecSdpFmtpLine:codec?.sdpFmtpLine??null,mid:inbound.mid??null,ssrc:inbound.ssrc??null});
              }
            }
          }).catch(error=>lbAudioDiag('rtp-receiver-stats-error',{room,callsign,peer:peerId.slice(0,8),error:String(error).slice(0,120)}));
        },2000);
        const peerEntry=peerMapRef.current.get(key);if(peerEntry)peerEntry.receiverStatsTimer=receiverStatsTimer;
        const high=ctx.createBiquadFilter();high.type='highpass';high.frequency.value=audioProfile==='radio'?220:10;high.Q.value=.707;
        const low=ctx.createBiquadFilter();low.type='lowpass';low.frequency.value=audioProfile==='radio'?3400:20000;low.Q.value=.707;
        const tone=ctx.createBiquadFilter();tone.type='peaking';tone.frequency.value=1450+(clarifier-50)*12;tone.Q.value=.85;tone.gain.value=audioProfile==='radio'?1.2+((clarifier-50)/50)*1.2:0;
        const compressor=ctx.createDynamicsCompressor();compressor.threshold.value=-20;compressor.knee.value=24;compressor.ratio.value=1.6;compressor.attack.value=.012;compressor.release.value=.22;
        const analyser=ctx.createAnalyser();analyser.fftSize=512;
        const gate=ctx.createGain();gate.gain.value=1;
        const rf=ctx.createGain();rf.gain.value=radioReceive?Math.max(0.32,(rfGain/100)*(radioVolume/100)):0.32;
        const dest=ctx.createMediaStreamDestination();
        const outputAnalyser=ctx.createAnalyser();outputAnalyser.fftSize=512;
        // Pruebas RX aisladas: se activa un solo bloque de procesamiento por ?lb_rx_test=<nombre>.
        // PRUEBA TEMPORAL: recepción directa, sin filtros, compresor, squelch, ruido ni QRM.
         isolatedRxFilterTest='';
         const directRxPlaybackTest=true;
         const noise={gain:ctx.createGain(),source:ctx.createBufferSource()};
         const qrm={gain:ctx.createGain(),source:ctx.createBufferSource()};
        let activeRxTestNode:AudioNode|null=null;
        if(isolatedRxFilterTest==='highpass'){source.connect(high);high.connect(low);low.connect(tone);tone.connect(compressor);compressor.connect(analyser);analyser.connect(gate);gate.connect(rf);
          rf.connect(dest);rf.connect(outputAnalyser);}
        else if(isolatedRxFilterTest==='lowpass'){source.connect(low);activeRxTestNode=low;}
        else if(isolatedRxFilterTest==='clarifier'){source.connect(tone);activeRxTestNode=tone;}
        else if(isolatedRxFilterTest==='compressor'){source.connect(compressor);activeRxTestNode=compressor;}
        else if(isolatedRxFilterTest==='squelch'){source.connect(analyser);analyser.connect(gate);activeRxTestNode=gate;}
        else if(isolatedRxFilterTest==='rf-gain'){source.connect(rf);activeRxTestNode=rf;}
        if(activeRxTestNode){activeRxTestNode.connect(dest);activeRxTestNode.connect(outputAnalyser);}
        else if(!isolatedRxFilterTest){
          // Integración gradual: primera etapa activa únicamente el pasa-altos.
          source.connect(high);activeRxTestNode=high;
        }
        // Ruido/QRM se prueban como capas independientes sobre la pista remota intacta.
        audio.srcObject=isolatedRxFilterTest&&!['noise','qrm'].includes(isolatedRxFilterTest)?dest.stream:remote;
        if(directRxPlaybackTest)lbAudioDiag('rx-direct-playback-test-enabled',{room,callsign,peer:peerId.slice(0,8),session:sessionId.slice(0,8),codecTestMode,streamId:remote.id,trackId:event.track.id,trackEnabled:event.track.enabled,trackMuted:event.track.muted,trackReadyState:event.track.readyState,contextState:ctx.state,sampleRate:ctx.sampleRate});
        lbAudioDiag('rx-isolated-filter-test',{room,callsign,peer:peerId.slice(0,8),test:isolatedRxFilterTest||'baseline-direct',codec:codecTestMode||'default',route:activeRxTestNode?'single-processing-node':isolatedRxFilterTest?'direct-track-plus-single-effect':'direct-remote-track'});
        lbAudioDiag('rx-processed-output-route',{room,callsign,peer:peerId.slice(0,8),contextState:ctx.state,sampleRate:ctx.sampleRate,destinationStreamId:dest.stream.id,destinationTracks:dest.stream.getAudioTracks().map(track=>({id:track.id,enabled:track.enabled,muted:track.muted,readyState:track.readyState})),route:activeRxTestNode?'isolated-single-node':isolatedRxFilterTest?'direct-track-plus-single-effect':'direct-remote-track'});
        const entry=peerMapRef.current.get(key);
        if(entry){entry.context=ctx;entry.rf=rf;entry.tone=tone;entry.high=high;entry.low=low;entry.gate=gate;entry.analyser=analyser;entry.noiseGain=noise.gain;entry.noiseSource=noise.source;entry.qrmGain=qrm.gain;entry.qrmSource=qrm.source;}
        const samples=new Uint8Array(analyser.fftSize);const meterSamples=new Uint8Array(outputAnalyser.fftSize);const inputSamples=new Uint8Array(inputAnalyser.fftSize);const rawRemoteTrackSamples=new Uint8Array(rawRemoteTrackAnalyser.fftSize);
        let voiceOpen=false;let lastMeterUpdate=0;let lastAnalysisUpdate=0;let lastRmsDiag=0;let meterEnvelope=0;
        const loop=()=>{const current=peerMapRef.current.get(key);if(!current||current.context!==ctx)return;const now=performance.now();if(now-lastAnalysisUpdate<50){current.gateFrame=requestAnimationFrame(loop);return;}lastAnalysisUpdate=now;const rms=audioRms(analyser,samples);const meterRms=audioRms(outputAnalyser,meterSamples);const rawRemoteTrackRms=directRxPlaybackTest?audioRms(rawRemoteTrackAnalyser,rawRemoteTrackSamples):0;const effectiveMeterRms=directRxPlaybackTest?rawRemoteTrackRms:meterRms;if(now-lastRmsDiag>=1000){lbAudioDiag('audio-rms-rx-remote-track',{room,callsign,peer:peerId.slice(0,8),context:ctx.state,trackId:event.track.id,receiverTrackId:event.receiver.track?.id||null,trackMuted:event.track.muted,trackReadyState:event.track.readyState,streamId:remote.id,streamTrackIds:remoteStreamTrackIds,streamContainsEventTrack:remoteStreamTrackIds.includes(event.track.id),rawTrackRms:rawRemoteTrackRms});lbAudioDiag('audio-rms-rx',{room,callsign,peer:peerId.slice(0,8),context:ctx.state,playbackRoute:isolatedRxFilterTest|| (directRxPlaybackTest?'direct-remote-track':'processed-web-audio'),trackMuted:event.track.muted,trackReadyState:event.track.readyState,input:audioRms(inputAnalyser,inputSamples),afterCompressor:rms,output:meterRms});lastRmsDiag=now;}const target=Math.min(1,Math.max(0,(effectiveMeterRms-0.008)*16));meterEnvelope += (target-meterEnvelope)*(target>meterEnvelope?0.48:0.16);if(now-lastMeterUpdate>45){setMeterLevel(meterEnvelope);lastMeterUpdate=now;}const level=squelchRef.current;const threshold=0.0015+(level/100)*.018;if(level<=0)voiceOpen=true;else if(voiceOpen?rms<threshold*.85:rms>threshold*1.15)voiceOpen=!voiceOpen;gate.gain.setTargetAtTime(voiceOpen?1:0.32,ctx.currentTime,voiceOpen?0.02:0.18);
          noise.gain.gain.setTargetAtTime(audioProfileRef.current==='radio'?(voiceOpen?(isElevenMeters?0.007:0.005):Math.max(isElevenMeters?0.035:0.025,(isElevenMeters?0.060:0.048)-level*(isElevenMeters?0.00030:0.00023))):0,ctx.currentTime,voiceOpen?0.06:0.35);
          qrm.gain.gain.setTargetAtTime(audioProfileRef.current==='radio'?(voiceOpen?(isElevenMeters?0.012:0.008):(isElevenMeters?0.095:0.072)):0,ctx.currentTime,voiceOpen?0.08:0.3);
          current.gateFrame=requestAnimationFrame(loop);};
        const current=peerMapRef.current.get(key);if(current)current.gateFrame=requestAnimationFrame(loop);
        const processedStream=dest.stream;
        if(ctx.state!=='running') {
          if(directRxPlaybackTest || isolatedRxFilterTest==='noise' || isolatedRxFilterTest==='qrm') {
            void ctx.resume().then(()=>lbAudioDiag('rx-direct-playback-context-resumed',{room,callsign,peer:peerId.slice(0,8),contextState:ctx.state,sampleRate:ctx.sampleRate,currentTime:ctx.currentTime,playbackRoute:'direct-remote-track'})).catch(error=>lbAudioDiag('rx-direct-playback-context-resume-failed',{room,callsign,error:String(error).slice(0,160)}));
          } else {
            audio.srcObject=remote;
            void ctx.resume().then(()=>{
              if(ctx.state==='running' && audio.srcObject===remote) {
                audio.srcObject=processedStream;
                void audio.play().catch(()=>setPttError('Toca la pantalla para permitir la reproducción del audio recibido.'));
              }
            }).catch(()=>{ audio.srcObject=remote; void audio.play().catch(()=>{}); });
          }
        }
      } catch { audio.srcObject=remote;audio.volume=radioReceive?Math.max(0.32,radioVolume/100):0.32; }
      event.track.onunmute = () => {
        audio.muted = false;
        void audio.play().catch(()=>setPttError('Toca la pantalla para permitir la reproducción del audio recibido.'));
      };
      lbAudioDiag('audio-play-requested',{room,callsign,playbackRoute:isolatedRxFilterTest|| 'processed-web-audio',paused:audio.paused,readyState:audio.readyState,networkState:audio.networkState,srcTracks:audio.srcObject instanceof MediaStream?audio.srcObject.getAudioTracks().map(track=>({id:track.id,readyState:track.readyState,muted:track.muted,enabled:track.enabled})):[]});void audio.play().then(()=>lbAudioDiag('audio-play-ok', { room, callsign, paused:audio.paused, muted:audio.muted, volume:audio.volume, readyState:audio.readyState, networkState:audio.networkState, currentTime:audio.currentTime, context:peerMapRef.current.get(key)?.context?.state || 'direct',playbackRoute:isolatedRxFilterTest|| (codecTestMode==='pcmu'?'direct-remote-track':'processed-web-audio') })).catch(error=>{ lbAudioDiag('audio-play-failed', { room, callsign, playbackRoute:isolatedRxFilterTest|| (codecTestMode==='pcmu'?'direct-remote-track':'processed-web-audio'), name:error?.name || 'Error', message:String(error?.message || error).slice(0,160) }); setPttError('Toca la pantalla para permitir la reproducción del audio recibido.'); });
      setRemoteTalkers(current=>current.includes(callsign)?current:[...current,callsign]);
    };
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        const candidateType = / typ (host|srflx|relay|prflx) /.exec(event.candidate.candidate)?.[1] || 'unknown';
        lbAudioDiag('ice-local-candidate', { room, callsign, candidateType, protocol:event.candidate.protocol || null });
        void sendSignal({
        from: deviceToken, to: peerId, callsign: activeCallsign, sessionId,
        kind: 'ice', candidate: event.candidate.toJSON(),
        }).catch(error => { lbAudioDiag('ice-signal-error', { room, callsign, message:String(error).slice(0,160) }); console.warn('LB COMUNICACION ICE signal:', error); });
      }
    };
    const restartIceConnection = async () => {
      const entry = peerMapRef.current.get(key);
      if (!entry || entry.iceRestartAttempted || pc.connectionState === 'closed') return;
      entry.iceRestartAttempted = true;
      if (entry.disconnectTimer) clearTimeout(entry.disconnectTimer);
      entry.disconnectTimer = setTimeout(() => {
        entry.disconnectTimer = undefined;
        if (pc.connectionState !== 'connected') {
          closePeer(key);
          setRemoteTalkers(current => current.filter(call => call !== callsign));
        }
      }, 20000);
      try {
        const expiresSoon = !entry.iceExpiresAt || entry.iceExpiresAt <= Date.now() + 60_000;
        if (expiresSoon) {
          const freshIce = await api('ice');
          const refreshedServers = Array.isArray(freshIce.iceServers)
            ? freshIce.iceServers.filter((server: RTCIceServer) => {
                const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls];
                return !!server?.username && !!server?.credential
                  && urls.some((value: unknown) => typeof value === 'string' && /^turns?:/i.test(value));
              })
            : [];
          if (!refreshedServers.length) throw new Error('Turnix no devolvió servidores TURN con credenciales válidas.');
          const stunServers = Array.isArray(freshIce.iceServers)
            ? freshIce.iceServers.filter((server: RTCIceServer) => {
                const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls];
                return urls.some((value: unknown) => typeof value === 'string' && /^stuns?:/i.test(value));
              })
            : [];
          const usableServers = [...stunServers, ...refreshedServers];
          iceServersRef.current = usableServers;
          pc.setConfiguration({ ...pc.getConfiguration(), iceServers: usableServers });
          const expiry = freshIce.expiresAt ? Date.parse(freshIce.expiresAt) : NaN;
          entry.iceExpiresAt = Number.isFinite(expiry) ? expiry : null;
          iceServersExpiresAtRef.current = entry.iceExpiresAt;
        }
        // Espera a que termine cualquier negociación de oferta/respuesta antes del ICE restart.
        if (pc.signalingState !== 'stable') {
          entry.iceRestartAttempted = false;
          return;
        }
        // Renegocia ICE antes de abandonar una sesión que sufrió un corte transitorio.
        const offer = await pc.createOffer({ iceRestart: true });
        await pc.setLocalDescription(offer);
        logWebRtcNegotiation(pc, 'local-ice-restart-offer', peerId, sessionId, callsign, room);
        await sendSignal({ from: deviceToken, to: peerId, callsign: activeCallsign, sessionId, kind: 'offer', description: pc.localDescription?.toJSON() });
      } catch (error) {
        console.warn('LB COMUNICACION ICE restart:', error);
      }
    };
    const handlePeerState = (state: string) => {
      const entry = peerMapRef.current.get(key);
      if (!entry) return;
      if (state === 'connected' || state === 'completed') {
        if (entry.disconnectTimer) clearTimeout(entry.disconnectTimer);
        entry.disconnectTimer = undefined;
        entry.iceRestartAttempted = false;
        return;
      }
      if (state === 'disconnected') {
        // Las redes Wi-Fi pueden perder paquetes unos segundos; no cerrar el audio enseguida.
        if (!entry.disconnectTimer) entry.disconnectTimer = setTimeout(() => {
          entry.disconnectTimer = undefined;
          if (pc.connectionState === 'disconnected' || pc.iceConnectionState === 'disconnected') {
            void restartIceConnection();
          }
        }, 4000);
        return;
      }
      if (state === 'failed') {
        void restartIceConnection();
        return;
      }
      if (state === 'closed') {
        closePeer(key);
        setRemoteTalkers(current => current.filter(call => call !== callsign));
      }
    };
    pc.oniceconnectionstatechange = () => { lbAudioDiag('ice-state', { room, callsign, state:pc.iceConnectionState }); handlePeerState(pc.iceConnectionState); };
    pc.onconnectionstatechange = () => { lbAudioDiag('peer-state', { room, callsign, state:pc.connectionState, signaling:pc.signalingState }); handlePeerState(pc.connectionState); };
    pc.onsignalingstatechange = () => lbAudioDiag('signaling-state', { room, callsign, state:pc.signalingState });
    pc.onicegatheringstatechange = () => lbAudioDiag('ice-gathering-state', { room, callsign, state:pc.iceGatheringState });
    pc.onsignalingstatechange = () => {
      const current = peerMapRef.current.get(key);
      if (current && pc.signalingState === 'stable' && !current.iceRestartAttempted
        && (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected')) {
        void restartIceConnection();
      }
    };
    lbAudioDiag('peer-created', { room, callsign, peer:peerId.slice(0,8), session:sessionId.slice(0,8), iceServers:connectionIceServers.length, relayOnly });
    const statsTimer = window.setInterval(() => {
      if (pc.connectionState !== 'connected') return;
      void pc.getStats().then(report => {
        for (const stat of report.values()) {
          if (stat.type === 'outbound-rtp' && ((stat as any).kind === 'audio' || (stat as any).mediaType === 'audio')) {
            lbAudioDiag('rtp-outbound-audio', { room, callsign, bytes:(stat as any).bytesSent??0, packets:(stat as any).packetsSent??0, audioLevel:(stat as any).audioLevel??null, totalAudioEnergy:(stat as any).totalAudioEnergy??null, totalSamplesDuration:(stat as any).totalSamplesDuration??null, voiceActivityFlag:(stat as any).voiceActivityFlag??null, trackIdentifier:(stat as any).trackIdentifier??null, codecId:(stat as any).codecId??null });
          }
          if (stat.type === 'candidate-pair' && (stat as any).state === 'succeeded' && ((stat as any).selected || (stat as any).nominated)) {
            const local = report.get((stat as any).localCandidateId);
            const remote = report.get((stat as any).remoteCandidateId);
            lbAudioDiag('ice-selected-pair', { room, callsign, localType:(local as any)?.candidateType || null, remoteType:(remote as any)?.candidateType || null, protocol:(local as any)?.protocol || null, rtt:(stat as any).currentRoundTripTime ?? null });
          }
          if (stat.type === 'inbound-rtp' && ((stat as any).kind === 'audio' || (stat as any).mediaType === 'audio')) {
            lbAudioDiag('rtp-inbound-audio', { room, callsign, bytes:(stat as any).bytesReceived??0, packets:(stat as any).packetsReceived??0, audioLevel:(stat as any).audioLevel??null, totalAudioEnergy:(stat as any).totalAudioEnergy??null, totalSamplesDuration:(stat as any).totalSamplesDuration??null, voiceActivityFlag:(stat as any).voiceActivityFlag??null, trackIdentifier:(stat as any).trackIdentifier??null, codecId:(stat as any).codecId??null, lost:(stat as any).packetsLost??0 });
            console.debug('LB COMUNICACION WebRTC RX', callsign, {
              bytesReceived: (stat as any).bytesReceived ?? 0,
              packetsReceived: (stat as any).packetsReceived ?? 0,
              audioLevel: (stat as any).audioLevel ?? null,
              packetsLost: (stat as any).packetsLost ?? 0,
            });
          }
        }
      }).catch(() => {});
    }, 3000);
    peerMapRef.current.set(key,{pc,audio,iceExpiresAt,statsTimer});
    return pc;
  };

  const acceptSignal = async (payload: Signal) => {
    if (payload.to !== deviceToken || payload.from === deviceToken) return;
    lbAudioDiag('signal-received', { kind:payload.kind, room, callsign:payload.callsign, from:payload.from.slice(0,8), session:payload.sessionId.slice(0,8) });
    const key = payload.from + ':' + payload.sessionId;
    try {
      if (payload.kind === 'stop') {
        closePeer(key);
        setRemoteTalkers((current) => current.filter((call) => call !== payload.callsign));
      } else if (payload.kind === 'request') {
        // Un operador acaba de entrar mientras este equipo ya transmite.
        // Abrimos un enlace de audio nuevo hacia ese participante sin esperar otro PTT.
        if (!talkingRef.current && !beginningRef.current) return;
        const transmitStream = processedMicRef.current || streamRef.current;
        if (!transmitStream || !sessionRef.current) return;
        const outgoingKey = payload.from + ':' + sessionRef.current;
        if (peerMapRef.current.has(outgoingKey)) return;
        const outgoing = await createPeer(payload.from,sessionRef.current, String(payload.callsign||''));
        transmitStream.getAudioTracks().forEach(track=>{const sender=outgoing.addTrack(track,transmitStream);lbAudioDiag('audio-tx-track-published',{room,callsign:activeCallsign,peer:payload.callsign,trackId:track.id,readyState:track.readyState,enabled:track.enabled,muted:track.muted,source:processedMicRef.current===transmitStream?'processed':'microphone',senderTrackId:sender.track?.id||null,settings:track.getSettings?.()||null});});
        applyDiagnosticCodecPreferences(outgoing, activeCallsign, room, payload.from, sessionRef.current);
        const offer = await outgoing.createOffer();
        await outgoing.setLocalDescription(offer);
        logWebRtcNegotiation(outgoing, 'local-offer-response-to-request', payload.from, sessionRef.current, activeCallsign, room);
        await sendSignal({from:deviceToken,to:payload.from,callsign:activeCallsign,sessionId:sessionRef.current,kind:'offer',description:outgoing.localDescription?.toJSON()});
      } else if (payload.kind === 'offer' && payload.description) {
        const pc = await createPeer(payload.from,payload.sessionId,payload.callsign);
        // Resolve simultaneous offers deterministically: one side is polite and rolls back;
        // the other ignores the colliding offer, preventing both peers from answering offers.
        const offerCollision = pc.signalingState !== 'stable';
        const politePeer = deviceToken.localeCompare(payload.from) > 0;
        if (offerCollision && !politePeer) return;
        if (offerCollision && politePeer) {
          // Roll back only our own pending offer; never try to roll back a remote offer.
          if (pc.signalingState !== 'have-local-offer') return;
          await pc.setLocalDescription({ type: 'rollback' });
        }
        await pc.setRemoteDescription(payload.description);
        applyDiagnosticCodecPreferences(pc, payload.callsign, room, payload.from, payload.sessionId);
        logWebRtcNegotiation(pc, 'remote-offer', payload.from, payload.sessionId, payload.callsign, room);
        for (const candidate of pendingIceRef.current.get(key) || []) await pc.addIceCandidate(candidate);
        pendingIceRef.current.delete(key);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        logWebRtcNegotiation(pc, 'local-answer', payload.from, payload.sessionId, payload.callsign, room);
        await sendSignal({
          from: deviceToken,to: payload.from,callsign: activeCallsign,
          sessionId: payload.sessionId,kind: 'answer',description: pc.localDescription?.toJSON(),
        });
      } else if (payload.kind === 'answer' && payload.description) {
        const pc = peerMapRef.current.get(key)?.pc;
        if (!pc) return;
        await pc.setRemoteDescription(payload.description);
        lbAudioDiag('peer-answer-received',{room,callsign:activeCallsign,peer:payload.callsign,session:payload.sessionId.slice(0,8),signalingState:pc.signalingState,iceState:pc.iceConnectionState});
        logWebRtcNegotiation(pc, 'remote-answer', payload.from, payload.sessionId, payload.callsign, room);
        for (const candidate of pendingIceRef.current.get(key) || []) await pc.addIceCandidate(candidate);
        pendingIceRef.current.delete(key);
      } else if (payload.kind === 'ice' && payload.candidate) {
        const pc = peerMapRef.current.get(key)?.pc;
        if (pc?.remoteDescription) await pc.addIceCandidate(payload.candidate);
        else pendingIceRef.current.set(key,[...(pendingIceRef.current.get(key)||[]),payload.candidate]);
      }
    } catch (error) {
      console.error('LB COMUNICACION señal:',error);
      setPttError('No se pudo establecer el audio con '+payload.callsign+'.');
    }
  };

  const loadArchive = async () => {
    try {
      const data = await api('list', { mark_active: true });
      setRoomTxAdmin(data.is_admin===true);
      setRecordings((data.recordings || []) as Recording[]);
      setArchiveUnreadCount(Number(data.unread_count || 0));
      setRetentionPolicy(data.preferences?.retention_policy === 'daily' || data.preferences?.retention_policy === 'manual' ? data.preferences.retention_policy : '7days');
      setSaveWhenAbsent(data.preferences?.save_when_absent !== false);
    } catch (error) {
      setPttError(error instanceof Error ? error.message : 'No se pudo abrir el archivo de audio.');
    }
  };
  useEffect(() => {
    if (!activeCallsign || !deviceToken) return;
    let mounted = true;
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const data = await api('list', { mark_active: sessionActive });
        if (!mounted) return;
        if (sessionActive) setRecordings((data.recordings || []) as Recording[]);
        setArchiveUnreadCount(Number(data.unread_count || 0));
        setRetentionPolicy(data.preferences?.retention_policy === 'daily' || data.preferences?.retention_policy === 'manual' ? data.preferences.retention_policy : '7days');
        setSaveWhenAbsent(data.preferences?.save_when_absent !== false);
      } catch { /* Preserve the last known badge while offline. */ }
    };
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 20000);
    const resume = () => { if (!document.hidden) void refresh(); };
    window.addEventListener('logbook-app-resumed', resume);
    return () => { mounted = false; window.clearInterval(timer); window.removeEventListener('logbook-app-resumed', resume); };
  }, [activeCallsign, deviceToken, room, sessionActive]);


  // Actualizar el archivo de audio al regresar, sin reiniciar ni alterar WebRTC/PTT.
  useEffect(() => {
    const refreshArchiveAfterResume = () => {
      if (!document.hidden && (isOpen || backgroundEnabled)) void loadArchive();
    };
    window.addEventListener('logbook-app-resumed', refreshArchiveAfterResume);
    return () => window.removeEventListener('logbook-app-resumed', refreshArchiveAfterResume);
  }, [isOpen, backgroundEnabled]);

  const uploadRecording = async (blob: Blob, duration: number) => {
    try {
      if (!blob.size || duration < 500) return;
      const buffer = await blob.arrayBuffer();
      let binary = '';
      const bytes = new Uint8Array(buffer);
      for (let i=0;i<bytes.length;i+=0x8000) binary += String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));
      const data = await api('upload',{
        audio_base64: btoa(binary),
        duration_ms: Math.min(180000,Math.round(duration)),
        mime_type: blob.type.split(';')[0] || 'audio/webm',
      });
      if (data.ok) {
        await loadArchive();
        const archiveChannel=channelRef.current;
        if (archiveChannel) {
          const status=await archiveChannel.send({
            type:'broadcast',
            event:'archive-updated',
            payload:{room,origin:deviceToken,recordingId:data.recording?.id||null,createdAt:new Date().toISOString()},
          });
          if(status!=='ok') console.warn('LB COMUNICACION historial: aviso no confirmado',status);
        }
      }
    } catch (error) {
      console.error('LB COMUNICACION archivo:',error);
      setPttError('La voz se transmitió, pero no se pudo guardar en el historial: '+(error instanceof Error ? error.message : 'error'));
    }
  };

  const endLocalAudio = (save = true) => {
    // Cortar el audio local antes de cualquier operación de red.
    pttIntentRef.current = false;
    turnCancelledRef.current = true;
    prewarmedMicRef.current?.getAudioTracks().forEach(track=>{track.enabled=false;});
    streamRef.current?.getAudioTracks().forEach(track=>{track.enabled=false;});
    talkingRef.current = false;
    setIsTalking(false);
    if(meterFrameRef.current!==null){cancelAnimationFrame(meterFrameRef.current);meterFrameRef.current=null;}
    setMeterLevel(0.04);
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current,{type:recorder.mimeType || 'audio/webm'});
        const duration = Date.now()-recordingStartedAtRef.current;
        recordedChunksRef.current = [];
        if (save) void uploadRecording(blob,duration);
      };
      recorder.stop();
    }
    talkerStatesRef.current.delete(activeCallsign);
    try { void channelRef.current?.track({callsign:activeCallsign,status:'Escuchando',visible:!document.hidden,joinedAt:new Date().toISOString()}); } catch {}
    try { void channelRef.current?.send({type:'broadcast',event:'talker-state',payload:{callsign:activeCallsign,status:'Escuchando',room}}); } catch {}
    // Volver al ciclo probado: un peer por transmisión y cierre al soltar PTT.
    const sessionId = sessionRef.current;
    Array.from(peerMapRef.current.keys()).filter(key=>key.endsWith(':'+sessionId)).forEach(key=>{
      const peerId=key.slice(0,key.lastIndexOf(':'));
      void sendSignal({from:deviceToken,to:peerId,callsign:activeCallsign,sessionId,kind:'stop'}).catch(()=>{});
      closePeer(key);
    });
    streamRef.current = null;
    processedMicRef.current?.getTracks().forEach(track=>track.stop());
    processedMicRef.current=null;
    micGainRef.current=null;
    void micContextRef.current?.close().catch(()=>{});
    micContextRef.current=null;
    if(txTrackDiagFrameRef.current!==null){cancelAnimationFrame(txTrackDiagFrameRef.current);txTrackDiagFrameRef.current=null;}
    void txTrackDiagContextRef.current?.close().catch(()=>{});
    txTrackDiagContextRef.current=null;
  };

  const beginAudio = async () => {
    if (!pttIntentRef.current || !activeLeaseRef.current || talkingRef.current || beginningRef.current || !channelRef.current) return;
    const beginStartedAt = performance.now();
    lbAudioDiag('ptt-begin-audio-start',{room,callsign:activeCallsign});
    beginningRef.current = true;
    turnCancelledRef.current = false;
    setPttError('');
    try {
      let stream=prewarmedMicRef.current;
      if(!stream || stream.getAudioTracks().every(track=>track.readyState!=='live')){
        lbAudioDiag('mic-request',{room,callsign:activeCallsign,prewarmed:false});
        stream=await navigator.mediaDevices.getUserMedia({
          audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false,
        });
        prewarmedMicRef.current=stream;
        lbAudioDiag('mic-acquired',{room,callsign:activeCallsign,prewarmed:false,tracks:stream.getAudioTracks().map(track=>({enabled:track.enabled,muted:track.muted,readyState:track.readyState}))});
      } else {
        lbAudioDiag('mic-reused',{room,callsign:activeCallsign,prewarmed:true});
      }
      const micTrack=stream.getAudioTracks()[0];
      if(!micTrack) throw new Error('No hay una pista de micrófono disponible.');
      micTrack.enabled=true;
      const transmitStream=stream;
      lbAudioDiag('ptt-microphone-ready',{room,callsign:activeCallsign,elapsedMs:Math.round(performance.now()-beginStartedAt),prewarmed:stream===prewarmedMicRef.current,readyState:micTrack.readyState});
      if(!pttIntentRef.current || !activeLeaseRef.current || turnCancelledRef.current){
        micTrack.enabled=false;
        beginningRef.current=false;
        return;
      }
      streamRef.current=stream;
      recordedChunksRef.current=[];
      recordingStartedAtRef.current=Date.now();
      if(typeof MediaRecorder!=='undefined'){
        const preferred=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(mime=>MediaRecorder.isTypeSupported(mime));
        const recorder=new MediaRecorder(transmitStream,preferred?{mimeType:preferred}:undefined);
        recorder.ondataavailable=event=>{if(event.data.size)recordedChunksRef.current.push(event.data);};
        recorder.start(1000);
        recorderRef.current=recorder;
      }
      const sessionId=crypto.randomUUID();
      sessionRef.current=sessionId;
      const presence=channelRef.current.presenceState?.()||{};
      const peers=Object.entries(presence) as Array<[string,Participant[]]>;
      for(const [peerId,values] of peers){
        if(peerId===deviceToken) continue;
        const participant=values?.find(value=>value?.callsign);
        if(!participant?.callsign) continue;
        const pc=await createPeer(peerId,sessionId,String(participant.callsign));
        if(!pttIntentRef.current || !activeLeaseRef.current){endLocalAudio(false);return;}
        const sender=pc.addTrack(micTrack,transmitStream);
        lbAudioDiag('audio-tx-track-published',{
          room,callsign:activeCallsign,peer:participant.callsign,trackId:micTrack.id,
          readyState:micTrack.readyState,enabled:micTrack.enabled,muted:micTrack.muted,
          source:'microphone',senderTrackId:sender.track?.id||null,
          settings:micTrack.getSettings?.()||null,
        });
        applyDiagnosticCodecPreferences(pc,activeCallsign,room,peerId,sessionId);
        const offer=await pc.createOffer();
        await pc.setLocalDescription(offer);
        logWebRtcNegotiation(pc,'local-offer',peerId,sessionId,String(participant.callsign),room);
        await sendSignal({from:deviceToken,to:peerId,callsign:activeCallsign,sessionId,kind:'offer',description:pc.localDescription?.toJSON()});
        if(!pttIntentRef.current || !activeLeaseRef.current){endLocalAudio(false);return;}
      }
      if(!pttIntentRef.current || !activeLeaseRef.current){endLocalAudio(false);return;}
      talkingRef.current=true;
      setRemainingSeconds(current=>current>0?current:30);
      setIsTalking(true);
      talkerStatesRef.current.set(activeCallsign,'Transmitiendo');
      await channelRef.current.track({callsign:activeCallsign,status:'Transmitiendo',visible:!document.hidden,joinedAt:new Date().toISOString()});
      await channelRef.current.send({type:'broadcast',event:'talker-state',payload:{callsign:activeCallsign,status:'Transmitiendo',room}});
      lbAudioDiag('ptt-begin-audio-complete',{room,callsign:activeCallsign,peerCount:peers.filter(([id,values])=>id!==deviceToken&&values?.some(value=>!!value?.callsign)).length,elapsedMs:Math.round(performance.now()-beginStartedAt)});
    } catch(error) {
      pttIntentRef.current=false;
      endLocalAudio(false);
      setPttError(error instanceof DOMException && error.name==='NotAllowedError'
        ? 'No diste permiso para usar el micrófono. Habilítalo en el navegador.'
        : error instanceof Error ? error.message : 'No se pudo iniciar el micrófono. Comprueba los permisos y la conexión.');
      const failedLease=activeLeaseRef.current;
      activeLeaseRef.current=null;
      if(failedLease){try{await api('queue',{queue_action:'release',lease_id:failedLease,lease_legacy:false});}catch{}}
    } finally {
      beginningRef.current=false;
      setPttPending(false);
    }
  };

  const queueAction = async (queue_action:'state'|'request'|'cancel'|'release', leaseId?:string|null) => {
    const queueStartedAt = performance.now();
    if(queue_action==='request') lbAudioDiag('queue-request-start',{room,callsign:activeCallsign});
    const requestPromise = api('queue',{queue_action,lease_id:leaseId || null,lease_legacy:false});
    let data: QueueState;
    if(queue_action==='request') {
      let timedOut = false;
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      // Evita que una petición de red colgada deje el PTT bloqueado indefinidamente.
      // Si el servidor concede el turno después del timeout, liberamos únicamente ese lease tardío.
      requestPromise.then((lateData: QueueState) => {
        if(timedOut && lateData?.lease_id) {
          void api('queue',{queue_action:'release',lease_id:lateData.lease_id,lease_legacy:false}).catch(()=>{});
        }
      }).catch(()=>{});
      try {
        data = await Promise.race([
          requestPromise,
          new Promise<never>((_,reject) => {
            timeoutId = setTimeout(() => {
              timedOut = true;
              reject(new Error('La solicitud de transmisión tardó demasiado. El PTT se ha restablecido; vuelve a pulsar.'));
            },12000);
          })
        ]);
      } finally {
        if(timeoutId) clearTimeout(timeoutId);
      }
    } else {
      data = await requestPromise;
    }
    if(queue_action==='request') lbAudioDiag('queue-request-end',{room,callsign:activeCallsign,status:data.status,elapsedMs:Math.round(performance.now()-queueStartedAt)});
    setIsQueued(false);
    setQueuePosition(0);
    const reportedSpeaker = String(data.active_callsign || '');
    setActiveSpeaker(queue_action === 'release' && reportedSpeaker === activeCallsign ? '' : reportedSpeaker);
    if (data.active_until) {
      const seconds = Math.min(180,Math.max(0,Math.ceil((new Date(data.active_until).getTime()-Date.now())/1000)));
      setRemainingSeconds(seconds);
    } else setRemainingSeconds(0);
    if (data.status!=='transmitting' && (talkingRef.current || beginningRef.current)) endLocalAudio(true);
    if (queue_action==='request' && data.status==='transmitting' && !data.lease_id) {
      throw new Error('El servidor concedió el turno sin devolver su identificador de seguridad.');
    }
    return data as QueueState;
  };

  const requestTurn = async () => {
    if (connection!=='connected' || talkingRef.current || beginningRef.current || pttActionRef.current) return;
    // Bloquear desde el primer toque: SUBSCRIBED puede habilitar la sala unos milisegundos
    // antes de que termine la consulta ICE inicial. En ese caso, recuperar TURN aquí mismo.
    pttActionRef.current = true;
    setPttPending(true);
    setPttError('');
    lbAudioDiag('ptt-press',{room,callsign:activeCallsign,connection});
    try {
      let hasAuthenticatedTurn = iceServersRef.current.some((server: RTCIceServer) => {
        const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls];
        return !!server?.username && !!server?.credential
          && urls.some((value: unknown) => typeof value === 'string' && /^turns?:/i.test(value));
      });
      if (!hasAuthenticatedTurn) {
        lbAudioDiag('ptt-ice-refresh-start',{room,callsign:activeCallsign,previousFailure:iceConfigFailureRef.current||null});
        const iceConfig = await api('ice');
        const suppliedServers = Array.isArray(iceConfig.iceServers) ? iceConfig.iceServers : [];
        const turnServers = suppliedServers.filter((server: RTCIceServer) => {
          const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls];
          return !!server?.username && !!server?.credential
            && urls.some((value: unknown) => typeof value === 'string' && /^turns?:/i.test(value));
        });
        if (!turnServers.length) throw new Error('El servidor no devolvió credenciales TURN válidas para esta identidad.');
        const stunServers = suppliedServers.filter((server: RTCIceServer) => {
          const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls];
          return urls.some((value: unknown) => typeof value === 'string' && /^stuns?:/i.test(value));
        });
        iceServersRef.current = [...stunServers, ...turnServers];
        const expiry = iceConfig.expiresAt ? Date.parse(iceConfig.expiresAt) : NaN;
        iceServersExpiresAtRef.current = Number.isFinite(expiry) ? expiry : null;
        iceConfigFailureRef.current = '';
        hasAuthenticatedTurn = true;
        lbAudioDiag('ptt-ice-refresh-success',{room,callsign:activeCallsign,turnServerCount:turnServers.length,stunServerCount:stunServers.length});
      }
      if (!hasAuthenticatedTurn) throw new Error(iceConfigFailureRef.current === 'identity_mismatch'
        ? 'Esta identidad no está sincronizada con el servidor. Actualiza la identidad de este dispositivo y vuelve a intentarlo.'
        : 'No se pudieron obtener credenciales TURN para esta sala.');
      pttIntentRef.current = true;
      turnCancelledRef.current = false;
      const result = await queueAction('request');
      if (result.status === 'occupied') {
        pttIntentRef.current = false;
        turnCancelledRef.current = true;
        const speaker = String(result.active_callsign || 'otro operador');
        setActiveSpeaker(speaker);
        setPttError('OCUPADO · ' + speaker + ' está transmitiendo. Vuelve a pulsar cuando la sala quede libre.');
      } else if (result.status === 'transmitting' && result.lease_id) {
        if (pttIntentRef.current) {
          activeLeaseRef.current = result.lease_id;
          void beginAudio();
        } else {
          await api('queue',{queue_action:'release',lease_id:result.lease_id,lease_legacy:false});
        }
      }
    } catch (error) {
      pttIntentRef.current = false;
      turnCancelledRef.current = true;
      setPttError(error instanceof Error ? error.message : 'No se pudo solicitar turno.');
      lbAudioDiag('ptt-request-failed',{room,callsign:activeCallsign,error:String(error)});
      try { await api('queue',{queue_action:'cancel'}); } catch {}
    } finally {
      pttActionRef.current = false;
      if (!beginningRef.current) setPttPending(false);
    }
  };

  const releaseTurn = async () => {
    pttIntentRef.current = false;
    turnCancelledRef.current = true;
    endLocalAudio(true);
    setIsQueued(false);
    setQueuePosition(0);
    setIsTalking(false);
    setPttPending(false);
    setActiveSpeaker('');
    setPttError('');
    const leaseId = activeLeaseRef.current;
    activeLeaseRef.current = null;
    if (!leaseId) return; // Si la petición inicial sigue en vuelo, su respuesta tardía liberará su propio lease.
    try { await queueAction('release',leaseId); }
    catch { /* El servidor conserva el lock hasta su expiración; una liberación vieja nunca toca otro lease. */ }
  };

  const togglePtt = () => {
    if (talkingRef.current || beginningRef.current || pttIntentRef.current || isTalking || isQueued || pttPending || pttActionRef.current) void releaseTurn();
    else if (localStorage.getItem('lb_comunica_ptt_consent_'+activeCallsign)==='accepted') void requestTurn();
    else setShowConsent(true);
  };

  useEffect(() => {
    const onBackgroundReady = () => { setBackgroundEnabled(true); setPttError(''); };
    const onBackgroundStopped = () => setBackgroundEnabled(false);
    const onBackgroundError = (event: Event) => setPttError(String((event as CustomEvent).detail?.message || 'No se pudo iniciar el servicio Android.'));
    const onNativePtt = () => {
      if (localStorage.getItem('lb_comunica_ptt_consent_'+activeCallsign)==='accepted') togglePtt();
      else { setIsOpen(true); setShowConsent(true); }
    };
    window.addEventListener('lb-native-background-ready', onBackgroundReady);
    window.addEventListener('lb-native-background-stopped', onBackgroundStopped);
    window.addEventListener('lb-native-background-error', onBackgroundError);
    window.addEventListener('lb-native-ptt-toggle', onNativePtt);
    return () => {
      window.removeEventListener('lb-native-background-ready', onBackgroundReady);
      window.removeEventListener('lb-native-background-stopped', onBackgroundStopped);
      window.removeEventListener('lb-native-background-error', onBackgroundError);
      window.removeEventListener('lb-native-ptt-toggle', onNativePtt);
    };
  }, [activeCallsign, isTalking, isQueued, pttPending, isOpen, backgroundEnabled]);

  useEffect(() => {
    const bridge = (window as any).LogBookApp;
    if (typeof bridge?.updateCommunicationState !== 'function') return;
    const state = isTalking ? 'TRANSMITIENDO' : activeSpeaker ? 'OCUPADO · ' + activeSpeaker : connection === 'connected' ? 'RECIBIENDO · ' + roomTitle : 'CONECTANDO · ' + roomTitle;
    bridge.updateCommunicationState(state, String(Math.max(0, remainingSeconds)));
  }, [isTalking, activeSpeaker, connection, roomTitle, remainingSeconds]);

  const acceptConsent = async () => {
    try {
      await api('consent');
      localStorage.setItem('lb_comunica_ptt_consent_'+activeCallsign,'accepted');
      setShowConsent(false);
      await requestTurn();
    } catch (error) {
      setPttError(error instanceof Error ? error.message : 'No se pudo guardar tu aceptación.');
    }
  };

  const openRoom = (targetCallsign?: string) => {
    const current = (targetCallsign || readCallsign() || activeCallsign).trim().toUpperCase();
    if (current) setActiveCallsign(current);
    setDeviceToken(identityTokenForDevice());
    setIsOpen(true);
  };

  useEffect(() => {
    const handlePushOpen = (event: MessageEvent) => {
      if (event.data?.type !== 'OPEN_LB_COMUNICA') return;
      const targetRoom = event.data.room === '11m' ? '11m' : event.data.room === 'ham' ? 'ham' : '';
      const savedCallsign = targetRoom ? localStorage.getItem('lb_comunica_push_callsign_' + targetRoom) || '' : '';
      const identity = savedCallsign || readCallsign();
      if (!identity) {
        const next = new URL(window.location.href);
        next.searchParams.set('open_lb_register', '1');
        window.history.replaceState({}, '', next.pathname + next.search + next.hash);
        window.dispatchEvent(new CustomEvent('logbook-open-identity-registration'));
        return;
      }
      if (identity.trim().toUpperCase()==='DOGON1K' && targetRoom) {
        localStorage.setItem('community_chat_active_room',targetRoom);
        setDogonSelectedRoom(targetRoom as 'ham'|'11m');
        openRoom(identity);
      } else if ((is11MeterStationIdentifier(identity) ? '11m' : 'ham') === targetRoom) openRoom(identity);
      else openRoom();
    };
    window.addEventListener('message', handlePushOpen);
    const params = new URLSearchParams(window.location.search);
    const targetRoom = params.get('open_lb_comunica');
    if (targetRoom === 'ham' || targetRoom === '11m') {
      const savedCallsign = localStorage.getItem('lb_comunica_push_callsign_' + targetRoom) || '';
      const identity = savedCallsign || readCallsign();
      window.setTimeout(() => {
        if (!identity) {
          params.set('open_lb_register', '1');
          window.history.replaceState({}, '', window.location.pathname + '?' + params.toString() + window.location.hash);
          window.dispatchEvent(new CustomEvent('logbook-open-identity-registration'));
          return;
        }
        if (identity.trim().toUpperCase()==='DOGON1K') {
          localStorage.setItem('community_chat_active_room',targetRoom);
          setDogonSelectedRoom(targetRoom as 'ham'|'11m');
          openRoom(identity);
        } else if ((is11MeterStationIdentifier(identity) ? '11m' : 'ham') === targetRoom) openRoom(identity);
        else openRoom();
        const query = params.toString();
        window.history.replaceState({}, '', window.location.pathname + (query ? '?' + query : '') + window.location.hash);
      }, 0);
    }
    return () => window.removeEventListener('message', handlePushOpen);
  }, []);

  useEffect(() => {
    const update = (event?:Event) => {
      const fromEvent = event instanceof CustomEvent ? String((event.detail as {callsign?:string}|undefined)?.callsign||'') : '';
      const next = (fromEvent || readCallsign()).trim().toUpperCase();
      if (next && next!==activeCallsign) {
        if (talkingRef.current) endLocalAudio(true);
        setActiveCallsign(next);
      }
      const pendingParams = new URLSearchParams(window.location.search);
      const pendingRoom = pendingParams.get('open_lb_comunica');
      if (next && (pendingRoom === 'ham' || pendingRoom === '11m')) {
        pendingParams.delete('open_lb_comunica');
        pendingParams.delete('open_lb_register');
        const query = pendingParams.toString();
        window.history.replaceState({}, '', window.location.pathname + (query ? '?' + query : '') + window.location.hash);
        openRoom(next);
      }
    };
    const onRoomChanged = (roomEvent: Event) => {
      if (activeCallsign.trim().toUpperCase() !== 'DOGON1K') return;
      const nextRoom = (roomEvent as CustomEvent<{room?:string}>).detail?.room;
      if (nextRoom !== 'ham' && nextRoom !== '11m') return;
      if (nextRoom !== room) {
        if (talkingRef.current || isQueued || pttPending || pttActionRef.current) void releaseTurn();
        localStorage.setItem('community_chat_active_room',nextRoom);
        setDogonSelectedRoom(nextRoom);
      }
    };
    window.addEventListener('community-room-changed',onRoomChanged);
    window.addEventListener('community-active-identity-changed',update);
    window.addEventListener('community-account-identities-loaded',update);
    window.addEventListener('user-profile-updated',update);
    window.addEventListener('storage',update);
    return () => {
      window.removeEventListener('community-room-changed',onRoomChanged);
      window.removeEventListener('community-active-identity-changed',update);
      window.removeEventListener('community-account-identities-loaded',update);
      window.removeEventListener('user-profile-updated',update);
      window.removeEventListener('storage',update);
    };
  },[activeCallsign,room,isQueued,pttPending]);

  useEffect(() => {
    if (!sessionActive || !activeCallsign || !deviceToken || !supabase) {
      if (sessionActive) setConnection('error');
      return;
    }
    const client = supabase;
    let mounted = true;
    let reconnectTimer: number | null = null;
    setConnection('connecting');
    setRoomTxAdmin(false);
    setParticipants([]);
    const channel = client.channel('lb-comunica:'+room,{
      config:{presence:{key:deviceToken},broadcast:{self:false,ack:true}},
    });
    channelRef.current = channel;
    channel
      .on('presence',{event:'sync'},()=>{
        if (!mounted) return;
        const state = channel.presenceState<Participant>();
        const all = Object.values(state).flat().map((participant:any)=>({...participant,status:talkerStatesRef.current.get(String(participant.callsign||'').toUpperCase())||participant.status}));
        lbAudioDiag('presence-sync-participants',{room,callsign:activeCallsign,count:all.length,peerCount:Object.keys(state).filter(id=>id!==deviceToken).length,peers:Object.keys(state).filter(id=>id!==deviceToken).map(id=>id.slice(0,8))});
        if(all.some((p:any)=>p?.status==='Transmitiendo') && 'speechSynthesis' in window) window.speechSynthesis.cancel();
        // Si entramos con una transmisión ya iniciada, solicitamos que el emisor
        // abra una conexión WebRTC hacia nosotros. Broadcasts anteriores no se recuperan.
        const activeTalkers = new Set<string>();
        const presentPeerIds = new Set<string>();
        for (const [peerId,values] of Object.entries(state) as Array<[string,Participant[]]>) {
          const participant = values?.find(p=>p?.callsign);
          if(peerId!==deviceToken && participant?.callsign){
            presentPeerIds.add(peerId);
          }
          const speaker = values?.find(p=>p?.status==='Transmitiendo' && p?.callsign);
          if (!speaker || peerId===deviceToken) continue;
          activeTalkers.add(peerId);
          if (!requestedTalkersRef.current.has(peerId)) {
            requestedTalkersRef.current.add(peerId);
            void sendSignal({from:deviceToken,to:peerId,callsign:activeCallsign,sessionId:'request-'+deviceToken,kind:'request'}).catch(()=>requestedTalkersRef.current.delete(peerId));
          }
        }
        for (const peerId of Array.from(requestedTalkersRef.current)) if (!activeTalkers.has(peerId)) requestedTalkersRef.current.delete(peerId);
        for(const key of Array.from(peerMapRef.current.keys())){
          const peerId=key.slice(0,key.indexOf(':'));
          if(!presentPeerIds.has(peerId)) closePeer(key);
        }
        const unique = new Map<string,Participant>();
        all.forEach((p)=>{const call=String(p.callsign||'').toUpperCase();if(call)unique.set(call,{...p,callsign:call});});
        setParticipants(Array.from(unique.values()).sort((a,b)=>a.callsign.localeCompare(b.callsign)));
      })
      .on('broadcast',{event:'signal'},({payload}:{payload:Signal})=>{if(mounted)void acceptSignal(payload);})
      .on('broadcast',{event:'talker-state'},({payload}:{payload:any})=>{
        if (!mounted || payload?.room !== room || !payload?.callsign) return;
        const call=String(payload.callsign).toUpperCase();
        const status=payload.status==='Transmitiendo'?'Transmitiendo':'Escuchando';
        if(status==='Transmitiendo') talkerStatesRef.current.set(call,status); else talkerStatesRef.current.delete(call);
        if(status==='Transmitiendo' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
        setParticipants(current=>current.map(participant=>participant.callsign.toUpperCase()===call?{...participant,status}:participant));
      })
      .on('broadcast',{event:'queue-state'},({payload}:{payload:any})=>{
        if (mounted && payload?.room === room) {
          void queueAction('state').catch(error => setPttError(error instanceof Error ? error.message : 'No se pudo actualizar el estado de la sala.'));
        }
      })
      .on('broadcast',{event:'room-settings'},({payload}:{payload:any})=>{
        if (!mounted || payload?.room!==room) return;
        const seconds=Number(payload.max_tx_seconds);
        if (![30,60,90,120,150,180].includes(seconds)) return;
        setRoomTxLimitSeconds(seconds);
        setRoomTxNotice('El administrador modificó el tiempo a: '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'));
      })
      .on('broadcast',{event:'archive-updated'},({payload}:{payload:any})=>{
        if(mounted && payload?.room===room && payload?.origin!==deviceToken) {
          void loadArchive();
        }
      })
      .subscribe(async(status)=>{
        if (!mounted) return;
        lbAudioDiag('realtime-channel-status',{room,callsign:activeCallsign,status});
        if (status==='SUBSCRIBED') {
          channelReconnectAttemptRef.current=0;
          // SUBSCRIBED confirma que Presence está conectado. No esperar TURN ni
          // tareas auxiliares para habilitar la interfaz de la sala.
          setConnection('connected');
          try {
            // Obtener TURN antes de crear los peers: esperar al fallo ICE deja sin audio
            // a usuarios detrás de NAT restrictivo durante el primer intento.
            iceServersRef.current = [{ urls: 'stun:stun.l.google.com:19302' }];
            try {
              const iceConfig = await api('ice');
              const suppliedServers = Array.isArray(iceConfig.iceServers) ? iceConfig.iceServers : [];
              const turnServers = suppliedServers.filter((server: RTCIceServer) => {
                const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls];
                return !!server?.username && !!server?.credential
                  && urls.some((value: unknown) => typeof value === 'string' && /^turns?:/i.test(value));
              });
              if (!turnServers.length) throw new Error('Turnix no devolvió servidores TURN con URL y credenciales.');
              const stunServers = suppliedServers.filter((server: RTCIceServer) => {
                const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls];
                return urls.some((value: unknown) => typeof value === 'string' && /^stuns?:/i.test(value));
              });
              iceServersRef.current = [...stunServers, ...turnServers];
              iceConfigFailureRef.current = '';
              const expiry = iceConfig.expiresAt ? Date.parse(iceConfig.expiresAt) : NaN;
              iceServersExpiresAtRef.current = Number.isFinite(expiry) ? expiry : null;
            } catch (iceError) {
              iceConfigFailureRef.current = iceError instanceof Error ? iceError.message : 'turn_unavailable';
              iceServersRef.current = [{ urls: 'stun:stun.l.google.com:19302' }];
              iceServersExpiresAtRef.current = null;
              console.error('LB COMUNICACION ICE inicial: TURN no está disponible o no es válido.', iceError);
            }
            await channel.track({callsign:activeCallsign,status:'Escuchando',visible:!document.hidden,joinedAt:new Date().toISOString()});
            // La sala queda operativa en cuanto Presence y TURN están listos.
            // El botón PTT no espera permisos de micrófono ni consultas auxiliares.
            if (mounted) setConnection('connected');
            void queueAction('state').catch(error => setPttError(error instanceof Error ? error.message : 'No se pudo consultar el estado de la sala.'));
            void (async()=>{
              try {
                const {data,error}=await client.rpc('lb_voice_get_room_settings',{p_callsign:activeCallsign,p_token:deviceToken,p_room:room});
                if(!mounted || error || !data?.ok) return;
                const seconds=Number(data.max_tx_seconds);
                if([30,60,90,120,150,180].includes(seconds)) setRoomTxLimitSeconds(seconds);
                setRoomTxAdmin(data.is_admin===true);
              } catch(error) {
                console.warn('LB COMUNICACION tiempo máximo:',error);
              }
            })();
            void loadArchive();
            // Tareas auxiliares en segundo plano: nunca retrasan la aparición del PTT.
            void (async()=>{
              try {
                const permission = await (navigator as any).permissions?.query?.({name:'microphone'});
                if (mounted && permission?.state==='granted' && !prewarmedMicRef.current) {
                  const warmStream=await navigator.mediaDevices.getUserMedia({
                    audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false,
                  });
                  if (mounted) {
                    warmStream.getAudioTracks().forEach(track=>{track.enabled=false;});
                    prewarmedMicRef.current=warmStream;
                    lbAudioDiag('mic-prewarmed',{room,callsign:activeCallsign,tracks:warmStream.getAudioTracks().length});
                  } else warmStream.getTracks().forEach(track=>track.stop());
                }
              } catch(error) { lbAudioDiag('mic-prewarm-skipped',{room,callsign:activeCallsign,error:String(error).slice(0,120)}); }
            })();
            void api('consent_status').then((consent)=>{
              if (mounted && consent.accepted) localStorage.setItem('lb_comunica_ptt_consent_'+activeCallsign,'accepted');
            }).catch(error=>console.warn('LB COMUNICACION consentimiento:',error));
          } catch (error) {
            if (mounted) {setConnection('error');setPttError(error instanceof Error?error.message:'No se pudo validar la identidad en la sala.');}
          }
        } else if (status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED') {
          lbAudioDiag('realtime-channel-disconnected',{room,callsign:activeCallsign,status});
          // Si se cae el canal durante una pulsación, limpiar el estado local
          // y liberar exclusivamente el lease de esa transmisión. La respuesta
          // tardía de una solicitud pendiente liberará su propio lease.
          if (talkingRef.current || beginningRef.current || pttIntentRef.current || pttActionRef.current) {
            lbAudioDiag('ptt-reset-on-realtime-disconnect',{room,callsign:activeCallsign,status,hasLease:!!activeLeaseRef.current});
            void releaseTurn();
          }
          // Reconstruir el canal completo con backoff y no dejar el PTT visualmente atrapado.
          setConnection('connecting');
          if(reconnectTimer===null){
            const attempt=channelReconnectAttemptRef.current++;
            const delay=Math.min(15000,1000*Math.pow(2,Math.min(attempt,4)));
            lbAudioDiag('realtime-reconnect-scheduled',{room,callsign:activeCallsign,status,attempt:attempt+1,delayMs:delay});
            reconnectTimer=window.setTimeout(()=>{
              reconnectTimer=null;
              if(mounted) setChannelGeneration(value=>value+1);
            },delay);
          }
        }
      });
    const syncVisibility = () => { void channel.track({callsign:activeCallsign,status:'Escuchando',visible:!document.hidden,joinedAt:new Date().toISOString()}).catch(()=>{}); };
    document.addEventListener('visibilitychange',syncVisibility);
    const releaseOnExit = () => { const leaseId=activeLeaseRef.current; if(leaseId) void api('queue',{queue_action:'release',lease_id:leaseId,lease_legacy:false}).catch(()=>{}); };
    window.addEventListener('pagehide',releaseOnExit);
    return () => {
      document.removeEventListener('visibilitychange',syncVisibility);
      window.removeEventListener('pagehide',releaseOnExit);
      if(reconnectTimer!==null) window.clearTimeout(reconnectTimer);
      const leaseId=activeLeaseRef.current; if(leaseId) void api('queue',{queue_action:'release',lease_id:leaseId,lease_legacy:false}).catch(()=>{});
      mounted=false;
      channelRef.current=null;
      void channel.untrack();
      void client.removeChannel(channel);
      if (talkingRef.current) endLocalAudio(true);
      closeAllPeers();
      prewarmedMicRef.current?.getTracks().forEach(track=>track.stop());
      prewarmedMicRef.current=null;
    };
  },[sessionActive,activeCallsign,deviceToken,room,channelGeneration]);

  // El servidor fija el vencimiento del turno; todos los usuarios ven la cuenta regresiva,
  // tanto el operador que transmite como quienes esperan con la sala ocupada.
  useEffect(() => {
    if (!isTalking && !activeSpeaker) return;
    const timer=window.setInterval(()=>setRemainingSeconds(current=>Math.max(0,current-1)),1000);
    return ()=>window.clearInterval(timer);
  },[isTalking,activeSpeaker]);

  useEffect(()=>{
    if(!roomTxNotice) return;
    const timer=window.setTimeout(()=>setRoomTxNotice(''),60000);
    return ()=>window.clearTimeout(timer);
  },[roomTxNotice]);

  useEffect(() => {
    if (isTalking && remainingSeconds<=0) void releaseTurn();
  },[isTalking,remainingSeconds]);

  const shareUrl = () => { const url = new URL(window.location.origin + window.location.pathname); url.searchParams.set('open_lb_comunica', room); return url.toString(); };
  const makeShareText = async () => {
    const language = resolveShareLanguage(shareLanguage);
    const base = 'Te invito a participar en LB COMUNICACION, la sala de voz de LogBook eQSL EXPRESS para ' + (room === 'ham' ? 'Radioaficionados' : '11 Metros') + '. Para ingresar debes registrar y validar primero tu SD o indicativo en LogBook. Abre este enlace: ' + shareUrl();
    if (language === 'es') return base;
    try { const response = await fetch('/api/translate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: base, language }) }); if (response.ok) { const data = await response.json(); if (typeof data?.translated === 'string' && data.translated.trim()) return data.translated; } } catch { /* fallback */ }
    return base;
  };
  const shareInvitation = async (kind: 'native'|'whatsapp'|'telegram'|'email'|'copy') => {
    setShareBusy(true); setShareNotice('');
    try { const text = await makeShareText(); const url = shareUrl();
      if (kind === 'native') { if (navigator.share) await navigator.share({ title: 'LB COMUNICACION', text, url }); else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener'); }
      else if (kind === 'whatsapp') window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
      else if (kind === 'telegram') window.open('https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(text), '_blank', 'noopener');
      else if (kind === 'email') window.location.href = 'mailto:?subject=' + encodeURIComponent('Invitación a LB COMUNICACION') + '&body=' + encodeURIComponent(text);
      else { await navigator.clipboard.writeText(text); setShareNotice('Invitación copiada.'); }
    } catch (error) { if (!(error instanceof DOMException && error.name === 'AbortError')) setShareNotice('No se pudo compartir. Inténtalo de nuevo.'); } finally { setShareBusy(false); }
  };

  const enterRxInLogBook = () => {
    setRxInLogBook(true);
    localStorage.setItem('lb_rx_autostart', '1');
    setIsOpen(false);
    setShareOpen(false);
    setShowConsent(false);
  };

  const closeRoom = () => {
    void releaseTurn();
    setIsOpen(false);
    setShareOpen(false);
    setShowConsent(false);
    if (backgroundEnabled) return;
    setConnection('idle');
    setParticipants([]);
    setRecordings([]);
    setPttError('');
  };

  const startAndroidBackground = () => {
    const bridge = (window as any).LogBookApp;
    if (typeof bridge?.startBackgroundAudio !== 'function') {
      setPttError('Para usar el servicio en segundo plano necesitas la aplicación Android de LogBook actualizada.');
      return;
    }
    bridge.startBackgroundAudio();
  };

  const stopAndroidBackground = () => {
    const bridge = (window as any).LogBookApp;
    if (typeof bridge?.stopBackgroundAudio === 'function') bridge.stopBackgroundAudio();
    else setBackgroundEnabled(false);
  };

  const toggleAndroidBackground = () => {
    if (backgroundEnabled) stopAndroidBackground();
    else startAndroidBackground();
  };

  const disableBackgroundAudio = () => {
    stopAndroidBackground();
    setBackgroundEnabled(false);
    if (!isOpen) {
      setConnection('idle');
      setParticipants([]);
      setRecordings([]);
      setPttError('');
    }
  };

  const playRecording = (index:number) => {
    const item=recordings[index];
    const player=audioPlayerRef.current;
    if (!item||!player) return;
    const request=++playbackRequestRef.current;
    setPlayingIndex(index);
    setPttError('');
    if (!item.is_listened) {
      void api('mark_listened', { recording_id: item.id }).then(() => {
        setRecordings(current => current.map(recording => recording.id === item.id ? { ...recording, is_listened: true } : recording));
        setArchiveUnreadCount(current => Math.max(0, current - 1));
      }).catch(error => console.warn('LB COMUNICACION leído:', error));
    }
    player.pause();
    // Desbloquear el AudioContext dentro del gesto del usuario, antes de esperar la red.
    // Si se espera a descargar el archivo, algunos navegadores móviles dejan el contexto suspendido.
    const playbackContext=playbackContextRef.current;
    const resumePlayback=playbackContext && playbackContext.state!=='running'
      ? playbackContext.resume().catch(error=>{console.warn('LB COMUNICACION desbloqueo de reproducción:',error);})
      : Promise.resolve();
    const start=async()=>{
      try{
        const response=await fetch(item.url,{mode:'cors',cache:'no-store'});
        if(!response.ok)throw new Error('HTTP '+response.status);
        const blob=await response.blob();
        if(!blob.size)throw new Error('El archivo de audio está vacío.');
        if(request!==playbackRequestRef.current)return;
        if(playbackObjectUrlRef.current)URL.revokeObjectURL(playbackObjectUrlRef.current);
        playbackObjectUrlRef.current=URL.createObjectURL(blob);
        player.crossOrigin='anonymous';
        player.src=playbackObjectUrlRef.current;
        player.playbackRate=playbackSpeed;
        player.load();
        await resumePlayback;
        const ctx=playbackContextRef.current;
        if(ctx&&ctx.state!=='running') await ctx.resume();
        if(ctx&&ctx.state!=='running') throw new Error('El navegador mantiene suspendida la salida de audio.');
        await player.play();
      }catch(error){
        if(request!==playbackRequestRef.current)return;
        console.error('LB COMUNICACION reproducción:',error);
        setPttError('No se pudo cargar o reproducir este audio. Comprueba la conexión y los permisos del navegador.');
        setPlayingIndex(-1);
      }
    };
    void start();
  };

  const handlePlaybackEnded = () => {
    const finished=recordings[playingIndex];
    if (playAll && playingIndex>=0 && playingIndex<recordings.length-1) playRecording(playingIndex+1);
    else {setPlayingIndex(-1);setPlayAll(false);}
  };

  const formatDuration = (ms:number) => {
    const sec=Math.ceil(ms/1000);
    return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');
  };

  const deleteRecording = async (recording:Recording) => {
    const deleteForEveryone = roomTxAdmin;
    if (!window.confirm(deleteForEveryone ? '¿Borrar este audio para todos los participantes de la sala?' : '¿Borrar este audio solo de tu historial personal?')) return;
    try {
      await api(deleteForEveryone ? 'delete_recording' : 'delete_personal_recording',{recording_id:recording.id});
      if(recordings[playingIndex]?.id===recording.id) { audioPlayerRef.current?.pause(); setPlayingIndex(-1); }
      setRecordings(current=>current.filter(item=>item.id!==recording.id));
      if(deleteForEveryone) {
        const activeChannel=channelRef.current;
        if(activeChannel) await activeChannel.send({type:'broadcast',event:'archive-updated',payload:{room,origin:deviceToken}});
      } else setArchiveUnreadCount(current=>Math.max(0,current-(recording.is_listened?0:1)));
    } catch(error) { setPttError(error instanceof Error?error.message:'No se pudo borrar el audio.'); }
  };

  const markAllRecordingsAsSeen = async () => {
    const pending = recordings.filter(recording => !recording.is_listened);
    if (!pending.length) return;
    try {
      // Persist each read marker for this user/device without playing or deleting audio.
      for (const recording of pending) {
        await api('mark_listened', { recording_id: recording.id });
      }
      const pendingIds = new Set(pending.map(recording => recording.id));
      setRecordings(current => current.map(recording => pendingIds.has(recording.id) ? { ...recording, is_listened: true } : recording));
      setArchiveUnreadCount(0);
    } catch (error) {
      // Reconcile partial success with the server so the badge never hides unread items incorrectly.
      await loadArchive();
      setPttError(error instanceof Error ? error.message : 'No se pudieron marcar todos los audios como vistos.');
    }
  };

  const saveArchivePreferences = async (next: { retention_policy?: 'daily'|'7days'|'manual'; save_when_absent?: boolean }) => {
    const retention = next.retention_policy || retentionPolicy;
    const saveAbsent = next.save_when_absent ?? saveWhenAbsent;
    try {
      await api('save_preferences', { retention_policy: retention, save_when_absent: saveAbsent });
      setRetentionPolicy(retention);
      setSaveWhenAbsent(saveAbsent);
      await loadArchive();
    } catch(error) { setPttError(error instanceof Error ? error.message : 'No se pudo guardar la preferencia del historial.'); }
  };

  const moderateParticipant = async (target:string, moderation:'mute_temp'|'mute_permanent'|'unmute'|'block'|'unblock', minutes=5) => {
    if(moderation==='block' && !window.confirm('¿Bloquear permanentemente a '+target+' en esta sala?')) return;
    try {
      await api('moderate',{target_callsign:target,moderation,duration_minutes:minutes});
      setPttError(moderation==='block'?'Bloqueo aplicado a '+target+'.':moderation==='unblock'?'Bloqueo retirado a '+target+'.':moderation==='unmute'?'Silencio retirado a '+target+'.':'Silencio aplicado a '+target+'.');
      if(moderation==='block') setParticipants(current=>current.filter(item=>item.callsign.toUpperCase()!==target.toUpperCase()));
    } catch(error) { setPttError(error instanceof Error?error.message:'No se pudo aplicar la moderación.'); }
  };

  const openParticipantProfile = (callsign:string) => {
    const target=String(callsign||'').trim().toUpperCase();
    if(target) window.dispatchEvent(new CustomEvent('open-user-profile',{detail:{callsign:target}}));
  };

  const renderParticipant = (participant:Participant) => (
    <div key={participant.callsign} className="relative inline-flex items-center gap-1 rounded-full border border-current/20 px-2 py-0.5 text-[10px] font-bold">
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"/>
      <button type="button" onClick={()=>openParticipantProfile(participant.callsign)} className="cursor-pointer rounded-sm underline-offset-2 hover:underline focus:outline-none focus:ring-2 focus:ring-sky-400" aria-label={'Ver perfil público de '+participant.callsign} title={'Ver perfil público de '+participant.callsign}>{participant.callsign}</button>
      {roomTxAdmin && participant.callsign.toUpperCase()!==activeCallsign.toUpperCase() && <details className="relative">
        <summary className="cursor-pointer list-none rounded px-1 text-sm leading-none" aria-label={'Administrar '+participant.callsign}>⋮</summary>
        <div className="absolute left-0 top-full z-50 mt-1 flex min-w-40 flex-col gap-1 rounded-lg border border-slate-600 bg-slate-950 p-2 text-left text-[10px] text-white shadow-xl">
          <button type="button" onClick={()=>void moderateParticipant(participant.callsign,'mute_temp',5)} className="rounded px-2 py-1 text-left hover:bg-white/10">Silenciar 5 minutos</button>
          <button type="button" onClick={()=>void moderateParticipant(participant.callsign,'mute_temp',60)} className="rounded px-2 py-1 text-left hover:bg-white/10">Silenciar 1 hora</button>
          <button type="button" onClick={()=>void moderateParticipant(participant.callsign,'mute_permanent')} className="rounded px-2 py-1 text-left hover:bg-white/10">Silenciar permanente</button>
          <button type="button" onClick={()=>void moderateParticipant(participant.callsign,'unmute')} className="rounded px-2 py-1 text-left hover:bg-white/10">Quitar silencio</button>
          <button type="button" onClick={()=>void moderateParticipant(participant.callsign,'block')} className="rounded px-2 py-1 text-left text-red-300 hover:bg-red-950/70">Bloquear…</button>
          <button type="button" onClick={()=>void moderateParticipant(participant.callsign,'unblock')} className="rounded px-2 py-1 text-left hover:bg-white/10">Desbloquear</button>
        </div>
      </details>}
    </div>
  );

  return (
    <>
      <div className="lb-main-section-row lb-communication-launcher">
        <InfoHelpButton
          title="LB COMUNICACION"
          summary="LB COMUNICACION te permite hablar en directo con otros operadores de LogBook mediante salas de voz separadas para Radioaficionados y 11 Metros."
          steps={[
            "Pulsa LB COMUNICACION y selecciona la sala que corresponde a tu actividad: Radioaficionados o 11 Metros.",
            "Espera a entrar en la sala y comprueba que no haya otro operador transmitiendo.",
            "Pulsa una vez PTT ALTERNAR para comenzar a transmitir y vuelve a pulsarlo para finalizar tu transmisión.",
            "Mientras otros operadores hablan, escucha por el audio de recepción. Respeta los turnos para que todos puedan participar.",
            "Consulta el historial de audio para volver a escuchar las grabaciones disponibles."
          ]}
          purpose="Permite mantener comunicados de voz en tiempo real desde LogBook, con salas diferenciadas y un historial de las transmisiones."
        />
        <button type="button" onClick={()=>openRoom()}
          className="lb-main-section-toggle flex min-w-0 flex-1 items-center gap-3 text-left"
          aria-expanded={isOpen}
          aria-label="LB COMUNICACION, abrir sala de comunicación">
          <span className="lb-main-section-icon"><Headphones /></span><span className="lb-main-section-title">LB COMUNICACION</span>{archiveUnreadCount > 0 && <span className="ml-auto inline-flex min-w-5 h-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[10px] font-black text-white" aria-label={archiveUnreadCount + ' audios nuevos'}>{archiveUnreadCount > 99 ? '99+' : archiveUnreadCount}</span>}
        </button>
      </div>

      {(backgroundEnabled || rxInLogBook) && !isOpen && <div role="status" aria-live="polite" className="fixed bottom-3 right-3 md:bottom-auto md:top-4 md:right-4 z-[95] flex max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-xl border border-emerald-400/50 bg-slate-950 px-2.5 py-2 text-white shadow-2xl"><span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-emerald-400"/><span className="min-w-0 flex-1"><span className="block text-[10px] font-black tracking-wide">LB COMUNICACION · {isTalking?'TRANSMITIENDO':activeSpeaker?'SALA OCUPADA':'ESCUCHANDO'}</span><span className="block truncate text-[11px] text-emerald-200">{roomTitle} · {participants.length} en sala</span></span><button type="button" disabled={connection!=='connected'} onPointerDown={(e)=>{e.preventDefault();togglePtt();}} aria-label={isTalking?'Finalizar transmisión':'Iniciar transmisión'} aria-pressed={isTalking} title={isTalking?'Finalizar transmisión':'Pulsar para transmitir'} className={'inline-flex min-h-10 shrink-0 items-center justify-center gap-1 rounded-lg border px-3 py-2 text-[11px] font-black disabled:cursor-not-allowed disabled:opacity-40 '+(isTalking?'border-red-300 bg-red-700 text-white':activeSpeaker||isQueued?'border-amber-300 bg-amber-800 text-white':'border-emerald-300 bg-emerald-700 text-white')}><Mic className="h-4 w-4"/>{isTalking?'FIN TX':'PTT'}</button><button type="button" onClick={()=>{setRxInLogBook(false);setIsOpen(true);}} className="rounded-lg bg-slate-700 px-2.5 py-2 text-[11px] font-bold">Volver</button><button type="button" onClick={()=>{void releaseTurn();setRxInLogBook(false);localStorage.setItem('lb_rx_autostart','0');if(backgroundEnabled)disableBackgroundAudio();else{setConnection('idle');setParticipants([]);setRecordings([]);setPttError('');}}} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-red-300 bg-red-700 text-white shadow-[0_0_12px_#ef444499] transition hover:bg-red-600 focus:outline-none focus:ring-4 focus:ring-red-400/70" aria-label="Cerrar LB COMUNICACION" title="Cerrar LB COMUNICACION"><X className="h-6 w-6 stroke-[3]"/></button></div>}
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-slate-950/80 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="lb-comunica-title">
          <section className={'flex h-[100dvh] max-h-[100dvh] min-h-0 w-full max-w-7xl sm:h-[94dvh] sm:max-h-[94dvh] flex-col overflow-hidden rounded-none border border-emerald-400/40 shadow-2xl sm:rounded-2xl '+(panelLight?'bg-slate-100 text-slate-900':'bg-slate-950 text-white')}>
            <header className={'flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 sm:px-4 sm:py-3 '+(panelLight?'border-slate-300':'border-white/10')}>
              <div className="min-w-0 flex-1"><h2 id="lb-comunica-title" className="truncate text-base font-bold tracking-wide">LB COMUNICACION</h2><p className={'text-xs font-semibold '+(isElevenMeters&&panelLight?'text-emerald-700':'text-emerald-300')}>Sala {roomTitle}</p></div>
              <div className="flex max-w-full flex-wrap items-center justify-end gap-1"><button type="button" onClick={()=>{setShareOpen(true);setShareLanguage("auto");setShareNotice("");}} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-950/60 px-3 py-2 text-xs font-bold text-emerald-100" aria-label="Compartir LB COMUNICACION"><Share2 className="h-4 w-4"/>Compartir</button></div>
              {backgroundEnabled && isAndroidNativeApp && <p className="border-b border-emerald-400/30 bg-emerald-950/60 px-3 py-1.5 text-center text-[10px] text-emerald-100 md:hidden">La recepción seguirá activa mientras navegas dentro de LogBook. Para escuchar y transmitir al usar otras aplicaciones se necesita el componente Android.</p>}
            </header>
            {!activeCallsign ? <div className="p-6 text-center font-semibold">Primero debes validar tu SD o indicativo en el chat general.</div> : (
              <div className={'flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain pb-[calc(7rem+env(safe-area-inset-bottom))] p-1.5 sm:gap-3 sm:p-3 sm:pb-3 md:grid md:items-stretch md:gap-3 md:overflow-y-auto md:overflow-x-hidden '+(historyOpen?'md:grid-cols-[minmax(250px,.72fr)_minmax(0,1.8fr)]':'md:grid-cols-[minmax(0,.32fr)_minmax(0,2.68fr)]')}>
                <div className={'relative order-1 flex min-w-0 flex-col items-center gap-2 overflow-visible md:overflow-visible rounded-xl border p-2.5 pb-4 text-center shadow-[inset_0_0_35px_#000c,0_12px_35px_#0009] sm:gap-3 sm:p-4 md:order-1 md:col-start-2 md:row-start-1 md:h-full md:min-h-0 md:grid md:grid-cols-2 md:content-start md:items-start md:gap-2 '+(panelLight?'border-slate-300 bg-[linear-gradient(145deg,#f8fafc,#e2e8f0_55%,#cbd5e1)] text-slate-900':'border-zinc-700 bg-[linear-gradient(145deg,#292a27,#10110f)] text-white')}>
                  <div className="order-0 md:col-span-2 flex w-full items-center justify-between border-b border-amber-100/20 pb-1 text-[9px] font-black tracking-[.16em] text-amber-100"><span>LB • COMMUNICATIONS</span><span>● STANDBY</span></div>
                  <div className={'order-0 md:col-span-2 flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border px-2.5 py-2 text-left '+(panelLight?'border-emerald-300 bg-emerald-50 text-emerald-950':'border-emerald-400/30 bg-emerald-950/50 text-emerald-100')}>
                    <span className="shrink-0 text-[10px] font-black tracking-wide">EN SALA · {participants.length}</span>
                    <span className="text-[10px] opacity-70">|</span>
                    {participants.length ? <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                      {participants.slice(0,6).map(renderParticipant)}
                      {participants.length>6 && <details className="min-w-0 text-[10px]">
                        <summary className="cursor-pointer select-none rounded-full border border-current/30 px-2 py-1 font-black">Ver todos (+{participants.length-6})</summary>
                        <div className="mt-2 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto rounded-md border border-current/20 bg-black/10 p-2">{participants.slice(6).map(renderParticipant)}</div>
                      </details>}
                    </div> : <span className="text-[10px] opacity-75">{connection==='connected'?'Esperando operadores…':'Conectando con la sala…'}</span>}
                  </div>
                  {participants.some(participant=>participant.status==='Transmitiendo') && <div role="status" aria-live="polite" className={'order-0 md:col-span-2 flex w-full flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-left '+(panelLight?'border-red-300 bg-red-50 text-red-950':'border-red-400/40 bg-red-950/50 text-red-100')}>
                    <span className="inline-flex items-center gap-1 text-[10px] font-black tracking-wide"><span className="h-2 w-2 animate-pulse rounded-full bg-red-500"/>EN EL AIRE</span>
                    {participants.filter(participant=>participant.status==='Transmitiendo').map(participant=><span key={'tx-'+participant.callsign} className="inline-flex items-center gap-1.5 rounded-full border border-current/25 bg-black/5 px-2.5 py-1 text-xs font-extrabold"><span aria-label="Bandera del país">{flagForCallsign(participant.callsign,undefined,isElevenMeters)}</span><button type="button" onClick={()=>openParticipantProfile(participant.callsign)} className="cursor-pointer underline-offset-2 hover:underline focus:outline-none focus:ring-2 focus:ring-sky-400" aria-label={'Ver perfil público de '+participant.callsign} title={'Ver perfil público de '+participant.callsign}>{participant.callsign}</button></span>)}
                  </div>}
                  <div className="order-1 md:col-span-2 md:grid md:grid-cols-[minmax(0,1fr)_minmax(220px,.85fr)] md:items-center md:gap-3 w-full rounded-xl border-2 border-amber-200 bg-[linear-gradient(145deg,#d6bd7b_0%,#a98543_38%,#d0b36d_72%,#80602f_100%)] p-2.5 shadow-[inset_0_1px_5px_#fff8,0_5px_14px_#0009] sm:p-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-black/20 md:col-span-2 bg-black/10 px-2 py-1.5">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[10px] font-black tracking-wider text-zinc-950 sm:gap-2 sm:text-xs">
                        <span className="whitespace-nowrap">AUDIO RX</span>
                        
                        
                        <button type="button" onClick={()=>setRadioReceive(v=>!v)} aria-pressed={radioReceive} className="rounded-md border border-emerald-300/40 bg-emerald-950/70 px-2 py-1.5 text-[9px] font-black text-emerald-100 sm:px-3 sm:text-[10px]">{radioReceive?'RX NORMAL':'RX ATENUADA'}</button>
                      </div>

                    </div>
                    {roomTxNotice&&<div role="status" aria-live="polite" className="order-0 md:col-span-2 w-full rounded-lg border border-emerald-300/50 bg-emerald-800/90 px-3 py-2 text-center text-[11px] font-bold text-white">{roomTxNotice}</div>}
                    <div className="my-1 w-full flex justify-center md:col-start-1 md:row-start-2"><div className="w-full max-w-[520px]"><SuperstarMeter level={meterLevel} transmitting={isTalking} /></div></div>
                    <div className="md:col-start-1 md:row-start-3 grid w-full grid-cols-5 items-start gap-1 rounded-lg border border-black/30 bg-[linear-gradient(180deg,#59472cdd,#302719ee)] px-1 py-2 shadow-[inset_0_2px_7px_#000b] sm:gap-3 sm:px-3 sm:py-3">
                      <RadioKnob label="RF GAIN" value={rfGain} onChange={setRfGain}/>
                      <RadioKnob label="MIC GAIN" value={micGain} onChange={setMicGain}/>
                      <RadioKnob label="SQUELCH" value={squelch} onChange={setSquelch}/>
                      <RadioKnob label="CLARIFIER" value={clarifier} onChange={setClarifier}/>
                      <RadioKnob label="VOLUME" value={radioVolume} onChange={setRadioVolume}/>
                    </div>
                  <div className="mb-2 flex w-full flex-col items-center gap-1 rounded-lg md:col-start-2 md:row-start-3 border border-white/15 bg-black/35 px-3 py-2 text-center text-[10px] text-slate-300">
                    <span className="font-black tracking-wider">PTT ALTERNAR</span>
                    <span>Primer toque: comienza a transmitir</span>
                    <span>Segundo toque: finaliza la transmisión</span>
                  </div>
                  {roomTxAdmin&&<div className="order-1 md:col-span-2 flex w-full flex-wrap items-center justify-center gap-2 rounded-lg border border-emerald-400/40 bg-emerald-950/60 px-3 py-2 text-emerald-100">
                    <label className="flex flex-wrap items-center justify-center gap-2 text-[10px] font-black tracking-wide">
                      TIEMPO MÁXIMO POR TURNO
                      <select aria-label="Tiempo máximo de transmisión" disabled={roomTxSaving||isQueued||pttPending} value={String(roomTxLimitSeconds)} onChange={e=>void saveRoomTxLimit(Number(e.target.value))} className="rounded-md border border-emerald-300/40 bg-slate-950 px-2 py-1.5 text-xs font-bold text-white">
                        {[30,60,90,120,150,180].map(seconds=><option key={seconds} value={seconds}>{seconds<60?seconds+' segundos':seconds%60===0?(seconds/60)+' minuto'+(seconds===60?'':'s'):(Math.floor(seconds/60)+' min 30 s')}</option>)}
                      </select>
                    </label>
                    <span className="text-[9px] text-emerald-200">El cambio rige desde el próximo turno.</span>
                  </div>}

                  <button type="button" disabled={connection!=='connected'}
                    onPointerDown={(e)=>{e.preventDefault();togglePtt();}}
                    aria-label={isTalking?'Finalizar transmisión':'Iniciar transmisión'}
                    className={'sticky bottom-3 z-30 mx-auto mt-2 mb-2 flex h-24 min-h-24 w-[82%] max-w-[420px] shrink-0 md:static md:col-start-2 md:row-start-2 select-none flex-row items-center justify-center gap-3 rounded-[1.7rem] border-[3px] border-b-4 shadow-[inset_0_2px_5px_#ffffff22] transition touch-manipulation '+(isTalking?'border-red-300 bg-red-700 text-white':activeSpeaker||isQueued?'border-amber-300 bg-amber-900 text-white':'border-emerald-400 bg-emerald-950 text-emerald-100')+' disabled:cursor-not-allowed disabled:opacity-40'}>
                    <Mic className="h-9 w-9 shrink-0"/><span className="flex min-w-0 flex-col items-center leading-tight">{!isTalking&&activeSpeaker&&!pttPending&&<span className="max-w-full truncate px-2 text-xs font-extrabold tracking-wide">{activeSpeaker}</span>}{(isTalking||!!activeSpeaker)&&<span className="mt-1 rounded-md border border-white/30 bg-black/30 px-3 py-1 font-mono text-xl font-black tabular-nums">{formatDuration(Math.max(0,remainingSeconds)*1000)}</span>}{!isTalking&&!activeSpeaker&&<span className="max-w-full truncate px-2 text-xs font-extrabold tracking-wide">PULSA Y HABLA</span>}</span>
                  </button>


                  </div>
                  {pttError&&!activeSpeaker&&<p role="alert" className="max-w-md text-sm text-amber-200">{pttError}</p>}
                  {isAndroidNativeApp && (
                  <div className="order-3 mt-1 flex w-full max-w-xs md:hidden flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-400/30 bg-emerald-950/35 px-2 py-2 text-left">
                    <div className="min-w-0 flex-1"><p className="text-[10px] font-semibold text-emerald-100">Escuchar y transmitir en segundo plano</p><p className="text-[9px] text-slate-300">Con LogBook minimizada y el teléfono desbloqueado · {roomTitle}</p><p className="mt-1 text-[9px] text-amber-200">{backgroundEnabled?'Servicio Android activo. Puedes minimizar LogBook.':'Activa el servicio desde la aplicación Android instalada.'}</p></div>
                    <button type="button" onClick={toggleAndroidBackground} className="shrink-0 rounded-full bg-emerald-700 px-2.5 py-1.5 text-[10px] font-bold text-white">{backgroundEnabled?'DETENER SERVICIO':'ACTIVAR ANDROID'}</button>
                  </div>
                  )}
                  <p className="order-3 md:col-span-2 max-w-md text-[10px] text-slate-400">Un único transmisor por sala. Si está ocupada, PTT avisa «OCUPADO»; vuelve a pulsar cuando quede libre.</p>
                </div>
                <details open={historyOpen} onToggle={(e)=>setHistoryOpen(e.currentTarget.open)} className="md:col-start-1 md:row-start-1 md:min-h-0 md:overflow-y-auto rounded-xl border border-white/10 bg-slate-900/70">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-100 hover:bg-white/5">
                    <span className="flex min-w-0 items-center gap-1.5"><ListMusic className="h-3.5 w-3.5 shrink-0 text-emerald-300"/><span className="truncate">Historial · {roomTitle}</span><span className="rounded-full bg-slate-700 px-1.5 py-0.5 text-[10px] font-bold text-slate-200">{recordings.length}</span>{archiveUnreadCount>0&&<span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-black text-white">{archiveUnreadCount>99?'99+':archiveUnreadCount} nuevos</span>}</span>
                    <span className="shrink-0 text-[10px] font-semibold text-emerald-300">Ver ▾</span>
                  </summary>
                  <div className="border-t border-white/10 p-3">
                  <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-emerald-400/20 bg-emerald-950/30 p-2 text-[10px]">
                    <label className="flex items-center gap-1.5 text-slate-200">Conservar en mi teléfono
                      <select value={retentionPolicy} onChange={e=>void saveArchivePreferences({retention_policy:e.target.value as 'daily'|'7days'|'manual'})} className="rounded border border-white/20 bg-slate-950 px-2 py-1 text-white">
                        <option value="daily">Borrar diariamente</option><option value="7days">Conservar 7 días</option><option value="manual">Borrar manualmente</option>
                      </select>
                    </label>
                    <button type="button" onClick={()=>void saveArchivePreferences({save_when_absent:!saveWhenAbsent})} className={'rounded-md border px-2 py-1 font-semibold '+(saveWhenAbsent?'border-emerald-300 bg-emerald-800 text-white':'border-white/20 bg-slate-800 text-slate-200')}>Guardar historial incluso en mi ausencia: {saveWhenAbsent?'SÍ':'NO'}</button>
                  </div>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-bold"><ListMusic className="h-4 w-4 text-emerald-300"/>Historial de audio — {roomTitle}</h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" disabled={!recordings.some(recording=>!recording.is_listened)} onClick={()=>void markAllRecordingsAsSeen()} className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${recordings.length > 0 && recordings.every(recording=>recording.is_listened) ? "bg-emerald-600 text-white border border-emerald-500 disabled:opacity-100" : "border border-emerald-400/50 text-emerald-200 disabled:opacity-40"}`}>Marcar todos como vistos</button>
                      <button type="button" disabled={!recordings.length} onClick={()=>{setPlayAll(true);playRecording(0);}} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold disabled:opacity-40">Reproducir todo</button>
                      <label className="flex items-center gap-1 text-xs text-slate-300">Velocidad
                        <select value={playbackSpeed} onChange={e=>{const v=Number(e.target.value);setPlaybackSpeed(v);if(audioPlayerRef.current)audioPlayerRef.current.playbackRate=v;}} className="rounded-md border border-white/20 bg-slate-950 px-2 py-1 text-white">
                          {[1,1.25,1.5,1.75,2].map(v=><option key={v} value={v}>{v}x</option>)}
                        </select>
                      </label>
                    </div>
                  </div>
                  <audio ref={audioPlayerRef} className="sr-only" preload="none" onEnded={handlePlaybackEnded} onError={()=>{if(playingIndex>=0){setPttError('El archivo no pudo decodificarse o no está disponible.');setPlayingIndex(-1);}}}/>
                  {recordings.length?(
                    <div className="space-y-1">
                      {recordings.map((recording,index)=>(
                        <div key={recording.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/5 px-3 py-2 text-xs">
                          <div className="flex min-w-0 flex-wrap items-center gap-2"><span aria-label={recording.is_listened?'Escuchado':'No escuchado'} title={recording.is_listened?'Escuchado':'No escuchado'} className={'h-2.5 w-2.5 shrink-0 rounded-full '+(recording.is_listened?'bg-emerald-400':'bg-red-500')}/><div className="min-w-0"><b>{recording.callsign}</b><span className="ml-2 text-slate-400">{new Date(recording.created_at).toLocaleString()}</span><span className="ml-2 text-slate-500">{formatDuration(recording.duration_ms)}</span></div>{roomTxAdmin && recording.callsign.toUpperCase()!==activeCallsign.toUpperCase() && <details className="relative"><summary className="cursor-pointer list-none rounded px-1 text-sm leading-none" aria-label={'Administrar '+recording.callsign} title={'Administrar '+recording.callsign}>⋮</summary><div className="mt-1 flex min-w-40 flex-col gap-1 rounded-lg border border-slate-600 bg-slate-950 p-2 text-left text-[10px] text-white shadow-xl"><button type="button" onClick={()=>void moderateParticipant(recording.callsign,'mute_temp',5)} className="rounded px-2 py-1 text-left hover:bg-white/10">Silenciar 5 minutos</button><button type="button" onClick={()=>void moderateParticipant(recording.callsign,'mute_temp',60)} className="rounded px-2 py-1 text-left hover:bg-white/10">Silenciar 1 hora</button><button type="button" onClick={()=>void moderateParticipant(recording.callsign,'mute_permanent')} className="rounded px-2 py-1 text-left hover:bg-white/10">Silenciar permanente</button><button type="button" onClick={()=>void moderateParticipant(recording.callsign,'unmute')} className="rounded px-2 py-1 text-left hover:bg-white/10">Quitar silencio</button><button type="button" onClick={()=>void moderateParticipant(recording.callsign,'block')} className="rounded px-2 py-1 text-left text-red-300 hover:bg-red-950/70">Bloquear…</button><button type="button" onClick={()=>void moderateParticipant(recording.callsign,'unblock')} className="rounded px-2 py-1 text-left hover:bg-white/10">Desbloquear</button></div></details>}</div>
                          <div className="flex items-center gap-1">
                            <button type="button" onClick={()=>{setPlayAll(false);playRecording(index);}} className="inline-flex items-center gap-1 rounded-md border border-emerald-400/40 px-2 py-1 text-emerald-200"><Play className="h-3 w-3"/>{playingIndex===index?'Reproduciendo':'Reproducir'}</button>
                            <button type="button" onClick={()=>void deleteRecording(recording)} aria-label={roomTxAdmin?'Borrar audio para todos':'Borrar audio de mi historial'} title={roomTxAdmin?'Borrar para todos':'Borrar solo de mi historial'} className="rounded-md border border-red-400/40 px-2 py-1 text-red-300 hover:bg-red-950/60">{roomTxAdmin?'Borrar para todos':'Borrar de mi historial'}</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ):<p className="py-3 text-center text-xs text-slate-400">Todavía no hay intervenciones guardadas en esta sala. Se muestran según tu preferencia personal de conservación.</p>}
                  <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-500"><Clock3 className="h-3 w-3"/>Archivo compartido de esta sala. Tu política personal solo afecta a tu vista; el administrador puede borrar audios para todos.</p>
                  </div>
                </details>
              </div>
            )}
            <footer className="flex shrink-0 justify-center gap-2 border-t border-white/10 px-4 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              <button type="button" onClick={enterRxInLogBook} disabled={!activeCallsign || connection!=='connected'} className="inline-flex min-h-12 w-full max-w-xs items-center justify-center gap-2 rounded-xl border border-emerald-300/70 bg-emerald-700 px-4 py-3 text-sm font-black text-white shadow-md transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-40" aria-label="RX dentro de LogBook: ocultar sala y seguir escuchando" title="Seguir escuchando mientras navegas por LogBook"><Headphones className="h-5 w-5"/>RX DENTRO DE LOGBOOK</button>
              <button type="button" onClick={closeRoom} className="inline-flex min-h-12 w-full max-w-xs items-center justify-center gap-2 rounded-xl border border-red-300/70 bg-red-700 px-5 py-3 text-sm font-black text-white shadow-md transition hover:bg-red-600 focus:outline-none focus:ring-2 focus:ring-red-300" aria-label="Cerrar LB COMUNICACION" title="Cerrar LB COMUNICACION"><X className="h-5 w-5"/>CERRAR</button>
            </footer>
          </section>
        </div>
      )}
      {shareOpen && isOpen && (
        <div className="fixed inset-0 z-[130] flex items-start justify-center overflow-y-auto overscroll-contain bg-slate-950/90 p-3 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="lb-share-title">
          <section className="w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain rounded-2xl border border-emerald-400/40 bg-slate-900 p-4 text-white shadow-2xl">
            <header className="flex items-center justify-between gap-3"><h3 id="lb-share-title" className="flex items-center gap-2 text-base font-black"><Share2 className="h-5 w-5 text-emerald-300"/>Compartir LB COMUNICACION</h3><button type="button" onClick={()=>setShareOpen(false)} className="rounded-lg p-2 text-slate-300" aria-label="Cerrar"><X className="h-5 w-5"/></button></header>
            <p className="mt-2 rounded-lg bg-slate-950 p-3 text-sm">Invita a otros operadores a la sala <b>{roomTitle}</b>. Quien reciba el enlace y no tenga una SD o indicativo validado deberá registrarse primero.</p>
            <ShareLanguageSelector value={shareLanguage} onChange={setShareLanguage}/>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" disabled={shareBusy} onClick={()=>void shareInvitation("native")} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-2 py-2 text-xs font-bold"><Share2 size={16}/>Compartir…</button>
              <button type="button" disabled={shareBusy} onClick={()=>void shareInvitation("whatsapp")} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-green-700 px-2 py-2 text-xs font-bold"><MessageCircle size={16}/>WhatsApp</button>
              <button type="button" disabled={shareBusy} onClick={()=>void shareInvitation("telegram")} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-sky-700 px-2 py-2 text-xs font-bold"><Send size={16}/>Telegram</button>
              <button type="button" disabled={shareBusy} onClick={()=>void shareInvitation("email")} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-slate-700 px-2 py-2 text-xs font-bold"><Mail size={16}/>Correo electrónico</button>
              <button type="button" disabled={shareBusy} onClick={()=>void shareInvitation("copy")} className="col-span-2 flex min-h-10 items-center justify-center gap-2 rounded-lg border border-white/20 px-2 py-2 text-xs font-bold"><Copy size={15}/>Copiar invitación</button>
            </div>
            {shareBusy&&<p className="mt-2 text-center text-xs text-emerald-200">Preparando invitación…</p>}{shareNotice&&<p role="status" className="mt-2 text-center text-xs text-emerald-200">{shareNotice}</p>}
            <button type="button" onClick={()=>setShareOpen(false)} className="mt-3 w-full rounded-lg border border-white/20 p-2 text-xs">Cerrar</button>
          </section>
        </div>
      )}

      {showConsent&&(isOpen||rxInLogBook)&&(
        <div className="fixed inset-0 z-[120] flex items-start justify-center overflow-y-auto overscroll-contain bg-black/80 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="lb-ptt-consent-title">
          <div className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-xl border border-emerald-400/40 bg-slate-900 p-5 text-white">
            <h3 id="lb-ptt-consent-title" className="text-lg font-bold">Activar PTT y archivo de voz</h3>
            <p className="mt-3 text-sm text-slate-200">Esta aceptación se solicita una sola vez. Autorizas el uso del micrófono y que tus intervenciones se guarden en el archivo privado de esta sala. El historial compartido guarda todas las transmisiones para que puedas recuperarlas aunque estés ausente. Puedes configurar la conservación personal; solo el administrador puede borrar un audio para todos. Radioaficionados y 11 Metros mantienen archivos separados.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={()=>setShowConsent(false)} className="rounded-lg border border-white/20 px-4 py-2 text-sm">Cancelar</button>
              <button type="button" onClick={()=>void acceptConsent()} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold">Acepto una sola vez</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};