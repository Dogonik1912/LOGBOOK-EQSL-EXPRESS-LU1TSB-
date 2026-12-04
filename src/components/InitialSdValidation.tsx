import React, { useEffect, useRef, useState } from 'react';
import { LocateFixed, MapPin, Search } from 'lucide-react';
import { isValidMaidenheadLocator } from '../services/dxDistance';
import { loadLeaflet } from '../services/leaflet';
import { supabase } from '../services/supabaseClient';
import { getLocalizedWelcome, getRecipientLanguage } from '../services/appLanguage';


function gridPointToMaidenhead(latitude: number, longitude: number): string | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  const lon = Math.min(179.999999, Math.max(-180, longitude)) + 180;
  const lat = Math.min(89.999999, Math.max(-90, latitude)) + 90;
  const fieldLon = Math.floor(lon / 20), fieldLat = Math.floor(lat / 10);
  const remainderLon = lon - fieldLon * 20, remainderLat = lat - fieldLat * 10;
  const squareLon = Math.floor(remainderLon / 2), squareLat = Math.floor(remainderLat);
  const subLon = Math.min(23, Math.floor(((remainderLon - squareLon * 2) / 2) * 24));
  const subLat = Math.min(23, Math.floor((remainderLat - squareLat) * 24));
  return String.fromCharCode(65 + fieldLon, 65 + fieldLat) + String(squareLon) + String(squareLat) + String.fromCharCode(65 + subLon, 65 + subLat).toUpperCase();
}

const IDENTITY_DB_NAME = 'logbook-identity-backup';
const IDENTITY_STORE_NAME = 'identity';

type SavedIdentity = { callsign: string; token: string; validated: true };

const openIdentityDb = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
  if (!('indexedDB' in window)) { reject(new Error('IndexedDB no disponible')); return; }
  const request = indexedDB.open(IDENTITY_DB_NAME, 1);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains(IDENTITY_STORE_NAME)) db.createObjectStore(IDENTITY_STORE_NAME);
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('No se pudo abrir el respaldo local'));
});

const saveIdentityBackup = async (identity: SavedIdentity) => {
  const db = await openIdentityDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDENTITY_STORE_NAME, 'readwrite');
    tx.objectStore(IDENTITY_STORE_NAME).put(identity, 'current');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('No se pudo guardar el respaldo'));
    tx.onabort = () => reject(tx.error || new Error('Se canceló el respaldo'));
  });
  db.close();
};

const loadIdentityBackup = async (): Promise<SavedIdentity | null> => {
  try {
    const db = await openIdentityDb();
    const result = await new Promise<SavedIdentity | null>((resolve, reject) => {
      const request = db.transaction(IDENTITY_STORE_NAME, 'readonly').objectStore(IDENTITY_STORE_NAME).get('current');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('No se pudo leer el respaldo'));
    });
    db.close();
    return result;
  } catch {
    return null;
  }
};

const IDENTITY_COOKIE_NAME = 'logbook_identity_backup';

const readIdentityCookie = (): SavedIdentity | null => {
  try {
    const prefix = IDENTITY_COOKIE_NAME + '=';
    const item = document.cookie.split('; ').find((entry) => entry.startsWith(prefix));
    if (!item) return null;
    const parsed = JSON.parse(decodeURIComponent(item.slice(prefix.length))) as SavedIdentity;
    return parsed?.validated === true && parsed.callsign?.trim() && parsed.token?.trim() ? parsed : null;
  } catch {
    return null;
  }
};

const saveIdentityCookie = (identity: SavedIdentity): boolean => {
  try {
    const value = encodeURIComponent(JSON.stringify(identity));
    document.cookie = IDENTITY_COOKIE_NAME + '=' + value + '; Max-Age=31536000; Path=/; SameSite=Lax; Secure';
    const saved = readIdentityCookie();
    return Boolean(saved && saved.callsign === identity.callsign && saved.token === identity.token);
  } catch {
    return false;
  }
};

const loadSavedIdentity = async (): Promise<{ callsign: string; token: string }> => {
  // Reconcile every first-party store against the server. A stale IndexedDB
  // token must not hide a newer cookie/localStorage token after device recovery.
  const candidates: SavedIdentity[] = [];
  try {
    const callsign = (localStorage.getItem('community_chat_sd') || localStorage.getItem('user_callsign') || '').trim().toUpperCase();
    const token = (localStorage.getItem('community_chat_identity_token') || '').trim();
    if (token) candidates.push({ callsign, token, validated: true });
  } catch { /* Other stores may still contain the identity. */ }

  const backup = await loadIdentityBackup();
  if (backup?.validated && backup.token?.trim()) candidates.push(backup);
  const cookie = readIdentityCookie();
  if (cookie?.token?.trim()) candidates.push(cookie);

  const unique = candidates.filter((candidate, index, all) =>
    candidate.token && all.findIndex((item) => item.token === candidate.token) === index
  );

  if (supabase && navigator.onLine) {
    for (const candidate of unique) {
      try {
        const { data, error } = await supabase.rpc('resolve_community_callsign', { p_token: candidate.token });
        const resolved = !error && typeof data === 'string' ? data.trim().toUpperCase() : '';
        if (!resolved) continue;
        try { await persistIdentity(resolved, candidate.token); } catch (storageError) {
          console.warn('No se pudo sincronizar una copia de la identidad recuperada:', storageError);
        }
        return { callsign: resolved, token: candidate.token };
      } catch {
        // A temporary network failure must not erase or invalidate local identity.
        break;
      }
    }
  }

  // Offline or temporary server failure: retain the best locally stored identity.
  const fallback = unique.find((candidate) => candidate.callsign?.trim()) || unique[0];
  if (fallback) {
    return { callsign: (fallback.callsign || '').trim().toUpperCase(), token: fallback.token.trim() };
  }
  return { callsign: '', token: '' };
};

const clearSavedIdentity = async (token: string) => {
  try {
    if (localStorage.getItem('community_chat_identity_token') === token) {
      localStorage.removeItem('community_chat_identity_token');
      localStorage.removeItem('community_chat_sd');
      localStorage.removeItem('user_callsign');
      localStorage.removeItem('logbook_sd_validated');
    }
    if (localStorage.getItem('logbook_recovery_pending_token') === token) {
      localStorage.removeItem('logbook_recovery_pending_token');
    }
  } catch { /* Continue clearing matching backups. */ }

  try {
    if (readIdentityCookie()?.token === token) {
      document.cookie = IDENTITY_COOKIE_NAME + '=; Max-Age=0; Path=/; SameSite=Lax; Secure';
    }
  } catch { /* Ignore cookie cleanup failures. */ }

  try {
    const db = await openIdentityDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDENTITY_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDENTITY_STORE_NAME);
      const request = store.get('current');
      request.onsuccess = () => {
        if (request.result?.token === token) store.delete('current');
      };
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => resolve();
    });
    db.close();
  } catch { /* A stale backup will be ignored by server-side token resolution. */ }
};

