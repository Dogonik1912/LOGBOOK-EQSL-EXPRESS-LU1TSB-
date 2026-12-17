/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import { LogBookAssistant } from './components/LogBookAssistant';
import { QSO, DEFAULT_CALLSIGN } from './types';
import { normalizeAdifModeSelection, bandForFrequency } from './services/adif';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { EQSLViewErrorBoundary } from './components/EQSLViewErrorBoundary';
import { PendingEqslDeliveries } from './components/PendingEqslDeliveries';
import { Send, Waves, ExternalLink, RadioTower, Users, X } from 'lucide-react';
import { persistProfileContacts } from './services/profileContacts';
import { startAutomaticUiTranslation } from './services/appLanguage';
import { getUserCallsign } from './services/qrzService';
import { supabase } from './services/supabaseClient';
import { getUtcNow } from './services/utcClock';
import { InitialSdValidation } from './components/InitialSdValidation';
import { UserPublicProfile, openUserProfile } from './components/UserPublicProfile';
import { GridLocatorReminder } from './components/GridLocatorReminder';
import { RadioPrefixLookup, openRadioPrefixLookup } from './components/RadioPrefixLookup';
import { fetchContestArchives, saveContestArchives, deleteContestArchive, type ContestArchiveRecord } from './services/contestArchiveSync';
import { syncLogbookQsos, addDeletedQsoIds } from './services/logbookCloudSync';




// Normaliza y valida los módulos cargados de forma diferida antes de entregarlos a React.lazy.
// Conserva los tipos de propiedades del componente original para no perder inferencia TS.
type LazyModuleComponent<M, K extends keyof M> = M[K] extends React.ComponentType<any> ? M[K] : React.ComponentType<any>;

function lazyNamedComponent<M extends object, K extends keyof M & string>(
  loader: () => Promise<M>,
  exportName: K,
  modulePath: string,
): React.LazyExoticComponent<LazyModuleComponent<M, K>> {
  const lazyComponent = React.lazy(async () => {
    const loaded = await loader();
    if (!loaded || (typeof loaded !== 'object' && typeof loaded !== 'function')) {
      throw new Error(`El módulo ${modulePath} no devolvió un objeto de exportaciones válido.`);
    }
    const exports = loaded as Record<string, unknown>;
    const component = exports[exportName] ?? exports.default;
    if (typeof component !== 'function' && (typeof component !== 'object' || component === null)) {
      throw new Error(`No se encontró un componente React válido: exportación "${exportName}" en ${modulePath}.`);
    }
    return { default: component as React.ComponentType<any> };
  });
  return lazyComponent as React.LazyExoticComponent<LazyModuleComponent<M, K>>;
}

const Ft8BridgePanel = lazyNamedComponent(() => import('./components/Ft8BridgePanel'), 'Ft8BridgePanel', './components/Ft8BridgePanel');
const Ft8BridgeOnboardingPage = lazyNamedComponent(() => import('./components/Ft8BridgeOnboardingPage'), 'Ft8BridgeOnboardingPage', './components/Ft8BridgeOnboardingPage');
const NewQSOForm = lazyNamedComponent(() => import('./components/NewQSOForm'), 'NewQSOForm', './components/NewQSOForm');
const LiveLog = lazyNamedComponent(() => import('./components/LiveLog'), 'LiveLog', './components/LiveLog');
const UserSettingsModal = lazyNamedComponent(() => import('./components/UserSettingsModal'), 'UserSettingsModal', './components/UserSettingsModal');
const EQSLCardModal = lazyNamedComponent(() => import('./components/EQSLCardModal'), 'EQSLCardModal', './components/EQSLCardModal');
const ReplyEQSLModal = lazyNamedComponent(() => import('./components/ReplyEQSLModal'), 'ReplyEQSLModal', './components/ReplyEQSLModal');
const ReceivedEQSLPage = lazyNamedComponent(() => import('./components/ReceivedEQSLPage'), 'ReceivedEQSLPage', './components/ReceivedEQSLPage');
const EQSLMailbox = lazyNamedComponent(() => import('./components/EQSLMailbox'), 'EQSLMailbox', './components/EQSLMailbox');
const CommunityChat = lazyNamedComponent(() => import('./components/CommunityChat'), 'CommunityChat', './components/CommunityChat');
const LBComunica = lazyNamedComponent(() => import('./components/LBComunica'), 'LBComunica', './components/LBComunica');
const SatelliteCenter = lazyNamedComponent(() => import('./components/SatelliteCenter'), 'SatelliteCenter', './components/SatelliteCenter');
const MorseDecoder = lazyNamedComponent(() => import('./components/MorseDecoder'), 'MorseDecoder', './components/MorseDecoder');
const SDRSmart = lazyNamedComponent(() => import('./components/SDRSmart'), 'SDRSmart', './components/SDRSmart');
const PrivateMessages = lazyNamedComponent(() => import('./components/PrivateMessages'), 'PrivateMessages', './components/PrivateMessages');
const LiveSpots = lazyNamedComponent(() => import('./components/LiveSpots'), 'LiveSpots', './components/LiveSpots');
const DistanceCalculator = lazyNamedComponent(() => import('./components/DistanceCalculator'), 'DistanceCalculator', './components/DistanceCalculator');
const EventsAndContests = lazyNamedComponent(() => import('./components/EventsAndContests'), 'EventsAndContests', './components/EventsAndContests');
const PropagationReport = lazyNamedComponent(() => import('./components/PropagationReport'), 'PropagationReport', './components/PropagationReport');
const PatentGenerator = lazyNamedComponent(() => import('./components/PatentGenerator'), 'PatentGenerator', './components/PatentGenerator');
const UserDirectory = lazyNamedComponent(() => import('./components/UserDirectory'), 'UserDirectory', './components/UserDirectory');
const PatentDownloadedPage = lazyNamedComponent(() => import('./components/PatentSharePage'), 'PatentDownloadedPage', './components/PatentSharePage');
const PatentSharePage = lazyNamedComponent(() => import('./components/PatentSharePage'), 'PatentSharePage', './components/PatentSharePage');

function DeferredMount({ children, activateOnHash }: { children: React.ReactNode; activateOnHash?: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [activated, setActivated] = useState(false);
  useEffect(() => {
    if (!activateOnHash) return;
    const activateForDeepLink = () => {
      if (window.location.hash === `#${activateOnHash}`) setActivated(true);
    };
    activateForDeepLink();
    window.addEventListener('hashchange', activateForDeepLink);
    return () => window.removeEventListener('hashchange', activateForDeepLink);
  }, [activateOnHash]);
  useEffect(() => {
    const host = hostRef.current;
    if (!host || activated) return;
    if (typeof IntersectionObserver === 'undefined') {
      setActivated(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setActivated(true);
        observer.disconnect();
      }
    }, { rootMargin: '1200px 0px' });
    observer.observe(host);
    return () => observer.disconnect();
  }, [activated]);
  return (
    <div ref={hostRef} className="w-full min-w-0">
      {activated
        ? <Suspense fallback={<div className="min-h-16 w-full animate-pulse rounded-xl bg-slate-900/5" aria-label="Cargando apartado" />}>{children}</Suspense>
        : <div className="min-h-16 w-full" aria-hidden="true" />}
    </div>
  );
}

interface ContestLogRecord extends ContestArchiveRecord { qsos?: QSO[]; }
interface LLOTAActivityLog { id: string; name: string; reference: string; activityType: string; startedAt: string; finishedAt: string; qsos: QSO[]; }

const QSO_BACKUP_DB = 'logbook-offline-qso';
const QSO_BACKUP_STORE = 'qsos';

const openQsoBackupDb = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
  if (!('indexedDB' in window)) { reject(new Error('IndexedDB no disponible')); return; }
  const request = indexedDB.open(QSO_BACKUP_DB, 1);
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains(QSO_BACKUP_STORE)) {
      request.result.createObjectStore(QSO_BACKUP_STORE);
    }
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('No se pudo abrir el respaldo del Libro de Guardia'));
});

const saveQsoBackup = async (qsos: QSO[]) => {
  const db = await openQsoBackupDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(QSO_BACKUP_STORE, 'readwrite');
    tx.objectStore(QSO_BACKUP_STORE).put(qsos, 'current');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('No se pudo guardar el respaldo de QSO'));
    tx.onabort = () => reject(tx.error || new Error('Se canceló el respaldo de QSO'));
  });
  db.close();
};

