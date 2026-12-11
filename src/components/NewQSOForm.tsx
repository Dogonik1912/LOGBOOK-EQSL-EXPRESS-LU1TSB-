/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { QSO, HAM_BANDS, HAM_MODES } from '../types';
import { normalizeAdifModeSelection, bandForFrequency } from '../services/adif';
import { getInitialAppLanguage } from '../services/appLanguage';
import { loadLLOTAReferences, LLOTAReference } from '../services/llotaReferences';
import { supabase } from '../services/supabaseClient';
import { getUtcNow } from '../services/utcClock';
import { is11MeterStationIdentifier } from '../services/callsignCountry';
import { 
  PlusCircle, 
  Search, 
  Radio, 
  Clock, 
  Calendar, 
  User, 
  Globe, 
  Sparkles, 
  AlertCircle,
  RefreshCw,
  ChevronDown
} from 'lucide-react';
import { InfoHelpButton } from './InfoHelpButton';
import { LogBookAssistant } from './LogBookAssistant';
type ContestStationField = 'callsign' | 'sd' | 'name' | 'location' | 'province' | 'grid' | 'cqZone' | 'ituZone' | 'power' | 'category';
interface ContestCustomField { id: string; label: string; required: boolean; }
interface ContestOperator { id: string; name: string; callsign: string; sd: string; }
interface ContestArchiveOption {
  id: string; name: string; type: string; finishedAt: string;
  stationCallsign?: string; stationType?: 'ham' | '11m'; config?: unknown; qsos?: QSO[];
}
interface ContestConfig {
  station: Record<ContestStationField, string>;
  qsoDefaults: { band: string; frequency: string; mode: string; timeMode: 'UTC' | 'LOCAL' };
  bandMode: 'SINGLE' | 'MULTI';
  selectedBands: string[];
  requiredStationFields: ContestStationField[];
  requiredQsoFields: string[];
  exchangeSentLabel: string;
  exchangeReceivedLabel: string;
  progressive: { enabled: boolean; start: number; digits: number; increment: number; perBand: boolean };
  customFields: ContestCustomField[];
  optionalQsoFields: string[];
  operatorMode: 'SINGLE' | 'MULTI';
  operatorCount: number;
  operators: ContestOperator[];
  activeOperatorId: string;
}


const CB_LOG_MODES = ['AM', 'FM', 'USB', 'LSB'];
const ADIF_MODE_PRIMARY_OPTIONS = HAM_MODES.filter((option) => !normalizeAdifModeSelection(option).submode);
const ADIF_MODE_SUBMODE_GROUPS = [...new Set(HAM_MODES.map((option) => normalizeAdifModeSelection(option).mode).filter(Boolean))]
  .map((parent) => ({
    parent,
    options: HAM_MODES.filter((option) => {
      const normalized = normalizeAdifModeSelection(option);
      return Boolean(normalized.submode) && normalized.mode === parent;
    }),
  }))
  .filter((group) => group.options.length > 0);

interface NewQSOFormProps {
  onAddQSO: (qso: QSO, openEQSL?: boolean, publishSpot?: boolean, allowDuplicate?: boolean) => void;
  onFinishContest: (log: { id: string; name: string; type: string; finishedAt: string; stationCallsign: string; stationType: 'ham' | '11m'; config: ContestConfig; qsos?: QSO[] }) => boolean;
  contestLogs: ContestArchiveOption[];
  onFinishLLOTA: (log: { id: string; name: string; reference: string; activityType: string; startedAt: string; finishedAt: string }) => boolean;
  hasDuplicateQSO: (qso: QSO) => boolean;
  contestQsos: QSO[];
  allQsos: QSO[];
  children?: React.ReactNode;
  ft8BridgePanel?: React.ReactNode;
}