export const persistIdentity = async (callsign: string, token: string, requireIndependentBackup = false) => {
  // Keep two durable browser-side copies. Some Android browser configurations
  // deny localStorage; the first-party cookie is an independent fallback.
  try {
    if (navigator.storage?.persist) await navigator.storage.persist();
  } catch { /* The browser may decline; verify actual backups below. */ }
  const identity: SavedIdentity = { callsign, token, validated: true };
  let indexedDbSaved = false;
  try {
    await saveIdentityBackup(identity);
    const check = await loadIdentityBackup();
    indexedDbSaved = Boolean(check?.validated && check.callsign === callsign && check.token === token);
  } catch (error) {
    console.warn('No se pudo guardar la identidad en IndexedDB:', error);
  }
  const cookieSaved = saveIdentityCookie(identity);
  let localStorageSaved = false;
  try {
    localStorage.setItem('community_chat_sd', callsign);
    localStorage.setItem('user_callsign', callsign);
    localStorage.setItem('community_chat_identity_token', token);
    localStorage.setItem('logbook_sd_validated', '1');
    localStorageSaved =
      localStorage.getItem('community_chat_sd') === callsign &&
      localStorage.getItem('community_chat_identity_token') === token &&
      localStorage.getItem('logbook_sd_validated') === '1';
  } catch (error) {
    console.warn('localStorage no está disponible; se conserva el respaldo persistente alternativo:', error);
  }
  // localStorage is a valid browser-persistent fallback too. Some Android
  // WebViews block IndexedDB and Secure cookies while still allowing it.
  if (!indexedDbSaved && !cookieSaved && !localStorageSaved) {
    throw new Error('El navegador no confirmó ningún almacenamiento persistente para la identidad.');
  }
  if (requireIndependentBackup && !indexedDbSaved && !cookieSaved) {
    throw new Error('La recuperación requiere un respaldo independiente en IndexedDB o cookie segura. El navegador no confirmó ese respaldo.');
  }
};

export const verifyRecoveryStorage = async (): Promise<boolean> => {
  try {
    if (navigator.storage?.persist) await navigator.storage.persist();
  } catch { /* Continue with explicit read/write verification. */ }

  let indexedDbReady = false;
  try {
    const db = await openIdentityDb();
    indexedDbReady = await new Promise<boolean>((resolve) => {
      const tx = db.transaction(IDENTITY_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDENTITY_STORE_NAME);
      const probeKey = '__logbook_recovery_storage_probe__';
      store.put({ probe: true }, probeKey);
      const read = store.get(probeKey);
      let verified = false;
      read.onsuccess = () => { verified = Boolean(read.result?.probe === true); };
      tx.oncomplete = () => {
        const cleanup = db.transaction(IDENTITY_STORE_NAME, 'readwrite');
        cleanup.objectStore(IDENTITY_STORE_NAME).delete(probeKey);
        cleanup.oncomplete = () => { db.close(); resolve(verified); };
        cleanup.onerror = () => { db.close(); resolve(false); };
      };
      tx.onerror = tx.onabort = () => { db.close(); resolve(false); };
    });
  } catch { indexedDbReady = false; }

  let cookieReady = false;
  try {
    const probeName = 'logbook_recovery_storage_probe';
    document.cookie = probeName + '=1; Max-Age=60; Path=/; SameSite=Lax; Secure';
    cookieReady = document.cookie.split('; ').some((entry) => entry === probeName + '=1');
    document.cookie = probeName + '=; Max-Age=0; Path=/; SameSite=Lax; Secure';
  } catch { cookieReady = false; }

  let pendingTokenReady = false;
  try {
    const pending = localStorage.getItem('logbook_recovery_pending_token');
    pendingTokenReady = Boolean(pending && pending === localStorage.getItem('logbook_recovery_pending_token'));
  } catch { pendingTokenReady = false; }

  return pendingTokenReady && (indexedDbReady || cookieReady);
};

/**
 * Initial one-time SD identity check. Existing devices with a saved community
 * identity are grandfathered in; new identities are registered server-side.
 */