const loadQsoBackup = async (): Promise<QSO[] | null> => {
  const db = await openQsoBackupDb();
  try {
    return await new Promise<QSO[] | null>((resolve, reject) => {
      const request = db.transaction(QSO_BACKUP_STORE, 'readonly').objectStore(QSO_BACKUP_STORE).get('current');
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result as QSO[] : null);
      request.onerror = () => reject(request.error || new Error('No se pudo leer el respaldo de QSO'));
    });
  } finally {
    db.close();
  }
};
function MainApp() {
  // Evita que el gesto Atrás/deslizar desde el borde del navegador saque al
  // usuario de LogBook accidentalmente. Los modales conservan su propio
  // historial: al cerrarlos, esta entrada de protección se repone.
  useEffect(() => {
    const appUrl = window.location.href;
    const guardState = { logbookNavigationGuard: true };
    const restoreGuard = () => {
      try {
        if (window.location.href !== appUrl) {
          window.history.replaceState(guardState, '', appUrl);
        }
        window.history.pushState(guardState, '', appUrl);
      } catch (error) {
        console.warn('No se pudo restaurar la protección de navegación de LogBook:', error);
      }
    };
    window.history.pushState(guardState, '', appUrl);
    window.addEventListener('popstate', restoreGuard);
    return () => window.removeEventListener('popstate', restoreGuard);
  }, []);
  const [onlineOperators, setOnlineOperators] = useState<Array<{callsign:string; room:'ham'|'11m'}>>([]);
  const [onlineIdentities, setOnlineIdentities] = useState<Array<{callsign:string; identity_type:'ham'|'11m'}>>([]);
  const [onlineActiveRoom, setOnlineActiveRoom] = useState<'ham'|'11m'>(() => localStorage.getItem('community_chat_active_room') === '11m' ? '11m' : 'ham');
  const [onlineIdentityTypesReady, setOnlineIdentityTypesReady] = useState(false);
  const [onlineRosterOpen, setOnlineRosterOpen] = useState(false);
  const [privateMessagesExpanded, setPrivateMessagesExpanded] = useState(false);

  useEffect(() => {
    const handlePrivateMessagesLayout = (event: Event) => {
      const detail = (event as CustomEvent<{open?: boolean}>).detail;
      setPrivateMessagesExpanded(detail?.open === true);
    };
    window.addEventListener('private-messages-layout', handlePrivateMessagesLayout);
    return () => window.removeEventListener('private-messages-layout', handlePrivateMessagesLayout);
  }, []);

  useEffect(() => {
    const updateOnline = (event: Event) => {
      const detail = (event as CustomEvent<{users?:Array<{callsign?:string;room?:string}>}>).detail;
      const users = Array.isArray(detail?.users) ? detail.users : [];
      const unique = new Map<string, {callsign:string;room:'ham'|'11m'}>();
      users.forEach((user) => {
        const callsign = String(user?.callsign || '').trim().toUpperCase();
        if (!callsign) return;
        const room = user.room === '11m' ? '11m' : 'ham';
        unique.set(room + ':' + callsign, { callsign, room });
      });
      setOnlineOperators(Array.from(unique.values()).sort((a,b) => a.callsign.localeCompare(b.callsign)));
    };
    const updateIdentityTypes = (event: Event) => {
      const detail = (event as CustomEvent<{identities?:Array<{callsign?:string;identity_type?:string}>;activeCallsign?:string}>).detail;
      const identities = Array.isArray(detail?.identities) ? detail.identities : [];
      const normalized = identities
        .filter((identity) => typeof identity.callsign === 'string' && identity.callsign.trim())
        .map((identity) => ({ callsign: identity.callsign!.trim().toUpperCase(), identity_type: identity.identity_type === '11m' ? '11m' as const : 'ham' as const }));
      setOnlineIdentities(normalized);
      const activeCallsign = String(detail?.activeCallsign || '').trim().toUpperCase();
      const selected = normalized.find((identity) => identity.callsign === activeCallsign);
      if (activeCallsign === 'DOGON1K') {
        setOnlineActiveRoom(localStorage.getItem('community_chat_active_room') === '11m' ? '11m' : 'ham');
      } else if (selected) {
        setOnlineActiveRoom(selected.identity_type);
      }
      setOnlineIdentityTypesReady(true);
    };
    const updateActiveIdentity = (event: Event) => {
      const callsign = String((event as CustomEvent<{callsign?:string}>).detail?.callsign || '').trim().toUpperCase();
      if (callsign === 'DOGON1K') {
        setOnlineActiveRoom(localStorage.getItem('community_chat_active_room') === '11m' ? '11m' : 'ham');
        return;
      }
      const selected = onlineIdentities.find((identity) => identity.callsign === callsign);
      if (selected) setOnlineActiveRoom(selected.identity_type);
    };
    const updateActiveRoom = (event: Event) => {
      const room = (event as CustomEvent<{room?:string}>).detail?.room;
      if (room === 'ham' || room === '11m') setOnlineActiveRoom(room);
    };
    window.addEventListener('logbook-online-users', updateOnline);
    window.addEventListener('community-account-identities-loaded', updateIdentityTypes);
    window.addEventListener('community-active-identity-changed', updateActiveIdentity);
    window.addEventListener('community-room-changed', updateActiveRoom);
    return () => {
      window.removeEventListener('logbook-online-users', updateOnline);
      window.removeEventListener('community-account-identities-loaded', updateIdentityTypes);
      window.removeEventListener('community-active-identity-changed', updateActiveIdentity);
      window.removeEventListener('community-room-changed', updateActiveRoom);
    };
  }, [onlineIdentities]);
  const visibleOnlineOperators = onlineOperators.filter((user) => user.room === onlineActiveRoom);
  const [qsos, setQsos] = useState<QSO[]>(() => {
    const saved = localStorage.getItem('logbook_qsos');
    if (saved) {
      try {
        return (JSON.parse(saved) as QSO[]).filter((q) => !['qso-1', 'qso-2', 'qso-3'].includes(q.id)).map((q) => q.mode?.trim().toUpperCase() === 'VOI' ? { ...q, mode: 'DIGITALVOICE' } : q);
      } catch (e) {
        console.error('Error reading logbook_qsos', e);
      }
    }
    return [];
  });

  // Recupera correos de eQSL anteriores únicamente desde QSO que ya constan
  // como enviados y que conservan email + indicativo propio explícito.
  const historicalEmailBackfillSignature = useRef('');
  useEffect(() => {
    const token = localStorage.getItem('community_chat_identity_token') || '';
    if (!supabase || !token || !qsos.length) return;
    const records = qsos.filter((qso) =>
      qso.qslSent === true &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(qso.email || '').trim()) &&
      /^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(?:\/[A-Z0-9]{1,5})?$/i.test(String(qso.callsign || '').trim()) &&
      /^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(?:\/[A-Z0-9]{1,5})?$/i.test(String(qso.stationCallsign || '').trim()) &&
      !/11\s*metros?|11\s*m\b|27\s*mhz|banda ciudadana|\bcb\b/i.test(String(qso.band || '')) &&
      !(Number(String(qso.frequency || '').replace(',', '.')) >= 26.965 && Number(String(qso.frequency || '').replace(',', '.')) <= 27.999)
    ).map((qso) => ({ callsign: qso.callsign, stationCallsign: qso.stationCallsign, email: qso.email, qslSent: true }));
    const signature = records.map((item) => [item.stationCallsign,item.callsign,item.email].join('|')).sort().join('~');
    if (!records.length || signature === historicalEmailBackfillSignature.current) return;
    historicalEmailBackfillSignature.current = signature;
    void (async () => {
      for (let index = 0; index < records.length; index += 500) {
        const { error } = await supabase.rpc('backfill_community_eqsl_emails', {
          p_token: token, p_records: records.slice(index, index + 500),
        });
        if (error) {
          historicalEmailBackfillSignature.current = '';
          break;
        }
      }
    })();
  }, [qsos]);

  // Publicar en Live Spot todos los QSO reales del Libro de Guardia,
  // incluidos los ya guardados, importados, satelitales y de LB COMUNICACIÓN.
  // Las respuestas recíprocas de eQSL no son contactos nuevos y quedan excluidas.
  const liveSpotBackfillSeen = useRef(new Set<string>());
  useEffect(() => {
    const pending = qsos.flatMap((qso) => {
      const notes = `${qso.notes || ''} ${qso.adifComment || ''} ${qso.adifNotes || ''}`;
      if (/Respuesta recíproca a eQSL recibida de/i.test(notes)) return [];
      const key = [
        qso.id || '', qso.stationCallsign || '', qso.callsign, qso.date, qso.adifTimeOn || qso.time,
        qso.band, qso.frequency, qso.mode,
      ].join('|');
      if (liveSpotBackfillSeen.current.has(key)) return [];
      liveSpotBackfillSeen.current.add(key);
      const source = /Importado desde LogBook FT8 Bridge|FT8-JTDX-Logbook/i.test(notes)
        ? 'FT8-JTDX-Logbook'
        : qso.satelliteName || /QSO vía satélite/i.test(notes)
          ? 'SATELITAL'
          : /LB MODULACION/i.test(notes)
            ? 'LB-COMUNICACION'
            : 'LOGBOOK';
      return [{ qso, source }];
    });
    if (!pending.length) return;
    void import('./components/LiveSpots').then(({ publishQsoSpots }) => {
      void publishQsoSpots(pending);
    }).catch((error) => console.warn('No se pudieron publicar los QSO del log local en Live Spot:', error));
  }, [qsos]);

  // Reintentar automáticamente los spots que quedaron pendientes por falta de conexión.
  useEffect(() => {
    let active = true;
    const flush = () => {
      void import('./components/LiveSpots').then(({ flushPendingQsoSpots }) => {
        if (active) void flushPendingQsoSpots();
      }).catch((error) => console.warn('No se pudo reintentar la cola de Live Spot:', error));
    };
    flush();
    window.addEventListener('online', flush);
    const retry = window.setInterval(flush, 60_000);
    return () => {
      active = false;
      window.removeEventListener('online', flush);
      window.clearInterval(retry);
    };
  }, []);

  // IndexedDB mantiene una segunda copia persistente del log para poder
  // recuperarlo si localStorage se borra, se corrompe o el navegador lo bloquea.
  useEffect(() => {
    let active = true;
    let localLogIsValid = false;
    try {
      const raw = localStorage.getItem('logbook_qsos');
      if (raw) {
        const parsed = JSON.parse(raw);
        localLogIsValid = Array.isArray(parsed);
      }
    } catch { /* Intentar recuperar la copia durable de IndexedDB. */ }

    if (!localLogIsValid) {
      void loadQsoBackup().then((backup) => {
        if (!active || !backup) return;
        const safeBackup = backup.filter((q) => q && typeof q.id === 'string' && typeof q.callsign === 'string').map((q) => q.mode?.trim().toUpperCase() === 'VOI' ? { ...q, mode: 'DIGITALVOICE' } : q);
        setQsos(safeBackup);
        try { localStorage.setItem('logbook_qsos', JSON.stringify(safeBackup)); } catch { /* IndexedDB conserva la copia. */ }
      }).catch((error) => console.warn('No se pudo recuperar el respaldo local de QSO:', error));
    }
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let requested = false;
    const syncContacts = async () => {
      if (inFlight) { requested = true; return; }
      const token = localStorage.getItem('community_chat_identity_token') || '';
      const callsign = String(
        localStorage.getItem('community_chat_active_callsign') ||
        localStorage.getItem('community_chat_sd') || ''
      ).trim().toUpperCase();
      if (!token || !callsign) return;
      inFlight = true;
      try {
        await persistProfileContacts(qsos, callsign);
      } catch (error) {
        console.warn('[LogBook] La sincronización de contactos se reintentará:', error);
      } finally {
        inFlight = false;
        if (active && requested) {
          requested = false;
          window.setTimeout(() => { if (active) void syncContacts(); }, 0);
        }
      }
    };
    const onIdentity = () => { void syncContacts(); };
    const onOnline = () => { void syncContacts(); };
    void syncContacts();
    const retry = window.setInterval(() => { if (navigator.onLine) void syncContacts(); }, 30000);
    window.addEventListener('community-active-identity-changed', onIdentity);
    window.addEventListener('community-identity-token-updated', onIdentity);
    window.addEventListener('online', onOnline);
    return () => {
      active = false;
      window.clearInterval(retry);
      window.removeEventListener('community-active-identity-changed', onIdentity);
      window.removeEventListener('community-identity-token-updated', onIdentity);
      window.removeEventListener('online', onOnline);
    };
  }, [qsos]);

  // Espejo central del Archivo de log: el indicativo activo separa cada historial.
  const cloudQsoSyncInFlight = useRef(false);
  const cloudQsoSyncRequested = useRef(false);
  useEffect(() => {
    let active = true;
    const runCloudQsoSync = async () => {
      const token = localStorage.getItem('community_chat_identity_token') || '';
      const callsign = String(
        localStorage.getItem('community_chat_active_callsign') ||
        localStorage.getItem('community_chat_sd') ||
        localStorage.getItem('user_callsign') ||
        getUserCallsign() || ''
      ).trim().toUpperCase();
      if (!token || !callsign) return;
      if (cloudQsoSyncInFlight.current) {
        cloudQsoSyncRequested.current = true;
        return;
      }

      cloudQsoSyncInFlight.current = true;
      try {
        // Se envía el archivo local completo; el servicio separa por propietario
        // explícito y clasifica únicamente los registros antiguos sin propietario.
        const result = await syncLogbookQsos(qsos, callsign, token);
        if (!active) return;

        const currentCallsign = String(
          localStorage.getItem('community_chat_active_callsign') ||
          localStorage.getItem('community_chat_sd') ||
          localStorage.getItem('user_callsign') ||
          getUserCallsign() || ''
        ).trim().toUpperCase();
        if (currentCallsign !== callsign) {
          cloudQsoSyncRequested.current = true;
          return;
        }

        // Leer la copia más reciente evita pisar QSO guardados mientras la nube respondía.
        let latestLocal = qsos;
        try {
          const stored = JSON.parse(localStorage.getItem('logbook_qsos') || 'null');
          if (Array.isArray(stored)) latestLocal = stored;
        } catch { /* Se conserva el estado React como respaldo. */ }

        const synchronizedLocalIds = new Set(result.localRecordIds);
        const otherIdentities = latestLocal.filter((qso) => !synchronizedLocalIds.has(qso.id));
        const merged = [...otherIdentities, ...result.records];
        if (JSON.stringify(merged) !== JSON.stringify(latestLocal)) {
          localStorage.setItem('logbook_qsos', JSON.stringify(merged));
          setQsos(merged);
          void saveQsoBackup(merged).catch((error) => console.warn('No se pudo guardar el espejo local del archivo:', error));
        }
      } catch (error) {
        console.warn('[LogBook] La sincronización central se reintentará:', error);
      } finally {
        cloudQsoSyncInFlight.current = false;
        if (cloudQsoSyncRequested.current) {
          cloudQsoSyncRequested.current = false;
          window.setTimeout(() => window.dispatchEvent(new Event('logbook-cloud-qso-sync-requested')), 0);
        }
      }
    };

    const onRequested = () => { void runCloudQsoSync(); };
    const onOnline = () => { void runCloudQsoSync(); };
    const onIdentity = () => { void runCloudQsoSync(); };
    void runCloudQsoSync();
    const retry = window.setInterval(() => { void runCloudQsoSync(); }, 30000);
    window.addEventListener('logbook-cloud-qso-sync-requested', onRequested);
    window.addEventListener('online', onOnline);
    window.addEventListener('community-active-identity-changed', onIdentity);
    return () => {
      active = false;
      window.clearInterval(retry);
      window.removeEventListener('logbook-cloud-qso-sync-requested', onRequested);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('community-active-identity-changed', onIdentity);
    };
  }, [qsos]);

  const [contestLogs, setContestLogs] = useState<ContestLogRecord[]>(() => {
    try { return JSON.parse(localStorage.getItem('logbook_contest_logs') || '[]') as ContestLogRecord[]; }
    catch { return []; }
  });
  const contestSyncInFlight = useRef(false);
  const contestSyncReady = useRef(false);
  const syncContestArchives = async () => {
    if (contestSyncInFlight.current || !localStorage.getItem('community_chat_identity_token')) return;
    contestSyncInFlight.current = true;
    try {
      const firstRemote = await fetchContestArchives();
      const ownerCallsign = firstRemote.ownerCallsign;
      if (!ownerCallsign) throw new Error('El servidor no devolvió la identidad dueña del archivo.');
      let storedOwner = (localStorage.getItem('logbook_contest_archive_owner') || '').trim().toUpperCase();
      const legacyTombstonesBelongToOwner = !storedOwner || storedOwner === ownerCallsign;
      let localLogs: ContestLogRecord[] = [];
      try { localLogs = JSON.parse(localStorage.getItem('logbook_contest_logs') || '[]') as ContestLogRecord[]; } catch { localLogs = []; }

      if (storedOwner && storedOwner !== ownerCallsign) {
        localStorage.setItem(`logbook_contest_logs_local_${storedOwner}`, JSON.stringify(localLogs));
        const oldTombstones = localStorage.getItem(`logbook_contest_log_tombstones_${storedOwner}`) || localStorage.getItem('logbook_contest_log_tombstones') || '[]';
        localStorage.setItem(`logbook_contest_log_tombstones_${storedOwner}`, oldTombstones);
        localStorage.removeItem('logbook_contest_log_tombstones');
        try { localLogs = JSON.parse(localStorage.getItem(`logbook_contest_logs_local_${ownerCallsign}`) || '[]') as ContestLogRecord[]; } catch { localLogs = []; }
        localStorage.setItem('logbook_contest_logs', JSON.stringify(localLogs));
      }
      localStorage.setItem('logbook_contest_archive_owner', ownerCallsign);
      storedOwner = ownerCallsign;
      const tombstoneKey = `logbook_contest_log_tombstones_${ownerCallsign}`;
      const legacyTombstones = localStorage.getItem('logbook_contest_log_tombstones') || '[]';
      const pendingDeletes = (() => {
        try { return JSON.parse(localStorage.getItem(tombstoneKey) || (legacyTombstonesBelongToOwner ? legacyTombstones : '[]')) as string[]; }
        catch { return []; }
      })();
      const completedDeletes: string[] = [];
      for (const id of pendingDeletes) {
        try { await deleteContestArchive(id); completedDeletes.push(id); }
        catch (error) { console.warn('El borrado del log se sincronizará cuando vuelva la conexión:', error); }
      }
      const remainingDeletes = pendingDeletes.filter((id) => !completedDeletes.includes(id));
      localStorage.setItem(tombstoneKey, JSON.stringify(remainingDeletes));
      if (completedDeletes.length && localStorage.getItem('logbook_contest_log_tombstones')) {
        localStorage.removeItem('logbook_contest_log_tombstones');
      }

      const remoteLogs = completedDeletes.length ? await fetchContestArchives().then((result) => result.logs) : firstRemote.logs;
      const byId = new Map<string, ContestLogRecord>();
      for (const log of localLogs) byId.set(log.id, log);
      for (const remote of remoteLogs) {
        if (remainingDeletes.includes(remote.id)) { byId.delete(remote.id); continue; }
        const local = byId.get(remote.id);
        const localTime = new Date(local?.updatedAt || local?.finishedAt || 0).getTime();
        const remoteTime = new Date(remote.updatedAt || remote.finishedAt || 0).getTime();
        const deletedTime = remote.deletedAt ? new Date(remote.deletedAt).getTime() : 0;
        if (deletedTime && deletedTime >= localTime) {
          byId.delete(remote.id);
        } else if (!local || remoteTime > localTime) {
          byId.set(remote.id, remote as ContestLogRecord);
        }
      }
      const merged = Array.from(byId.values()).filter((log) => !log.deletedAt);
      localStorage.setItem('logbook_contest_logs', JSON.stringify(merged));
      localStorage.setItem(`logbook_contest_logs_local_${ownerCallsign}`, JSON.stringify(merged));
      setContestLogs(merged);
      await saveContestArchives(merged as ContestArchiveRecord[]);
      contestSyncReady.current = true;
    } catch (error) {
      console.warn('No se pudo sincronizar todavía el archivo de concursos:', error);
    } finally {
      contestSyncInFlight.current = false;
    }
  };
  useEffect(() => {
    void syncContestArchives();
    const onResume = () => { if (!document.hidden) void syncContestArchives(); };
    const onOnline = () => void syncContestArchives();
    const onVisibilityChange = () => { if (!document.hidden) void syncContestArchives(); };
    const interval = window.setInterval(() => { if (!document.hidden) void syncContestArchives(); }, 30000);
    window.addEventListener('logbook-app-resumed', onResume);
    window.addEventListener('user-profile-updated', onResume);
    window.addEventListener('community-active-identity-changed', onResume);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('logbook-app-resumed', onResume);
      window.removeEventListener('user-profile-updated', onResume);
      window.removeEventListener('community-active-identity-changed', onResume);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);
  useEffect(() => {
    if (!contestSyncReady.current) return;
    const ownerCallsign = (localStorage.getItem('logbook_contest_archive_owner') || '').trim().toUpperCase();
    if (!ownerCallsign) return;
    localStorage.setItem('logbook_contest_logs', JSON.stringify(contestLogs));
    localStorage.setItem(`logbook_contest_logs_local_${ownerCallsign}`, JSON.stringify(contestLogs));
    void saveContestArchives(contestLogs as ContestArchiveRecord[]).catch((error) => console.warn('No se pudo subir el cambio del archivo de concursos:', error));
  }, [contestLogs]);
  const [llotaLogs, setLLOTALogs] = useState<LLOTAActivityLog[]>(() => { try { return JSON.parse(localStorage.getItem('logbook_llota_activity_logs') || '[]') as LLOTAActivityLog[]; } catch { return []; } });
  const handleFinishLLOTA = (log: Omit<LLOTAActivityLog, 'qsos'>): boolean => {
    const snapshot = qsos.filter(q => q.llotaActivityId === log.id).map(q => ({ ...q }));
    if (!snapshot.length) { window.alert('No se encontraron QSO de esta actividad. La referencia seguirá activa para proteger los datos.'); return false; }
    const archived: LLOTAActivityLog = { ...log, qsos: snapshot, name: log.name || log.reference };
    const updated = [archived, ...llotaLogs.filter(item => item.id !== log.id)];
    try {
      localStorage.setItem('logbook_llota_activity_logs', JSON.stringify(updated));
      const check = JSON.parse(localStorage.getItem('logbook_llota_activity_logs') || '[]') as LLOTAActivityLog[];
      const saved = check.find(item => item.id === log.id);
      if (!saved || saved.qsos?.length !== snapshot.length) throw new Error('Verificación de archivo fallida');
      setLLOTALogs(updated);
      return true;
    } catch (error) { console.error(error); window.alert('No se pudo verificar el archivo LLOTA. La actividad sigue activa.'); return false; }
  };
  const handleFinishContest = (log: ContestLogRecord): boolean => {
    // No cerrar el concurso si no podemos confirmar que hay QSO asociados y archivados.
    const snapshotById = new Map<string, QSO>();
    (log.qsos || []).forEach((q) => snapshotById.set(q.id, { ...q }));
    qsos
      .filter((q) => q.contestLogId === log.id || (!q.contestLogId && q.contestLogName === log.name))
      .forEach((q) => { snapshotById.set(q.id, { ...(snapshotById.get(q.id) || {} as QSO), ...q }); });
    const snapshot = Array.from(snapshotById.values());
    if (snapshot.length === 0) {
      window.alert('No se encontraron QSO vinculados a este concurso. El concurso sigue activo para proteger sus datos.');
      return false;
    }

    const stationCallsign = String(log.stationCallsign || snapshot[0]?.stationCallsign || getUserCallsign() || DEFAULT_CALLSIGN).trim().toUpperCase();
    const stationType = log.stationType || (snapshot.some((q) => q.band === '11 metros') ? '11m' : 'ham');
    const archivedLog: ContestLogRecord = { ...log, stationCallsign, stationType, updatedAt: new Date().toISOString(), deletedAt: null, qsos: snapshot };
    const updated = [archivedLog, ...contestLogs.filter((item) => item.id !== log.id)];
    try {
      // Persistir primero; solo después confirmar el cierre al formulario.
      localStorage.setItem('logbook_contest_logs', JSON.stringify(updated));
      const verification = JSON.parse(localStorage.getItem('logbook_contest_logs') || '[]') as ContestLogRecord[];
      const saved = verification.find((item) => item.id === log.id);
      if (!saved || !Array.isArray(saved.qsos) || saved.qsos.length !== snapshot.length) {
        throw new Error('La verificación del log archivado no coincide.');
      }
      setContestLogs(updated);
      return true;
    } catch (error) {
      console.error('No se pudo archivar el log del concurso:', error);
      window.alert('No se pudo verificar el archivo del concurso. El concurso sigue activo y sus datos no se han limpiado.');
      return false;
    }
  };

  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const settingsHistoryEntry = useRef(false);

  useEffect(() => {
    // Atrás debe cerrar primero Ajustes si está abierto; si no, dejamos que
    // el navegador o el sistema operativo salga de la app de forma normal.
    const handlePopState = () => {
      if (settingsHistoryEntry.current) {
        settingsHistoryEntry.current = false;
        setIsSettingsModalOpen(false);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleOpenSettings = () => {
    if (!settingsHistoryEntry.current) {
      window.history.pushState({ logbookSettingsModal: true }, '', window.location.href);
      settingsHistoryEntry.current = true;
    }
    setIsSettingsModalOpen(true);
  };

  useEffect(() => {
    const openGridSettings = () => {
      handleOpenSettings();
      // Esperar a que el modal de Ajustes esté montado y llevar el foco
      // directamente al campo Grid Locator.
      window.setTimeout(() => {
        const field = document.getElementById('user-grid-locator') as HTMLInputElement | null;
        field?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        field?.focus({ preventScroll: true });
      }, 350);
    };
    window.addEventListener('open-user-settings-grid', openGridSettings);
    return () => window.removeEventListener('open-user-settings-grid', openGridSettings);
  }, []);

  const handleCloseSettings = () => {
    setIsSettingsModalOpen(false);
    if (settingsHistoryEntry.current) {
      settingsHistoryEntry.current = false;
      if (window.history.state?.logbookSettingsModal) window.history.back();
    }
  };
  const [activeEQSLQSO, setActiveEQSLQSO] = useState<QSO | null>(null);
  const [isEQSLCardModalOpen, setIsEQSLCardModalOpen] = useState(false);
  const [activeEQSLOrigin, setActiveEQSLOrigin] = useState<'archivo' | 'guardia'>('guardia');
  const [activeEQSLDeliveryMethod, setActiveEQSLDeliveryMethod] = useState<'email' | 'whatsapp' | 'telegram' | 'tiktok' | 'eqsl_post' | null>(null);
  const [isReplyModalOpen, setIsReplyModalOpen] = useState(false);
  const [replyData, setReplyData] = useState<{
    replyToCall: string;
    myCall?: string;
    date?: string;
    time?: string;
    band?: string;
    frequency?: string;
    mode?: string;
    submode?: string;
    rst?: string;
    rstSent?: string;
    rstRcvd?: string;
    email?: string;
    whatsapp?: string;
    whatsappUsername?: string;
    telegram?: string;
    originalEqslId?: string;
  } | null>(null);
  const [isSendEQSLModalOpen, setIsSendEQSLModalOpen] = useState(false);
  const [sendEQSLData, setSendEQSLData] = useState<typeof replyData>(null);
  const [, setRefreshKey] = useState(0);



  // Verificar si se abrió mediante un enlace de responder eQSL (?reply_to=...).
  useEffect(() => {
    // Revisar si vino desde un enlace de respuesta compartida
    const urlParams = new URLSearchParams(window.location.search);
    const replyToParam = urlParams.get('reply_to');
    const replyEQSLId = urlParams.get('reply_eqsl');
    // Abrir el editor de respuesta desde el enlace corto; los datos llegan desde el servidor,
    // no desde parámetros extensos en la URL.
    if (replyEQSLId) {
      fetch('/api/eqsl-share?id=' + encodeURIComponent(replyEQSLId), { cache: 'no-store' })
        .then(async (response) => {
          const result = await response.json();
          if (!response.ok || !result.card) throw new Error(result.error || 'No se encontró la eQSL.');
          const card = result.card;
          setReplyData({
            replyToCall: String(card.from || ''),
            myCall: /11\s*metros|11m|27\s*mhz|banda ciudadana|\bcb\b/i.test(String(card.band || '')) ? (localStorage.getItem('cb_station_callsign') || String(card.to || '')) : (String(card.to || '').trim().toUpperCase() || getUserCallsign() || DEFAULT_CALLSIGN),
            date: String(card.date || ''),
            time: String(card.time || ''),
            band: String(card.band || '40m'),
            frequency: String(card.frequency || '7.120'),
            mode: String(card.mode || 'SSB').trim().toUpperCase() === 'VOI' ? 'DIGITALVOICE' : String(card.mode || 'SSB'),
            rst: String(card.rstRcvd || '59'),
            originalEqslId: replyEQSLId,
          });
          setIsReplyModalOpen(true);
          const cleanParams = new URLSearchParams(window.location.search);
          cleanParams.delete('reply_eqsl');
          const nextQuery = cleanParams.toString();
          window.history.replaceState({}, '', window.location.pathname + (nextQuery ? '?' + nextQuery : ''));
        })
        .catch((error) => window.alert(error instanceof Error ? error.message : 'No se pudo abrir la respuesta eQSL.'));
    }

    // Enlaces antiguos compatibles: abrir el editor desde parámetros tradicionales.
    if (replyToParam) {
      setReplyData({
        replyToCall: replyToParam,
        myCall: urlParams.get('to_call') || '',
        date: urlParams.get('date') || '',
        time: urlParams.get('time') || '',
        band: urlParams.get('band') || '40m',
        frequency: urlParams.get('freq') || '7.120',
        mode: urlParams.get('mode') || 'SSB',
        rst: urlParams.get('rst') || '59',
        email: urlParams.get('email') || '',
        whatsapp: urlParams.get('wa') || '',
        whatsappUsername: urlParams.get('wa_user') || '',
        telegram: urlParams.get('telegram') || '',
      });
      setIsReplyModalOpen(true);
    }

  }, []);

  // Guardar QSOs en localStorage cada vez que cambien
  const handleSaveQsos = useCallback((newQsos: QSO[]) => {
    const activeCallsign = String(localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || localStorage.getItem('user_callsign') || getUserCallsign() || '').trim().toUpperCase();
    const previousById = new Map(qsos.map((qso) => [qso.id, qso]));
    const normalizedQsos = newQsos.map((qso) => {
      const previous = previousById.get(qso.id);
      const changed = !previous || JSON.stringify(previous) !== JSON.stringify(qso);
      return {
        ...qso,
        stationCallsign: String(qso.stationCallsign || activeCallsign).trim().toUpperCase(),
        ...((changed || !(qso as any).syncUpdatedAt) ? { syncUpdatedAt: new Date().toISOString() } : {}),
      };
    });
    const nextIds = new Set(normalizedQsos.map((qso) => qso.id));
    const removed = qsos.filter((qso) => !nextIds.has(qso.id) && String(qso.stationCallsign || activeCallsign).trim().toUpperCase() === activeCallsign).map((qso) => qso.id);
    addDeletedQsoIds(activeCallsign, removed);
    setQsos(normalizedQsos);
    const serialized = JSON.stringify(normalizedQsos);
    try {
      localStorage.setItem('logbook_qsos', serialized);
    } catch (error) {
      console.warn('No se pudo actualizar localStorage; se conserva el respaldo IndexedDB:', error);
    }
    // Guardar también en IndexedDB antes de depender de cualquier servicio remoto.
    void saveQsoBackup(normalizedQsos).catch((error) => {
      console.error('No se pudo guardar la segunda copia local de QSO:', error);
    });
  }, [qsos]);

  const handleImportBridgeQsos = useCallback((incoming: QSO[]) => {
    const defaultStation = (
      localStorage.getItem('community_chat_active_callsign')
      || localStorage.getItem('community_chat_sd')
      || localStorage.getItem('user_callsign')
      || getUserCallsign()
      || ''
    ).trim().toUpperCase();
    const normalizeBridgeQso = (q: QSO): QSO => {
      const normalizedMode = normalizeAdifModeSelection(q.mode, q.submode || '');
      return {
        ...q,
        stationCallsign: String(q.stationCallsign || defaultStation).trim().toUpperCase(),
        mode: String(normalizedMode.mode || q.mode || '').trim().toUpperCase(),
        submode: String(normalizedMode.submode || q.submode || '').trim().toUpperCase() || undefined,
      };
    };
    const normalizedIncoming = incoming.map(normalizeBridgeQso);
    const keyOf = (q: QSO) => [
      String(q.callsign || '').trim().toUpperCase(), q.date, q.adifTimeOn || q.time,
      String(q.band || '').trim().toUpperCase(),
      String(q.frequency || '').trim().replace(',', '.'),
      String(normalizeAdifModeSelection(q.mode, q.submode || '').mode || q.mode || '').trim().toUpperCase(),
      String(normalizeAdifModeSelection(q.mode, q.submode || '').submode || '').trim().toUpperCase(),
      String(q.stationCallsign || defaultStation).trim().toUpperCase(),
    ].join('|');
    const known = new Set(qsos.map(keyOf));
    const added = normalizedIncoming.filter((q) => {
      const key = keyOf(q);
      if (known.has(key)) return false;
      known.add(key);
      return true;
    });
    if (added.length) handleSaveQsos([...qsos, ...added]);
    // Publicar todos los contactos recibidos por FT8 Bridge, incluso si ya estaban en el log.
    // Así también se recuperan en Live Spot los contactos importados antes de esta integración.
    void import('./components/LiveSpots').then(({ publishQsoSpot }) => {
      normalizedIncoming.forEach((qso) => { void publishQsoSpot(qso, 'FT8-BRIDGE'); });
    }).catch((error) => console.warn('No se pudieron publicar los QSOs FT8 en Live Spot:', error));
    return added.length;
  }, [qsos, handleSaveQsos]);

  const handleAddQSO = (qso: QSO, openEQSL = true, publishSpot = true, allowDuplicate = false) => {
    // Evitar duplicados al guardar una respuesta eQSL de un QSO que ya estaba cargado.
    const makeQsoKey = (item: QSO) => [
      String(item.callsign || '').trim().toUpperCase(),
      String(item.stationCallsign || '').trim().toUpperCase(),
      item.date,
      item.adifTimeOn || item.time,
      String(item.band || '').trim().toUpperCase(),
      String(item.frequency || '').trim().replace(',', '.'),
      String(normalizeAdifModeSelection(item.mode, item.submode || '').mode || item.mode || '').trim().toUpperCase(),
      String(normalizeAdifModeSelection(item.mode, item.submode || '').submode || '').trim().toUpperCase(),
    ].join('|');
    const makeQsoBaseKey = (item: QSO) => [
      String(item.callsign || '').trim().toUpperCase(),
      item.date,
      item.time,
      String(item.band || '').trim().toUpperCase(),
      String(item.frequency || '').trim().replace(',', '.'),
      String(normalizeAdifModeSelection(item.mode, item.submode || '').mode || item.mode || '').trim().toUpperCase(),
      String(normalizeAdifModeSelection(item.mode, item.submode || '').submode || '').trim().toUpperCase(),
    ].join('|');
    const key = makeQsoKey(qso);
    const existing = qsos.find((item) => {
      if (makeQsoKey(item) !== key && !(!item.stationCallsign && makeQsoBaseKey(item) === makeQsoBaseKey(qso))) return false;
      if (qso.contestLogId) return item.contestLogId === qso.contestLogId && !item.llotaActivityId;
      if (qso.contestLogName) return !item.contestLogId && !item.llotaActivityId && item.contestLogName === qso.contestLogName;
      return !item.contestLogId && !item.contestLogName && !item.llotaActivityId;
    });
    const trackedQSO: QSO = existing && !allowDuplicate && !qso.llotaActivityId
      ? {
          ...existing,
          ...qso,
          id: existing.id,
          email: qso.email || existing.email,
          whatsapp: qso.whatsapp || existing.whatsapp,
          whatsappRaw: qso.whatsappRaw || existing.whatsappRaw,
          whatsappUsername: qso.whatsappUsername || existing.whatsappUsername,
          telegram: qso.telegram || existing.telegram,
          notes: qso.notes || existing.notes,
          name: qso.name || existing.name,
          qslSent: Boolean(existing.qslSent || qso.qslSent),
          qslRcvd: Boolean(existing.qslRcvd || qso.qslRcvd),
        }
      : { ...qso };
    const updated = existing && !allowDuplicate && !qso.llotaActivityId
      ? qsos.map((item) => item.id === existing.id ? trackedQSO : item)
      : [trackedQSO, ...qsos];
    handleSaveQsos(updated);
    if (existing && !allowDuplicate) syncArchivedContestQsoUpdate(trackedQSO);
    // Las respuestas eQSL actualizan el libro local, pero no son un nuevo QSO/spot.
    // Solo el formulario de un contacto real puede publicar un spot compartido.
    if (publishSpot) void import('./components/LiveSpots').then(({ publishQsoSpot }) => publishQsoSpot(trackedQSO));
    // Cargar QSO y abrir la tarjeta son acciones distintas; la respuesta usa openEQSL=false.
    if (openEQSL) {
      setActiveEQSLOrigin('guardia');
      setActiveEQSLDeliveryMethod(null);
      setActiveEQSLQSO({ ...trackedQSO });
      // El botón "Guardar QSO y enviar eQSL" debe abrir explícitamente
      // el generador; actualizar el QSO por sí solo no monta el modal.
      setIsEQSLCardModalOpen(true);
    }
  };

  useEffect(() => {
    const saveSatelliteQso = (event: Event) => {
      const detail = (event as CustomEvent).detail || {};
      const callsign = String(detail.callsign || '').trim().toUpperCase();
      const stationCallsign = String(localStorage.getItem('user_callsign') || getUserCallsign() || DEFAULT_CALLSIGN).trim().toUpperCase();
      const validHamCall = (value: string) => /^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(?:[/][A-Z0-9]{1,5})?$/.test(value);
      const frequencyMHz = Number(String(detail.frequencyMHz || '').replace(',', '.'));
      const mode = String(detail.mode || '').trim().toUpperCase();
      const band = bandForFrequency(frequencyMHz);
      if (!validHamCall(callsign)) {
        window.dispatchEvent(new CustomEvent('logbook-qso-saved', { detail: { source: 'satellite', callsign, error: 'Ingresá un indicativo válido del corresponsal.' } }));
        return;
      }
      if (!validHamCall(stationCallsign)) {
        window.dispatchEvent(new CustomEvent('logbook-qso-saved', { detail: { source: 'satellite', callsign, error: 'No se encontró tu indicativo de radioaficionado para guardar el contacto.' } }));
        return;
      }
      if (!Number.isFinite(frequencyMHz) || frequencyMHz <= 0 || !band || !mode) {
        window.dispatchEvent(new CustomEvent('logbook-qso-saved', { detail: { source: 'satellite', callsign, error: 'Faltan frecuencia de transmisión, banda o modo válidos.' } }));
        return;
      }
      const now = getUtcNow();
      const qsoDate = String(detail.qsoDate || now.toISOString().slice(0, 10));
      const qsoTime = String(detail.qsoTime || now.toISOString().slice(11, 16));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(qsoDate) || !/^\d{2}:\d{2}$/.test(qsoTime)) {
        window.dispatchEvent(new CustomEvent('logbook-qso-saved', { detail: { source: 'satellite', callsign, error: 'La fecha o la hora UTC no son válidas.' } }));
        return;
      }
      const satelliteName = String(detail.satelliteName || 'Satélite').trim();
      const satelliteNorad = Number(detail.norad);
      const downlinkMHz = Number(String(detail.downlinkMHz || '').replace(',', '.'));
      const qso: QSO = {
        id: 'lb-satellite-' + now.getTime() + '-' + Math.random().toString(36).slice(2, 8),
        callsign,
        stationCallsign,
        date: qsoDate,
        time: qsoTime,
        band,
        frequency: frequencyMHz.toFixed(5).replace(/0+$/, '').replace(/\.$/, ''),
        mode,
        satelliteName,
        satelliteNorad: Number.isFinite(satelliteNorad) ? satelliteNorad : undefined,
        satelliteUplinkMHz: frequencyMHz,
        satelliteDownlinkMHz: Number.isFinite(downlinkMHz) && downlinkMHz > 0 ? downlinkMHz : undefined,
        rstSent: '59',
        rstRcvd: '59',
        email: '',
        notes: [
          'QSO vía satélite: ' + satelliteName,
          Number.isFinite(satelliteNorad) && satelliteNorad > 0 ? 'NORAD ' + satelliteNorad : '',
          'Uplink ' + frequencyMHz.toFixed(5) + ' MHz',
          Number.isFinite(downlinkMHz) && downlinkMHz > 0 ? 'Downlink ' + downlinkMHz.toFixed(5) + ' MHz' : '',
          String(detail.notes || '')
        ].filter(Boolean).join(' · '),
        qslSent: false,
        qslRcvd: false,
      };
      handleAddQSO(qso, false, false);
      void import('./components/LiveSpots').then(({ publishQsoSpot }) => {
        void publishQsoSpot(qso, 'SATELITAL');
      }).catch((error) => console.warn('No se pudo publicar el QSO satelital en Live Spot:', error));
      window.dispatchEvent(new CustomEvent('logbook-qso-saved', { detail: { source: 'satellite', callsign } }));
    };
    window.addEventListener('logbook-save-satellite-qso', saveSatelliteQso);
    return () => window.removeEventListener('logbook-save-satellite-qso', saveSatelliteQso);
  }, [handleAddQSO]);

  useEffect(() => {
    const saveRoomQso = (event: Event) => {
      const detail = (event as CustomEvent).detail || {};
      const callsign = String(detail.callsign || '').trim().toUpperCase();
      const validHamCall = (value: string) => /^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(?:[/][A-Z0-9]{1,5})?$/.test(value);
      if (detail.room !== 'ham' || !validHamCall(callsign)) {
        window.dispatchEvent(new CustomEvent('logbook-qso-saved', { detail: { callsign, error: 'Solo se pueden registrar aquí contactos válidos de Radioaficionados.' } }));
        return;
      }
      // La identidad activa de LB puede ser una SD o un alias de sala.
      // Para el campo STATION_CALLSIGN se usa primero la identidad del Libro de Guardia.
      const stationCandidates = [
        localStorage.getItem('user_callsign'),
        getUserCallsign(),
        detail.stationCallsign,
        DEFAULT_CALLSIGN,
      ].map((value) => String(value || '').trim().toUpperCase());
      const stationCallsign = stationCandidates.find(validHamCall) || '';
      if (!stationCallsign) {
        window.dispatchEvent(new CustomEvent('logbook-qso-saved', { detail: { callsign, error: 'No se encontró un indicativo de radioaficionado válido en tu Libro de Guardia.' } }));
        return;
      }
      const now = getUtcNow();
      const qso: QSO = {
        id: 'lb-room-' + now.getTime() + '-' + Math.random().toString(36).slice(2, 8),
        callsign,
        stationCallsign,
        date: now.toISOString().slice(0, 10),
        time: now.toISOString().slice(11, 16),
        band: '70cm',
        frequency: '432.200',
        mode: 'DIGITALVOICE',
        rstSent: '59',
        rstRcvd: '59',
        email: '',
        notes: 'Contacto realizado en LB MODULACION',
        qslSent: false,
        qslRcvd: false,
      };
      handleAddQSO(qso, false, true);
      // No informar éxito hasta comprobar que el QSO quedó en el archivo local.
      let saved = false;
      try {
        const stored = JSON.parse(localStorage.getItem('logbook_qsos') || '[]');
        saved = Array.isArray(stored) && stored.some((item: QSO) =>
          String(item.callsign || '').trim().toUpperCase() === callsign &&
          String(item.stationCallsign || '').trim().toUpperCase() === stationCallsign &&
          item.date === qso.date && item.time === qso.time &&
          item.band === '70cm' && item.frequency === '432.200' &&
          String(item.mode || '').trim().toUpperCase() === 'DIGITALVOICE'
        );
      } catch (error) {
        console.error('No se pudo verificar el QSO de LB en Archivo de log:', error);
      }
      window.dispatchEvent(new CustomEvent('logbook-qso-saved', {
        detail: saved
          ? { callsign }
          : { callsign, error: 'El contacto no pudo verificarse en Archivo de log. No se informó como guardado.' }
      }));
    };
    window.addEventListener('logbook-save-room-qso', saveRoomQso);
    return () => window.removeEventListener('logbook-save-room-qso', saveRoomQso);
  }, [handleAddQSO]);

  const syncArchivedContestQsoUpdate = (updatedQSO: QSO) => {
    let changed = false;
    const updatedLogs = contestLogs.map((log) => {
      if (!log.qsos?.some((q) => q.id === updatedQSO.id)) return log;
      changed = true;
      return { ...log, updatedAt: new Date().toISOString(), qsos: log.qsos.map((q) => q.id === updatedQSO.id ? { ...updatedQSO } : q) };
    });
    if (!changed) return;
    try {
      localStorage.setItem('logbook_contest_logs', JSON.stringify(updatedLogs));
      setContestLogs(updatedLogs);
    } catch (error) {
      console.error('No se pudo actualizar el QSO dentro del archivo del concurso:', error);
    }
  };

  const handleUpdateQSO = (updatedQSO: QSO) => {
    const previousQSO = qsos.find((q) => q.id === updatedQSO.id);
    const updated = qsos.map((q) => (q.id === updatedQSO.id ? updatedQSO : q));
    handleSaveQsos(updated);
    syncArchivedContestQsoUpdate(updatedQSO);
    if (previousQSO) {
      const notes = `${updatedQSO.notes || ''} ${updatedQSO.adifComment || ''} ${updatedQSO.adifNotes || ''}`;
      const source = /Importado desde LogBook FT8 Bridge|FT8-JTDX-Logbook/i.test(notes)
        ? 'FT8-JTDX-Logbook'
        : updatedQSO.satelliteName || /QSO vía satélite/i.test(notes)
          ? 'SATELITAL'
          : /LB MODULACION/i.test(notes)
            ? 'LB-COMUNICACION'
            : 'LOGBOOK';
      void import('./components/LiveSpots').then(({ syncEditedQsoSpot }) =>
        syncEditedQsoSpot(previousQSO, updatedQSO, source)
      ).catch((error) => console.warn('[LogBook] No se pudo sincronizar el QSO editado en Live Spot:', error));
      const token = localStorage.getItem('community_chat_identity_token') || '';
      if (token && updatedQSO.id) {
        const card = {
          from: String(updatedQSO.stationCallsign || localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase(),
          to: String(updatedQSO.callsign || '').trim().toUpperCase(),
          date: updatedQSO.date,
          time: updatedQSO.time,
          band: updatedQSO.band,
          frequency: updatedQSO.frequency,
          mode: updatedQSO.mode?.trim().toUpperCase() === 'VOI' ? 'DIGITALVOICE' : updatedQSO.mode,
          rstSent: updatedQSO.rstSent || '59',
          rstRcvd: updatedQSO.rstRcvd || '59',
          qth: localStorage.getItem('user_qth') || 'Argentina',
          grid: localStorage.getItem('user_grid') || 'GF05te',
          imageDataUrl: '',
          ...(updatedQSO.llotaReference ? { llotaReference: updatedQSO.llotaReference, llotaReferenceName: updatedQSO.llotaReferenceName || '' } : {}),
          ...(updatedQSO.sotaReference ? { sotaReference: updatedQSO.sotaReference, sotaReferenceName: updatedQSO.sotaReferenceName || '' } : {}),
          ...(updatedQSO.iotaReference ? { iotaReference: updatedQSO.iotaReference, iotaReferenceName: updatedQSO.iotaReferenceName || '' } : {}),
        };
        void fetch('/api/eqsl-share', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'x-identity-token': token, 'x-active-callsign': String(updatedQSO.stationCallsign || localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase() },
          body: JSON.stringify({ clientDeliveryId: updatedQSO.id, previousCard: {
            from: String(previousQSO.stationCallsign || localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase(),
            to: String(previousQSO.callsign || '').trim().toUpperCase(), date: previousQSO.date, time: previousQSO.time,
            band: previousQSO.band, frequency: previousQSO.frequency, mode: previousQSO.mode?.trim().toUpperCase() === 'VOI' ? 'DIGITALVOICE' : previousQSO.mode,
          }, card }),
        }).then(async (response) => {
          if (response.status === 404 || response.status === 409) return;
          if (!response.ok) throw new Error((await response.json()).error || 'No se pudo actualizar la tarjeta eQSL.');
        }).catch((error) => console.warn('[LogBook] No se pudo actualizar la tarjeta eQSL compartida:', error));
      }
    }
  };

  const syncArchivedSnapshotsAfterQsoDeletion = (ids: string[]) => {
    const idSet = new Set(ids);
    const nextContestLogs = contestLogs.map((log) => ({ ...log, updatedAt: new Date().toISOString(), qsos: log.qsos?.filter((q) => !idSet.has(q.id)) }));
    const nextLLOTALogs = llotaLogs.map((log) => ({ ...log, qsos: log.qsos.filter((q) => !idSet.has(q.id)) }));
    try {
      localStorage.setItem('logbook_contest_logs', JSON.stringify(nextContestLogs));
      localStorage.setItem('logbook_llota_activity_logs', JSON.stringify(nextLLOTALogs));
      setContestLogs(nextContestLogs);
      setLLOTALogs(nextLLOTALogs);
    } catch (error) {
      console.error('No se pudieron sincronizar los archivos después de borrar QSO:', error);
      window.alert('Los contactos se quitaron del Libro de Guardia, pero no se pudo actualizar algún archivo guardado. Revisá el almacenamiento local antes de continuar.');
    }
  };

  const handleDeleteQSO = (id: string) => {
    if (window.confirm('¿Seguro que deseás eliminar este contacto del libro de guardia?')) {
      handleSaveQsos(qsos.filter((q) => q.id !== id));
      syncArchivedSnapshotsAfterQsoDeletion([id]);
    }
  };

  const handleDeleteQSOs = (ids: string[]) => {
    if (!ids.length) return;
    if (window.confirm(`¿Eliminar definitivamente ${ids.length} QSO seleccionados? Esta acción no se puede deshacer.`)) {
      const idSet = new Set(ids);
      handleSaveQsos(qsos.filter((q) => !idSet.has(q.id)));
      syncArchivedSnapshotsAfterQsoDeletion(ids);
    }
  };

  const handleDeleteArchivedLog = (kind: 'contest' | 'llota', id: string) => {
    if (kind === 'llota') {
      const log = llotaLogs.find((item) => item.id === id);
      if (!log) return;
      const updatedLogs = llotaLogs.filter((item) => item.id !== id);
      try {
        localStorage.setItem('logbook_llota_activity_logs', JSON.stringify(updatedLogs));
        setLLOTALogs(updatedLogs);
        handleSaveQsos(qsos.filter((q) => q.llotaActivityId !== id));
      } catch (error) {
        console.error('No se pudo eliminar el archivo LLOTA:', error);
        window.alert('No se pudo actualizar el archivo LLOTA. No se confirmó la eliminación.');
      }
      return;
    }

    const log = contestLogs.find((item) => item.id === id);
    if (!log) return;
    const archivedIds = new Set((log.qsos || []).map((q) => q.id));
    const updatedQSOs = qsos.filter((q) => !archivedIds.has(q.id) && !(q.contestLogId === id || (!q.contestLogId && q.contestLogName === log.name)));
    const updatedLogs = contestLogs.filter((item) => item.id !== id);
    try {
      const ownerCallsign = (localStorage.getItem('logbook_contest_archive_owner') || '').trim().toUpperCase();
      const tombstoneKey = ownerCallsign ? `logbook_contest_log_tombstones_${ownerCallsign}` : 'logbook_contest_log_tombstones';
      const pendingDeletes = (() => { try { return JSON.parse(localStorage.getItem(tombstoneKey) || '[]') as string[]; } catch { return []; } })();
      localStorage.setItem(tombstoneKey, JSON.stringify([...new Set([...pendingDeletes, id])]));
      localStorage.setItem('logbook_contest_logs', JSON.stringify(updatedLogs));
      setContestLogs(updatedLogs);
      void syncContestArchives();
      handleSaveQsos(updatedQSOs);
      const nextLLOTALogs = llotaLogs.map((item) => ({ ...item, qsos: item.qsos.filter((q) => !archivedIds.has(q.id)) }));
      localStorage.setItem('logbook_llota_activity_logs', JSON.stringify(nextLLOTALogs));
      setLLOTALogs(nextLLOTALogs);
    } catch (error) {
      console.error('No se pudo eliminar el archivo del concurso:', error);
      window.alert('No se pudo actualizar el archivo. No se confirmó la eliminación.');
    }
  };

  const handleImportADIF = (importedQsos: QSO[]) => {
    // QRZ define duplicados por corresponsal, modo, banda y hora UTC cercana.
    // Se conserva SUBMODE para no confundir, por ejemplo, FT4 con FT8.
    const qsoUtcMinute = (q: QSO): number | null => {
      const dateParts = String(q.date || '').split('-').map(Number);
      const adifTime = String(q.adifTimeOn || '').trim();
      const timeParts = adifTime.match(/^\d{4}(?:\d{2})?$/)
        ? [Number(adifTime.slice(0, 2)), Number(adifTime.slice(2, 4)), Number(adifTime.slice(4, 6) || '0')]
        : String(q.time || '').split(':').map(Number);
      if (dateParts.length !== 3 || timeParts.length < 2 || [...dateParts, ...timeParts].some((n) => !Number.isFinite(n))) return null;
      const stamp = Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2], timeParts[0], timeParts[1], timeParts[2] || 0);
      return Number.isFinite(stamp) ? Math.floor(stamp / 60000) : null;
    };
    const isDuplicate = (candidate: QSO, existing: QSO): boolean => {
      if (candidate.callsign.trim().toUpperCase() !== existing.callsign.trim().toUpperCase()) return false;
      if (String(candidate.band || '').trim().toUpperCase() !== String(existing.band || '').trim().toUpperCase()) return false;
      const candidateMode = normalizeAdifModeSelection(candidate.mode, candidate.submode || '');
      const existingMode = normalizeAdifModeSelection(existing.mode, existing.submode || '');
      if ((candidateMode.mode || candidate.mode).toUpperCase() !== (existingMode.mode || existing.mode).toUpperCase()) return false;
      if (candidateMode.submode.toUpperCase() !== existingMode.submode.toUpperCase()) return false;
      const stationA = String(candidate.stationCallsign || '').trim().toUpperCase();
      const stationB = String(existing.stationCallsign || '').trim().toUpperCase();
      if (stationA && stationB && stationA !== stationB) return false;
      const minuteA = qsoUtcMinute(candidate);
      const minuteB = qsoUtcMinute(existing);
      if (minuteA !== null && minuteB !== null) return Math.abs(minuteA - minuteB) <= 30;
      return candidate.date === existing.date && (candidate.adifTimeOn || candidate.time) === (existing.adifTimeOn || existing.time);
    };
    const accepted: QSO[] = [];
    let duplicateCount = 0;
    for (const candidate of importedQsos) {
      if (qsos.some((existing) => isDuplicate(candidate, existing)) || accepted.some((existing) => isDuplicate(candidate, existing))) {
        duplicateCount += 1;
      } else {
        accepted.push(candidate);
      }
    }
    if (accepted.length === 0) {
      window.alert('La importación terminó: no se agregaron contactos porque todos ya estaban registrados.');
      return;
    }
    handleSaveQsos([...accepted, ...qsos]);
    void import('./components/LiveSpots').then(({ publishQsoSpots }) => {
      void publishQsoSpots(importedQsos.map((qso) => ({ qso, source: 'ADIF-IMPORT' })));
    }).catch((error) => console.warn('No se pudieron publicar los QSOs importados desde ADIF en Live Spot:', error));
    window.alert(`Importación completada: ${accepted.length} QSO(s) nuevos; se omitieron ${duplicateCount} duplicado(s).`);
  };

  const handleSettingsUpdated = () => {
    setRefreshKey((k) => k + 1);
  };

  const handleOpenReplyForQSO = (qso: QSO) => {
    const myCurrentCall = getUserCallsign() || DEFAULT_CALLSIGN;
    setReplyData({
      replyToCall: qso.callsign,
      myCall: /11\s*metros|11m|27\s*mhz|banda ciudadana|\bcb\b/i.test(String(qso.band || '')) ? (qso.stationCallsign || localStorage.getItem('cb_station_callsign') || myCurrentCall) : myCurrentCall,
      date: qso.date,
      time: qso.time,
      band: qso.band,
      frequency: qso.frequency,
      mode: qso.mode?.trim().toUpperCase() === 'VOI' ? 'DIGITALVOICE' : qso.mode,
      submode: qso.submode,
      rst: qso.rstRcvd || '59',
      email: qso.email,
      whatsapp: qso.whatsapp,
      whatsappUsername: qso.whatsappUsername,
      telegram: qso.telegram,
    });
    setIsReplyModalOpen(true);
  };

  const handleOpenSendEQSLEmailForQSO = (qso: QSO) => {
    const myCurrentCall = getUserCallsign() || DEFAULT_CALLSIGN;
    setSendEQSLData({
      replyToCall: qso.callsign,
      myCall: /11\s*metros|11m|27\s*mhz|banda ciudadana|\bcb\b/i.test(String(qso.band || '')) ? (qso.stationCallsign || localStorage.getItem('cb_station_callsign') || myCurrentCall) : myCurrentCall,
      date: qso.date,
      time: qso.time,
      band: qso.band,
      frequency: qso.frequency,
      mode: qso.mode,
      rst: qso.rstSent || '59',
      rstSent: qso.rstSent || '59',
      rstRcvd: qso.rstRcvd || '59',
      email: qso.email || '',
    });
    setIsSendEQSLModalOpen(true);
  };

  const handleOpenManualReply = () => {
    const myCurrentCall = getUserCallsign() || DEFAULT_CALLSIGN;
    setReplyData({
      replyToCall: '',
      myCall: myCurrentCall,
      date: new Date().toISOString().slice(0, 10),
      time: '12:00',
      band: '40m',
      frequency: '7.120',
      mode: 'SSB',
      rst: '59',
    });
    setIsReplyModalOpen(true);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-sky-100 via-white to-cyan-100 text-slate-900 flex flex-col font-sans selection:bg-amber-300 selection:text-slate-950">
      {/* Encabezado con reloj UTC, botón de WhatsApp y accesos */}
      <Header
        onOpenSettings={handleOpenSettings}
        onOpenReplyModal={handleOpenManualReply}
      />

      <GridLocatorReminder />

      {/* Contenido Principal */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
        <div className="mb-3 flex items-center justify-between gap-2">
          <button type="button" onClick={() => setOnlineRosterOpen(true)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-emerald-400/60 bg-emerald-950 px-3 py-2 text-xs font-bold text-emerald-100 shadow-sm hover:bg-emerald-900 focus:outline-none focus:ring-2 focus:ring-emerald-300" aria-label="Ver todos los usuarios conectados">
            <Users className="h-4 w-4" /> Usuarios en línea <span className="rounded-full bg-emerald-400 px-2 py-0.5 text-xs font-black text-emerald-950">{visibleOnlineOperators.length}</span>
          </button>
          <div className="min-w-0 flex-1">
            <LogBookAssistant section="Inicio" />
          </div>
        </div>
        {onlineRosterOpen && <div className="fixed inset-0 z-[10030] flex items-center justify-center bg-slate-950/75 p-4" role="dialog" aria-modal="true" aria-labelledby="online-roster-title">
          <section className="max-h-[80vh] w-full max-w-md overflow-hidden rounded-2xl border border-emerald-400/40 bg-slate-900 text-white shadow-2xl">
            <header className="flex items-center justify-between border-b border-slate-700 px-4 py-3">
              <div><h2 id="online-roster-title" className="font-black">Usuarios en línea</h2><p className="text-xs text-slate-300">{visibleOnlineOperators.length} conectados · Radioaficionados y 11 metros</p></div>
              <button type="button" onClick={() => setOnlineRosterOpen(false)} className="rounded-lg p-2 hover:bg-slate-800" aria-label="Cerrar"><X className="h-5 w-5" /></button>
            </header>
            <div className="max-h-[65vh] overflow-y-auto p-3">
              {visibleOnlineOperators.length ? <ul className="space-y-2">{visibleOnlineOperators.map((user) => <li key={user.room + ':' + user.callsign} className="flex items-center justify-between rounded-lg border border-slate-700 bg-slate-800 px-3 py-2">
                <button type="button" onClick={() => { setOnlineRosterOpen(false); openUserProfile(user.callsign); }} className="cursor-pointer font-mono font-bold underline-offset-2 hover:underline focus:outline-none focus:ring-2 focus:ring-emerald-400 rounded-sm" aria-label={'Ver perfil público de '+user.callsign} title={'Ver perfil público de '+user.callsign}>{user.callsign}</button><span className={user.room === '11m' ? 'rounded-full bg-emerald-900 px-2 py-1 text-[10px] font-bold text-emerald-200' : 'rounded-full bg-sky-900 px-2 py-1 text-[10px] font-bold text-sky-200'}>{user.room === '11m' ? '11 METROS' : 'RADIOAFICIONADO'}</span>
              </li>)}</ul> : <p className="py-8 text-center text-sm text-slate-300">{onlineIdentityTypesReady ? 'No hay usuarios conectados en este momento.' : 'Cargando las identidades de esta cuenta…'}</p>}
            </div>
          </section>
        </div>}
        <div className="mb-3 grid grid-cols-2 gap-2">
          <details className="group relative min-w-0">
            <summary className="inline-flex min-h-11 w-full cursor-pointer list-none items-center justify-center gap-2 rounded-lg border border-cyan-300 bg-gradient-to-r from-cyan-950 via-sky-900 to-blue-900 px-2 py-2 text-center text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-cyan-300">
              <Waves className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>LLOTA OFICIAL</span>
              <span className="text-xs transition-transform group-open:rotate-180" aria-hidden="true">▾</span>
            </summary>
            <div className="absolute left-0 top-full z-30 mt-2 flex min-w-56 flex-col gap-1 rounded-xl border border-cyan-300/40 bg-slate-950 p-2 text-white shadow-xl">
              <a href="https://llota.app/" target="_blank" rel="noopener noreferrer" className="flex items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold transition hover:bg-white/10">
                Abrir sitio oficial <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
              <a href="https://chat.whatsapp.com/CsQnKXyA49CD5zeyLsKNEN?s=cl&p=a&mlu=4&ilr=4" target="_blank" rel="noopener noreferrer" className="flex items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold text-green-300 transition hover:bg-white/10">
                Unirse al grupo oficial de WhatsApp <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
              <a href="https://llota.app/referencias.html" target="_blank" rel="noopener noreferrer" className="flex items-center justify-between rounded-lg px-3 py-2 text-sm transition hover:bg-white/10">
                Ver referencias oficiales <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          </details>
          <details className="group relative min-w-0">
            <summary className="inline-flex min-h-11 w-full cursor-pointer list-none items-center justify-center gap-1.5 rounded-lg border border-cyan-300 bg-gradient-to-r from-cyan-950 via-sky-900 to-blue-900 px-2 py-2 text-center text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-cyan-300">
              <RadioTower className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>PREFIJOS Y DIVISIONES DX</span>
              <span className="text-xs transition-transform group-open:rotate-180" aria-hidden="true">▾</span>
            </summary>
            <div className="absolute right-0 top-full z-30 mt-2 flex min-w-56 flex-col gap-1 rounded-xl border border-cyan-300/40 bg-slate-950 p-2 text-white shadow-xl">
              <button type="button" onClick={() => openRadioPrefixLookup('ham')} className="flex items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-semibold transition hover:bg-white/10">
                Prefijos de radioaficionado <span className="text-cyan-300">→</span>
              </button>
              <button type="button" onClick={() => openRadioPrefixLookup('11m')} className="flex items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-semibold transition hover:bg-white/10">
                Divisiones de 11 metros <span className="text-emerald-300">→</span>
              </button>
            </div>
          </details>
        </div>
        <RadioPrefixLookup />
        <PendingEqslDeliveries />
        <DeferredMount activateOnHash="ft8-bridge-panel"><NewQSOForm
          ft8BridgePanel={<Ft8BridgePanel onImportQsos={handleImportBridgeQsos} />}
          onAddQSO={handleAddQSO}
          onFinishContest={handleFinishContest}
          contestLogs={contestLogs}
          onFinishLLOTA={handleFinishLLOTA}
          hasDuplicateQSO={(candidate) => qsos.some(q => q.llotaActivityId === candidate.llotaActivityId && q.callsign.trim().toUpperCase() === candidate.callsign.trim().toUpperCase() && q.date === candidate.date && q.time === candidate.time && q.frequency === candidate.frequency && q.mode === candidate.mode && String(q.submode || '') === String(candidate.submode || ''))}
          contestQsos={qsos}
          allQsos={qsos}
        >
          <div data-assistant-target="log-archive">
          <DeferredMount><LiveLog
            qsos={qsos}
            contestLogs={contestLogs}
            llotaLogs={llotaLogs}
            onUpdateQSO={handleUpdateQSO}
            onDeleteQSO={handleDeleteQSO}
            onDeleteQSOs={handleDeleteQSOs}
            onDeleteArchivedLog={handleDeleteArchivedLog}
            onOpenEQSL={(qso, method) => {
              // Clonar el QSO fuerza una actualización incluso si la fila conserva
              // la misma referencia; abrir el modal es independiente del método.
              setActiveEQSLOrigin('archivo');
              setActiveEQSLDeliveryMethod(method || qso.eqslDeliveryMethod || null);
              setActiveEQSLQSO({ ...qso });
              setIsEQSLCardModalOpen(true);
            }}
            onImportADIF={handleImportADIF}
            onSendEQSLEmail={(qso) => {
              setActiveEQSLOrigin('archivo');
              setActiveEQSLDeliveryMethod('email');
              setActiveEQSLQSO({ ...qso });
              setIsEQSLCardModalOpen(true);
            }}
          /></DeferredMount>
          </div>
        </NewQSOForm></DeferredMount>

        <div className={`grid grid-cols-1 gap-2 mb-3 ${privateMessagesExpanded ? "" : "sm:grid-cols-2"}`}>
          <div className={privateMessagesExpanded ? "hidden" : "min-w-0"}><DeferredMount><EQSLMailbox /></DeferredMount></div>
          <div className="min-w-0"><PrivateMessages /></div>
        </div>

        <DeferredMount><LBComunica /></DeferredMount>
        <CommunityChat />

        <DeferredMount><LiveSpots /></DeferredMount>

        <DeferredMount><EventsAndContests /></DeferredMount>

        <DeferredMount><DistanceCalculator /></DeferredMount>

        <DeferredMount activateOnHash="satelital"><SatelliteCenter /></DeferredMount>

        <DeferredMount><MorseDecoder /></DeferredMount>

        <DeferredMount><SDRSmart /></DeferredMount>

        {/* Formulario de Nuevo QSO (con precarga de banda, fecha, hora y modo) */}

        {/* Los últimos apartados usan el mismo contenedor y alineación que el resto. */}
        <DeferredMount><PropagationReport /></DeferredMount>
        <DeferredMount><PatentGenerator /></DeferredMount>
        <DeferredMount><UserDirectory /></DeferredMount>
      </main>
      <UserPublicProfile />

      {/* Pie de página al final de la aplicación. */}
      <Footer />

      {/* Modales */}
      {/* Modal de Configuración General */}
      {isSettingsModalOpen && <Suspense fallback={null}><UserSettingsModal
        isOpen={isSettingsModalOpen}
        onClose={handleCloseSettings}
        onUpdate={handleSettingsUpdated}
      /></Suspense>}

      {/* Modal de Tarjeta eQSL Express */}
      {isEQSLCardModalOpen && activeEQSLQSO && <Suspense fallback={<div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 text-white">Abriendo generador eQSL…</div>}><EQSLCardModal
        isOpen={isEQSLCardModalOpen}
        qso={activeEQSLQSO}
        origin={activeEQSLOrigin}
        deliveryMethod={activeEQSLDeliveryMethod}
        onMarkSent={(sentQso) => handleUpdateQSO(sentQso)}
        onClose={() => {
          setIsEQSLCardModalOpen(false);
          setActiveEQSLQSO(null);
          setActiveEQSLDeliveryMethod(null);
        }}
      /></Suspense>}

      {/* Modal independiente para enviar una eQSL nueva desde el Libro de Guardia */}
      {isSendEQSLModalOpen && <Suspense fallback={null}><ReplyEQSLModal
        isOpen={isSendEQSLModalOpen}
        purpose="send"
        initialData={sendEQSLData}
        onClose={() => {
          setIsSendEQSLModalOpen(false);
          setSendEQSLData(null);
        }}
      /></Suspense>}

      {/* Modal de Responder con eQSL */}
      {isReplyModalOpen && <Suspense fallback={null}><ReplyEQSLModal
        isOpen={isReplyModalOpen}
        initialData={replyData}
        onClose={() => {
          setIsReplyModalOpen(false);
          setReplyData(null);
        }}
        onSaveQSO={(qso) => handleAddQSO(qso, false, false)}
      /></Suspense>}


    </div>
  );
}

export default function App() {
  // Recuperar la posición de trabajo después de una actualización solicitada
  // por el usuario. Las preferencias y datos siguen en sus almacenes habituales.
  useEffect(() => {
    const storageKey = 'logbook_update_restore_v1';
    let raw = '';
    try { raw = sessionStorage.getItem(storageKey) || ''; } catch { return; }
    if (!raw) return;
    let snapshot: { scrollY?: number; expandedSections?: string[]; openDetails?: number[]; focusId?: string } | null = null;
    try { snapshot = JSON.parse(raw); } catch { sessionStorage.removeItem(storageKey); return; }
    if (!snapshot) return;
    let attempts = 0;
    const restore = () => {
      attempts += 1;
      const toggles = Array.from(document.querySelectorAll<HTMLElement>('.lb-main-section-toggle[aria-expanded]'));
      const missing = (snapshot?.expandedSections || []).filter((label) => {
        const toggle = toggles.find((item) => (item.textContent || '').replace(/\s+/g, ' ').trim() === label);
        if (!toggle) return true;
        if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
        return false;
      });
      const details = Array.from(document.querySelectorAll<HTMLDetailsElement>('details'));
      (snapshot?.openDetails || []).forEach((index) => { if (details[index]) details[index].open = true; });
      if (snapshot?.focusId) {
        const target = document.getElementById(snapshot.focusId);
        if (target instanceof HTMLElement) target.focus({ preventScroll: true });
      }
      if (attempts < 8 && missing.length) {
        window.setTimeout(restore, 250);
        return;
      }
      window.setTimeout(() => {
        window.scrollTo({ top: Math.max(0, Number(snapshot?.scrollY) || 0), behavior: 'auto' });
        try { sessionStorage.removeItem(storageKey); } catch { /* sesión privada */ }
      }, 500);
    };
    window.setTimeout(restore, 350);
  }, []);

  // Al volver de segundo plano o recuperar Internet, avisar a los módulos
  // para que consulten de nuevo los datos persistidos en el servidor.
  useEffect(() => {
    let wasHidden = document.hidden;
    const notifyResume = () => {
      if (document.hidden) { wasHidden = true; return; }
      if (wasHidden) {
        wasHidden = false;
        window.dispatchEvent(new CustomEvent('logbook-app-resumed'));
      }
    };
    const onOnline = () => window.dispatchEvent(new CustomEvent('logbook-app-resumed'));
    document.addEventListener('visibilitychange', notifyResume);
    window.addEventListener('pageshow', notifyResume);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', notifyResume);
      window.removeEventListener('pageshow', notifyResume);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Al abrir un apartado, llevar su encabezado al borde superior de la zona visible.
  // Así la cabecera general deja de ocupar la pantalla y el contenido queda a mano.
  // No se cambia el foco ni se fuerza el teclado; el operador conserva el control.
  useEffect(() => {
    const alignOpenedSectionToTop = (event: MouseEvent) => {
      const toggle = (event.target as Element | null)?.closest<HTMLElement>('.lb-main-section-toggle[aria-expanded]');
      if (!toggle) return;
      window.setTimeout(() => {
        if (!toggle.isConnected || toggle.getAttribute('aria-expanded') !== 'true') return;
        const top = window.scrollY + toggle.getBoundingClientRect().top - 12;
        window.scrollTo({
          top: Math.max(0, top),
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        });
      }, 180);
    };
    document.addEventListener('click', alignOpenedSectionToTop, true);
    return () => document.removeEventListener('click', alignOpenedSectionToTop, true);
  }, []);

  useEffect(() => startAutomaticUiTranslation(), []);
  // Las páginas de eQSL compartidas también conservan al usuario dentro de LogBook
  // cuando pulsa Atrás: se vuelve a Inicio en lugar de abandonar el sitio.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('e') && !params.has('view_eqsl')) return;
    window.history.pushState({ logbookSharedEqsl: true }, '', window.location.href);
    const returnHomeOnBack = () => window.location.replace('/');
    window.addEventListener('popstate', returnHomeOnBack);
    return () => window.removeEventListener('popstate', returnHomeOnBack);
  }, []);
  // Si la última operación fue responder una eQSL, la próxima entrada debe empezar
  // en Inicio, incluso si el navegador vuelve a abrir un enlace antiguo.
  const returningAfterReply = localStorage.getItem('logbook_return_home_after_reply') === '1';
  if (returningAfterReply) {
    localStorage.removeItem('logbook_return_home_after_reply');
    if (window.location.pathname !== '/' || window.location.search || window.location.hash) {
      window.history.replaceState({}, '', '/');
    }
  }

  if (window.location.pathname.replace(/\/+$/, '') === '/ft8-bridge') return <Suspense fallback={<div className="min-h-screen" aria-label="Cargando FT8 Bridge" />}><Ft8BridgeOnboardingPage /></Suspense>;
  const sharedParams = new URLSearchParams(window.location.search);
  if (sharedParams.has('patent')) return <Suspense fallback={null}><PatentSharePage /></Suspense>;
  if (sharedParams.has('patentDownloaded')) return <Suspense fallback={null}><PatentDownloadedPage /></Suspense>;
  if (!returningAfterReply && (sharedParams.has('e') || sharedParams.has('view_eqsl'))) return <Suspense fallback={null}><EQSLViewErrorBoundary><ReceivedEQSLPage /></EQSLViewErrorBoundary></Suspense>;
  return <InitialSdValidation><MainApp /></InitialSdValidation>;
}