export const NewQSOForm: React.FC<NewQSOFormProps> = ({ onAddQSO, onFinishContest, contestLogs, onFinishLLOTA, hasDuplicateQSO, contestQsos, allQsos, children, ft8BridgePanel }) => {
  const formatDateTime = (date: Date, utc: boolean) => ({
    date: `${utc ? date.getUTCFullYear() : date.getFullYear()}-${String((utc ? date.getUTCMonth() : date.getMonth()) + 1).padStart(2, '0')}-${String(utc ? date.getUTCDate() : date.getDate()).padStart(2, '0')}`,
    time: `${String(utc ? date.getUTCHours() : date.getHours()).padStart(2, '0')}:${String(utc ? date.getUTCMinutes() : date.getMinutes()).padStart(2, '0')}`,
  });
  const getNowUTC = () => formatDateTime(getUtcNow(), true);
  const getNowLocal = () => formatDateTime(getUtcNow(), false);
  const getStoredTimeMode = (): 'UTC' | 'LOCAL' => {
    const stored = localStorage.getItem('logbook_contest_time_mode');
    if (stored === 'UTC' || stored === 'LOCAL') return stored;
    try {
      const config = JSON.parse(localStorage.getItem('logbook_contest_config') || 'null');
      return config?.qsoDefaults?.timeMode === 'LOCAL' ? 'LOCAL' : 'UTC';
    } catch { return 'UTC'; }
  };
  const initialTimeMode = getStoredTimeMode();
  const convertDateTime = (dateValue: string, timeValue: string, from: 'UTC' | 'LOCAL', to: 'UTC' | 'LOCAL') => {
    const [year, month, day] = dateValue.split('-').map(Number);
    const [hour, minute] = timeValue.split(':').map(Number);
    const instant = from === 'UTC'
      ? new Date(Date.UTC(year, month - 1, day, hour, minute))
      : new Date(year, month - 1, day, hour, minute);
    return formatDateTime(instant, to === 'UTC');
  };

  // PRIORIDAD 5: Cargar último QSO desde localStorage ('last_qso')
  const getLastQSOData = () => {
    const stored = localStorage.getItem('last_qso');
    const timeMode = initialTimeMode;
    const now = timeMode === 'LOCAL' ? getNowLocal() : getNowUTC();
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        return {
          date: now.date,
          time: now.time,
          band: parsed.band || '40m',
          frequency: parsed.frequency || '7.120',
          mode: String(parsed.mode || 'SSB').trim().toUpperCase() === 'VOI' ? 'DIGITALVOICE' : (parsed.mode || 'SSB'),
        };
      } catch (e) {
        console.error('Error parsing last_qso', e);
      }
    }
    return {
      date: now.date,
      time: now.time,
      band: '40m',
      frequency: '7.120',
      mode: 'SSB',
    };
  };

  const initial = getLastQSOData();

  // Campos que se mantienen precargados del último QSO
  const isFt8BridgeEntry = new URLSearchParams(window.location.search).get('ft8-bridge') === '1';
  const [isExpanded, setIsExpanded] = useState(isFt8BridgeEntry);
  const [showFt8GuidePointer, setShowFt8GuidePointer] = useState(isFt8BridgeEntry);
  const [openFt8PanelAfterExpand, setOpenFt8PanelAfterExpand] = useState(isFt8BridgeEntry);

  useEffect(() => {
    if (!isExpanded || !openFt8PanelAfterExpand) return;
    const revealTimer = window.setTimeout(() => {
      const panel = document.getElementById('ft8-bridge-panel');
      if (panel instanceof HTMLDetailsElement) {
        panel.open = true;
        panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        panel.classList.add('ring-4', 'ring-amber-300', 'bg-amber-950', 'shadow-2xl', 'animate-pulse');
        window.setTimeout(() => panel.classList.remove('ring-4', 'ring-amber-300', 'bg-amber-950', 'shadow-2xl', 'animate-pulse'), 6500);
      }
      setOpenFt8PanelAfterExpand(false);
    }, 350);
    return () => window.clearTimeout(revealTimer);
  }, [isExpanded, openFt8PanelAfterExpand]);
  const [timeMode, setTimeMode] = useState<'UTC' | 'LOCAL'>(() => initialTimeMode);
  const dateTimeEditedRef = useRef(false);
  const getNowForMode = (selectedMode: 'UTC' | 'LOCAL' = timeMode) => selectedMode === 'UTC' ? getNowUTC() : getNowLocal();
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  useEffect(() => {
    localStorage.setItem('logbook_contest_time_mode', timeMode);
    setContestConfig((state) => state.qsoDefaults.timeMode === timeMode ? state : ({ ...state, qsoDefaults: { ...state.qsoDefaults, timeMode } }));
    const refreshCurrentTime = () => {
      if (dateTimeEditedRef.current) return;
      const current = getNowForMode(timeMode);
      setDate(current.date);
      setTime(current.time);
    };
    refreshCurrentTime();
    const timer = window.setInterval(refreshCurrentTime, 1000);
    return () => window.clearInterval(timer);
  }, [timeMode]);
  const handleTimeModeChange = (nextMode: 'UTC' | 'LOCAL') => {
    if (nextMode === timeMode) return;
    const current = dateTimeEditedRef.current ? convertDateTime(date, time, timeMode, nextMode) : getNowForMode(nextMode);
    setDate(current.date);
    setTime(current.time);
    setTimeMode(nextMode);
    localStorage.setItem('logbook_contest_time_mode', nextMode);
    setContestConfig((state) => ({ ...state, qsoDefaults: { ...state.qsoDefaults, timeMode: nextMode } }));
  };
  // La banda seleccionada es temporal: cada nueva apertura comienza en 40 m,
  // aunque el último QSO guardado haya sido en 11 metros. Los datos del QSO
  // anterior siguen disponibles para fecha, hora y modo.
  const getInitialIdentityBand = () => {
    if (localStorage.getItem('logbook_contest_active') === 'true') {
      const savedBand = localStorage.getItem('logbook_contest_band');
      if (savedBand && HAM_BANDS.some((item) => item.name === savedBand)) return savedBand;
    }
    const is11mIdentity = is11MeterStationIdentifier(localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || '');
    if (is11mIdentity) return '11 metros';
    const storedHamBand = localStorage.getItem('logbook_ham_band') || (() => {
      try { return JSON.parse(localStorage.getItem('last_qso') || '{}')?.band || ''; } catch { return ''; }
    })();
    return storedHamBand && storedHamBand !== '11 metros' && HAM_BANDS.some((item) => item.name === storedHamBand)
      ? storedHamBand
      : '40m';
  };
  const [band, setBand] = useState(getInitialIdentityBand);
  const [frequency, setFrequency] = useState(() => localStorage.getItem('logbook_contest_active') === 'true'
    ? localStorage.getItem('logbook_contest_frequency') || HAM_BANDS.find((b) => b.name === getInitialIdentityBand())?.defaultFreq || '7.120'
    : HAM_BANDS.find((b) => b.name === getInitialIdentityBand())?.defaultFreq || '7.120');
  const [mode, setMode] = useState(() => {
    const is11mIdentity = getInitialIdentityBand() === '11 metros';
    if (is11mIdentity) return 'USB';
    if (localStorage.getItem('logbook_contest_active') === 'true') {
      return localStorage.getItem('logbook_contest_mode') || initial.mode || 'SSB';
    }
    return localStorage.getItem('logbook_ham_mode') || 'SSB';
  });

  // Campos que se limpian al guardar (corresponsal, RST enviada, RST recibida, y detalles)
  const [callsign, setCallsign] = useState('');
  const [previousContactsExpanded, setPreviousContactsExpanded] = useState(false);
  const getRegisteredStationIdentity = () =>
    (localStorage.getItem('community_chat_sd') || localStorage.getItem('user_callsign') || '').trim().toUpperCase();
  const isAmateurRadioCallsign = (value: string) =>
    /^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(?:\/[A-Z0-9]{1,5})?$/.test(value.trim().toUpperCase());
  const getSavedCbStationCallsign = () => {
    const active = (localStorage.getItem('community_chat_active_callsign') || '').trim().toUpperCase();
    if (active && is11MeterStationIdentifier(active)) return active;
    const saved = (localStorage.getItem('cb_station_callsign') || '').trim().toUpperCase();
    if (saved) return saved;
    const registered = getRegisteredStationIdentity();
    // Si el usuario se registró directamente con una identificación CB (no un indicativo
    // de radioaficionado), esa misma identificación es su estación de 11 metros.
    return registered && !isAmateurRadioCallsign(registered) ? registered : '';
  };
  const [cbStationCallsign, setCbStationCallsign] = useState(() => getSavedCbStationCallsign());
  const [hasSavedCbStationCallsign, setHasSavedCbStationCallsign] = useState(() => Boolean(getSavedCbStationCallsign()));
  useEffect(() => {
    const onIdentityChanged = (event: Event) => {
      if (callsign.trim()) return;
      const next = String((event as CustomEvent<{ callsign?: string }>).detail?.callsign || '').trim().toUpperCase();
      const nextIs11m = is11MeterStationIdentifier(next);
      // Un cambio de identidad solo cambia de lista (11 m / radioafición).
      // Dentro de radioafición debe conservarse la banda elegida (40/10/2 m, etc.).
      const savedHamBand = localStorage.getItem('logbook_ham_band');
      const nextBand = nextIs11m ? '11 metros' : (band === '11 metros'
        ? (savedHamBand && savedHamBand !== '11 metros' && HAM_BANDS.some((item) => item.name === savedHamBand) ? savedHamBand : '40m')
        : band);
      if (nextBand !== band) {
        setBand(nextBand);
        setFrequency(HAM_BANDS.find((item) => item.name === nextBand)?.defaultFreq || '7.120');
        const savedHamMode = localStorage.getItem('logbook_ham_mode') || 'SSB';
        const nextMode = nextIs11m ? 'USB' : savedHamMode;
        setMode(nextMode);
        setContestConfig((current) => ({ ...current, qsoDefaults: { ...current.qsoDefaults, band: nextBand, frequency: HAM_BANDS.find((item) => item.name === nextBand)?.defaultFreq || '7.120', mode: nextMode } }));
      }
      if (nextBand === '11 metros' && next) {
        setCbStationCallsign(next);
        setHasSavedCbStationCallsign(true);
      }
    };
    window.addEventListener('community-active-identity-changed', onIdentityChanged);
    return () => window.removeEventListener('community-active-identity-changed', onIdentityChanged);
  }, [callsign, band]);
  const [showCbStationCallsignPrompt, setShowCbStationCallsignPrompt] = useState(false);
  const [hamStationCallsign, setHamStationCallsign] = useState('');
  const [hasSavedHamStationCallsign, setHasSavedHamStationCallsign] = useState(false);
  const [showHamStationCallsignPrompt, setShowHamStationCallsignPrompt] = useState(false);

  // Preload the already-linked 11m identity so the operator is not asked to type it again.
  useEffect(() => {
    let active = true;
    const syncLinked11mIdentity = async () => {
      const rootCallsign = getRegisteredStationIdentity();
      const identityToken = (localStorage.getItem('community_chat_identity_token') || '').trim();
      if (!supabase || !identityToken) return;
      const { data, error } = await supabase.rpc('community_account_identities', { p_token: identityToken });
      if (!active || error || !Array.isArray(data)) return;
      const linked11m = data.find((item: any) => item?.identity_type === '11m' && typeof item.callsign === 'string');
      if (linked11m) {
        const callsign11m = String(linked11m.callsign).trim().toUpperCase();
        localStorage.setItem('cb_station_callsign', callsign11m);
        setCbStationCallsign(callsign11m);
        setHasSavedCbStationCallsign(true);
        setShowCbStationCallsignPrompt(false);
      }
      const linkedHam = data.find((item: any) => item?.identity_type === 'ham' && typeof item.callsign === 'string');
      if (linkedHam) {
        const callsignHam = String(linkedHam.callsign).trim().toUpperCase();
        localStorage.setItem('ham_station_callsign', callsignHam);
        setHamStationCallsign(callsignHam);
        setHasSavedHamStationCallsign(true);
        setShowHamStationCallsignPrompt(false);
      }
    };
    void syncLinked11mIdentity();
    window.addEventListener('user-profile-updated', syncLinked11mIdentity);
    return () => {
      active = false;
      window.removeEventListener('user-profile-updated', syncLinked11mIdentity);
    };
  }, []);
  const [rstSent, setRstSent] = useState('59');
  const [rstRcvd, setRstRcvd] = useState('59');
  // El intercambio enviado es un valor preestablecido del operador: persiste entre QSOs y sesiones hasta cambiarlo manualmente.
  const [exchangeSent, setExchangeSent] = useState(() => localStorage.getItem('logbook_exchange_sent_default') || '');
  const [exchangeReceived, setExchangeReceived] = useState('');
  const [contestMode, setContestMode] = useState(() => localStorage.getItem('logbook_contest_active') === 'true');
  const [contestLogId, setContestLogId] = useState(() => localStorage.getItem('logbook_contest_id') || '');
  const [contestLogName, setContestLogName] = useState(() => localStorage.getItem('logbook_contest_name') || '');
  const [contestType, setContestType] = useState(() => localStorage.getItem('logbook_contest_type') || 'GENERIC');
  const [contestConfig, setContestConfig] = useState<ContestConfig>(() => {
    const identity = getRegisteredStationIdentity();
    const defaults: ContestConfig = {
      station: {
        callsign: identity,
        sd: getSavedCbStationCallsign() || (is11MeterStationIdentifier(identity) ? identity : ''),
        name: '', location: '', province: '', grid: '', cqZone: '', ituZone: '', power: '', category: '',
      },
      qsoDefaults: { band, frequency, mode, timeMode },
      bandMode: 'SINGLE', selectedBands: [band],
      requiredStationFields: ['callsign'],
      requiredQsoFields: [],
      exchangeSentLabel: 'Número de serie enviado',
      exchangeReceivedLabel: 'Número de serie recibido',
      progressive: { enabled: false, start: 1, digits: 3, increment: 1, perBand: false },
      customFields: [], optionalQsoFields: [], operatorMode: 'SINGLE', operatorCount: 1,
      operators: [{ id: 'operator-1', name: '', callsign: identity, sd: getSavedCbStationCallsign() || '' }], activeOperatorId: 'operator-1',
    };
    try {
      const saved = JSON.parse(localStorage.getItem('logbook_contest_config') || 'null');
      if (!saved || typeof saved !== 'object') return defaults;
      return {
        ...defaults, ...saved,
        station: { ...defaults.station, ...(saved.station || {}) },
        qsoDefaults: { ...defaults.qsoDefaults, ...(saved.qsoDefaults || {}) },
        bandMode: saved.bandMode === 'MULTI' ? 'MULTI' : 'SINGLE',
        selectedBands: Array.isArray(saved.selectedBands) && saved.selectedBands.length ? saved.selectedBands.filter((value: string) => HAM_BANDS.some((item) => item.name === value)) : [band],
        progressive: { ...defaults.progressive, ...(saved.progressive || {}) },
        requiredStationFields: Array.isArray(saved.requiredStationFields) ? saved.requiredStationFields : defaults.requiredStationFields,
        requiredQsoFields: Array.isArray(saved.requiredQsoFields) ? saved.requiredQsoFields : [],
        customFields: Array.isArray(saved.customFields) ? saved.customFields : [],
        optionalQsoFields: [],
        operatorMode: saved.operatorMode === 'MULTI' ? 'MULTI' : 'SINGLE', operatorCount: Math.max(1, Math.min(20, Number(saved.operatorCount) || 1)),
        operators: Array.isArray(saved.operators) && saved.operators.length ? saved.operators.slice(0,20).map((o:any,i:number)=>({id:String(o.id||`operator-${i+1}`),name:String(o.name||''),callsign:String(o.callsign||''),sd:String(o.sd||'')})) : defaults.operators,
        activeOperatorId: String(saved.activeOperatorId || defaults.activeOperatorId),
      };
    } catch { return defaults; }
  });
  const [newContestFieldLabel, setNewContestFieldLabel] = useState('');
  const [customQsoValues, setCustomQsoValues] = useState<Record<string, string>>({});
  useEffect(() => {
    try { localStorage.setItem('logbook_contest_config', JSON.stringify(contestConfig)); } catch (error) { console.warn('No se pudo guardar la configuración del concurso:', error); }
  }, [contestConfig]);
  const progressiveCounterKey = contestLogId || `draft-${contestLogName.trim().toUpperCase() || 'contest'}`;
  const progressiveBucket = contestConfig.progressive.perBand ? band : 'ALL';
  const getProgressiveNumber = () => {
    try {
      const counters = JSON.parse(localStorage.getItem('logbook_contest_progressive_counters') || '{}');
      const value = Number(counters?.[progressiveCounterKey]?.[progressiveBucket]);
      return Number.isFinite(value) && value > 0 ? value : Math.max(1, Number(contestConfig.progressive.start) || 1);
    } catch { return Math.max(1, Number(contestConfig.progressive.start) || 1); }
  };
  const progressiveSentValue = contestConfig.progressive.enabled
    ? String(getProgressiveNumber()).padStart(Math.max(1, Math.min(8, Number(contestConfig.progressive.digits) || 3)), '0')
    : exchangeSent;
  const [contestSetupOpen, setContestSetupOpen] = useState(false);
  const [contestHistoryExpanded, setContestHistoryExpanded] = useState(false);
  const [reopenContestId, setReopenContestId] = useState('');
  const [reopenedContestQsos, setReopenedContestQsos] = useState<QSO[]>([]);
  const contestListRef = useRef<HTMLDivElement>(null);
  const contestDuplicateRowRef = useRef<HTMLDivElement>(null);
  const contestEntryMap = new Map<string, QSO>();
  reopenedContestQsos.filter((item) => item.contestLogId === contestLogId || (!item.contestLogId && item.contestLogName === contestLogName)).forEach((item) => contestEntryMap.set(item.id, item));
  contestQsos.filter((item) => contestMode && item.contestLogId === contestLogId).forEach((item) => contestEntryMap.set(item.id, item));
  const contestEntries = Array.from(contestEntryMap.values()).sort((x, y) => (y.date + y.time).localeCompare(x.date + x.time));
  useEffect(() => {
    if (!contestMode || !contestLogId) return;
    const archived = contestLogs.find((log) => log.id === contestLogId);
    if (archived?.qsos?.length) setReopenedContestQsos(archived.qsos);
  }, [contestMode, contestLogId, contestLogs]);
  const normalizedContestCall = callsign.trim().toUpperCase();
  const previousStationQSOs = normalizedContestCall
    ? allQsos
        .filter((item) => {
          if (String(item.callsign || '').trim().toUpperCase() !== normalizedContestCall) return false;
          const numericMHz = Number(String(item.frequency || '').replace(',', '.'));
          const itemIs11m = item.band === '11 metros' || item.band === '11m' ||
            (Number.isFinite(numericMHz) && numericMHz >= 26.965 && numericMHz <= 27.999);
          return band === '11 metros' ? itemIs11m : !itemIs11m;
        })
        .sort((a, b) => (String(b.date || '') + String(b.time || '')).localeCompare(String(a.date || '') + String(a.time || '')))
    : [];

  const contestDuplicate = normalizedContestCall ? contestEntries.find((item) => String(item.callsign || '').trim().toUpperCase() === normalizedContestCall && String(item.band || '').toUpperCase() === String(band).toUpperCase()) : undefined;
  const displayContestEntries = contestDuplicate ? [contestDuplicate, ...contestEntries.filter((item) => item.id !== contestDuplicate.id)] : contestEntries;
  useEffect(() => {
    if (!contestMode || !contestDuplicate || !contestListRef.current || !contestDuplicateRowRef.current) return;
    const list = contestListRef.current;
    const row = contestDuplicateRowRef.current;
    list.scrollTo({ top: Math.max(0, row.offsetTop - list.offsetTop), behavior: 'smooth' });
  }, [contestMode, contestDuplicate?.id]);
  const beginContest = () => {
    // El modo concurso solo puede cerrarse desde "Finalizar concurso/evento y guardar log".
    // Nunca permitir que una segunda activación o un cambio accidental lo desactive.
    if (contestMode) return;
    const name = contestLogName.trim();
    if (!name) { setValidationError('Escribe un nombre para el log antes de activar el modo concurso/evento.'); return; }
    const eligibleBands = contestConfig.bandMode === 'MULTI' ? contestConfig.selectedBands : [contestConfig.selectedBands[0] || band];
    if (!eligibleBands.length) { setValidationError('Seleccioná al menos una banda para el concurso.'); return; }
    const configuredBand = eligibleBands.includes(band) ? band : eligibleBands[0];
    const configuredFrequency = configuredBand === band ? frequency : (HAM_BANDS.find((item) => item.name === configuredBand)?.defaultFreq || frequency);
    const configuredMode = mode, configuredTimeMode = timeMode;
    if (contestConfig.operatorMode === 'MULTI') { const ops=contestConfig.operators.slice(0,contestConfig.operatorCount); const invalid=ops.find((o)=>!(configuredBand==='11 metros'?o.sd.trim():o.callsign.trim())); if(ops.length!==contestConfig.operatorCount || invalid){setValidationError('Completá la identificación correspondiente de cada operador multioperador.');return;} }
    const configuredStationType = configuredBand === '11 metros' ? '11m' : 'ham';
    const id = contestLogId || `contest-${Date.now()}`;
    handleBandChange(configuredBand);
    setFrequency(configuredFrequency);
    setMode(configuredMode);
    if (configuredTimeMode !== timeMode) handleTimeModeChange(configuredTimeMode);
    setContestConfig((current) => ({ ...current, qsoDefaults: { band: configuredBand, frequency: configuredFrequency, mode: configuredMode, timeMode: configuredTimeMode } }));
    setContestLogId(id);
    setContestLogName(name);
    setContestMode(true);
    setContestSetupOpen(false);
    localStorage.setItem('logbook_contest_active', 'true');
    localStorage.setItem('logbook_contest_station_type', configuredStationType);
    localStorage.setItem('logbook_contest_band', configuredBand);
    localStorage.setItem('logbook_contest_frequency', configuredFrequency);
    localStorage.setItem('logbook_contest_mode', configuredMode);
    localStorage.setItem('logbook_contest_time_mode', configuredTimeMode);
    localStorage.setItem('logbook_contest_id', id);
    localStorage.setItem('logbook_contest_name', name);
    localStorage.setItem('logbook_contest_type', contestType);
    setValidationError('');
  };
  const reopenArchivedContest = (logId: string) => {
    const log = contestLogs.find((item) => item.id === logId);
    if (!log) return;
    const saved = log.config && typeof log.config === 'object' ? log.config as Partial<ContestConfig> : {};
    const stationType = log.stationType || (log.stationCallsign && is11MeterStationIdentifier(log.stationCallsign) ? '11m' : log.qsos?.some((q) => q.band === '11 metros' || q.band === '11m' || (Number(String(q.frequency || '').replace(',', '.')) >= 26.965 && Number(String(q.frequency || '').replace(',', '.')) <= 27.999)) ? '11m' : 'ham');
    const fallbackBand = stationType === '11m' ? '11 metros' : '40m';
    const restoredBand = saved.qsoDefaults?.band && (saved.qsoDefaults.band === '11 metros') === (stationType === '11m')
      ? saved.qsoDefaults.band
      : fallbackBand;
    const restoredConfig: ContestConfig = {
      ...contestConfig,
      ...saved,
      station: { ...contestConfig.station, ...(saved.station || {}) },
      qsoDefaults: {
        ...contestConfig.qsoDefaults,
        ...(saved.qsoDefaults || {}),
        band: restoredBand,
        frequency: saved.qsoDefaults?.frequency || HAM_BANDS.find((item) => item.name === restoredBand)?.defaultFreq || frequency,
        mode: saved.qsoDefaults?.mode || mode,
        timeMode: saved.qsoDefaults?.timeMode || timeMode,
      },
      progressive: { ...contestConfig.progressive, ...(saved.progressive || {}) },
      requiredStationFields: Array.isArray(saved.requiredStationFields) ? saved.requiredStationFields : contestConfig.requiredStationFields,
      requiredQsoFields: Array.isArray(saved.requiredQsoFields) ? saved.requiredQsoFields : contestConfig.requiredQsoFields,
      customFields: Array.isArray(saved.customFields) ? saved.customFields : contestConfig.customFields,
      optionalQsoFields: [],
      operatorMode: saved.operatorMode === 'MULTI' ? 'MULTI' : 'SINGLE', operatorCount: Math.max(1,Math.min(20,Number(saved.operatorCount)||1)),
      operators: Array.isArray(saved.operators)&&saved.operators.length?saved.operators:contestConfig.operators, activeOperatorId:String(saved.activeOperatorId||contestConfig.activeOperatorId),
    };
    if (log.stationCallsign) {
      if (stationType === '11m') restoredConfig.station.sd = log.stationCallsign;
      else restoredConfig.station.callsign = log.stationCallsign;
    }
    if (log.stationCallsign) {
      localStorage.setItem('community_chat_active_callsign', log.stationCallsign);
      if (stationType === '11m') {
        localStorage.setItem('cb_station_callsign', log.stationCallsign);
        setCbStationCallsign(log.stationCallsign);
        setHasSavedCbStationCallsign(true);
        setShowCbStationCallsignPrompt(false);
        setShowHamStationCallsignPrompt(false);
      } else {
        localStorage.setItem('ham_station_callsign', log.stationCallsign);
        setHamStationCallsign(log.stationCallsign);
        setHasSavedHamStationCallsign(true);
        setShowHamStationCallsignPrompt(false);
        setShowCbStationCallsignPrompt(false);
      }
      window.dispatchEvent(new CustomEvent('community-active-identity-changed', { detail: { callsign: log.stationCallsign } }));
    }
    if (stationType === '11m') setLLOTAsearch('');
    setBand(restoredBand);
    setFrequency(restoredConfig.qsoDefaults.frequency);
    setMode(restoredConfig.qsoDefaults.mode);
    const restoredTimeMode = restoredConfig.qsoDefaults.timeMode === 'LOCAL' ? 'LOCAL' : 'UTC';
    setTimeMode(restoredTimeMode);
    localStorage.setItem('logbook_contest_time_mode', restoredTimeMode);
    dateTimeEditedRef.current = false;
    const currentTime = getNowForMode(restoredTimeMode);
    setDate(currentTime.date);
    setTime(currentTime.time);
    const lastArchivedQso = log.qsos?.[0];
    if (lastArchivedQso?.rstSent) setRstSent(lastArchivedQso.rstSent);
    if (lastArchivedQso?.rstRcvd) setRstRcvd(lastArchivedQso.rstRcvd);
    if (!restoredConfig.progressive.enabled && lastArchivedQso?.exchangeSent) setExchangeSent(lastArchivedQso.exchangeSent);
    setExchangeReceived('');
    setCustomQsoValues({});
    setContestConfig(restoredConfig);
    setContestLogId(log.id);
    setContestLogName(log.name);
    setContestType(log.type || 'GENERIC');
    setReopenedContestQsos(Array.isArray(log.qsos) ? log.qsos : []);
    setContestMode(true);
    setContestSetupOpen(false);
    setReopenContestId('');
    localStorage.setItem('logbook_contest_active', 'true');
    localStorage.setItem('logbook_contest_station_type', stationType);
    localStorage.setItem('logbook_contest_band', restoredBand);
    localStorage.setItem('logbook_contest_frequency', restoredConfig.qsoDefaults.frequency);
    localStorage.setItem('logbook_contest_mode', restoredConfig.qsoDefaults.mode);
    localStorage.setItem('logbook_contest_time_mode', restoredConfig.qsoDefaults.timeMode);
    localStorage.setItem('logbook_contest_id', log.id);
    localStorage.setItem('logbook_contest_name', log.name);
    localStorage.setItem('logbook_contest_type', log.type || 'GENERIC');

    if (restoredConfig.progressive.enabled && Array.isArray(log.qsos)) {
      try {
        const counters = JSON.parse(localStorage.getItem('logbook_contest_progressive_counters') || '{}');
        const current = { ...(counters[log.id] || {}) };
        for (const qso of log.qsos) {
          const bucket = restoredConfig.progressive.perBand ? qso.band : 'ALL';
          const sent = Number.parseInt(String(qso.exchangeSent || ''), 10);
          if (Number.isFinite(sent) && sent > 0) {
            current[bucket] = Math.max(Number(current[bucket]) || restoredConfig.progressive.start, sent + restoredConfig.progressive.increment);
          }
        }
        counters[log.id] = current;
        localStorage.setItem('logbook_contest_progressive_counters', JSON.stringify(counters));
      } catch (error) { console.warn('No se pudo restaurar el progresivo del log:', error); }
    }
    setValidationError('');
  };

  const finishContest = () => {
    if (!contestMode || !contestLogName.trim()) return;
    const activeStation = band === '11 metros'
      ? (cbStationCallsign || getSavedCbStationCallsign() || contestConfig.station.sd || getRegisteredStationIdentity())
      : (hamStationCallsign || contestConfig.station.callsign || getRegisteredStationIdentity());
    const log = {
      id: contestLogId || `contest-${Date.now()}`,
      name: contestLogName.trim(),
      type: contestType,
      finishedAt: new Date().toISOString(),
      stationCallsign: String(activeStation || '').trim().toUpperCase(),
      stationType: (localStorage.getItem('logbook_contest_station_type') === '11m' ? '11m' : 'ham') as 'ham' | '11m',
      config: contestConfig,
      qsos: contestEntries,
    };
    // El formulario solo cierra el concurso si App confirma que el log quedó archivado.
    if (!window.confirm(`¿Finalizar el concurso/evento «${log.name}» y guardar definitivamente su log con ${contestEntries.length} QSO? El archivo quedará disponible para reabrirlo y exportarlo.`)) return;
    const archived = onFinishContest(log);
    if (!archived) return;
    setContestMode(false);
    setContestSetupOpen(false);
    setContestLogId('');
    setContestLogName('');
    setContestType('GENERIC');
    setReopenedContestQsos([]);
    setReopenContestId('');
    // Conservar el progresivo/intercambio enviado preestablecido para el próximo concurso.
    setExchangeReceived('');
    localStorage.setItem('logbook_contest_active', 'false');
    localStorage.removeItem('logbook_contest_id');
    localStorage.removeItem('logbook_contest_station_type');
    localStorage.removeItem('logbook_contest_band');
    localStorage.removeItem('logbook_contest_frequency');
    localStorage.removeItem('logbook_contest_mode');
    localStorage.removeItem('logbook_contest_name');
    localStorage.removeItem('logbook_contest_type');
    window.alert(`Concurso/evento «${log.name}» finalizado. Encontrarás el log en QSO GUARDADOS para exportarlo.`);
  };
  const [email, setEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [whatsappUsername, setWhatsappUsername] = useState('');
  const [telegram, setTelegram] = useState('');
  const [country, setCountry] = useState('');
  const [grid, setGrid] = useState('');
  const [notes, setNotes] = useState('');
  const [llotaReferences, setLLOTAReferences] = useState<LLOTAReference[]>([]);
  const [llotaLoading, setLLOTAloading] = useState(true);
  const [llotaLoadError, setLLOTAloadError] = useState('');
  const [llotaSearch, setLLOTAsearch] = useState('');
  const [selectedLLOTAReference, setSelectedLLOTAReference] = useState<(LLOTAReference & { activityId: string; startedAt: string }) | null>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('logbook_llota_selected_reference_v1') || 'null');
      return saved && typeof saved.code === 'string' && /^LL[A-Z]{2}-\d{4,5}$/i.test(saved.code)
        ? { code: saved.code.toUpperCase(), name: String(saved.name || ''), country: String(saved.country || ''), activityId: String(saved.activityId || `llota-${saved.code}-${Date.now()}`), startedAt: String(saved.startedAt || new Date().toISOString()) }
        : null;
    } catch { return null; }
  });
  // La referencia elegida es una preferencia persistente del operador: no se limpia al guardar QSO.
  useEffect(() => {
    try {
      if (selectedLLOTAReference) {
        localStorage.setItem('logbook_llota_selected_reference_v1', JSON.stringify(selectedLLOTAReference));
      } else {
        localStorage.removeItem('logbook_llota_selected_reference_v1');
      }
    } catch (error) {
      console.warn('No se pudo persistir la referencia LLOTA seleccionada:', error);
    }
  }, [selectedLLOTAReference]);
  useEffect(() => {
    let active = true;
    loadLLOTAReferences().then((references) => {
      if (!active) return;
      setLLOTAReferences(references);
      setLLOTAloadError('');
    }).catch((error) => {
      if (!active) return;
      console.warn('No se pudo cargar el catálogo oficial LLOTA:', error);
      setLLOTAloadError('No se pudo cargar el catálogo oficial. Comprobá tu conexión o consultá la página oficial.');
    }).finally(() => { if (active) setLLOTAloading(false); });
    return () => { active = false; };
  }, []);
  const [validationError, setValidationError] = useState('');
  const [recipientRegistration, setRecipientRegistration] = useState<'idle' | 'checking' | 'registered' | 'not_registered'>('idle');
  const [recipientEmailAvailability, setRecipientEmailAvailability] = useState<'idle' | 'checking' | 'available'>('idle');
  const recipientCheckTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recipientCheckRequestId = useRef(0);

  const callsignInputRef = useRef<HTMLInputElement>(null);
  const checkRecipientRegistration = async (targetCallsign: string): Promise<boolean | null> => {
    const cleanTarget = targetCallsign.trim().toUpperCase();
    const token = (localStorage.getItem('community_chat_identity_token') || '').trim();
    if (!token || cleanTarget.length < 3) return null;
    try {
      const response = await fetch(`/api/directory?action=check&callsign=${encodeURIComponent(cleanTarget)}`, {
        method: 'GET', cache: 'no-store', headers: { 'x-identity-token': token },
      });
      if (!response.ok) return null;
      const result = await response.json();
      return result.registered === true;
    } catch {
      return null;
    }
  };

  const checkRecipientEmailAvailability = async (targetCallsign: string): Promise<boolean | null> => {
    const cleanTarget = targetCallsign.trim().toUpperCase();
    const token = (localStorage.getItem('community_chat_identity_token') || '').trim();
    if (!supabase || !token || cleanTarget.length < 3) return null;
    const registeredIdentity = getRegisteredStationIdentity();
    const activeIdentity = (localStorage.getItem('community_chat_active_callsign') || '').trim().toUpperCase();
    const senderCallsign = band === '11 metros'
      ? (activeIdentity || cbStationCallsign || registeredIdentity).trim().toUpperCase()
      : isAmateurRadioCallsign(hamStationCallsign)
        ? hamStationCallsign.trim().toUpperCase()
        : isAmateurRadioCallsign(registeredIdentity) ? registeredIdentity.trim().toUpperCase() : '';
    if (!senderCallsign) return null;
    try {
      const { data, error } = await supabase.rpc('lookup_community_eqsl_email', {
        p_callsign: senderCallsign,
        p_token: token,
        p_target_callsign: cleanTarget,
      });
      if (error || data?.ok !== true) return null;
      return typeof data.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim());
    } catch {
      return null;
    }
  };

  // Acceso directo desde el Directorio: reutiliza este mismo formulario y sus vías de envío.
  useEffect(() => {
    const handleDirectoryEQSL = (event: Event) => {
      const detail = (event as CustomEvent<{ callsign?: string }>).detail;
      const targetCallsign = String(detail?.callsign || '').trim().toUpperCase();
      if (!targetCallsign) return;
      setIsExpanded(true);
      setCallsign(targetCallsign);
      setRecipientRegistration('checking');
      setRecipientEmailAvailability('checking');
      const recipientRequest = ++recipientCheckRequestId.current;
      void Promise.all([checkRecipientRegistration(targetCallsign), checkRecipientEmailAvailability(targetCallsign)]).then(([registered, emailAvailable]) => {
        if (recipientRequest === recipientCheckRequestId.current) {
          setRecipientRegistration(registered === null ? 'idle' : registered ? 'registered' : 'not_registered');
          setRecipientEmailAvailability(emailAvailable === true ? 'available' : 'idle');
        }
      });
      setValidationError('');
      setEmail('');
      setWhatsapp('');
      setWhatsappUsername('');
      setTelegram('');
      setCountry('');
      setGrid('');
      const requestId = ++lookupRequestId.current;
      const contactBook = getContactBook();
      const contact = contactBook[targetCallsign];
      if (contact) {
        setEmail(String(contact.email || ''));
        setWhatsapp(String(contact.whatsapp || contact.whatsappRaw || ''));
        setWhatsappUsername(String(contact.whatsappUsername || ''));
        setTelegram(String(contact.telegram || ''));
        setCountry(String(contact.country || ''));
        setGrid(String(contact.grid || '').toUpperCase());
      }
      void applyPrefixDetails(targetCallsign, requestId);
      window.setTimeout(() => {
        const formElement = callsignInputRef.current;
        formElement?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        formElement?.focus({ preventScroll: true });
      }, 120);
    };
    window.addEventListener('logbook-prefill-correspondent', handleDirectoryEQSL);
    return () => window.removeEventListener('logbook-prefill-correspondent', handleDirectoryEQSL);
  }, []);
  const lookupRequestId = useRef(0);

  // Sincronizar banda y frecuencia sugerida al cambiar banda
  const handleBandChange = (newBand: string) => {
    if (contestMode) {
      const expectedType = localStorage.getItem('logbook_contest_station_type') || (band === '11 metros' ? '11m' : 'ham');
      const nextType = newBand === '11 metros' ? '11m' : 'ham';
      if (nextType !== expectedType) {
        setValidationError('Este concurso está configurado para ' + (expectedType === '11m' ? '11 metros' : 'radioafición') + '. No se puede cambiar a la otra lista durante el mismo concurso.');
        return;
      }
    }
    setBand(newBand);
    if (newBand === '11 metros') {
      recipientCheckRequestId.current += 1;
      if (recipientCheckTimer.current) clearTimeout(recipientCheckTimer.current);
      setRecipientEmailAvailability('idle');
    }
    if (newBand !== '11 metros') localStorage.setItem('logbook_ham_band', newBand);
    const found = HAM_BANDS.find((b) => b.name === newBand);
    if (found) setFrequency(found.defaultFreq);
    setContestConfig((current) => ({ ...current, qsoDefaults: { ...current.qsoDefaults, band: newBand, ...(found ? { frequency: found.defaultFreq } : {}) } }));
    if (contestMode) {
      localStorage.setItem('logbook_contest_band', newBand);
      if (found) localStorage.setItem('logbook_contest_frequency', found.defaultFreq);
    }

    const rootCallsign = getRegisteredStationIdentity();
    const rootIsHam = isAmateurRadioCallsign(rootCallsign);
    const rootIs11m = is11MeterStationIdentifier(rootCallsign);

    if (newBand === '11 metros') {
      setLLOTAsearch('');
      const savedCB = getSavedCbStationCallsign();
      if (savedCB) {
        setCbStationCallsign(savedCB);
        setHasSavedCbStationCallsign(true);
        localStorage.setItem('cb_station_callsign', savedCB);
        setShowCbStationCallsignPrompt(false);
        localStorage.setItem('community_chat_active_callsign', savedCB);
        window.dispatchEvent(new CustomEvent('community-active-identity-changed', { detail: { callsign: savedCB } }));
      } else {
        setCbStationCallsign('');
        setShowCbStationCallsignPrompt(true);
      }
      setShowHamStationCallsignPrompt(false);
      setRstSent('59');
      setRstRcvd('59');
    } else {
      setShowCbStationCallsignPrompt(false);
      if (rootIs11m && !hasSavedHamStationCallsign) {
        setShowHamStationCallsignPrompt(true);
      } else {
        setShowHamStationCallsignPrompt(false);
        const hamIdentity = hamStationCallsign || (rootIsHam ? rootCallsign : '');
        if (hamIdentity) {
          localStorage.setItem('community_chat_active_callsign', hamIdentity);
          window.dispatchEvent(new CustomEvent('community-active-identity-changed', { detail: { callsign: hamIdentity } }));
        }
      }
    }
  };

  // Las señales RST se precargan siempre como 59, independientemente del modo.
  const handleModeChange = (newMode: string) => {
    const canonicalMode = HAM_MODES.find((availableMode) => availableMode.trim().toUpperCase() === newMode.trim().toUpperCase()) || newMode.trim();
    setMode(canonicalMode);
    setContestConfig((current) => ({ ...current, qsoDefaults: { ...current.qsoDefaults, mode: canonicalMode } }));
    if (contestMode) localStorage.setItem('logbook_contest_mode', canonicalMode);
    else if (band !== '11 metros') localStorage.setItem('logbook_ham_mode', canonicalMode);
    if (!rstSent.trim()) setRstSent('59');
    if (!rstRcvd.trim()) setRstRcvd('59');
  };

  const handleUpdateToCurrentUTC = () => {
    const now = getNowForMode();
    dateTimeEditedRef.current = false;
    setDate(now.date);
    setTime(now.time);
  };

  // Libreta local: reutiliza correos y datos que el usuario ya guardó.
  const getContactBook = (): Record<string, any> => {
    try { return JSON.parse(localStorage.getItem('logbook_contacts') || '{}'); }
    catch { return {}; }
  };
  const saveContact = (call: string, data: Record<string, any>) => {
    const key = call.trim().toUpperCase();
    if (!key) return;
    const book = getContactBook();
    const previous = book[key] || {};
    const merged = { ...previous };
    Object.entries(data).forEach(([field, value]) => {
      if (typeof value === 'string' && value.trim()) merged[field] = value.trim();
    });
    merged.callsign = key;
    merged.updatedAt = new Date().toISOString();
    book[key] = merged;
    localStorage.setItem('logbook_contacts', JSON.stringify(book));
  };


  // Completar solo información de país por prefijo, sin consultar servicios externos.
  const applyPrefixDetails = async (cleanCall: string, requestId: number) => {
    if (!cleanCall || cleanCall.length < 3 || requestId !== lookupRequestId.current) return;
    const prefixes: Record<string, string> = {
      LU: 'Argentina', LW: 'Argentina', AY: 'Argentina', AZ: 'Argentina',
      EA: 'España', EB: 'España', EC: 'España', ED: 'España',
      PY: 'Brasil', PP: 'Brasil', PR: 'Brasil', PU: 'Brasil', PT: 'Brasil', PZ: 'Surinam',
      CX: 'Uruguay', CE: 'Chile', CA: 'Chile', CB: 'Chile', OA: 'Perú', CP: 'Bolivia',
      ZP: 'Paraguay', HK: 'Colombia', YV: 'Venezuela', HC: 'Ecuador', TG: 'Guatemala',
      TI: 'Costa Rica', HP: 'Panamá', HR: 'Honduras', YS: 'El Salvador', YN: 'Nicaragua',
      XE: 'México', W: 'Estados Unidos', K: 'Estados Unidos', KC: 'Estados Unidos', N: 'Estados Unidos',
      VE: 'Canadá', VA: 'Canadá', G: 'Reino Unido', M: 'Reino Unido', F: 'Francia',
      DL: 'Alemania', I: 'Italia', JA: 'Japón', VK: 'Australia', ZL: 'Nueva Zelanda'
    };
    setCountry(prefixes[cleanCall.slice(0, 2)] || prefixes[cleanCall.slice(0, 1)] || '');
    setGrid('');
  };

  const debounceTimeout = useRef<NodeJS.Timeout | null>(null);

  const updateUppercaseInput = (input: HTMLInputElement, setter: (value: string) => void) => {
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    const upper = input.value.toUpperCase();
    setter(upper);
    window.requestAnimationFrame(() => {
      if (document.activeElement === input) {
        const offset = (value: number) => Math.min(value, upper.length);
        input.setSelectionRange(offset(start), offset(end));
      }
    });
  };

  const handleCallsignChange = (val: string) => {
    // Mantener el texto literal en el input evita que React reescriba el valor
    // en cada tecla y desplace el cursor; la normalización se aplica solo a búsquedas/validaciones.
    const upper = val.toUpperCase();
    const cleanUpper = upper.trim();
    setCallsign(upper);
    setRecipientRegistration(cleanUpper.length >= 3 ? 'checking' : 'idle');
    setRecipientEmailAvailability(cleanUpper.length >= 3 ? 'checking' : 'idle');
    const recipientRequest = ++recipientCheckRequestId.current;
    if (recipientCheckTimer.current) clearTimeout(recipientCheckTimer.current);
    if (cleanUpper.length >= 3) {
      recipientCheckTimer.current = setTimeout(() => {
        void Promise.all([checkRecipientRegistration(cleanUpper), checkRecipientEmailAvailability(cleanUpper)]).then(([registered, emailAvailable]) => {
          if (recipientRequest === recipientCheckRequestId.current) {
            setRecipientRegistration(registered === null ? 'idle' : registered ? 'registered' : 'not_registered');
            setRecipientEmailAvailability(emailAvailable === true ? 'available' : 'idle');
          }
        });
      }, 450);
    }
    const requestId = ++lookupRequestId.current;
    // Do not keep contact data from the previous operator while a new lookup is running.
    setEmail('');
    setWhatsapp('');
    setWhatsappUsername('');
    setTelegram('');
    setCountry('');
    setGrid('');
    // Buscar primero la libreta local. Si falta una ficha, recuperar los datos del historial de QSOs
    // guardado en este mismo navegador (por ejemplo, contactos usados en eQSL anteriores).
    const contactBook = getContactBook();
    let localContact = contactBook[cleanUpper];
    if (!localContact) {
      try {
        const savedQsos = JSON.parse(localStorage.getItem('logbook_qsos') || '[]');
        if (Array.isArray(savedQsos)) {
          const previousQso = [...savedQsos].reverse().find((q: any) =>
            String(q?.callsign || '').trim().toUpperCase() === cleanUpper &&
            (String(q?.email || '').trim() || String(q?.whatsapp || q?.whatsappRaw || '').trim())
          );
          if (previousQso) {
            localContact = {
              callsign: cleanUpper,
              email: String(previousQso.email || ''),
              whatsapp: String(previousQso.whatsapp || previousQso.whatsappRaw || ''),
              whatsappUsername: String(previousQso.whatsappUsername || ''),
              telegram: String(previousQso.telegram || ''),
              country: String(previousQso.country || ''),
              grid: String(previousQso.grid || ''),
            };
            saveContact(upper, localContact);
          }
        }
      } catch {
        // Si el historial no se puede leer, continuar con el directorio sin interrumpir el formulario.
      }
    }
    if (localContact) {
      setEmail(String(localContact.email || ''));
      setWhatsapp(String(localContact.whatsapp || localContact.whatsappRaw || ''));
      setWhatsappUsername(String(localContact.whatsappUsername || ''));
      setTelegram(String(localContact.telegram || ''));
      setCountry(String(localContact.country || ''));
      setGrid(String(localContact.grid || '').toUpperCase());
    }
    if (debounceTimeout.current) clearTimeout(debounceTimeout.current);

    if (upper.length >= 3) {
      debounceTimeout.current = setTimeout(() => {
        applyPrefixDetails(cleanUpper, requestId);
      }, 500);
    }
  };

  const requiredInputClass = (value: string, valid = Boolean(value.trim())) => valid ? 'border-emerald-500 bg-emerald-950/20' : 'border-rose-500 bg-rose-950/20';
  const validDateForDisplay = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) === date;
  const validTimeForDisplay = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
  const validFrequencyForDisplay = (() => {
    const normalized = frequency.trim().replace(',', '.');
    const numeric = Number(normalized);
    if (!normalized || !Number.isFinite(numeric) || numeric <= 0 || numeric > 7500000) return false;
    return band === '11 metros' ? numeric >= 26.965 && numeric <= 27.999 : bandForFrequency(numeric) === band;
  })();
  const validCallsignForDisplay = band === '11 metros'
    ? /^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$/.test(callsign.trim().toUpperCase())
    : isAmateurRadioCallsign(callsign);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const shouldOpenEQSL = submitter?.value === 'send';
    setValidationError('');
    const cleanCall = callsign.trim().toUpperCase();
    const cleanCBStationCallsign = cbStationCallsign.trim().toUpperCase();
    const cleanHamStationCallsign = hamStationCallsign.trim().toUpperCase();
    const needsHamIdentity = band !== '11 metros' && is11MeterStationIdentifier(getRegisteredStationIdentity()) && !hasSavedHamStationCallsign;
    const validHamIdentity = /^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(?:\/[A-Z0-9]{1,5})?$/.test(cleanHamStationCallsign);
    const validCall = band === '11 metros'
      ? /^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$/.test(cleanCall)
      : isAmateurRadioCallsign(cleanCall);
    // Nunca se permite registrar un corresponsal de la otra identidad:
    // 11m solo puede contactar otra SD de 11m; HAM solo otro indicativo HAM.
    const qsoIs11m = band === '11 metros';
    const counterpartIs11m = is11MeterStationIdentifier(cleanCall);
    const selectedStationCallsign = qsoIs11m
      ? (cleanCBStationCallsign || getSavedCbStationCallsign())
      : (cleanHamStationCallsign || hamStationCallsign || (isAmateurRadioCallsign(getRegisteredStationIdentity()) ? getRegisteredStationIdentity() : ''));
    const ownStationIdentityMismatch = !selectedStationCallsign || is11MeterStationIdentifier(selectedStationCallsign) !== qsoIs11m;
    const counterpartIdentityMismatch = counterpartIs11m !== qsoIs11m;
    const validStation11m = band !== '11 metros' || /^\d{1,3}[A-Z]{1,4}\d{1,4}$/.test(cleanCBStationCallsign || getSavedCbStationCallsign());
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) === date;
    const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
    const normalizedFrequency = frequency.trim().replace(',', '.');
    const numericFrequency = Number(normalizedFrequency);
    const validFrequency = normalizedFrequency !== '' && Number.isFinite(numericFrequency) && numericFrequency > 0 && numericFrequency <= 7500000;
    const validBandFrequency = band === '11 metros'
      ? numericFrequency >= 26.965 && numericFrequency <= 27.999
      : bandForFrequency(numericFrequency) === band;
    const modeInfo = normalizeAdifModeSelection(mode);
    const normalizedMode = modeInfo.mode;
    const normalizedSubmode = modeInfo.submode;
    const validMode = band === '11 metros' ? CB_LOG_MODES.includes(String(mode).trim().toUpperCase()) : modeInfo.valid;
    if (counterpartIdentityMismatch) {
      setValidationError(qsoIs11m
        ? 'ERROR: el corresponsal ingresado es un indicativo de radioaficionado, no una SD de 11 metros. Verificá la SD o cambiá a la identidad de radioaficionado.'
        : 'ERROR: el corresponsal ingresado es una SD de 11 metros, no un indicativo de radioaficionado. Verificá el indicativo o cambiá a la identidad de 11 metros.');
      callsignInputRef.current?.focus();
      return;
    }
    if (ownStationIdentityMismatch) {
      setValidationError(qsoIs11m
        ? 'ERROR: la SD de 11 metros de tu estación no es válida o no corresponde a la identidad activa. Verificá la SD o cambiá de identidad.'
        : 'ERROR: el indicativo de tu estación no corresponde a la identidad de radioaficionado activa. Verificá el indicativo o cambiá de identidad.');
      return;
    }
    const missing = [
      !validCall ? (band === '11 metros' ? 'identificador de estación de 11 metros' : 'indicativo válido') : '',
      band === '11 metros' && !cleanCBStationCallsign && !getSavedCbStationCallsign() ? 'tu señal distintiva de 11 metros' : '',
      needsHamIdentity && !validHamIdentity ? 'tu indicativo de radioaficionado complementario' : '',
      !validStation11m ? 'una SD válida de 11 metros (división, letras y números)' : '',
      !validDate ? 'fecha válida' : '',
      !validTime ? (timeMode === 'UTC' ? 'hora válida en UTC' : 'hora local válida') : '',
      !validFrequency ? 'frecuencia válida en MHz' : '',
      !validBandFrequency ? (band === '11 metros' ? 'frecuencia entre 26.965 y 27.999 MHz para 11 metros' : 'una frecuencia que corresponda a la banda seleccionada') : '',
      !validMode ? 'modo válido' : '',
    ].filter(Boolean);
    if (missing.length) {
      setValidationError('No se guardó el QSO ni se puede emitir la eQSL. Corregí: ' + missing.join(', ') + '.');
      if (!validCall) callsignInputRef.current?.focus();
      if (band === '11 metros' && !cleanCBStationCallsign) document.getElementById('cb-station-callsign')?.focus();
      return;
    }
    if (contestMode && contestDuplicate) {
      setValidationError('DUPLICADO: este corresponsal ya está registrado en la misma banda de este concurso. No se guardó el QSO ni avanzó el progresivo.');
      callsignInputRef.current?.focus();
      return;
    }
    if (contestMode) {
      const missingExchange = contestConfig.requiredQsoFields.filter((key) => {
        if (key === 'exchangeSent') return !String(progressiveSentValue || '').trim();
        if (key === 'exchangeReceived') return !String(exchangeReceived || '').trim();
        if (key === 'rstSent') return !String(rstSent || '').trim();
        if (key === 'rstRcvd') return !String(rstRcvd || '').trim();
        if (key === 'grid') return !String(grid || '').trim();
        return false;
      });
      const labels: Record<string,string>={province:'Provincia / estado / distrito',cqZone:'Zona CQ',ituZone:'Zona ITU',power:'Potencia',category:'Categoría',iotaReference:'Referencia IOTA',sotaReference:'Referencia SOTA'};
      const missingConfigured=contestConfig.requiredQsoFields.filter((key)=>!['exchangeSent','exchangeReceived','rstSent','rstRcvd','grid'].includes(key)).filter((key)=>!String(customQsoValues[key]||'').trim()).map((key)=>labels[key]||key);
      const missingCustom = contestConfig.customFields.filter((field) => field.required && !String(customQsoValues[field.id] || '').trim()).map((field) => field.label);
      if (missingExchange.length || missingConfigured.length || missingCustom.length) {
        setValidationError('No se guardó el QSO. Completá los campos obligatorios: ' + [...missingExchange, ...missingConfigured, ...missingCustom].join(', ') + '.');
        return;
      }
    }

    if (needsHamIdentity) {
      const primary11m = getRegisteredStationIdentity();
      const identityToken = (localStorage.getItem('community_chat_identity_token') || '').trim();
      if (!supabase || !identityToken) {
        setValidationError('No se pudo vincular tu indicativo de radioaficionado porque no hay conexión con el servidor. El QSO no se guardó.');
        return;
      }
      const { data, error } = await supabase.rpc('link_community_account_identity', {
        p_primary_callsign: primary11m,
        p_token: identityToken,
        p_secondary_callsign: cleanHamStationCallsign,
      });
      if (error || !data?.ok) {
        const reason = String(data?.reason || '');
        setValidationError(reason === 'taken'
          ? 'Ese indicativo de radioaficionado ya está registrado por otra cuenta.'
          : reason === 'ham_identity_already_linked'
            ? 'Esta cuenta ya tiene otro indicativo de radioaficionado vinculado.'
            : 'No se pudo validar y vincular tu indicativo de radioaficionado. No se guardó el QSO.');
        return;
      }
      localStorage.setItem('ham_station_callsign', cleanHamStationCallsign);
      localStorage.setItem('community_chat_active_callsign', cleanHamStationCallsign);
      setHamStationCallsign(cleanHamStationCallsign);
      setHasSavedHamStationCallsign(true);
      setShowHamStationCallsignPrompt(false);
      window.dispatchEvent(new CustomEvent('community-active-identity-changed', { detail: { callsign: cleanHamStationCallsign } }));
      window.dispatchEvent(new Event('user-profile-updated'));
    }

    if (band === '11 metros') {
      const station11m = (cleanCBStationCallsign || getSavedCbStationCallsign()).trim().toUpperCase();
      const rootCallsign = getRegisteredStationIdentity();
      if (station11m) {
        localStorage.setItem('cb_station_callsign', station11m);
        if (rootCallsign && isAmateurRadioCallsign(rootCallsign)) {
          if (!supabase) {
            setValidationError('No se pudo vincular la SD de 11 metros porque no hay conexión con Supabase. El QSO no se guardó.');
            return;
          }
          const identityToken = (localStorage.getItem('community_chat_identity_token') || '').trim();
          const { data, error } = await supabase.rpc('link_community_account_identity', {
            p_primary_callsign: rootCallsign,
            p_token: identityToken,
            p_secondary_callsign: station11m,
          });
          if (error || !data?.ok) {
            const reason = String(data?.reason || '');
            setValidationError(reason === 'taken'
              ? 'Esa SD de 11 metros ya está registrada por otra cuenta.'
              : reason === '11m_identity_already_linked'
                ? 'Esta cuenta ya tiene otra identidad de 11 metros vinculada.'
                : 'No se pudo validar y vincular tu SD de 11 metros. No se guardó el QSO.');
            return;
          }
          localStorage.setItem('community_chat_active_callsign', station11m);
          window.dispatchEvent(new CustomEvent('community-active-identity-changed', { detail: { callsign: station11m } }));
          window.dispatchEvent(new Event('user-profile-updated'));
        }
      }
    }

    let recipientRegistered = false;
    if (shouldOpenEQSL) {
      const confirmedRegistration = await checkRecipientRegistration(cleanCall);
      recipientRegistered = confirmedRegistration === true;
      setRecipientRegistration(confirmedRegistration === null ? 'idle' : confirmedRegistration ? 'registered' : 'not_registered');
    }

    const qsoUtc = dateTimeEditedRef.current ? { date, time } : getNowForMode();
    const contestContactNameField = contestMode
      ? contestConfig.customFields.find((field) => /nombre/i.test(String(field.label || '')))
      : undefined;
    const contestContactName = contestContactNameField
      ? String(customQsoValues[contestContactNameField.id] || '').trim()
      : '';
    const newQSO: QSO & { recipientRegistered?: boolean } = {
      id: `${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      callsign: cleanCall,
      recipientRegistered,
      stationCallsign: band === '11 metros'
        ? (cleanCBStationCallsign || getSavedCbStationCallsign())
        : (cleanHamStationCallsign || hamStationCallsign || (isAmateurRadioCallsign(getRegisteredStationIdentity()) ? getRegisteredStationIdentity() : '')),
      date: qsoUtc.date,
      time: qsoUtc.time,
      band,
      frequency: normalizedFrequency,
      mode: normalizedMode,
      ...(normalizedSubmode ? { submode: normalizedSubmode } : {}),
      rstSent: rstSent.trim() || '59',
      rstRcvd: rstRcvd.trim() || '59',
      exchangeSent: String(progressiveSentValue || '').trim(),
      exchangeReceived: exchangeReceived.trim(),
      ...(contestMode ? {
        contestLogId, contestLogName: contestLogName.trim(), contestType,
        contestData: { ...customQsoValues,
          __operatorId: contestConfig.operatorMode === 'MULTI' ? contestConfig.activeOperatorId : contestConfig.operators[0]?.id || 'operator-1',
          __operatorName: (contestConfig.operators.find((o)=>o.id===contestConfig.activeOperatorId)||contestConfig.operators[0])?.name || contestConfig.station.name || '',
          __operatorCallsign: band==='11 metros' ? ((contestConfig.operators.find((o)=>o.id===contestConfig.activeOperatorId)||contestConfig.operators[0])?.sd||contestConfig.station.sd||'') : ((contestConfig.operators.find((o)=>o.id===contestConfig.activeOperatorId)||contestConfig.operators[0])?.callsign||contestConfig.station.callsign||''),
        }, contestStationData: { ...contestConfig.station },
      } : {}),
      ...(selectedLLOTAReference ? { llotaReference: selectedLLOTAReference.code, llotaReferenceName: selectedLLOTAReference.name, llotaActivityId: selectedLLOTAReference.activityId, llotaActivityType: 'LLOTA' } : {}),
      email: email.trim(),
      whatsapp: whatsapp.trim(),
      whatsappRaw: whatsapp.trim(),
      whatsappUsername: whatsappUsername.trim().replace(/^@+/, '') || (/^@/.test(whatsapp.trim()) ? whatsapp.trim().replace(/^@+/, '') : ''),
      telegram: telegram.trim().replace(/^@+/, ''),
      name: contestContactName,
      country: country.trim(),
      grid: grid.trim().toUpperCase(),
      notes: notes.trim(),
      qslSent: false,
      qslRcvd: false,
    };

    if (band === '11 metros') {
      const finalCBStationCallsign = cleanCBStationCallsign || getSavedCbStationCallsign();
      if (finalCBStationCallsign) {
        localStorage.setItem('cb_station_callsign', finalCBStationCallsign);
        // Vincular la identidad CB con la SD registrada en este dispositivo.
        const registeredSD = getRegisteredStationIdentity();
        if (registeredSD) localStorage.setItem('cb_station_linked_sd', registeredSD);
        setCbStationCallsign(finalCBStationCallsign);
        setHasSavedCbStationCallsign(true);
        setShowCbStationCallsignPrompt(false);
        localStorage.setItem('cb_station_callsign_prompt_seen', 'true');
      }
    }

    // Recordar los datos del corresponsal para próximos QSOs, incluso si el correo fue pegado manualmente.
    saveContact(cleanCall, { email: email.trim(), whatsapp: whatsapp.trim(), whatsappUsername: whatsappUsername.trim().replace(/^@+/, '') || (/^@/.test(whatsapp.trim()) ? whatsapp.trim().replace(/^@+/, '') : ''), telegram: telegram.trim().replace(/^@+/, ''), country: country.trim(), grid: grid.trim().toUpperCase() });
// Se conserva en la libreta local sin publicar automáticamente datos privados en el directorio mundial.
    // En móvil, cerrar el teclado ANTES de montar el editor de eQSL.
    // El navegador puede conservar el foco del campo anterior durante el cambio de pantalla.
    if (shouldOpenEQSL && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const duplicateLLOTA = Boolean(selectedLLOTAReference && hasDuplicateQSO(newQSO));
    const allowDuplicate = duplicateLLOTA ? window.confirm(`Este contacto ya figura en el log LLOTA ${selectedLLOTAReference?.code}. ¿Querés guardarlo igualmente como un nuevo registro?`) : false;
    if (duplicateLLOTA && !allowDuplicate) return;
    // La tarjeta eQSL recibe el canal elegido por el usuario cuando corresponde.
    onAddQSO(newQSO, shouldOpenEQSL, true, allowDuplicate);
    dateTimeEditedRef.current = false;
    const nextTime = getNowForMode();
    setDate(nextTime.date);
    setTime(nextTime.time);
    if (contestMode && contestConfig.progressive.enabled) {
      try {
        const counters = JSON.parse(localStorage.getItem('logbook_contest_progressive_counters') || '{}');
        const current = getProgressiveNumber();
        const increment = Math.max(1, Number(contestConfig.progressive.increment) || 1);
        counters[progressiveCounterKey] = { ...(counters[progressiveCounterKey] || {}), [progressiveBucket]: current + increment };
        localStorage.setItem('logbook_contest_progressive_counters', JSON.stringify(counters));
      } catch (error) { console.warn('No se pudo actualizar el progresivo del concurso:', error); }
    }

    // PRIORIDAD 5: Guardar el último QSO en localStorage ('last_qso')
    // Manteniendo hora (UTC), fecha, banda, frecuencia, modo
    const lastQSOToPersist = {
      date: qsoUtc.date,
      time: qsoUtc.time,
      band,
      frequency,
      mode,
      ...(normalizedSubmode ? { submode: normalizedSubmode } : {}),
    };
    localStorage.setItem('last_qso', JSON.stringify(lastQSOToPersist));

    // Limpiar indicativo, RST, correo y detalles al guardar
    setCallsign('');
    setRecipientRegistration('idle');
    recipientCheckRequestId.current += 1;
    if (recipientCheckTimer.current) clearTimeout(recipientCheckTimer.current);
    // RST enviado/recibido y el enviado preestablecido se conservan entre QSO.
    // El recibido corresponde a cada corresponsal y se limpia después de guardar.
    setExchangeReceived('');
    setCustomQsoValues({});
    setEmail('');
    setWhatsapp('');
    setTelegram('');
    setCountry('');
    setGrid('');
    setNotes('');
    // La referencia seleccionada permanece activa para el siguiente QSO.
    setLLOTAsearch('');

    // Asegurar que el teclado siga cerrado después de que React monte el editor.
    // Se repite el blur tras el cambio de pantalla porque algunos navegadores móviles
    // restauran el foco del último campo durante el siguiente render.
    if (shouldOpenEQSL) {
      window.setTimeout(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      }, 0);
      window.setTimeout(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      }, 180);
    } else {
      // Mantener el flujo rápido para cargar QSOs consecutivos sin abrir eQSL.
      window.setTimeout(() => {
        callsignInputRef.current?.focus();
      }, 50);
    }
  };

  // Si el operador pega o escribe el código completo, reconocerlo directamente
  // contra el catálogo oficial ya cargado, sin exigir que toque una sugerencia.
  const handleLLOTAReferenceInput = (value: string) => {
    const normalized = value.trim().toUpperCase().replace(/\\s+/g, '');
    setLLOTAsearch(value.toUpperCase());
    if (!/^LL[A-Z]{2}-\d{4,5}$/.test(normalized)) return;
    const official = llotaReferences.find((item) => item.code.trim().toUpperCase() === normalized);
    if (!official) return;
    setSelectedLLOTAReference({
      ...official,
      activityId: `llota-${official.code}-${Date.now()}`,
      startedAt: new Date().toISOString(),
    });
    setLLOTAsearch('');
  };

  const filteredLLOTAReferences = llotaSearch.trim().length >= 2
    ? llotaReferences.filter((item) => `${item.code} ${item.name} ${item.country}`.toLocaleLowerCase().includes(llotaSearch.trim().toLocaleLowerCase())).slice(0, 25)
    : [];
  return (
    <div className="lb-main-section-shell bg-slate-900 border border-slate-800 rounded-2xl shadow-xl mb-6 overflow-hidden">
      {showFt8GuidePointer && <div className="border-b border-amber-400/40 bg-amber-950/80 px-3 py-3 text-center" role="status">
        <div className="animate-bounce text-3xl leading-none" aria-hidden="true">👇</div>
        <p className="mt-1 text-xs font-black tracking-wide text-amber-200">EMPEZÁ AQUÍ: LIBRO DE GUARDIA · GENERÁ TU CÓDIGO DE VINCULACIÓN</p>
      </div>}
      <div className="lb-main-section-row">
        <InfoHelpButton
          title="LIBRO DE GUARDIA"
          summary="El Libro de Guardia permite registrar y consultar tus contactos de radio (QSO), manteniendo un historial ordenado de tus comunicaciones."
          steps={[
            "Añade un contacto e introduce el indicativo o SD de la estación contactada y los datos del QSO.",
            "Completa los campos disponibles, como fecha, hora, frecuencia o banda, modo y reportes de señal.",
            "Puedes configurar el libro para trabajar en modo normal, modo concurso/evento o modo LLOTA, según el tipo de actividad.",
            "Al finalizar una actividad de concurso o LLOTA, guarda el log en Archivo de log para conservarlo y consultarlo posteriormente.",
            "Puedes buscar y revisar tus contactos anteriores."
          ]}
          purpose="Te permite registrar tus comunicados, conservar su historial y organizar tanto los contactos habituales como las actividades especiales, concursos y expediciones LLOTA."
        />
        <button type="button" onClick={() => { setIsExpanded(open => !open); setShowFt8GuidePointer(false); }} aria-expanded={isExpanded} className="lb-main-section-toggle flex min-h-[56px] min-w-0 flex-1 items-center justify-between gap-3 py-2.5 pr-1 text-left hover:bg-slate-800/70 transition-colors">
          <span className="lb-main-section-icon"><Radio /></span><span className="lb-main-section-title">LIBRO DE GUARDIA</span><ChevronDown className={`lb-main-section-chevron transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {isExpanded && <div className={"lb-qso-form-content " + (contestMode ? "p-2 sm:p-3 pt-0" : "p-5 sm:p-6 pt-0")}>
      <div className="mt-2 mb-2 flex items-center justify-between gap-2">
        <div className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-emerald-500/40 bg-slate-950 px-2 py-1.5 text-[11px] font-bold text-emerald-300"><span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse"/> UTC SINCRONIZADA</div>
         <label className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-[11px] font-semibold text-slate-300">
           <span data-no-translate>{['en', 'en-us', 'en-gb', 'en-uk'].includes(getInitialAppLanguage().toLowerCase()) ? 'Time' : 'Horario'}</span>
           <select aria-label="Tipo de horario del Libro de Guardia" value={timeMode} onChange={(event) => handleTimeModeChange(event.target.value as 'UTC' | 'LOCAL')} className="cursor-pointer border-0 bg-transparent text-xs font-bold text-white outline-none">
             <option value="UTC" className="bg-slate-900">{'UTC' + (['en', 'en-us', 'en-gb', 'en-uk'].includes(getInitialAppLanguage().toLowerCase()) ? ' time' : '')}</option>
             <option value="LOCAL" className="bg-slate-900">{['en', 'en-us', 'en-gb', 'en-uk'].includes(getInitialAppLanguage().toLowerCase()) ? 'Local time' : 'Hora local'}</option>
           </select>
         </label>
        <button
          type="button"
          onClick={handleUpdateToCurrentUTC}
          aria-label="Actualizar a la hora actual"
          className="inline-flex shrink-0 items-center justify-center rounded-lg bg-slate-800 px-2 py-1.5 text-slate-300 transition-colors hover:bg-slate-700"
          title={timeMode === 'UTC' ? 'Actualizar a la hora UTC actual' : 'Actualizar a la hora local actual'}
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className={contestMode ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(340px,0.9fr)] lg:items-start lg:gap-4' : ''}>
      <form onSubmit={handleSubmit} className={contestMode ? 'min-w-0 space-y-2' : 'space-y-4'}>

        {band !== '11 metros' && showHamStationCallsignPrompt && !hasSavedHamStationCallsign && (
          <div className="rounded-xl border border-cyan-500/40 bg-cyan-500/5 p-3">
            <label htmlFor="ham-station-callsign" className="block text-xs font-bold text-cyan-300 uppercase tracking-wider mb-1">
              Mi indicativo de radioaficionado *
            </label>
            <input
              id="ham-station-callsign"
              type="text"
              value={hamStationCallsign}
              onChange={(e) => setHamStationCallsign(e.target.value.toUpperCase())}
              placeholder="Ej. LU1TSB, EA8ABC"
              autoComplete="off"
              required
              maxLength={24}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <p className="mt-1 text-xs text-slate-400">
              Como te registraste con una identidad de 11 metros, indicá tu señal de radioaficionado. Se vinculará una sola vez a tu cuenta y aparecerá automáticamente en tus QSO y eQSL HAM.
            </p>
          </div>
        )}

        {band === '11 metros' && showCbStationCallsignPrompt && !hasSavedCbStationCallsign && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-3">
            <label htmlFor="cb-station-callsign" className="block text-xs font-bold text-emerald-300 uppercase tracking-wider mb-1">
              Mi señal distintiva de 11 metros (emisor) *
            </label>
            <input
              id="cb-station-callsign"
              type="text"
              value={cbStationCallsign}
              onChange={(e) => setCbStationCallsign(e.target.value.toUpperCase())}
              placeholder="Ej. Estación Sol, móvil 23 o tu señal CB"
              autoComplete="off"
              required
              maxLength={20}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
            />
            <p className="mt-1 text-xs text-slate-400">
              Esta es la señal que aparecerá como emisora en tus eQSL y en tus QSO de 11 metros. Se guarda en este dispositivo.
            </p>
          </div>
        )}

        {/* Fila 1: Indicativo corresponsal, RSTs, Email, WhatsApp */}
        <div className="grid grid-cols-2 sm:grid-cols-12 gap-3">
          {/* Indicativo Corresponsal (Principal) */}
          <div className="col-span-2 sm:col-span-3">
            <label className="block text-xs font-bold text-amber-400 uppercase tracking-wider mb-1">
              Corresponsal (Callsign) *
            </label>
            <div className="relative">
              <input
                ref={callsignInputRef}
                type="text"
                required
                value={callsign}
                onChange={(e) => { handleCallsignChange(e.target.value); const input = e.currentTarget; const start = input.selectionStart ?? input.value.length; const end = input.selectionEnd ?? input.value.length; window.requestAnimationFrame(() => { if (document.activeElement === input) input.setSelectionRange(Math.min(start, input.value.length), Math.min(end, input.value.length)); }); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    (e.currentTarget as HTMLInputElement).blur();
                  }
                }}
                placeholder={band === '11 metros' ? 'Ej. móvil 23, estación Sol' : 'ej. LU7YS, EA1EXP'}
                className={`w-full px-3 py-2 bg-slate-950 border rounded-xl text-lg font-mono font-black text-amber-300 uppercase tracking-widest placeholder:text-slate-600 focus:outline-hidden focus:border-amber-400 focus:ring-1 focus:ring-amber-400 ${requiredInputClass(callsign, validCallsignForDisplay)}`}
              />
              {recipientRegistration === 'registered' && <p className="mt-1 text-[11px] font-semibold text-emerald-400">Usuario registrado en la app</p>}
              {recipientEmailAvailability === 'available' && <p className="mt-1 text-[11px] font-semibold text-emerald-400">MAIL DISPONIBLE</p>}
              {contestDuplicate && <p role="alert" className="mt-1 animate-pulse text-xs font-black text-rose-400">DUPLICADO EN ESTE CONCURSO</p>}
              {recipientRegistration === 'not_registered' && <p className="mt-1 text-[11px] font-semibold text-rose-400">Usuario no registrado en la app</p>}
              {recipientRegistration === 'checking' && <p className="mt-1 text-[10px] text-slate-400">Comprobando registro…</p>}
            </div>
            {normalizedContestCall.length >= 3 && (
              <div className="mt-2 rounded-lg border border-sky-500/30 bg-sky-950/20 p-2">
                <button
                  type="button"
                  onClick={() => setPreviousContactsExpanded((value) => !value)}
                  className="flex w-full items-center justify-between gap-2 text-left"
                  aria-expanded={previousContactsExpanded}
                >
                  <span className="min-w-0 text-[11px] text-sky-200">
                    <strong>Antecedentes con {normalizedContestCall}</strong>
                    {previousStationQSOs.length > 0
                      ? <span className="ml-1 text-slate-400">· {previousStationQSOs.length} contacto(s)</span>
                      : <span className="ml-1 text-slate-400">· sin contactos anteriores en este log</span>}
                    {previousStationQSOs.length > 0 && (
                      <span className="mt-1 block text-[10px] text-slate-400">
                        Último: {previousStationQSOs[0].date} · {previousStationQSOs[0].mode} · {previousStationQSOs[0].frequency} MHz ({previousStationQSOs[0].band}) · eQSL {previousStationQSOs[0].qslSent ? 'enviada' : 'no enviada'}
                      </span>
                    )}
                  </span>
                  <ChevronDown className={`h-4 w-4 shrink-0 text-sky-300 transition-transform ${previousContactsExpanded ? 'rotate-180' : ''}`} />
                </button>
                {previousContactsExpanded && (
                  <div className="mt-2 max-h-64 space-y-2 overflow-y-auto border-t border-sky-500/20 pt-2">
                    {previousStationQSOs.length === 0 ? (
                      <p className="text-[10px] text-slate-400">Todavía no hay contactos anteriores de esta estación en tu Libro de Guardia.</p>
                    ) : previousStationQSOs.map((previousQso) => (
                      <div key={previousQso.id} className="rounded-md bg-slate-900/70 p-2 text-[10px] text-slate-300">
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                          <strong className="font-mono text-sky-200">{previousQso.date} · {previousQso.time} UTC</strong>
                          <span>{previousQso.qslSent ? 'eQSL enviada' : 'eQSL no enviada'}{previousQso.qslRcvd ? ' · eQSL recibida' : ''}</span>
                        </div>
                        <div className="mt-1">{previousQso.mode} · {previousQso.band} · {previousQso.frequency} MHz · RST {previousQso.rstSent || '—'}/{previousQso.rstRcvd || '—'}</div>
                        {(previousQso.country || previousQso.grid) && <div className="mt-1">{[previousQso.country, previousQso.grid].filter(Boolean).join(' · ')}</div>}
                        {previousQso.notes?.trim() && <p className="mt-1 whitespace-pre-wrap text-amber-200">Comentario: {previousQso.notes}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* RST Enviada */}
          <div className="col-span-1 sm:col-span-1">
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              RST E.
            </label>
            <input
              type="text"
              value={rstSent}
              onChange={(e) => setRstSent(e.target.value)}
              placeholder="59"
              className={`w-full px-2 py-2 bg-slate-950 border rounded-xl text-sm font-mono text-center font-bold text-white focus:border-amber-400 focus:outline-hidden ${contestMode && contestConfig.requiredQsoFields.includes('rstSent') ? requiredInputClass(rstSent) : 'border-slate-700'}`}
            />
          </div>

          {/* RST Recibida */}
          <div className="col-span-1 sm:col-span-1">
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              RST R.
            </label>
            <input
              type="text"
              value={rstRcvd}
              onChange={(e) => setRstRcvd(e.target.value)}
              placeholder="59"
              className={`w-full px-2 py-2 bg-slate-950 border rounded-xl text-sm font-mono text-center font-bold text-white focus:border-amber-400 focus:outline-hidden ${contestMode && contestConfig.requiredQsoFields.includes('rstRcvd') ? requiredInputClass(rstRcvd) : 'border-slate-700'}`}
            />
          </div>

        </div>

        {validationError && <div role="alert" className="rounded-lg border border-rose-500/50 bg-rose-950/40 px-3 py-2 text-sm text-rose-200">{validationError}</div>}

        {/* Fila 2: Fecha UTC, Hora UTC, Frecuencia, Modo */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1 flex items-center gap-1">
              <Calendar className="w-3 h-3" /> Fecha {timeMode === 'UTC' ? 'UTC' : 'local'} <span className="text-rose-500">*</span>
            </label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => { dateTimeEditedRef.current = true; setDate(e.target.value); setValidationError(''); }}
              className={`w-full px-3 py-2 bg-slate-950 border rounded-xl text-xs font-mono text-white focus:border-amber-400 focus:outline-hidden ${requiredInputClass(date, validDateForDisplay)}`}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1 flex items-center gap-1">
              <Clock className="w-3 h-3" /> Hora {timeMode === 'UTC' ? 'UTC' : 'local'} <span className="text-rose-500">*</span>
            </label>
            <input
              type="time"
              required
              value={time}
              onChange={(e) => { dateTimeEditedRef.current = true; setTime(e.target.value); setValidationError(''); }}
              className={`w-full px-3 py-2 bg-slate-950 border rounded-xl text-xs font-mono text-white focus:border-amber-400 focus:outline-hidden ${requiredInputClass(time, validTimeForDisplay)}`}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">
              Frecuencia (MHz) <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={frequency}
              onChange={(e) => {
                setFrequency(e.target.value);
                setContestConfig((current) => ({ ...current, qsoDefaults: { ...current.qsoDefaults, frequency: e.target.value } }));
                if (contestMode) localStorage.setItem('logbook_contest_frequency', e.target.value);
                setValidationError('');
              }}
              placeholder={band === '11 metros' ? '27.125' : '7.120'}
              className={`w-full px-3 py-2 bg-slate-950 border rounded-xl text-xs font-mono text-amber-300 font-semibold focus:border-amber-400 focus:outline-hidden ${requiredInputClass(frequency, validFrequencyForDisplay)}`}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">
              <span data-no-translate>{['en', 'en-us'].includes(getInitialAppLanguage()) ? 'Mode' : 'Modo'}</span> <span className="text-rose-500">*</span>
            </label>
            <select
              required
              value={mode}
              onChange={(e) => { handleModeChange(e.target.value); setValidationError(''); }}
              className={`w-full px-3 py-2 bg-slate-950 border rounded-xl text-xs font-mono text-white focus:border-amber-400 focus:outline-hidden ${requiredInputClass(mode, normalizeAdifModeSelection(mode).valid)}`}
            >
              {band === '11 metros' ? (
                <optgroup label="Modos de 11 metros">
                  <option value="AM">AM · Amplitud modulada</option>
                  <option value="FM">FM · Frecuencia modulada</option>
                  <option value="USB">USB · Banda lateral superior</option>
                  <option value="LSB">LSB · Banda lateral inferior</option>
                </optgroup>
              ) : (
                <>
                  <optgroup label="Modos principales ADIF">
                    {ADIF_MODE_PRIMARY_OPTIONS.map((m) => <option key={m} value={m}>{m}</option>)}
                  </optgroup>
                  {ADIF_MODE_SUBMODE_GROUPS.map((group) => (
                    <optgroup key={group.parent} label={`Submodos de ${group.parent}`}>
                      {group.options.map((m) => <option key={m} value={m}>{m}</option>)}
                    </optgroup>
                  ))}
                </>
              )}
            </select>
            <label className="mt-2 block text-xs font-semibold text-slate-400">
              <span data-no-translate>{['en', 'en-us', 'en-gb', 'en-uk'].includes(getInitialAppLanguage()) ? 'Band' : 'Banda'}</span>
              <select
                required
                aria-label="Banda"
                value={band}
                onChange={(event) => { handleBandChange(event.target.value); setValidationError(''); }}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono font-bold text-white focus:border-amber-400 focus:outline-hidden"
              >
                {HAM_BANDS.filter((b) => (band === '11 metros') === (b.name === '11 metros') && (!contestMode || contestConfig.selectedBands.includes(b.name))).map((b) => (
                  <option key={b.name} value={b.name} className="bg-slate-900 text-white">
                    {b.name === '11 metros' ? '11m' : b.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>


        {/* Los datos adicionales se ocultan durante el concurso: quedan los datos esenciales y los dos intercambios. */}
        {!contestMode && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">País / Entidad DXCC</label>
            <input
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="Argentina"
              className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:border-amber-400 focus:outline-hidden"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Comentarios / Notas</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => updateUppercaseInput(e.currentTarget, setNotes)}
              placeholder="Dipolo 40m / 100W"
              className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:border-amber-400 focus:outline-hidden"
            />
          </div>
        </div>}

        {/* Los progresivos solo se muestran al activar el modo concurso/evento. */}
        {contestMode && contestConfig.operatorMode === 'MULTI' && <label className="block rounded-lg border border-cyan-500/30 bg-cyan-950/20 px-3 py-2 text-[11px] font-semibold text-cyan-200">OPERADOR QUE REALIZA ESTE QSO
          <select value={contestConfig.activeOperatorId} onChange={(e) => setContestConfig((current) => ({ ...current, activeOperatorId: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white">
            {contestConfig.operators.slice(0, contestConfig.operatorCount).map((operator, index) => <option key={operator.id} value={operator.id}>{index + 1}. {operator.name || operator.callsign || operator.sd || 'Operador sin identificar'}</option>)}
          </select>
        </label>}
        {contestMode && <div className="space-y-2 pt-1">
          {contestConfig.customFields.length > 0 && <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-2">
            {contestConfig.customFields.map((field) => <div key={field.id}>
              <label className="mb-1 block text-[11px] text-slate-400">{field.label}{field.required ? ' *' : ''}</label>
              <input type="text" value={customQsoValues[field.id] || ''} required={field.required} onChange={(e) => { const value = /nombre/i.test(String(field.label || '')) ? e.target.value.toUpperCase() : e.target.value; setCustomQsoValues((current) => ({ ...current, [field.id]: value })); }} className={`w-full rounded-lg border px-3 py-2 text-xs text-white ${field.required ? requiredInputClass(customQsoValues[field.id] || '') : 'border-slate-800 bg-slate-950'}`} />
            </div>)}
          </div>}
          {(contestConfig.requiredQsoFields.includes('exchangeSent') || contestConfig.requiredQsoFields.includes('exchangeReceived') || contestConfig.progressive.enabled) && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {(contestConfig.requiredQsoFields.includes('exchangeSent') || contestConfig.progressive.enabled) && <div>
              <label className="block text-[11px] text-slate-400 mb-1">{contestConfig.exchangeSentLabel}{contestConfig.requiredQsoFields.includes('exchangeSent') ? ' *' : ''}</label>
              <input
                type="text"
                value={progressiveSentValue}
                required={contestConfig.requiredQsoFields.includes('exchangeSent') && !contestConfig.progressive.enabled}
                readOnly={contestConfig.progressive.enabled}
                onChange={(e) => {
                  setExchangeSent(e.target.value);
                  localStorage.setItem('logbook_exchange_sent_default', e.target.value);
                }}
                placeholder="Ej. 001, GF05, JUJUY"
                className={`w-full px-3 py-2 border rounded-lg text-xs text-slate-200 placeholder:text-slate-600 focus:border-amber-400 focus:outline-hidden read-only:text-emerald-300 ${contestConfig.requiredQsoFields.includes('exchangeSent') ? requiredInputClass(String(progressiveSentValue || '')) : 'border-slate-800 bg-slate-950'}`}
              />
            </div>}
            {contestConfig.requiredQsoFields.includes('exchangeReceived') && <div>
              <label className="block text-[11px] text-slate-400 mb-1">{contestConfig.exchangeReceivedLabel} *</label>
              <input
                type="text"
                value={exchangeReceived}
                required={contestConfig.requiredQsoFields.includes('exchangeReceived')}
                onChange={(e) => setExchangeReceived(e.target.value)}
                placeholder="Ej. 014, GF05, CORDOBA"
                className={`w-full px-3 py-2 border rounded-lg text-xs text-slate-200 placeholder:text-slate-600 focus:border-amber-400 focus:outline-hidden ${requiredInputClass(exchangeReceived)}`}
              />
            </div>}
          </div>}
          {contestConfig.requiredQsoFields.some((key)=>['grid','province','cqZone','ituZone','power','category','iotaReference','sotaReference'].includes(key)) && <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-2">
            {([['grid','Locator / Grid Square'],['province','Provincia / estado / distrito'],['cqZone','Zona CQ'],['ituZone','Zona ITU'],['power','Potencia (W)'],['category','Categoría'],['iotaReference','Referencia IOTA'],['sotaReference','Referencia SOTA']] as Array<[string,string]>).filter(([key])=>contestConfig.requiredQsoFields.includes(key)).map(([key,label])=><label key={key} className="text-[11px] text-slate-400">{label} *<input value={key==='grid'?grid:(customQsoValues[key]||'')} required onChange={e=>key==='grid'?setGrid(e.target.value.toUpperCase()):setCustomQsoValues(c=>({...c,[key]:e.target.value}))} className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs text-white ${requiredInputClass(key==='grid'?grid:(customQsoValues[key]||''))}`}/></label>)}
          </div>}
        </div>}

        {/* El QSO se puede guardar solo o preparar la eQSL tras guardarlo. */}
        <div className="lb-qso-submit-actions flex flex-col sm:flex-row sm:items-center justify-end gap-2 pt-2">
          <button
            type="submit"
            name="qsoAction"
            value="save"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold rounded-xl transition-all active:scale-95 cursor-pointer bg-slate-700 hover:bg-slate-600 text-white border border-slate-600"
          >
            <PlusCircle className="w-4 h-4" />
            CARGAR QSO
          </button>
          <button
            type="submit"
            name="qsoAction"
            value="send"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold rounded-xl transition-all active:scale-95 cursor-pointer bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/20"
          >
            <PlusCircle className="w-4 h-4" />
            GUARDAR QSO Y ENVIAR eQSL
          </button>
        </div>
      </form>
      {contestMode && <section aria-label="Contactos del concurso" className="mt-3 min-w-0 rounded-xl border border-slate-700 bg-slate-950 p-2 lg:mt-0">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-xs font-bold uppercase tracking-wide text-slate-100">Contactos del concurso</h3>
            <p className="text-[10px] text-slate-400">{contestLogName}</p>
          </div>
          <div className="shrink-0 rounded-lg border border-emerald-500/40 bg-emerald-950/50 px-3 py-1 text-center">
            <span className="block text-[9px] uppercase tracking-wide text-emerald-300">Cargados</span>
            <strong className="block text-xl leading-5 tabular-nums text-emerald-300">{contestEntries.length}</strong>
          </div>
        </div>
        {contestDuplicate && <div className="mb-2 rounded-lg border-2 border-rose-500 bg-rose-950/70 px-2 py-2 text-rose-100 animate-pulse">
          <p className="text-sm font-black tracking-wider">⚠ DUPLICADO — {contestDuplicate.callsign}</p>
          <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
            <span>Fecha: <b>{contestDuplicate.date}</b></span>
            <span>Día: <b>{new Date(contestDuplicate.date + 'T00:00:00Z').toLocaleDateString('es', { weekday: 'long', timeZone: 'UTC' })}</b></span>
            <span>Hora UTC: <b>{contestDuplicate.time || '—'}</b></span>
            <span>Banda: <b>{contestDuplicate.band || '—'}</b></span>
            <span>Frecuencia: <b>{contestDuplicate.frequency || '—'} MHz</b></span>
            <span>Modo: <b>{contestDuplicate.mode || '—'}</b></span>
            <span>Prog. enviado: <b>{contestDuplicate.exchangeSent || '—'}</b></span>
            <span>Prog. recibido: <b>{contestDuplicate.exchangeReceived || '—'}</b></span>
            <span>RST E/R: <b>{contestDuplicate.rstSent || '—'} / {contestDuplicate.rstRcvd || '—'}</b></span>
          </div>
        </div>}
        <div ref={contestListRef} className={contestHistoryExpanded ? 'max-h-64 overflow-y-auto overscroll-contain' : 'overflow-hidden'}>
          {(contestHistoryExpanded ? displayContestEntries : displayContestEntries.slice(0, 5)).map((item) => {
            const isDuplicate = Boolean(contestDuplicate && item.id === contestDuplicate.id);
            return <div key={item.id} ref={isDuplicate ? contestDuplicateRowRef : null} className={'grid grid-cols-[58px_minmax(0,1fr)_48px_42px] items-center gap-1 border-b border-slate-800 px-1.5 py-1.5 text-[10px] last:border-b-0 ' + (isDuplicate ? 'rounded-md border-2 border-rose-500 bg-rose-950 text-rose-100 animate-pulse' : 'text-slate-200')}>
              <span className="font-mono text-slate-400">{item.time || '—'}</span>
              <span className="min-w-0 truncate font-bold">{item.callsign}{isDuplicate ? ' · DUPLICADO' : ''}</span>
              <span className="text-center">{item.band || '—'}</span>
              <span className="text-right font-mono">{item.exchangeSent || '—'}</span>
              {contestHistoryExpanded && <div className="col-span-4 grid grid-cols-2 gap-x-2 text-[9px] text-slate-400">
                <span>{item.date} · {item.frequency || '—'} MHz</span>
                <span>{item.mode || '—'} · RST {item.rstSent || '—'}/{item.rstRcvd || '—'}</span>
                <span>Enviado: {item.exchangeSent || '—'}</span>
                <span>Recibido: {item.exchangeReceived || '—'}</span>
              </div>}
            </div>;
          })}
          {contestEntries.length === 0 && <p className="px-2 py-4 text-center text-xs text-slate-500">Todavía no hay contactos guardados en este concurso.</p>}
        </div>
        {contestEntries.length > 5 && <button type="button" onClick={() => setContestHistoryExpanded((open) => !open)} className="mt-2 w-full rounded-md border border-slate-700 px-2 py-1.5 text-[11px] font-semibold text-cyan-300 hover:bg-slate-800">
          {contestHistoryExpanded ? 'Mostrar solo los últimos 5' : 'Ver todos los contactos (' + contestEntries.length + ')'}
        </button>}
      </section>}
      </div>

      {children && !contestMode && <div className="mt-4 mb-4">{children}</div>}
      {ft8BridgePanel && <div className="mt-4 mb-4">{ft8BridgePanel}</div>}

        {/* Controles opcionales al final del formulario: no se altera su lógica ni sus estados. */}
              <details className="mb-4 rounded-xl border border-slate-700 bg-slate-950 p-3 space-y-3" open={contestSetupOpen || contestMode} onToggle={(e) => { if (!contestMode) setContestSetupOpen((e.currentTarget as HTMLDetailsElement).open); }}>
                <summary className="cursor-pointer list-none text-sm font-semibold text-white">{contestMode ? `Modo concurso/evento · Activo: ${contestLogName}` : 'Modo concurso/evento - Configurar log'}</summary>
                {contestSetupOpen && !contestMode && <div className="space-y-4 rounded-lg border border-slate-800 p-3">
                  <section className="space-y-1.5 rounded-lg border border-amber-500/30 bg-amber-950/10 p-3">
                    <label className="block text-xs font-bold text-amber-300">Reabrir un log archivado · sin mover ni borrar sus QSO</label>
                    <select value={reopenContestId} onChange={(e) => { setReopenContestId(e.target.value); if (e.target.value) reopenArchivedContest(e.target.value); }} className="w-full rounded-lg border border-amber-500/40 bg-slate-900 px-3 py-2 text-sm text-white">
                      <option value="">Crear un log nuevo…</option>
                      {contestLogs.filter((log) => {
                        const type = log.stationType || (log.stationCallsign && is11MeterStationIdentifier(log.stationCallsign) ? '11m' : log.qsos?.some((q) => q.band === '11 metros' || (Number(String(q.frequency || '').replace(',', '.')) >= 26.965 && Number(String(q.frequency || '').replace(',', '.')) <= 27.999)) ? '11m' : 'ham');
                        return type === (contestConfig.qsoDefaults.band === '11 metros' ? '11m' : 'ham');
                      }).map((log) => <option key={log.id} value={log.id}>{log.name} · {log.finishedAt.slice(0, 10)} · {log.qsos?.length || 0} QSO</option>)}
                    </select>
                  </section>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">Nombre del log</label>
                      <input value={contestLogName} onChange={(e) => { setContestLogName(e.target.value.toUpperCase()); localStorage.setItem('logbook_contest_name', e.target.value.toUpperCase()); }} placeholder="Ej. CQ WW SSB 2026" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white" />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">Tipo / plantilla de concurso</label>
                      <select value={contestType} onChange={(e) => { setContestType(e.target.value); localStorage.setItem('logbook_contest_type', e.target.value); }} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white">
                        <option value="GENERIC">Cabrillo genérico 3.0</option>
                        <option value="CQ-WW">CQ World Wide DX</option>
                        <option value="CQ-WPX">CQ WPX</option>
                        <option value="ARRL-FIELD-DAY">ARRL Field Day</option>
                        <option value="ARRL-SS">ARRL Sweepstakes</option>
                        <option value="ADIF">ADIF</option>
                        <option value="EDI">EDI (concursos VHF/UHF)</option>
                      </select>
                    </div>
                  </div>
                  <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-cyan-300">Modalidad de bandas</h4>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-200">
                      <label className="inline-flex items-center gap-2"><input type="radio" name="contest-band-mode" checked={contestConfig.bandMode === 'SINGLE'} onChange={() => setContestConfig(current => ({ ...current, bandMode: 'SINGLE', selectedBands: [band] }))} /> Monobanda</label>
                      <label className="inline-flex items-center gap-2"><input type="radio" name="contest-band-mode" checked={contestConfig.bandMode === 'MULTI'} onChange={() => setContestConfig(current => ({ ...current, bandMode: 'MULTI', selectedBands: current.selectedBands.length ? current.selectedBands : [band] }))} /> Multibanda</label>
                    </div>
                    {contestConfig.bandMode === 'SINGLE' && <label className="block text-[11px] text-slate-300">Banda del concurso
                      <select value={contestConfig.selectedBands[0] || band} onChange={event => setContestConfig(current => ({ ...current, selectedBands: [event.target.value] }))} className="mt-1 w-full rounded-md bg-slate-900 px-2 py-2 text-xs text-white">
                        {HAM_BANDS.filter(item => (band === '11 metros') === (item.name === '11 metros')).map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
                      </select>
                    </label>}
                    {contestConfig.bandMode === 'MULTI' && <details className="rounded-md border border-slate-700 bg-slate-900 p-2">
                      <summary className="cursor-pointer text-xs font-semibold text-cyan-200">Seleccionar bandas ({contestConfig.selectedBands.length})</summary>
                      <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {HAM_BANDS.filter(item => (band === '11 metros') === (item.name === '11 metros')).map(item => <label key={item.name} className="inline-flex items-center gap-2 text-xs text-slate-200">
                          <input type="checkbox" checked={contestConfig.selectedBands.includes(item.name)} onChange={event => setContestConfig(current => ({ ...current, selectedBands: event.target.checked ? [...new Set([...current.selectedBands, item.name])] : current.selectedBands.filter(value => value !== item.name) }))} />
                          {item.name}
                        </label>)}
                      </div>
                    </details>}
                  </section>
                  <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-cyan-300">Operadores del concurso</h4>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                      <label><input type="radio" name="contest-operator-mode" checked={contestConfig.operatorMode==='SINGLE'} onChange={()=>setContestConfig(c=>({...c,operatorMode:'SINGLE',operatorCount:1,operators:c.operators.slice(0,1),activeOperatorId:c.operators[0]?.id||'operator-1'}))}/> Monoperador</label>
                      <label><input type="radio" name="contest-operator-mode" checked={contestConfig.operatorMode==='MULTI'} onChange={()=>setContestConfig(c=>({...c,operatorMode:'MULTI',operatorCount:Math.max(2,c.operatorCount),operators:Array.from({length:Math.max(2,c.operatorCount)},(_,i)=>c.operators[i]||{id:`operator-${i+1}`,name:'',callsign:'',sd:''})}))}/> Multioperador</label>
                      {contestConfig.operatorMode==='MULTI'&&<label>Cantidad <select value={contestConfig.operatorCount} onChange={e=>{const n=Math.max(2,Math.min(20,Number(e.target.value)||2));setContestConfig(c=>({...c,operatorCount:n,operators:Array.from({length:n},(_,i)=>c.operators[i]||{id:`operator-${i+1}`,name:'',callsign:'',sd:''}),activeOperatorId:c.operators.slice(0,n).some(o=>o.id===c.activeOperatorId)?c.activeOperatorId:(c.operators[0]?.id||'operator-1')}))}} className="rounded-md bg-slate-900 text-white">{Array.from({length:19},(_,i)=>i+2).map(n=><option key={n}>{n}</option>)}</select></label>}
                    </div>
                    {(contestConfig.operatorMode==='SINGLE'?contestConfig.operators.slice(0,1):contestConfig.operators.slice(0,contestConfig.operatorCount)).map((o,i)=><div key={o.id} className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-md border border-slate-800 p-2">
                      <label className="text-[10px] text-slate-400">Operador {i+1} · Nombre<input value={o.name} onChange={e=>setContestConfig(c=>({...c,operators:c.operators.map(x=>x.id===o.id?{...x,name:e.target.value.toUpperCase()}:x)}))} className="mt-1 w-full rounded-md bg-slate-900 px-2 py-1.5 text-xs text-white"/></label>
                       {band !== '11 metros' && <label className="text-[10px] text-slate-400">Indicativo<input value={o.callsign} onChange={e=>setContestConfig(c=>({...c,operators:c.operators.map(x=>x.id===o.id?{...x,callsign:e.target.value.toUpperCase()}:x)}))} className="mt-1 w-full rounded-md bg-slate-900 px-2 py-1.5 text-xs text-white"/></label>}
                       {band === '11 metros' && <label className="text-[10px] text-slate-400">SD / señal 11 metros<input value={o.sd} onChange={e=>setContestConfig(c=>({...c,operators:c.operators.map(x=>x.id===o.id?{...x,sd:e.target.value.toUpperCase()}:x)}))} className="mt-1 w-full rounded-md bg-slate-900 px-2 py-1.5 text-xs text-white"/></label>}
                    </div>)}
                    {contestConfig.operatorMode==='MULTI'&&<label className="block text-[10px] text-slate-400">Operador del próximo QSO<select value={contestConfig.activeOperatorId} onChange={e=>setContestConfig(c=>({...c,activeOperatorId:e.target.value}))} className="mt-1 w-full rounded-md bg-slate-900 px-2 py-1.5 text-xs text-white">{contestConfig.operators.slice(0,contestConfig.operatorCount).map((o,i)=><option key={o.id} value={o.id}>{i+1}. {o.name||o.callsign||o.sd||'Operador sin identificar'}</option>)}</select></label>}
                  </section>
                  <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-cyan-300">Datos de cada QSO</h4>
                    <p className="text-[10px] text-slate-400">Banda, frecuencia y modo se seleccionan en el Libro de Guardia al cargar cada QSO y quedan guardados en ese contacto.</p>
                    <h4 className="text-xs font-bold uppercase tracking-wide text-cyan-300">Hora y progresivo</h4>
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300"><span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse"/> Reloj UTC sincronizado · horario del log: {contestConfig.qsoDefaults.timeMode === 'LOCAL' ? 'hora local' : 'UTC'}</div>
                    <label className="flex items-center gap-2 text-xs text-slate-300">
                      <input type="checkbox" checked={contestConfig.progressive.enabled} onChange={(e) => setContestConfig((current) => ({ ...current, progressive: { ...current.progressive, enabled: e.target.checked } }))} />
                      Generar progresivo enviado automáticamente
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <label className="text-[10px] text-slate-400">Inicio<input type="number" min="1" value={contestConfig.progressive.start} onChange={(e) => setContestConfig((current) => ({ ...current, progressive: { ...current.progressive, start: Math.max(1, Number(e.target.value) || 1) } }))} className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white" /></label>
                      <label className="text-[10px] text-slate-400">Dígitos<input type="number" min="1" max="8" value={contestConfig.progressive.digits} onChange={(e) => setContestConfig((current) => ({ ...current, progressive: { ...current.progressive, digits: Math.max(1, Math.min(8, Number(e.target.value) || 3)) } }))} className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white" /></label>
                      <label className="text-[10px] text-slate-400">Incremento<input type="number" min="1" value={contestConfig.progressive.increment} onChange={(e) => setContestConfig((current) => ({ ...current, progressive: { ...current.progressive, increment: Math.max(1, Number(e.target.value) || 1) } }))} className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white" /></label>
                      <label className="flex items-end gap-1.5 pb-1 text-[10px] text-slate-400"><input type="checkbox" checked={contestConfig.progressive.perBand} onChange={(e) => setContestConfig((current) => ({ ...current, progressive: { ...current.progressive, perBand: e.target.checked } }))} /> Secuencia por banda</label>
                    </div>
                    <div className="rounded-md border border-sky-500/20 bg-sky-950/20 p-2 text-[10px] leading-relaxed text-slate-300">
                      Elegí qué dato intercambiás en este concurso. La etiqueta solo cambia el nombre que aparece en el formulario: no genera ni calcula el valor. Por ejemplo, «Número de serie» identifica el número progresivo; «Zona CQ» identifica la zona que cada estación comunica. Si el concurso usa otro intercambio, elegí «Personalizada» y escribí su nombre.
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className="text-[10px] text-slate-400">Etiqueta del intercambio que enviás
                        <select value={['Número de serie','Zona CQ','Zona ITU','Locator / Grid Square','Provincia / Estado','Referencia IOTA','Referencia SOTA','Número de estación','Nombre','Categoría','Potencia (W)'].includes(contestConfig.exchangeSentLabel) ? contestConfig.exchangeSentLabel : 'CUSTOM'} onChange={(e) => { if (e.target.value !== 'CUSTOM') setContestConfig((current) => ({ ...current, exchangeSentLabel: e.target.value })); }} className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white">
                          <option value="Número de serie">Número de serie (001, 002, 003…)</option>
                          <option value="Zona CQ">Zona CQ</option>
                          <option value="Zona ITU">Zona ITU</option>
                          <option value="Locator / Grid Square">Locator / Grid Square</option>
                          <option value="Provincia / Estado">Provincia / Estado</option>
                          <option value="Referencia IOTA">Referencia IOTA</option>
                          <option value="Referencia SOTA">Referencia SOTA</option>
                          <option value="Número de estación">Número de estación</option>
                          <option value="Nombre">Nombre</option>
                          <option value="Categoría">Categoría</option>
                          <option value="Potencia (W)">Potencia (W)</option>
                          <option value="CUSTOM">Personalizada…</option>
                        </select>
                        {(!['Número de serie','Zona CQ','Zona ITU','Locator / Grid Square','Provincia / Estado','Referencia IOTA','Referencia SOTA','Número de estación','Nombre','Categoría','Potencia (W)'].includes(contestConfig.exchangeSentLabel)) && <input value={contestConfig.exchangeSentLabel} onChange={(e) => setContestConfig((current) => ({ ...current, exchangeSentLabel: e.target.value }))} placeholder="Escribí la etiqueta que necesitás" className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white" />}
                      </label>
                      <label className="text-[10px] text-slate-400">Etiqueta del intercambio que recibís
                        <select value={['Número de serie','Zona CQ','Zona ITU','Locator / Grid Square','Provincia / Estado','Referencia IOTA','Referencia SOTA','Número de estación','Nombre','Categoría','Potencia (W)'].includes(contestConfig.exchangeReceivedLabel) ? contestConfig.exchangeReceivedLabel : 'CUSTOM'} onChange={(e) => { if (e.target.value !== 'CUSTOM') setContestConfig((current) => ({ ...current, exchangeReceivedLabel: e.target.value })); }} className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white">
                          <option value="Número de serie">Número de serie (001, 002, 003…)</option>
                          <option value="Zona CQ">Zona CQ</option>
                          <option value="Zona ITU">Zona ITU</option>
                          <option value="Locator / Grid Square">Locator / Grid Square</option>
                          <option value="Provincia / Estado">Provincia / Estado</option>
                          <option value="Referencia IOTA">Referencia IOTA</option>
                          <option value="Referencia SOTA">Referencia SOTA</option>
                          <option value="Número de estación">Número de estación</option>
                          <option value="Nombre">Nombre</option>
                          <option value="Categoría">Categoría</option>
                          <option value="Potencia (W)">Potencia (W)</option>
                          <option value="CUSTOM">Personalizada…</option>
                        </select>
                        {(!['Número de serie','Zona CQ','Zona ITU','Locator / Grid Square','Provincia / Estado','Referencia IOTA','Referencia SOTA','Número de estación','Nombre','Categoría','Potencia (W)'].includes(contestConfig.exchangeReceivedLabel)) && <input value={contestConfig.exchangeReceivedLabel} onChange={(e) => setContestConfig((current) => ({ ...current, exchangeReceivedLabel: e.target.value }))} placeholder="Escribí la etiqueta que necesitás" className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white" />}
                      </label>
                    </div>
                  </section>
                  <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-cyan-300">Campos del QSO</h4>
                    <p className="text-[10px] text-slate-400">Los campos estarán disponibles al cargar cada QSO. Marcá únicamente los que deban ser obligatorios.</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {([['rstSent','RST enviado'],['rstRcvd','RST recibido'],['exchangeSent','Progresivo / intercambio enviado'],['exchangeReceived','Progresivo / intercambio recibido'],['grid','Locator / Grid Square'],['province','Provincia / estado / distrito'],['cqZone','Zona CQ'],['ituZone','Zona ITU'],['power','Potencia (W)'],['category','Categoría'],['iotaReference','Referencia IOTA'],['sotaReference','Referencia SOTA']] as Array<[string,string]>).map(([key,label])=>{const required=contestConfig.requiredQsoFields.includes(key);return <div key={key} className="flex items-center justify-between gap-2 rounded-md border border-slate-800 px-2 py-2"><span className="text-[11px] text-slate-200">{label}</span><label className="inline-flex items-center gap-1 text-[10px] text-amber-300"><input type="checkbox" checked={required} onChange={e=>setContestConfig(c=>({...c,requiredQsoFields:e.target.checked?[...new Set([...c.requiredQsoFields,key])]:c.requiredQsoFields.filter(v=>v!==key)}))}/> Obligatorio</label></div>})}
                    </div>
                  </section>
                  <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-cyan-300">Campos personalizados</h4>
                    <div className="flex gap-2">
                      <input value={newContestFieldLabel} onChange={(e) => setNewContestFieldLabel(e.target.value)} placeholder="Nombre del campo (ej. Zona, provincia, número de estación)" className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-2 text-xs text-white" />
                      <button type="button" onClick={() => { const label = newContestFieldLabel.trim(); if (!label) return; setContestConfig((current) => ({ ...current, customFields: [...current.customFields, { id: `custom-${Date.now()}`, label, required: false }] })); setNewContestFieldLabel(''); }} className="rounded-md bg-sky-700 px-3 py-2 text-xs font-bold text-white">AÑADIR</button>
                    </div>
                    {contestConfig.customFields.map((field) => <div key={field.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-800 px-2 py-1.5">
                      <span className="text-xs text-slate-200">{field.label}</span>
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-1 text-[10px] text-slate-400"><input type="checkbox" checked={field.required} onChange={(e) => setContestConfig((current) => ({ ...current, customFields: current.customFields.map((item) => item.id === field.id ? { ...item, required: e.target.checked } : item) }))} /> Obligatorio</label>
                        <button type="button" onClick={() => setContestConfig((current) => ({ ...current, customFields: current.customFields.filter((item) => item.id !== field.id) }))} className="text-xs font-bold text-rose-400">Quitar</button>
                      </div>
                    </div>)}
                  </section>
                  <div className="flex justify-end">
                    <button type="button" onClick={beginContest} disabled={!contestLogName.trim()} className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50">GUARDAR Y ACTIVAR CONCURSO/EVENTO</button>
                  </div>
                </div>}
                {contestMode && <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <p className="text-xs text-amber-300">Concurso/evento activo: {contestLogName}. Los próximos QSO se vincularán a este log.</p>
                  <button type="button" onClick={finishContest} className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-2 text-sm font-bold text-white">FINALIZAR CONCURSO Y GUARDAR LOG</button>
                </div>}
                {!contestMode && !contestSetupOpen && <p className="text-xs text-slate-400">Abrí este apartado para configurar el log de concurso/evento.</p>}
                {!contestMode && <div className="flex justify-end border-t border-slate-800 pt-3"><button type="button" className="lb-disclosure-close" onClick={(event) => { const panel = event.currentTarget.closest('details'); if (panel) panel.open = false; setContestSetupOpen(false); }}>CERRAR</button></div>}
              </details>
                {band !== '11 metros' && <details className="rounded-xl border border-teal-500/30 bg-teal-950/20 p-3 space-y-2" open={Boolean(selectedLLOTAReference)}>
                <summary className="cursor-pointer list-none text-xs font-bold uppercase tracking-wider text-teal-200">Actividad LLOTA {selectedLLOTAReference ? `· ${selectedLLOTAReference.code}` : '· Opcional'}</summary>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-teal-200">Seleccioná una referencia oficial para iniciar la actividad.</span>
                    <a href="https://llota.app/referencias.html" target="_blank" rel="noreferrer" className="text-[11px] text-teal-300 underline">Catálogo oficial</a>
                  </div>
                  {selectedLLOTAReference ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-400/40 bg-slate-950 px-3 py-2">
                      <div className="min-w-0">
                        <div className="font-mono text-sm font-bold text-teal-200">{selectedLLOTAReference.code}</div>
                        <div className="text-xs text-slate-300">{selectedLLOTAReference.name}{selectedLLOTAReference.country ? ` · ${selectedLLOTAReference.country}` : ''}</div>
                      </div>
                      <button type="button" onClick={() => { const active = selectedLLOTAReference; if (!active) return; const ok = onFinishLLOTA({ id: active.activityId, name: active.name, reference: active.code, activityType: 'LLOTA', startedAt: active.startedAt, finishedAt: new Date().toISOString() }); if (ok) setSelectedLLOTAReference(null); }} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white">Finalizar y archivar</button>
                    </div>
                  ) : <>
                    <input type="search" value={llotaSearch} onChange={(e) => handleLLOTAReferenceInput(e.target.value)} placeholder="Pegá o escribí el código LLOTA o buscá por lugar…" autoComplete="off" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none" />
                    {llotaLoading && <p className="text-xs text-slate-400">Cargando referencias oficiales de LLOTA…</p>}
                    {!llotaLoading && llotaLoadError && <p role="status" className="text-xs text-amber-300">{llotaLoadError}</p>}
                    {!llotaLoading && !llotaLoadError && llotaSearch.trim().length < 2 && <p className="text-xs text-slate-400">Escribí al menos 2 caracteres para buscar en el catálogo mundial oficial ({llotaReferences.length.toLocaleString()} referencias).</p>}
                    {filteredLLOTAReferences.length > 0 && <div className="max-h-52 overflow-y-auto rounded-lg border border-slate-700 bg-slate-950">
                      {filteredLLOTAReferences.map((reference) => <button key={reference.code} type="button" onClick={() => { setSelectedLLOTAReference({ ...reference, activityId: `llota-${reference.code}-${Date.now()}`, startedAt: new Date().toISOString() }); setLLOTAsearch(''); }} className="block w-full border-b border-slate-800 px-3 py-2 text-left last:border-b-0 hover:bg-teal-900/40">
                        <span className="block font-mono text-xs font-bold text-teal-200">{reference.code}</span>
                        <span className="block text-xs text-slate-200">{reference.name || 'Referencia LLOTA'}{reference.country ? ` · ${reference.country}` : ''}</span>
                      </button>)}
                    </div>}
                    {!llotaLoading && !llotaLoadError && llotaSearch.trim().length >= 2 && filteredLLOTAReferences.length === 0 && <p className="text-xs text-slate-400">No hay coincidencias en el catálogo oficial. Revisá el código o consultá la página de LLOTA.</p>}
                  </>}
                  <p className="text-[11px] text-slate-500">La referencia queda seleccionada para los próximos QSO, incluso al cambiar de banda o salir de la app. Cada contacto guarda una copia propia. Usá «Quitar» para desactivarla cuando quieras cargar contactos sin referencia.</p>
                </details>}
      <div className="lb-panel-close-row mt-4 flex items-center justify-end gap-2 border-t border-slate-800 pt-4">
        <LogBookAssistant section="Libro de Guardia" />
        <button type="button" onClick={() => setIsExpanded(false)} className="lb-panel-close">CERRAR</button>
      </div>
      </div>}
    </div>
  );
};