export const InitialSdValidation: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [required, setRequired] = useState(false);
  const [assistantStep, setAssistantStep] = useState<'intro' | 'register'>('register');
  const [installAssistant, setInstallAssistant] = useState(false);
  const [profileAssistant, setProfileAssistant] = useState(false);
  const [profileThenInstall, setProfileThenInstall] = useState(false);
  const [profileGrid, setProfileGrid] = useState('');
  const [profilePlaceQuery, setProfilePlaceQuery] = useState('');
  const [profilePlaceResults, setProfilePlaceResults] = useState<Array<{ name: string; lat: number; lon: number }>>([]);
  const [profilePlaceBusy, setProfilePlaceBusy] = useState(false);
  const [profileMapLoading, setProfileMapLoading] = useState(false);
  const [profileLocationHelpOpen, setProfileLocationHelpOpen] = useState(false);
  const profileMapRef = useRef<HTMLDivElement>(null);
  const profileMapInstanceRef = useRef<any>(null);
  const profileMapMarkerRef = useRef<any>(null);
  const [profileQra, setProfileQra] = useState('');
  const [profileGpsBusy, setProfileGpsBusy] = useState(false);
  const [profileSaveBusy, setProfileSaveBusy] = useState(false);
  const [profileQraBusy, setProfileQraBusy] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [installPromptEvent, setInstallPromptEvent] = useState<any>(null);
  const [callsign, setCallsign] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [deviceLimit, setDeviceLimit] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [blockCheckFailed, setBlockCheckFailed] = useState(false);
  const [identityNotice, setIdentityNotice] = useState('');
  // Mostrar directamente el campo SD y permitir continuar sin exigir un paso previo de selección.
  const [helpChoice, setHelpChoice] = useState<'radio' | 'other' | null>('radio');
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [reportMode, setReportMode] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportStatus, setReportStatus] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [welcome, setWelcome] = useState<{ callsign: string; name: string; language: ReturnType<typeof getRecipientLanguage> } | null>(null);

  useEffect(() => {
    const captureInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPromptEvent(event as any);
    };
    const installed = () => {
      setInstallPromptEvent(null);
      if (localStorage.getItem('logbook_install_assistant_pending') === '1') finishInstallAssistant();
    };
    window.addEventListener('beforeinstallprompt', captureInstallPrompt);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('beforeinstallprompt', captureInstallPrompt);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);

  const finishInstallAssistant = () => {
    try {
      localStorage.removeItem('logbook_install_assistant_pending');
      localStorage.setItem('logbook_install_assistant_done', '1');
    } catch { /* La identidad ya quedó guardada; el asistente no debe bloquear el acceso. */ }
    setInstallAssistant(false);
    const finalCallsign = (localStorage.getItem('community_chat_sd') || localStorage.getItem('user_callsign') || callsign).trim().toUpperCase();
    const holderName = (localStorage.getItem('radio_license_holder_name') || '').trim();
    setWelcome({ callsign: finalCallsign, name: holderName, language: getRecipientLanguage(undefined, finalCallsign) });
  };

  const handleInstallNow = async () => {
    if (!installPromptEvent) return;
    try {
      await installPromptEvent.prompt();
      const choice = await installPromptEvent.userChoice;
      setInstallPromptEvent(null);
      if (choice?.outcome === 'accepted') finishInstallAssistant();
    } catch (installError) {
      console.warn('No se pudo abrir el diálogo de instalación:', installError);
    }
  };

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      // Always reconcile localStorage with the durable IndexedDB/cookie backup
      // before deciding whether this device is registered. A stale fast-path marker
      // must never bypass a newer identity written during device recovery.
      const savedIdentity = await loadSavedIdentity();
      const savedCall = savedIdentity.callsign;
      let token = savedIdentity.token;

      // Una identidad ya validada permite abrir el Libro de Guardia sin conexión.
      // La comprobación de restricciones se reintenta al recuperar internet.
      if (savedCall && !navigator.onLine) {
        if (active) {
          setCallsign(savedCall);
          setIdentityNotice('Estás sin conexión. El Libro de Guardia y tus QSO guardados siguen disponibles en este dispositivo. La comprobación de restricciones y los servicios en línea se reanudarán al recuperar internet.');
          setReady(true);
        }
        return;
      }

      // Una SD guardada identifica la instalación habitual para el acceso general.
      // Si falta el token, no inventamos uno nuevo: podría crear un conflicto de titularidad.
      if (savedCall && !token) {
        if (!supabase) {
          if (active) {
            setCallsign(savedCall);
            setIdentityNotice('No hay conexión con el servicio de verificación. Podés seguir usando el Libro de Guardia y tus contactos guardados; el chat y las funciones en línea pueden no estar disponibles hasta recuperar la conexión.');
            setReady(true);
          }
          return;
        }
        const { data: isBlocked, error: blockError } = await supabase.rpc('community_is_blocked', { p_callsign: savedCall });
        if (!active) return;
        if (blockError) {
          setCallsign(savedCall);
          setIdentityNotice('No se pudo consultar ahora el estado de esta SD. El Libro de Guardia y los contactos guardados siguen disponibles; la verificación se reintentará cuando vuelva la conexión.');
          setReady(true);
          return;
        }
        if (isBlocked === true) { setCallsign(savedCall); setBlocked(true); setReady(true); return; }
        setCallsign(savedCall);
        setAssistantStep('register');
        setError('Conservamos tu señal distintiva. Falta restaurar el vínculo de este dispositivo: confirmá tu SD y LogBook intentará habilitarlo sin repetir el registro ni pedirte el perfil.');
        setRequired(true);
        setReady(true);
        return;
      }

      // Do not create an unbound token just because the page was opened.
      // A token is created only after the user explicitly submits a new SD.
      if (token && supabase) {
        let canonicalCall = savedCall;
        const { data: recovered, error: recoveryError } = await supabase.rpc('resolve_community_callsign', { p_token: token });
        if (!recoveryError && typeof recovered === 'string' && recovered.trim()) {
          canonicalCall = recovered.trim().toUpperCase();
        }

        if (canonicalCall) {
          const { data: isBlocked, error: blockError } = await supabase.rpc('community_is_blocked', { p_callsign: canonicalCall });
          if (blockError) {
            if (active) {
              setCallsign(savedCall || canonicalCall);
              setIdentityNotice('No se pudo consultar ahora el estado de esta SD. El Libro de Guardia y los contactos guardados siguen disponibles; la verificación se reintentará cuando vuelva la conexión.');
              setReady(true);
            }
            return;
          }
          if (isBlocked === true) {
            if (active) { setCallsign(canonicalCall); setBlocked(true); setReady(true); }
            return;
          }
          const { data: registration, error: registrationError } = await supabase.rpc('register_community_callsign', {
            p_callsign: canonicalCall,
            p_token: token,
          });
          if (!registrationError && registration?.ok) {
            try {
              await persistIdentity(canonicalCall, token);
            } catch (storageError) {
              console.warn('La identidad del dispositivo está registrada, pero no se pudo confirmar su copia local:', storageError);
              if (active) {
                setCallsign(canonicalCall);
                setIdentityNotice('Este dispositivo está vinculado, pero el navegador no confirmó una copia local persistente. No vuelvas a registrarte ni generes un código. Contactá con administración si el aviso persiste.');
                setReady(true);
              }
              return;
            }
            if (active) {
              setCallsign(canonicalCall);
              if (localStorage.getItem('logbook_install_assistant_pending') === '1') {
                const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches
                  || (navigator as Navigator & { standalone?: boolean }).standalone === true;
                if (isStandalone) {
                  // The user already created/opened the installed shortcut. Do not
                  // repeat the installation assistant on every subsequent launch.
                  localStorage.removeItem('logbook_install_assistant_pending');
                  localStorage.setItem('logbook_install_assistant_done', '1');
                } else {
                  setInstallAssistant(true);
                }
              }
              setProfileGrid((localStorage.getItem('user_grid_locator') || '').trim().toUpperCase());
              setReady(true);
            }
            return;
          }

          const reason = String(registration?.reason || '');
          if (reason === 'device_limit') {
            if (active) {
              setCallsign(savedCall || canonicalCall);
              setDeviceLimit(true);
              setReady(true);
            }
            return;
          }

          if (reason === 'taken' || reason === 'locked') {
            if (active) {
              setCallsign(savedCall || canonicalCall);
              setIdentityNotice('Tu señal distintiva está guardada, pero el vínculo de identidad necesita revisión. El acceso general a la app continúa; para recuperar el chat y los mensajes privados, escribí a lu1tsb.4rc978@gmail.com.');
              setReady(true);
            }
            return;
          }

          // Ante una falla temporal conservamos el acceso general, sin afirmar
          // que la identidad esté autenticada para operaciones protegidas del servidor.
          if (savedCall) {
            if (active) {
              setCallsign(savedCall);
              setIdentityNotice('No pudimos comprobar ahora el vínculo seguro de tu identidad. Podés seguir usando la app; si el problema continúa con el chat o los mensajes privados, contactá a lu1tsb.4rc978@gmail.com.');
              setReady(true);
            }
            return;
          }
        }
      }

      if (active) { setRequired(true); setReady(true); }
    };
    void initialize();
    return () => { active = false; };
  }, []);

  // Al volver internet, comprobar restricciones de nuevo sin bloquear el acceso
  // al Libro de Guardia por errores transitorios de red.
  useEffect(() => {
    const client = supabase;
    if (!ready || !callsign || !client) return;
    let active = true;
    const recheckRestrictions = async () => {
      if (!navigator.onLine) return;
      try {
        const { data, error: checkError } = await client.rpc('community_is_blocked', { p_callsign: callsign });
        if (!active || checkError) return;
        setBlocked(data === true);
        if (data !== true) {
          setBlockCheckFailed(false);
          setIdentityNotice((current) => current.includes('sin conexión') || current.includes('No se pudo consultar')
            ? ''
            : current);
        }
      } catch {
        // La caída del servicio no debe cerrar el Libro de Guardia.
      }
    };
    window.addEventListener('online', recheckRestrictions);
    void recheckRestrictions();
    return () => {
      active = false;
      window.removeEventListener('online', recheckRestrictions);
    };
  }, [ready, callsign]);

  const reportAccessIssue = async () => {
    const clean = callsign.trim().toUpperCase().replace(/[^A-Z0-9/]/g, '');
    if (!clean || clean.length < 3 || clean.length > 24) {
      setReportStatus('Ingresá tu indicativo para registrar el problema.');
      return;
    }
    if (!supabase) {
      setReportStatus('No se pudo conectar con el registro. Volvé a intentarlo cuando tengas conexión.');
      return;
    }
    setReportBusy(true);
    setReportStatus('');
    const platform = /Android/i.test(navigator.userAgent) ? 'android'
      : /iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'ios'
      : /(Windows|Macintosh|Linux)/i.test(navigator.userAgent) ? 'desktop' : 'other';
    try {
      const { error: reportError } = await supabase.rpc('record_community_access_incident', {
        p_callsign: clean,
        p_stage: 'recovery_attempted',
        p_reason: 'welcome_screen_reported',
        p_platform: platform,
      });
      if (reportError) throw reportError;
      setReportStatus('Aviso enviado. Si tu indicativo ya está registrado, administración recibirá la incidencia para revisarla. No se modificó tu cuenta.');
    } catch {
      setReportStatus('No se pudo registrar el aviso. Revisá la conexión y volvé a intentarlo.');
    } finally {
      setReportBusy(false);
    }
  };

  const recoverDevice = async () => {
    if (!supabase) { setError('La recuperación no está disponible ahora. Volvé a intentarlo más tarde.'); return; }
    const clean = callsign.trim().toUpperCase();
    const code = recoveryCode.trim().toUpperCase();
    if (!clean || !/^[A-F0-9]{8}$/.test(code)) {
      setError('Ingresá tu SD y el código de 8 caracteres que te entregó el administrador.');
      return;
    }
    const platform = /Android/i.test(navigator.userAgent) ? 'android'
      : /iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'ios'
      : /(Windows|Macintosh|Linux)/i.test(navigator.userAgent) ? 'desktop' : 'other';
    const logAccessIncident = async (stage: string, reason: string) => {
      try {
        if (!supabase) return;
        await supabase.rpc('record_community_access_incident', {
          p_callsign: clean, p_stage: stage, p_reason: reason, p_platform: platform,
        });
      } catch { /* Incident logging must never block identity recovery. */ }
    };
    await logAccessIncident('recovery_attempted', 'user_started_recovery');
    // Persist the new device token before contacting Supabase. If the response
    // is interrupted, the next attempt reuses the same token and redemption is idempotent.
    let token = '';
    try {
      token = localStorage.getItem('logbook_recovery_pending_token') || crypto.randomUUID();
      localStorage.setItem('logbook_recovery_pending_token', token);
    } catch {
      setError('El navegador no permite guardar la identidad de este dispositivo. Habilitá el almacenamiento del sitio y volvé a intentarlo.');
      return;
    }
    if (!await verifyRecoveryStorage()) {
      await logAccessIncident('recovery_storage_unavailable', 'independent_backup_unavailable');
      setError('Este navegador no confirmó un respaldo persistente independiente. No se consumió el código de recuperación. Abrí LogBook en el navegador habitual con almacenamiento habilitado y volvé a intentarlo.');
      return;
    }
    setRecoveryBusy(true);
    setError('');
    try {
      const { data, error: recoveryError } = await supabase.rpc('redeem_community_device_recovery', {
        p_callsign: clean,
        p_code: code,
        p_new_token: token,
      });
      if (recoveryError || !data?.ok) {
        const reason = String(data?.reason || (recoveryError ? 'server_error' : 'unknown'));
        await logAccessIncident('recovery_failed', reason);
        setError(reason === 'expired_or_invalid' ? 'El código venció o ya no es válido. Pedile al administrador que autorice uno nuevo.'
          : reason === 'device_in_use' ? 'Este identificador ya está vinculado a otro indicativo. Cerrá y volvé a intentar.'
          : reason === 'device_state' ? 'No se pudo confirmar el estado de los dispositivos. Contactá con administración.'
          : 'No se pudo recuperar el acceso. Comprobá la SD y el código e intentá nuevamente.');
        return;
      }
      // Read back the server-side device registration before confirming success.
      const { data: resolvedCall, error: resolveError } = await supabase.rpc('resolve_community_callsign', { p_token: token });
      if (resolveError || String(resolvedCall || '').trim().toUpperCase() !== clean) {
        await logAccessIncident('recovery_readback_failed', 'identity_not_confirmed');
        setError('El servidor recibió la autorización, pero todavía no confirmó el registro de este dispositivo. No cierres esta pantalla; volvé a intentar con el mismo código.');
        return;
      }
      await persistIdentity(clean, token, true);
      const saved = await loadSavedIdentity();
      if (saved.callsign !== clean || saved.token !== token) {
        await logAccessIncident('recovery_persist_failed', 'identity_readback_mismatch');
        setError('El acceso fue autorizado, pero el navegador no confirmó que guardó la identidad. Habilitá el almacenamiento del sitio y volvé a intentar.');
        return;
      }
      await logAccessIncident('recovery_succeeded', 'identity_persisted_and_verified');
      try { localStorage.removeItem('logbook_recovery_pending_token'); } catch { /* La copia IndexedDB/cookie ya conserva el token. */ }
      window.dispatchEvent(new Event('user-profile-updated'));
      window.dispatchEvent(new CustomEvent('community-identity-token-updated', { detail: { token } }));
      setIdentityNotice('');
      setCallsign(clean);
      setRecoveryCode('');
      setRecoveryMode(false);
      setRequired(false);
    } catch (recoveryFailure) {
      await logAccessIncident('recovery_persist_failed', 'durable_identity_write_failed');
      console.error('Error al persistir la recuperación del dispositivo:', recoveryFailure);
      setError('No se pudo confirmar y guardar la identidad en este dispositivo. Volvé a intentar; se conservará el mismo identificador para no duplicar el registro.');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const validate = async () => {
    if (!supabase) {
      setError('La validación no está disponible ahora. Volvé a intentarlo más tarde.');
      return;
    }
    const clean = callsign.trim().toUpperCase().replace(/[^A-Z0-9/]/g, '');
    const divisionMatch = clean.match(/^(\d{1,3})[A-Z]{1,4}\d{1,4}$/);
    const valid11m = Boolean(divisionMatch && Number(divisionMatch[1]) >= 1 && Number(divisionMatch[1]) <= 99);
    const validHam = /^[A-Z0-9]{1,3}\d[A-Z]{1,4}(\/[A-Z0-9]{1,4})?$/.test(clean);
    const adminException = clean === 'DOGON1K';
    if (!valid11m && !validHam && !adminException) {
      setError('Para ingresar, escribí una SD o indicativo válido de radioaficionado o de 11 metros con división internacional (por ejemplo LU1TSB, 4RC978 o 34RC879). No se admiten nombres, apodos ni códigos aleatorios.');
      return;
    }

    let token = '';
    try {
      token = (localStorage.getItem('community_chat_identity_token') || '').trim() || crypto.randomUUID();
      localStorage.setItem('community_chat_identity_token', token);
    } catch {
      setError('El navegador no permite guardar la identidad de este dispositivo. No se registró ningún dispositivo. Habilitá el almacenamiento del sitio y volvé a intentarlo.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      // Never overwrite a device identity that is already bound to another SD.
      const { data: linkedCall, error: linkedCallError } = await supabase.rpc('resolve_community_callsign', { p_token: token });
      if (linkedCallError) {
        setError('No se pudo comprobar si este dispositivo ya está vinculado. No se modificó ninguna identidad; volvé a intentarlo.');
        return;
      }
      const linkedCallsign = typeof linkedCall === 'string' ? linkedCall.trim().toUpperCase() : '';
      if (linkedCallsign && linkedCallsign !== clean) {
        setError('Este dispositivo ya está vinculado a ' + linkedCallsign + '. Para usar otra señal distintiva necesitás un dispositivo independiente.');
        return;
      }

      const { data: isBlocked, error: blockError } = await supabase.rpc('community_is_blocked', { p_callsign: clean });
      if (blockError) {
        setError('No se pudo comprobar el estado de acceso. Volvé a intentarlo más tarde.');
        return;
      }
      if (isBlocked === true) {
        setBlocked(true);
        setRequired(false);
        return;
      }

      // Save and verify the identity BEFORE consuming a device slot on the server.
      // If the browser cannot retain it, no registration is created and no recovery
      // code will be needed just because storage failed on the first attempt.
      try {
        await persistIdentity(clean, token, true);
        const localCheck = await loadIdentityBackup();
        const cookieCheck = readIdentityCookie();
        const localStorageCheck = localStorage.getItem('community_chat_identity_token') === token;
        if (!(localCheck?.validated && localCheck.token === token) && !(cookieCheck?.validated && cookieCheck.token === token) && !localStorageCheck) {
          throw new Error('No se pudo confirmar la identidad guardada.');
        }
      } catch (storageError) {
        await clearSavedIdentity(token);
        setError(storageError instanceof Error
          ? 'No se pudo guardar la identidad antes de registrar el dispositivo. No se consumió ningún lugar de dispositivo. ' + storageError.message
          : 'No se pudo confirmar el almacenamiento permanente. No se registró ningún dispositivo.');
        return;
      }

      const { data, error: registerError } = await supabase.rpc('register_community_callsign', {
        p_callsign: clean,
        p_token: token,
      });
      if (data?.reason === 'device_limit') {
        await clearSavedIdentity(token);
        setDeviceLimit(true);
        return;
      }
      if (registerError || !data?.ok) {
        if (data?.reason === 'taken' || data?.reason === 'invalid_format' || data?.reason === 'blocked') {
          await clearSavedIdentity(token);
        }
        setError(data?.reason === 'taken'
          ? 'Ese indicativo ya está registrado por otra persona.'
          : data?.reason === 'invalid_format'
            ? 'El formato no corresponde a un indicativo de radioaficionado ni a una SD válida de 11 metros.'
            : 'No se pudo validar el indicativo. Comprobá la conexión e intentá nuevamente.');
        return;
      }

      // Confirm the server-side binding and then refresh every local copy.
      const { data: resolvedCall, error: resolveError } = await supabase.rpc('resolve_community_callsign', { p_token: token });
      if (resolveError || String(resolvedCall || '').trim().toUpperCase() !== clean) {
        setError('El servidor recibió el registro, pero todavía no confirmó el vínculo. La identidad local quedó conservada; volvé a pulsar Validar para completar sin generar otro dispositivo.');
        return;
      }
      await persistIdentity(clean, token, true);
      try { localStorage.removeItem('logbook_recovery_pending_token'); } catch { /* Identity backups already contain the confirmed token. */ }
      window.dispatchEvent(new Event('user-profile-updated'));
      setCallsign(clean);
      setRequired(false);
      setIdentityNotice('');

      // Existing callsigns (including a newly linked second device) go straight
      // into LogBook. Only a genuinely new callsign receives the profile wizard.
      if (data.is_new !== true) {
        setProfileAssistant(false);
        setProfileThenInstall(false);
        setInstallAssistant(false);
        return;
      }

      // The official Argentine license-holder lookup is not connected yet.
      // Use a saved verified holder name only when one is already available; never invent it.
      try { localStorage.setItem('logbook_install_assistant_pending', '1'); } catch { /* The install step is optional. */ }
      setProfileGrid((localStorage.getItem('user_grid_locator') || '').trim().toUpperCase());
      setProfileThenInstall(true);
      setProfileAssistant(true);
      setInstallAssistant(false);
    } catch (validationError) {
      console.error('Error durante la validación inicial de SD:', validationError);
      setError(validationError instanceof Error
        ? 'No se pudo completar el ingreso. La identidad quedó conservada para reintentar sin crear otro dispositivo. ' + validationError.message
        : 'No se pudo completar el ingreso. Volvé a intentarlo; se conservará el mismo identificador.');
    } finally {
      setBusy(false);
    }
  };


  const applyProfileCoordinates = (latitude: number, longitude: number) => {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) { setProfileError('La ubicación seleccionada no es válida. Elegí otro punto del mapa.'); return; }
    const locator = gridPointToMaidenhead(latitude, longitude);
    if (!locator) return;
    setProfileGrid(locator); setProfileError('');
    const map = profileMapInstanceRef.current; const L = (window as any).L;
    if (map && L) { map.setView([latitude, longitude], Math.max(map.getZoom(), 8)); if (profileMapMarkerRef.current) profileMapMarkerRef.current.setLatLng([latitude, longitude]); else profileMapMarkerRef.current = L.marker([latitude, longitude]).addTo(map); }
  };

  const searchProfilePlaces = async () => {
    const term = profilePlaceQuery.trim();
    if (term.length < 2) { setProfileError('Escribí una localidad, ciudad o dirección para buscar.'); return; }
    setProfilePlaceBusy(true); setProfileError(''); setProfilePlaceResults([]);
    try {
      const params = new URLSearchParams({ q: term, format: 'jsonv2', limit: '6', addressdetails: '1', 'accept-language': 'es' });
      const response = await fetch('https://nominatim.openstreetmap.org/search?' + params.toString(), { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('El buscador de localidades no está disponible. Intentá nuevamente.');
      const rows = await response.json();
      const places = (Array.isArray(rows) ? rows : []).map((row: any) => ({ name: String(row.display_name || '').split(',').slice(0, 4).join(', '), lat: Number(row.lat), lon: Number(row.lon) })).filter((place: { name: string; lat: number; lon: number }) => place.name && Number.isFinite(place.lat) && Number.isFinite(place.lon));
      setProfilePlaceResults(places); if (!places.length) setProfileError('No encontramos ese lugar. Probá agregando provincia y país.');
    } catch (error) { setProfileError(error instanceof Error ? error.message : 'No se pudo buscar la localidad.'); } finally { setProfilePlaceBusy(false); }
  };

  useEffect(() => {
    if (!profileAssistant || !profileLocationHelpOpen || !profileMapRef.current) return;
    let cancelled = false;
    const initializeMap = async () => {
      setProfileMapLoading(true);
      try {
        const L = await loadLeaflet();
        if (cancelled || !profileMapRef.current || profileMapInstanceRef.current) return;
        const map = L.map(profileMapRef.current, { zoomControl: true, scrollWheelZoom: true, dragging: true, touchZoom: true }).setView([-34.6037, -58.3816], 3);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap', crossOrigin: true }).addTo(map);
        profileMapInstanceRef.current = map;
        map.on('click', (event: any) => applyProfileCoordinates(Number(event.latlng.lat), Number(event.latlng.lng)));
        setProfileMapLoading(false);
        [150, 400, 800].forEach((delay) => window.setTimeout(() => { if (!cancelled && profileMapInstanceRef.current) map.invalidateSize({ pan: false }); }, delay));
      } catch (error) { if (!cancelled) { setProfileMapLoading(false); setProfileError(error instanceof Error ? error.message : 'No se pudo abrir el mapa.'); } }
    };
    void initializeMap();
    return () => { cancelled = true; if (profileMapInstanceRef.current) profileMapInstanceRef.current.remove(); profileMapInstanceRef.current = null; profileMapMarkerRef.current = null; };
  }, [profileAssistant, profileLocationHelpOpen]);

  const detectProfileGrid = () => {
    if (!navigator.geolocation) {
      setProfileLocationHelpOpen(true);
      setProfileError('Este navegador no ofrece geolocalización. Busquemos tu localidad o elegí el punto en el mapa.');
      return;
    }
    setProfileGpsBusy(true);
    setProfileError('');
    let finished = false;
    const acceptPosition = (position: GeolocationPosition) => {
      if (finished) return;
      finished = true;
      const locator = gridPointToMaidenhead(position.coords.latitude, position.coords.longitude);
      if (locator) { setProfileGrid(locator); setProfileLocationHelpOpen(false); }
      else { setProfileLocationHelpOpen(true); setProfileError('No pudimos convertir la posición. Busquemos tu localidad o elegí el punto en el mapa.'); }
      setProfileGpsBusy(false);
    };
    const retryWithStandardAccuracy = () => {
      if (finished) return;
      // En algunos Android/WebView el modo de alta precisión no responde aunque
      // la ubicación esté activada. Reintentamos con el proveedor estándar.
      navigator.geolocation.getCurrentPosition(
        acceptPosition,
        (reason) => {
          if (finished) return;
          finished = true;
          setProfileLocationHelpOpen(true);
          setProfileError(reason.code === reason.PERMISSION_DENIED
            ? 'No se concedió permiso de ubicación. No pasa nada: buscá tu localidad o elegí tu punto en el mapa.'
            : 'No pudimos obtener tu ubicación por GPS. Pasemos a buscar tu localidad o elegir el punto en el mapa.');
          setProfileGpsBusy(false);
        },
        { enableHighAccuracy: false, timeout: 25000, maximumAge: 120000 }
      );
    };
    navigator.geolocation.getCurrentPosition(
      acceptPosition,
      retryWithStandardAccuracy,
      { enableHighAccuracy: true, timeout: 18000, maximumAge: 60000 }
    );
  };

  const saveProfileAndContinue = async () => {
    const normalized = profileGrid.trim().toUpperCase();
    if (!isValidMaidenheadLocator(normalized)) { setProfileError('Necesitamos guardar un Grid Locator válido para continuar. Usá el GPS o alguna de las alternativas de LogBook.'); return; }
    const token = localStorage.getItem('community_chat_identity_token') || '';
    const activeCall = (localStorage.getItem('community_chat_sd') || localStorage.getItem('user_callsign') || callsign).trim().toUpperCase();
    if (!supabase || !token || !activeCall) { setProfileError('No se pudo verificar tu identidad para guardar el Grid Locator. Comprobá la conexión e intentá nuevamente.'); return; }
    setProfileSaveBusy(true); setProfileError('');
    try {
      const { data, error: saveError } = await supabase.rpc('save_live_spot_grid_locator', { p_callsign: activeCall, p_token: token, p_grid_locator: normalized });
      if (saveError || !data?.ok) throw new Error('No se pudo guardar el Grid Locator en tu perfil. Revisá la conexión e intentá otra vez.');
      localStorage.setItem('user_grid_locator', normalized);
      window.dispatchEvent(new Event('user-profile-updated'));
      if (profileQra.trim()) {
        setProfileQraBusy(true);
        const normalizedQra = profileQra.trim().replace(/\s+/g, ' ');
        const { data: qraData, error: qraError } = await supabase.rpc('save_community_profile_qra_operator', { p_callsign: activeCall, p_token: token, p_qra_operator: normalizedQra });
        if (qraError || (!qraData?.ok && qraData?.reason !== 'already_set')) throw new Error('El Grid Locator quedó guardado, pero no se pudo guardar el nombre de operador. Podés completarlo más tarde en Perfil del usuario.');
        localStorage.setItem('radio_license_holder_name', normalizedQra);
      }
      // Reafirmar la identidad validada después de completar el perfil: evita
      // que una actualización posterior vuelva a mostrar el alta por faltar
      // la marca local, aunque el registro del servidor ya exista.
      await persistIdentity(activeCall, token);
      setProfileAssistant(false);
      if (profileThenInstall) {
        // Tras completar el alta, mostrar el encabezado y destacar allí la instalación.
        try {
          // This step is complete: leaving and reopening LogBook must not
          // resurrect the one-time installation assistant.
          localStorage.removeItem('logbook_install_assistant_pending');
          localStorage.setItem('logbook_install_assistant_done', '1');
          localStorage.setItem('logbook_install_header_hint', '1');
        } catch { /* La instalación sigue siendo opcional. */ }
        window.dispatchEvent(new Event('logbook-install-hint'));
        setInstallAssistant(false);
        setProfileThenInstall(false);
      } else {
        const holderName = (localStorage.getItem('radio_license_holder_name') || profileQra || '').trim();
        setWelcome({ callsign: activeCall, name: holderName, language: getRecipientLanguage(undefined, activeCall) });
      }
    } catch (reason) {
      setProfileError(reason instanceof Error ? reason.message : 'No se pudo guardar el perfil. Intentá nuevamente.');
    } finally { setProfileSaveBusy(false); setProfileQraBusy(false); }
  };

  if (!ready) return (
    <main className="fixed inset-0 z-[10010] flex min-h-[100dvh] items-center justify-center bg-slate-950 px-5 py-8 text-white" role="status" aria-live="polite">
      <section className="w-full max-w-sm text-center">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-sky-400/50 bg-sky-500/10 text-3xl font-black text-sky-300">eQSL</div>
        <h1 className="text-xl font-black tracking-wide">LogBook eQSL EXPRESS</h1>
        <p className="mt-3 text-sm text-slate-300">Preparando tu ingreso…</p>
        <div className="mx-auto mt-5 h-1.5 w-40 overflow-hidden rounded-full bg-slate-700">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-sky-400" />
        </div>
        <p className="mt-4 text-xs text-slate-400">Tus contactos guardados están protegidos.</p>
      </section>
    </main>
  );
  if (blocked) return (
    <div className="fixed inset-0 z-[10003] flex items-center justify-center bg-slate-950 p-4" role="alertdialog" aria-modal="true" aria-labelledby="blocked-access-title">
      <section className="w-full max-w-md rounded-2xl border border-red-400 bg-slate-900 p-6 text-white shadow-2xl">
        <h1 id="blocked-access-title" className="text-xl font-black text-red-300">Acceso bloqueado</h1>
        <p className="mt-4 text-sm leading-relaxed text-slate-200">Esta es una app para radioaficionados. Si desea retomar el ingreso a su cuenta ingresando una señal distintiva, comuníquese al correo</p>
        <a className="mt-2 block break-all text-sky-300 underline" href="mailto:lu1tsb.4rc978@gmail.com">lu1tsb.4rc978@gmail.com</a>
        <p className="mt-2 text-sm leading-relaxed text-slate-200">y exponga su caso.</p>
        <p className="mt-5 text-sm font-semibold">Atentamente,</p>
        <p className="text-sm font-semibold">La Administración de LogBook eQSL EXPRESS.</p>
      </section>
    </div>
  );
  if (blockCheckFailed) return (
    <div className="fixed inset-0 z-[10003] flex items-center justify-center bg-slate-950 p-4" role="alert" aria-live="assertive">
      <section className="w-full max-w-md rounded-2xl border border-amber-400 bg-slate-900 p-6 text-white shadow-2xl">
        <h1 className="text-lg font-black text-amber-300">No se pudo verificar el acceso</h1>
        <p className="mt-3 text-sm leading-relaxed">No podemos comprobar ahora si esta señal distintiva tiene una restricción activa. Volvé a intentarlo más tarde.</p>
        <button type="button" onClick={() => window.location.reload()} className="mt-5 w-full rounded-xl bg-sky-600 px-4 py-3 font-bold text-white">Reintentar</button>
      </section>
    </div>
  );
  if (deviceLimit) return (
    <div className="fixed inset-0 z-[10001] flex items-center justify-center bg-slate-950/90 p-4" role="alertdialog" aria-modal="true" aria-labelledby="device-limit-title">
      <section className="w-full max-w-md rounded-2xl border border-amber-400 bg-slate-900 p-6 text-white shadow-2xl">
        <h2 id="device-limit-title" className="text-xl font-black text-amber-200">Ya hay dos dispositivos habilitados</h2>
        <p className="mt-3 text-sm leading-relaxed text-slate-200">Para habilitar este tercer dispositivo, generá un código desde uno de los dos dispositivos que ya usan esta SD o indicativo e ingresalo aquí. El código es de un solo uso y vence a los 10 minutos.</p>
        <button type="button" onClick={() => { setDeviceLimit(false); setRecoveryMode(true); setAssistantStep('register'); setError(''); }} className="mt-5 min-h-12 w-full rounded-xl bg-emerald-400 px-4 py-3 font-black text-slate-950">YA TENGO UN CÓDIGO · HABILITAR ESTE DISPOSITIVO</button>
        <p className="mt-3 text-center text-xs text-slate-400">Se mantienen como máximo dos dispositivos activos por SD. La autorización reemplaza el segundo dispositivo registrado y conserva el primero.</p>
      </section>
    </div>
  );

  if (profileAssistant && !required) return (
    <div className="fixed inset-0 z-[10005] flex items-center justify-center overflow-y-auto bg-slate-950/90 p-4" role="dialog" aria-modal="true" aria-labelledby="profile-assistant-title">
      <section className="my-auto max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-amber-400 bg-slate-900 p-5 text-white shadow-2xl">
        <p className="text-center text-xs font-black uppercase tracking-widest text-amber-300">Asistente de perfil · {callsign}</p>
        <h2 id="profile-assistant-title" className="mt-2 text-center text-xl font-black">Completemos tus datos de operador</h2>
        <p className="mt-3 text-sm leading-relaxed text-slate-200">El Grid Locator es obligatorio para que las distancias y tu ubicación de estación sean precisas. La forma más sencilla es detectarlo con el GPS de tu dispositivo.</p>
        <button type="button" onClick={detectProfileGrid} disabled={profileGpsBusy} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 font-black text-white disabled:opacity-60"><LocateFixed size={19}/>{profileGpsBusy ? 'Obteniendo ubicación GPS…' : 'DETECTAR GRID LOCATOR CON GPS'}</button>
        <div className="mt-4 rounded-xl border border-sky-500/30 bg-slate-800 p-3">
          <label htmlFor="assistant-qra" className="block text-sm font-bold text-sky-200">Nombre de operador (QRA) · opcional</label>
          <input id="assistant-qra" value={profileQra} onChange={(event) => setProfileQra(event.target.value)} maxLength={80} placeholder="Tu nombre de operador" autoComplete="name" className="mt-2 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2.5 text-white" />
          <p className="mt-1 text-xs text-slate-400">La foto de perfil también podés añadirla más adelante desde Perfil del usuario.</p>
        </div>
        <label htmlFor="assistant-grid" className="mt-4 block text-sm font-bold text-amber-200">Grid Locator calculado</label>
        <input id="assistant-grid" value={profileGrid} onChange={(event) => setProfileGrid(event.target.value.toUpperCase().replace(/\s+/g, ''))} maxLength={10} placeholder="Se calcula al elegir tu ubicación" className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-3 font-mono text-lg font-bold text-amber-200" />
        <button type="button" onClick={() => { setProfileLocationHelpOpen(true); setProfileError(''); }} className="mt-3 w-full rounded-xl border border-sky-400/50 bg-sky-950/40 px-3 py-2.5 text-sm font-bold text-sky-200">{profileLocationHelpOpen ? 'OPCIONES DE UBICACIÓN' : '¿NO FUNCIONA EL GPS? BUSCAR MI LOCALIDAD O USAR EL MAPA'}</button>
        {profileLocationHelpOpen && <div className="mt-3 space-y-3 rounded-xl border border-sky-500/30 bg-slate-800 p-3">
          <p className="text-sm font-bold text-sky-100">1. Escribí dónde está tu estación</p>
          <div className="flex gap-2"><input value={profilePlaceQuery} onChange={(event) => setProfilePlaceQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void searchProfilePlaces(); } }} placeholder="Localidad, ciudad o dirección" className="min-w-0 flex-1 rounded-lg border border-slate-600 bg-slate-950 px-3 py-2.5 text-sm text-white" /><button type="button" onClick={() => void searchProfilePlaces()} disabled={profilePlaceBusy} aria-label="Buscar localidad" className="flex shrink-0 items-center gap-1 rounded-lg bg-sky-600 px-3 py-2 font-bold text-white disabled:opacity-50"><Search size={16}/>{profilePlaceBusy ? 'Buscando…' : 'Buscar'}</button></div>
          {profilePlaceResults.length > 0 && <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-slate-700 bg-slate-900 p-2">{profilePlaceResults.map((place, index) => <button key={place.name + index} type="button" onClick={() => { applyProfileCoordinates(place.lat, place.lon); setProfilePlaceResults([]); }} className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><MapPin size={15} className="mt-0.5 shrink-0 text-sky-300"/><span>{place.name}</span></button>)}</div>}
          <p className="text-sm font-bold text-sky-100">2. O elegí directamente el punto en el mapa</p>
          <div className="relative overflow-hidden rounded-lg border border-slate-600"><div ref={profileMapRef} className="h-52 w-full bg-slate-950"/>{profileMapLoading && <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/60 text-xs text-sky-100">Cargando mapa…</div>}</div>
          <p className="text-xs text-slate-300">Tocá el mapa en el lugar aproximado de tu estación. LogBook calculará el Grid Locator automáticamente. Podés mover el punto tocando otra zona.</p>
        </div>}
        {profileError && <p role="alert" className="mt-3 rounded-lg border border-red-500/40 bg-red-950/60 p-3 text-sm text-red-200">{profileError}</p>}
        <div className="mt-3 rounded-lg border border-sky-500/30 bg-sky-950/30 p-3 text-xs leading-relaxed text-sky-100">
          ¿No podés obtener o guardar tu Grid Locator? Te ayudamos: <a className="font-bold underline" href="mailto:lu1tsb.4rc978@gmail.com?subject=Ayuda%20con%20Grid%20Locator%20en%20LogBook">lu1tsb.4rc978@gmail.com</a>.
        </div>
        <button type="button" onClick={() => void saveProfileAndContinue()} disabled={profileSaveBusy || !isValidMaidenheadLocator(profileGrid)} className="mt-4 min-h-12 w-full rounded-xl bg-amber-400 px-4 py-3 font-black text-slate-950 disabled:cursor-not-allowed disabled:opacity-50">{profileSaveBusy ? 'Guardando tus datos…' : 'GUARDAR GRID Y CONTINUAR'}</button>
        <p className="mt-3 text-center text-xs text-slate-400">No podrás finalizar el asistente sin guardar un Grid Locator válido.</p>
      </section>
    </div>
  );

  if (installAssistant) {
    const ua = navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(ua) && !(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    const isAndroid = /Android/i.test(ua);
    const isMac = /Macintosh|Mac OS X/i.test(ua);
    const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    return (
      <div className="fixed inset-0 z-[10004] flex items-center justify-center overflow-y-auto bg-slate-950/90 p-4" role="dialog" aria-modal="true" aria-labelledby="install-assistant-title">
        <section className="my-auto w-full max-w-md rounded-2xl border border-amber-400 bg-slate-900 p-5 text-white shadow-2xl">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/60 bg-black text-xl font-black text-amber-300">LB</div>
          <p className="text-center text-xs font-bold uppercase tracking-[0.18em] text-amber-300">Registro completado</p>
          <h2 id="install-assistant-title" className="mt-2 text-center text-xl font-black">Tené LogBook siempre a mano</h2>
          <p className="mt-2 text-center text-sm text-slate-200">Tu señal {callsign} ya está validada. Ahora podés instalar LogBook o crear un acceso directo en la pantalla de inicio o en el escritorio.</p>
          {isStandalone ? (
            <div className="mt-4 rounded-xl border border-emerald-400/50 bg-emerald-950/50 p-3 text-sm text-emerald-100">LogBook ya está abierto como aplicación instalada en este dispositivo.</div>
          ) : installPromptEvent ? (
            <button type="button" onClick={() => { void handleInstallNow(); }} className="mt-5 w-full rounded-xl bg-amber-400 px-4 py-3 font-black text-slate-950">Instalar LogBook</button>
          ) : (
            <div className="mt-5 rounded-xl border border-sky-400/40 bg-slate-800 p-4">
              <h3 className="font-bold text-sky-200">{isIOS ? 'En iPhone o iPad' : isAndroid ? 'En Android' : isMac ? 'En Mac' : 'En PC'}</h3>
              {isIOS ? <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-slate-100"><li>Abrí LogBook con Safari.</li><li>Tocá el botón Compartir.</li><li>Elegí «Añadir a pantalla de inicio» y confirmá.</li></ol>
                : isAndroid ? <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-slate-100"><li>Abrí el menú de Chrome (⋮).</li><li>Elegí «Instalar aplicación» o «Añadir a pantalla de inicio».</li><li>Confirmá para crear el acceso de LogBook.</li></ol>
                : <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-slate-100"><li>En Chrome o Edge, abrí el menú del navegador o buscá el icono de instalación junto a la barra de direcciones.</li><li>Elegí «Instalar LogBook» o «Crear acceso directo».</li><li>Confirmá la instalación.</li></ol>}
            </div>
          )}
          <button type="button" onClick={finishInstallAssistant} className="mt-4 min-h-12 w-full rounded-xl border border-amber-400 px-4 py-3 font-black text-amber-200">{isStandalone ? 'Entrar a LogBook' : 'Continuar sin instalar'}</button>
          <p className="mt-3 text-center text-xs text-slate-400">La instalación es opcional. También podés usar LogBook directamente desde el navegador.</p>
        </section>
      </div>
    );
  }
  if (!required) return <>{identityNotice && <div className="fixed left-3 right-3 top-3 z-[10002] mx-auto max-w-xl rounded-xl border border-amber-400 bg-amber-50 p-3 text-sm text-slate-900 shadow-xl" role="status"><strong className="block">Aviso de verificación de identidad</strong><p className="mt-1">{identityNotice}</p><a className="mt-2 inline-block font-bold text-sky-800 underline" href="mailto:lu1tsb.4rc978@gmail.com">lu1tsb.4rc978@gmail.com</a></div>}{welcome && (() => { const message = getLocalizedWelcome(welcome.language); return <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/75 p-4" role="dialog" aria-modal="true" aria-labelledby="welcome-title"><section className="w-full max-w-md rounded-2xl border border-sky-300 bg-white p-6 text-center text-slate-900 shadow-2xl"><p className="text-xl font-black text-sky-800">{welcome.callsign}{welcome.name ? ` · ${welcome.name}` : ''}</p><h2 id="welcome-title" className="mt-3 text-xl font-bold">{message.title}</h2><p className="mt-4 text-base leading-relaxed">{message.body}</p><p className="mt-3 text-sm leading-relaxed text-slate-600">Gracias por completar tus datos. Te deseamos que disfrutes de LogBook eQSL EXPRESS. Si te gusta la aplicación, tenés la opción de compartirla con tus colegas. ¡Un cordial 73 y bienvenido!</p><p className="mt-2 text-xs leading-relaxed text-slate-500">Para cualquier duda, próximamente podrás consultar al Asistente Virtual.</p><button type="button" autoFocus onClick={() => setWelcome(null)} className="mt-5 min-h-12 w-full rounded-xl bg-sky-700 px-4 py-3 text-base font-black text-white shadow-lg focus:outline-none focus:ring-4 focus:ring-sky-300">{message.close}</button></section></div>; })()} {children}</>;

  if (assistantStep === 'intro' && !recoveryMode && !reportMode) return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/85 p-4" role="dialog" aria-modal="true" aria-labelledby="registration-welcome-title">
      <section className="w-full max-w-md rounded-2xl border border-amber-400 bg-slate-900 p-6 text-white shadow-2xl">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/60 bg-black text-xl font-black text-amber-300">LB</div>
        <h2 id="registration-welcome-title" className="text-center text-xl font-black">¡Bienvenido a LogBook eQSL EXPRESS!</h2>
        <p className="mt-3 text-center text-sm leading-relaxed text-slate-200">Te acompañaremos para registrar tu señal distintiva y preparar un acceso directo o instalar la aplicación en tu dispositivo. Es muy sencillo y te llevará solo unos momentos.</p>
        <button type="button" onClick={() => setAssistantStep('register')} className="mt-5 min-h-12 w-full rounded-xl bg-amber-400 px-4 py-3 font-black text-slate-950">Comenzar registro</button>
        <button type="button" onClick={() => { setAssistantStep('register'); setReportMode(true); setReportStatus(''); }} className="mt-3 w-full rounded-xl border border-cyan-400/60 px-4 py-3 text-sm font-bold text-cyan-200">Soy usuario registrado y me aparece esta bienvenida</button>
        <button type="button" onClick={() => { setAssistantStep('register'); setRecoveryMode(true); }} className="mt-3 w-full rounded-xl border border-emerald-400/60 px-4 py-3 text-sm font-bold text-emerald-200">Ya soy usuario y necesito recuperar otro dispositivo</button>
      </section>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/80 p-4" role="dialog" aria-modal="true" aria-labelledby="sd-validation-title">
      <section className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-sky-400 bg-slate-900 p-5 text-white shadow-2xl">
        <h2 id="sd-validation-title" className="text-lg font-black">Validación inicial de SD</h2>
        <p className="mt-2 text-sm text-slate-200">Para ingresar a LogBook eQSL EXPRESS, ingresá una SD o indicativo válido de radioaficionado o de 11 metros. Si no cumple los requisitos, no podrás acceder.</p>
        {reportMode && <div className="mt-4 space-y-3 rounded-xl border border-cyan-500/40 bg-cyan-950/20 p-3">
          <p className="text-sm text-cyan-100">Si ya estabas registrado y ahora aparece la bienvenida inicial, indicá tu SD. El sistema avisará a administración sin revelar si una cuenta existe ni cambiar tus datos.</p>
          <label htmlFor="report-access-sd" className="block text-sm font-semibold">Tu SD o indicativo</label>
          <input id="report-access-sd" value={callsign} onChange={(event) => setCallsign(event.target.value.toUpperCase())} autoComplete="off" maxLength={24} placeholder="Ej.: LU1ABC" className="w-full rounded-lg border border-slate-500 bg-slate-950 px-3 py-3 font-mono text-base uppercase text-white outline-none focus:border-cyan-400" />
          <button type="button" disabled={reportBusy || !callsign.trim()} onClick={() => { void reportAccessIssue(); }} className="w-full rounded-xl bg-cyan-400 px-4 py-3 font-black text-slate-950 disabled:opacity-50">{reportBusy ? 'Enviando aviso…' : 'Registrar problema de acceso'}</button>
          {reportStatus && <p role="status" className="text-xs leading-relaxed text-cyan-100">{reportStatus}</p>}
        </div>}
        {recoveryMode && <div className="mt-4 space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-3">
          <p className="text-sm text-emerald-100">Si el administrador ya autorizó tu recuperación, pegá aquí el código de 8 caracteres que te entregó. No generes un código desde este dispositivo. El código vence a los 10 minutos y se usa una sola vez.</p>
          <label htmlFor="recovery-sd" className="block text-sm font-semibold">Tu SD o indicativo</label>
          <input id="recovery-sd" value={callsign} onChange={(event) => setCallsign(event.target.value.toUpperCase())} autoComplete="off" maxLength={24} placeholder="Ej.: LU1TSB" className="w-full rounded-lg border border-slate-500 bg-slate-950 px-3 py-3 font-mono text-base uppercase text-white outline-none focus:border-emerald-400" />
          <label htmlFor="recovery-code" className="block text-sm font-semibold">Código de recuperación</label>
          <input id="recovery-code" value={recoveryCode} onChange={(event) => setRecoveryCode(event.target.value.toUpperCase().replace(/[^A-F0-9]/g, '').slice(0, 8))} autoComplete="off" maxLength={8} placeholder="Pegá aquí el código de 8 caracteres" className="w-full rounded-lg border border-slate-500 bg-slate-950 px-3 py-3 font-mono text-lg tracking-widest uppercase text-white outline-none focus:border-emerald-400" />
          <button type="button" disabled={recoveryBusy || !callsign.trim() || recoveryCode.length !== 8} onClick={() => { void recoverDevice(); }} className="w-full rounded-xl bg-emerald-400 px-4 py-3 font-black text-slate-950 disabled:opacity-50">{recoveryBusy ? 'Recuperando…' : 'Confirmar recuperación autorizada'}</button>
        </div>}
        {!recoveryMode && !reportMode && <div className="mt-4">
          <label htmlFor="initial-sd" className="mb-1 block text-sm font-semibold">Ingresá tu SD o indicativo</label>
          <input id="initial-sd" value={callsign} onChange={(event) => setCallsign(event.target.value.toUpperCase())} autoComplete="off" maxLength={24} placeholder="Ej.: LU1ABC" className="w-full rounded-lg border border-slate-500 bg-slate-950 px-3 py-3 font-mono text-base uppercase text-white outline-none focus:border-sky-400" />
          <p className="mt-2 text-xs text-slate-400">Ingresá una SD o indicativo válido de radioaficionado o de 11 metros.</p>
        </div>}
        {error && <p role="alert" className="mt-3 rounded-lg bg-red-950 p-3 text-sm text-red-200">{error}</p>}
        {!recoveryMode && !reportMode && <button type="button" disabled={busy || !callsign.trim()} onClick={() => { void validate(); }} className="mt-4 w-full rounded-xl bg-sky-500 px-4 py-3 font-black text-slate-950 disabled:cursor-not-allowed disabled:opacity-50">{busy ? 'Validando…' : 'Validar y continuar'}</button>}
        <p className="mt-3 text-center text-xs text-slate-400">Este aviso no volverá a aparecer en este dispositivo una vez validada la identidad.</p>
      </section>
    </div>
  );
};
