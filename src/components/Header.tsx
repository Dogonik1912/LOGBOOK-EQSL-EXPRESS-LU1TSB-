/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Settings, MessageCircle, Download, Smartphone, Share2, Copy, ChevronDown, Thermometer, Droplets, CloudSun, CloudRain, Sun, Cloud, CloudLightning, Snowflake, LoaderCircle, Compass, X, RefreshCw, Bell } from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import { detectBrowserLanguage, getLocalizedShareText, normalizeLanguage, resolveShareLanguage, type AppLanguage } from '../services/appLanguage';
import { ShareLanguageSelector } from './ShareLanguageSelector';
import { LanguageSelector } from './LanguageSelector';
import { countryForCallsign, flagForCallsign } from '../services/callsignCountry';
import { openUserProfile } from './UserPublicProfile';
import { getUtcNow, syncUtcClock } from '../services/utcClock';

type AccountIdentity = { callsign: string; identity_type: 'ham' | '11m'; is_primary: boolean };
type OnlineIdentity = { callsign: string; room: 'ham' | '11m' };

interface HeaderProps {
  onOpenSettings: () => void;
  onOpenReplyModal?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenSettings,
}) => {
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  type AppUpdateState = 'checking' | 'current' | 'pending' | 'offline' | 'error';
  const [appUpdateState, setAppUpdateState] = useState<AppUpdateState>(() => typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'checking');
  const [appUpdateBusy, setAppUpdateBusy] = useState(false);
  const updateRegistrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const updateRequestedRef = useRef(false);
  const [compassHeading, setCompassHeading] = useState<number | null>(null);
  const [compassOpen, setCompassOpen] = useState(false);
  const isFixedDevice = typeof navigator !== 'undefined' && !/android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);
  const [compassStatus, setCompassStatus] = useState(() => isFixedDevice
    ? 'Norte de referencia fijo: N arriba. Este equipo no informa su orientación física.'
    : 'Tocá para activar la brújula');
  const compassHandlerRef = useRef<((event: DeviceOrientationEvent) => void) | null>(null);
  // El service worker descarga versiones nuevas en segundo plano, pero solo
  // se activa y recarga la página cuando la persona lo solicita.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) {
      setAppUpdateState('current');
      return;
    }
    let disposed = false;
    let registration: ServiceWorkerRegistration | null = null;
    let hadController = Boolean(navigator.serviceWorker.controller);

    const handleUpdateFound = () => {
      if (!registration?.installing) return;
      // La descarga en segundo plano no debe dejar una ruedita amarilla girando.
      // Rojo indica que hay una versión pendiente; el botón solo gira durante la consulta manual.
      setAppUpdateState('pending');
      registration.installing.addEventListener('statechange', () => {
        if (registration?.waiting || registration?.installing?.state === 'installed') {
          // La versión nueva queda descargada, pero espera a que se cierre esta sesión.
          setAppUpdateState('pending');
        }
      });
    };
    const handleControllerChange = () => {
      // El flujo manual espera este evento y hace una sola recarga controlada.
      // Un cambio espontáneo nunca interrumpe la sesión activa.
      if (hadController) setAppUpdateState('pending');
      hadController = true;
    };
    const handleOffline = () => setAppUpdateState('offline');
    const handleOnline = () => setAppUpdateState(registration?.waiting ? 'pending' : 'current');
    let assetCheckInFlight = false;
    const checkPublishedAssets = async () => {
      if (!navigator.onLine || disposed || document.visibilityState !== 'visible' || assetCheckInFlight) return;
      assetCheckInFlight = true;
      try {
        const response = await fetch(`/index.html?lb_update_check=${Date.now()}`, { cache: 'no-store' });
        if (!response.ok) return;
        const html = await response.text();
        const latestDocument = new DOMParser().parseFromString(html, 'text/html');
        const selector = 'script[type="module"][src], link[rel="stylesheet"][href]';
        const signature = (source: Document) => Array.from(source.querySelectorAll(selector))
          .map((element) => element instanceof HTMLScriptElement ? element.src : (element as HTMLLinkElement).href)
          .filter(Boolean)
          .map((value) => new URL(value, window.location.origin).pathname)
          .sort()
          .join('|');
        const latest = signature(latestDocument);
        const current = signature(document);
        if (latest && current && latest !== current) setAppUpdateState('pending');
      } catch {
        // A temporary check failure must not interrupt the current session.
      } finally {
        assetCheckInFlight = false;
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void checkPublishedAssets();
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    void checkPublishedAssets();
    const publishedAssetCheckInterval = window.setInterval(() => void checkPublishedAssets(), 10 * 60 * 1000);
    navigator.serviceWorker.ready.then((readyRegistration) => {
      if (disposed) return;
      registration = readyRegistration;
      updateRegistrationRef.current = readyRegistration;
      readyRegistration.addEventListener('updatefound', handleUpdateFound);
      if (readyRegistration.waiting) setAppUpdateState('pending');
      else setAppUpdateState(navigator.onLine ? 'current' : 'offline');
    }).catch(() => {
      if (!disposed) setAppUpdateState(navigator.onLine ? 'error' : 'offline');
    });

    return () => {
      disposed = true;
      registration?.removeEventListener('updatefound', handleUpdateFound);
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(publishedAssetCheckInterval);
    };
  }, []);


  const activateCompass = async () => {
    try {
      if (!('DeviceOrientationEvent' in window)) {
        setCompassHeading(null);
        setCompassStatus('Norte de referencia fijo: N arriba. Este equipo no dispone de sensor para conocer hacia dónde está orientada físicamente la pantalla.');
        return;
      }
      const orientation = window.DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };
      // Safari/iOS exige que requestPermission se invoque directamente desde una acción del usuario.
      if (typeof orientation.requestPermission === 'function') {
        const permission = await orientation.requestPermission();
        if (permission !== 'granted') {
          setCompassStatus('Permiso denegado. Revisá los permisos de movimiento y orientación del navegador.');
          return;
        }
      } else {
        setCompassStatus('Activando sensor… Si no aparece el rumbo, habilitá sensores de movimiento para este sitio en los ajustes de Chrome.');
      }

      // Evitar listeners duplicados si se vuelve a tocar el botón.
      if (compassHandlerRef.current) {
        window.removeEventListener('deviceorientation', compassHandlerRef.current as EventListener);
        window.removeEventListener('deviceorientationabsolute', compassHandlerRef.current as EventListener);
      }
      setCompassHeading(null);
      let receivedHeading = false;
      const handleOrientation = (event: DeviceOrientationEvent) => {
        const sensorEvent = event as DeviceOrientationEvent & { webkitCompassHeading?: number; absolute?: boolean };
        let heading: number | null = null;

        let isAbsoluteHeading = false;
        // Safari/iOS entrega directamente el rumbo magnético.
        if (typeof sensorEvent.webkitCompassHeading === 'number' && Number.isFinite(sensorEvent.webkitCompassHeading)) {
          heading = sensorEvent.webkitCompassHeading;
          isAbsoluteHeading = true;
        } else if (
          (sensorEvent.absolute === true || event.type === 'deviceorientationabsolute') &&
          typeof event.alpha === 'number' &&
          Number.isFinite(event.alpha)
        ) {
          // Los eventos absolutos permiten orientar respecto al norte.
          heading = (360 - event.alpha + 360) % 360;
          isAbsoluteHeading = true;
        } else if (typeof event.alpha === 'number' && Number.isFinite(event.alpha)) {
          // Algunos navegadores solo exponen orientación relativa. Mostrarla como aproximada
          // y no afirmar que representa el norte magnético.
          heading = (360 - event.alpha + 360) % 360;
        }

        if (heading !== null) {
          receivedHeading = true;
          setCompassHeading(((heading % 360) + 360) % 360);
          setCompassStatus(isAbsoluteHeading
            ? 'Brújula activa · rumbo respecto al norte'
            : 'Orientación aproximada · este navegador no confirma el norte magnético');
        }
      };
      compassHandlerRef.current = handleOrientation;
      window.addEventListener('deviceorientationabsolute', handleOrientation as EventListener);
      window.addEventListener('deviceorientation', handleOrientation as EventListener);
      setCompassStatus('Buscando el norte magnético… mantené el teléfono horizontal y giralo lentamente');
      window.setTimeout(() => {
        if (!receivedHeading) {
          setCompassStatus('Este navegador no entregó datos de orientación. Comprobá que el sitio use HTTPS, revisá los permisos de sensores y volvé a intentarlo. Si el dispositivo no tiene sensor, no se puede obtener el rumbo.');
        }
      }, 7000);
    } catch (error) {
      setCompassStatus(error instanceof Error ? error.message : 'No se pudo activar el sensor de brújula');
    }
  };

  useEffect(() => () => {
    if (compassHandlerRef.current) {
      window.removeEventListener('deviceorientation', compassHandlerRef.current as EventListener);
      window.removeEventListener('deviceorientationabsolute', compassHandlerRef.current as EventListener);
    }
  }, []);
  const [utcClock, setUtcClock] = useState(() => getUtcNow().toISOString().slice(11, 19));
  const formatLocalDate = () => {
    const now = getUtcNow();
    return `${String(now.getUTCDate()).padStart(2, '0')}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${now.getUTCFullYear()}`;
  };
  const [localDate, setLocalDate] = useState(() => formatLocalDate());
  const [localWeather, setLocalWeather] = useState<{ temperature: number; humidity: number } | null>(null);
  const [weatherStatus, setWeatherStatus] = useState('Cargando clima...');
  const [ipCoordinates, setIpCoordinates] = useState<{ latitude: number; longitude: number } | null>(null);
  const [forecastOpen, setForecastOpen] = useState(false);
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastStatus, setForecastStatus] = useState('');
  const [weeklyForecast, setWeeklyForecast] = useState<Array<{ date: string; code: number; max: number; min: number; rain: number; wind: number }>>([]);
  const describeWeatherCode = (code: number) => {
    if (code === 0) return 'Despejado';
    if ([1, 2].includes(code)) return 'Poco nuboso';
    if (code === 3) return 'Nublado';
    if ([45, 48].includes(code)) return 'Niebla';
    if ([51, 53, 55, 56, 57].includes(code)) return 'Llovizna';
    if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'Lluvia';
    if ([71, 73, 75, 77, 85, 86].includes(code)) return 'Nieve';
    if ([95, 96, 99].includes(code)) return 'Tormentas';
    return 'Variable';
  };
  const WeatherIcon = ({ code }: { code: number }) => {
    if (code === 0) return <Sun className="h-5 w-5 text-amber-400" />;
    if ([1, 2, 3, 45, 48].includes(code)) return <Cloud className="h-5 w-5 text-slate-300" />;
    if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return <CloudRain className="h-5 w-5 text-sky-400" />;
    if ([95, 96, 99].includes(code)) return <CloudLightning className="h-5 w-5 text-yellow-300" />;
    if ([71, 73, 75, 77, 85, 86].includes(code)) return <Snowflake className="h-5 w-5 text-cyan-200" />;
    return <CloudSun className="h-5 w-5 text-slate-300" />;
  };
  const loadWeeklyForecast = async (latitude: number, longitude: number) => {
    setForecastLoading(true);
    setForecastStatus('Consultando pronóstico semanal…');
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(String(latitude)) +
        '&longitude=' + encodeURIComponent(String(longitude)) +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max&forecast_days=7&timezone=auto';
      const response = await fetch(url);
      if (!response.ok) throw new Error('Forecast unavailable');
      const data = await response.json();
      const daily = data?.daily;
      if (!Array.isArray(daily?.time) || !Array.isArray(daily?.weather_code)) throw new Error('Forecast data missing');
      const entries = daily.time.map((date: string, index: number) => ({
        date,
        code: Number(daily.weather_code[index]),
        max: Number(daily.temperature_2m_max[index]),
        min: Number(daily.temperature_2m_min[index]),
        rain: Number(daily.precipitation_probability_max[index]),
        wind: Number(daily.wind_speed_10m_max[index]),
      })).filter((day: { date: string; code: number; max: number; min: number; rain: number; wind: number }) =>
        day.date && Number.isFinite(day.code) && Number.isFinite(day.max) && Number.isFinite(day.min));
      setWeeklyForecast(entries);
      setForecastStatus(entries.length ? 'Pronóstico actualizado · fuente: Open-Meteo' : 'No hay datos semanales disponibles.');
    } catch {
      setForecastStatus('No se pudo obtener el pronóstico. Intentá nuevamente.');
    } finally {
      setForecastLoading(false);
    }
  };
  const toggleForecast = () => {
    const willOpen = !forecastOpen;
    setForecastOpen(willOpen);
    if (!willOpen || weeklyForecast.length || forecastLoading) return;
    setForecastStatus('Buscando la ubicación de este dispositivo…');
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => { void loadWeeklyForecast(position.coords.latitude, position.coords.longitude); },
        () => {
          if (ipCoordinates) void loadWeeklyForecast(ipCoordinates.latitude, ipCoordinates.longitude);
          else setForecastStatus('No se pudo obtener la ubicación. Revisá el permiso de ubicación e intentá nuevamente.');
        },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 30 * 60 * 1000 },
      );
    } else if (ipCoordinates) {
      void loadWeeklyForecast(ipCoordinates.latitude, ipCoordinates.longitude);
    } else {
      setForecastStatus('Ubicación no disponible en este dispositivo.');
    }
  };
  useEffect(() => {
    let cancelled = false;
    const loadWeather = async () => {
      try {
        // Ubicación aproximada por IP: no solicita permiso de geolocalización al navegador.
        const locationResponse = await fetch('https://ipapi.co/json/');
        if (!locationResponse.ok) throw new Error('Location unavailable');
        const location = await locationResponse.json();
        // Si el operador no configuró un país, usar el código aproximado por IP
        // para elegir los colores de la bandera. No se solicita GPS ni permiso.
        if (!localStorage.getItem('user_country') && typeof location?.country_code === 'string' && location.country_code.trim()) {
          const detectedCountry = location.country_code.trim().toLowerCase();
          localStorage.setItem('user_country', detectedCountry);
          setCountry(detectedCountry);
        }
        const latitude = Number(location?.latitude);
        const longitude = Number(location?.longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) throw new Error('Location unavailable');
        if (!cancelled) setIpCoordinates({ latitude, longitude });
        const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(String(latitude)) +
          '&longitude=' + encodeURIComponent(String(longitude)) +
          '&current=temperature_2m,relative_humidity_2m&timezone=auto';
        const weatherResponse = await fetch(url);
        if (!weatherResponse.ok) throw new Error('Weather unavailable');
        const data = await weatherResponse.json();
        if (cancelled) return;
        const temperature = Number(data?.current?.temperature_2m);
        const humidity = Number(data?.current?.relative_humidity_2m);
        if (Number.isFinite(temperature) && Number.isFinite(humidity)) {
          setLocalWeather({ temperature: Math.round(temperature), humidity: Math.round(humidity) });
          setWeatherStatus('Datos meteorológicos actualizados');
        }
      } catch {
        // Si los servicios no responden, ocultamos los valores en vez de inventarlos.
        if (!cancelled) { setLocalWeather(null); setWeatherStatus('Clima no disponible'); }
      }
    };
    void loadWeather();
    const refreshTimer = window.setInterval(() => { void loadWeather(); }, 30 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(refreshTimer);
    };
  }, []);
  useEffect(() => {
    let disposed = false;
    const updateClocks = () => {
      const now = getUtcNow();
      setUtcClock(now.toISOString().slice(11, 19));
      setLocalDate(formatLocalDate());
    };
    const synchronize = async () => {
      await syncUtcClock();
      if (!disposed) updateClocks();
    };
    void synchronize();
    updateClocks();
    const timer = window.setInterval(updateClocks, 1000);
    const syncTimer = window.setInterval(() => { void synchronize(); }, 60000);
    const onResume = () => { if (!document.hidden) void synchronize(); };
    window.addEventListener('online', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.clearInterval(syncTimer);
      window.removeEventListener('online', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, []);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showInstallHint, setShowInstallHint] = useState(false);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const [showProfileSetupHint, setShowProfileSetupHint] = useState(false);
  const [appUserCount, setAppUserCount] = useState<number | null>(null);
  const [onlineIdentities, setOnlineIdentities] = useState<OnlineIdentity[]>([]);
  const [onlineRosterOpen, setOnlineRosterOpen] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [ft8BridgeInfoOpen, setFt8BridgeInfoOpen] = useState(false);
  const shareButtonRef = useRef<HTMLButtonElement | null>(null);
  const [shareMenuPosition, setShareMenuPosition] = useState<React.CSSProperties>({});
  const toggleShareMenu = () => {
    if (shareMenuOpen) {
      setShareMenuOpen(false);
      return;
    }
    setShareLanguage('auto');
    const anchor = shareButtonRef.current?.getBoundingClientRect();
    if (anchor) {
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const menuWidth = Math.min(240, viewportWidth - 16);
      const menuMaxHeight = Math.min(Math.floor(viewportHeight * 0.75), viewportHeight - 16);
      const left = Math.max(8, Math.min(anchor.left + anchor.width / 2 - menuWidth / 2, viewportWidth - menuWidth - 8));
      let top = anchor.bottom + 8;
      if (top + menuMaxHeight > viewportHeight - 8) top = viewportHeight - menuMaxHeight - 8;
      if (top < anchor.bottom && anchor.top - menuMaxHeight - 8 >= 8) top = anchor.top - menuMaxHeight - 8;
      setShareMenuPosition({ position: 'fixed', left, top, width: menuWidth, maxHeight: menuMaxHeight, zIndex: 10000 });
    }
    setShareMenuOpen(true);
  };
  const [shareCopied, setShareCopied] = useState(false);
  const [shareLanguage, setShareLanguage] = useState<'auto' | AppLanguage>('auto');
  const shareUrl = 'https://logbook-eqsl-express-lu-1-tsb.vercel.app/';
  const bridgeShareUrl = shareUrl + 'ft8-bridge';
  const shareText = getLocalizedShareText(resolveShareLanguage(shareLanguage));
  const makeShareOptions = (url: string, message: string, title: string) => [
    { name: 'WhatsApp', mark: 'wa', color: 'bg-green-600', url: () => 'https://wa.me/?text=' + encodeURIComponent(message + ' ' + url) },
    { name: 'Telegram', mark: 'tg', color: 'bg-sky-500', url: () => 'https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(message) },
    { name: 'Instagram', mark: 'ig', color: 'bg-pink-600', url: () => 'https://www.instagram.com/' },
    { name: 'X', mark: 'X', color: 'bg-black', url: () => 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(message) + '&url=' + encodeURIComponent(url) },
    { name: 'Facebook', mark: 'f', color: 'bg-blue-700', url: () => 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url) },
    { name: 'TikTok', mark: '♪', color: 'bg-black', url: () => 'https://www.tiktok.com/' },
    { name: 'Messenger', mark: 'm', color: 'bg-blue-600', url: () => 'https://www.facebook.com/dialog/send?link=' + encodeURIComponent(url) },
    { name: 'Gmail', mark: 'M', color: 'bg-red-600', url: () => 'https://mail.google.com/mail/?view=cm&fs=1&su=' + encodeURIComponent(title) + '&body=' + encodeURIComponent(message + '\\n' + url) },
    { name: 'Outlook', mark: 'O', color: 'bg-sky-700', url: () => 'https://outlook.live.com/mail/0/deeplink/compose?subject=' + encodeURIComponent(title) + '&body=' + encodeURIComponent(message + '\\n' + url) },
  ];
  const bridgeShareText = 'Conocé LOGBOOK FT8 BRIDGE y seguí la guía paso a paso para conectarlo con LOGBOOK eQSL EXPRESS.';
  const isMobileDevice = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const isWindowsDevice = /Windows NT/i.test(navigator.userAgent);
  const bridgeInstallerUrl = 'https://dldbyqdrxprvwgbezixw.supabase.co/storage/v1/object/public/ft8-bridge-downloads/LogBook-FT8-Bridge-Setup-Windows.exe';
  const handleShareChoice = async (name: string, url: string, targetUrl: string, message: string, title: string) => {
    setShareMenuOpen(false);
    if (name === 'Facebook' || name === 'Messenger') {
      if (typeof navigator.share === 'function') {
        try { await navigator.share({ title, text: message, url: targetUrl }); return; }
        catch (error) { if ((error as Error)?.name === 'AbortError') return; }
      }
      try { await navigator.clipboard.writeText(message + ' ' + targetUrl); } catch { /* El botón Copiar mensaje y link sigue disponible. */ }
      window.alert('No se abrió el menú para compartir. El enlace quedó copiado si el navegador lo permitió.');
      return;
    }
    if (name === 'Instagram' || name === 'TikTok') {
      try { await navigator.clipboard.writeText(message + ' ' + targetUrl); } catch { /* El usuario puede copiarlo manualmente. */ }
      window.open(url, '_blank', 'noopener,noreferrer');
      window.alert('Pegá el enlace en tu publicación.');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };
  const copyShareLink = async (url: string, message?: string) => {
    try {
      await navigator.clipboard.writeText(message ? message + '\n' + url : url);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 1800);
    } catch { window.alert('No se pudo copiar automáticamente.'); }
  };

  // Colores del indicativo inspirados en la bandera del país seleccionado.
  // Se admiten nombres habituales y códigos de país guardados por la app.
  const getCallsignCharacterClass = (character: string, countryValue: string) => {
    const key = (countryValue || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    const palettes: Record<string, { letters: string; digits: string }> = {
      argentina: { letters: 'text-sky-500', digits: 'text-yellow-500' }, ar: { letters: 'text-sky-500', digits: 'text-yellow-500' }, arg: { letters: 'text-sky-500', digits: 'text-yellow-500' },
      brasil: { letters: 'text-green-600', digits: 'text-yellow-500' }, brazil: { letters: 'text-green-600', digits: 'text-yellow-500' }, br: { letters: 'text-green-600', digits: 'text-yellow-500' },
      espana: { letters: 'text-red-600', digits: 'text-yellow-500' }, spain: { letters: 'text-red-600', digits: 'text-yellow-500' }, es: { letters: 'text-red-600', digits: 'text-yellow-500' },
      uruguay: { letters: 'text-sky-500', digits: 'text-yellow-500' }, uy: { letters: 'text-sky-500', digits: 'text-yellow-500' },
      colombia: { letters: 'text-blue-600', digits: 'text-yellow-500' }, co: { letters: 'text-blue-600', digits: 'text-yellow-500' },
      venezuela: { letters: 'text-blue-600', digits: 'text-yellow-500' }, ve: { letters: 'text-blue-600', digits: 'text-yellow-500' },
      ecuador: { letters: 'text-blue-700', digits: 'text-yellow-500' }, ec: { letters: 'text-blue-700', digits: 'text-yellow-500' },
      chile: { letters: 'text-red-600', digits: 'text-blue-600' }, cl: { letters: 'text-red-600', digits: 'text-blue-600' },
      mexico: { letters: 'text-green-600', digits: 'text-red-600' }, mx: { letters: 'text-green-600', digits: 'text-red-600' },
      portugal: { letters: 'text-green-600', digits: 'text-red-600' }, pt: { letters: 'text-green-600', digits: 'text-red-600' },
      italia: { letters: 'text-green-600', digits: 'text-red-600' }, italy: { letters: 'text-green-600', digits: 'text-red-600' }, it: { letters: 'text-green-600', digits: 'text-red-600' },
      francia: { letters: 'text-blue-700', digits: 'text-red-600' }, france: { letters: 'text-blue-700', digits: 'text-red-600' }, fr: { letters: 'text-blue-700', digits: 'text-red-600' },
      alemania: { letters: 'text-red-600', digits: 'text-yellow-500' }, germany: { letters: 'text-red-600', digits: 'text-yellow-500' }, de: { letters: 'text-red-600', digits: 'text-yellow-500' },
      'estados unidos': { letters: 'text-blue-700', digits: 'text-red-600' }, usa: { letters: 'text-blue-700', digits: 'text-red-600' }, us: { letters: 'text-blue-700', digits: 'text-red-600' },
      'reino unido': { letters: 'text-blue-700', digits: 'text-red-600' }, uk: { letters: 'text-blue-700', digits: 'text-red-600' }, gb: { letters: 'text-blue-700', digits: 'text-red-600' },
      canada: { letters: 'text-red-600', digits: 'text-red-600' }, ca: { letters: 'text-red-600', digits: 'text-red-600' },
      japon: { letters: 'text-red-600', digits: 'text-slate-950' }, japan: { letters: 'text-red-600', digits: 'text-slate-950' }, jp: { letters: 'text-red-600', digits: 'text-slate-950' },
      australia: { letters: 'text-blue-700', digits: 'text-red-600' }, au: { letters: 'text-blue-700', digits: 'text-red-600' },
      'nueva zelanda': { letters: 'text-blue-700', digits: 'text-red-600' }, 'new zealand': { letters: 'text-blue-700', digits: 'text-red-600' }, nz: { letters: 'text-blue-700', digits: 'text-red-600' },
      paraguay: { letters: 'text-red-600', digits: 'text-blue-700' }, py: { letters: 'text-red-600', digits: 'text-blue-700' },
      bolivia: { letters: 'text-green-600', digits: 'text-red-600' }, bo: { letters: 'text-green-600', digits: 'text-red-600' },
      peru: { letters: 'text-red-600', digits: 'text-red-600' }, pe: { letters: 'text-red-600', digits: 'text-red-600' },
      // Países adicionales (códigos ISO y nombres comunes); los tonos representan colores de sus banderas.
      af: { letters: 'text-green-600', digits: 'text-red-600' }, al: { letters: 'text-red-600', digits: 'text-slate-950' },
      dz: { letters: 'text-green-600', digits: 'text-red-600' }, ad: { letters: 'text-red-600', digits: 'text-yellow-500' },
      ao: { letters: 'text-red-600', digits: 'text-yellow-500' }, ag: { letters: 'text-red-600', digits: 'text-blue-700' },
      am: { letters: 'text-red-600', digits: 'text-blue-700' }, az: { letters: 'text-blue-700', digits: 'text-red-600' },
      bs: { letters: 'text-blue-700', digits: 'text-yellow-500' }, bh: { letters: 'text-red-600', digits: 'text-slate-950' },
      bd: { letters: 'text-green-600', digits: 'text-red-600' }, bb: { letters: 'text-blue-700', digits: 'text-yellow-500' },
      by: { letters: 'text-red-600', digits: 'text-green-600' }, bz: { letters: 'text-blue-700', digits: 'text-red-600' },
      bj: { letters: 'text-green-600', digits: 'text-yellow-500' }, bt: { letters: 'text-yellow-500', digits: 'text-orange-600' },
      ba: { letters: 'text-blue-700', digits: 'text-yellow-500' }, bw: { letters: 'text-sky-500', digits: 'text-slate-950' },
      bn: { letters: 'text-yellow-500', digits: 'text-slate-950' }, bg: { letters: 'text-red-600', digits: 'text-green-600' },
      bf: { letters: 'text-red-600', digits: 'text-green-600' }, bi: { letters: 'text-red-600', digits: 'text-green-600' },
      kh: { letters: 'text-blue-700', digits: 'text-red-600' }, cm: { letters: 'text-green-600', digits: 'text-red-600' },
      cv: { letters: 'text-blue-700', digits: 'text-red-600' }, cf: { letters: 'text-blue-700', digits: 'text-green-600' },
      td: { letters: 'text-blue-700', digits: 'text-red-600' }, cn: { letters: 'text-red-600', digits: 'text-yellow-500' },
      km: { letters: 'text-green-600', digits: 'text-yellow-500' }, cg: { letters: 'text-green-600', digits: 'text-red-600' },
      cd: { letters: 'text-blue-700', digits: 'text-red-600' }, ci: { letters: 'text-orange-600', digits: 'text-green-600' },
      hr: { letters: 'text-red-600', digits: 'text-blue-700' }, cy: { letters: 'text-orange-500', digits: 'text-green-600' },
      dj: { letters: 'text-sky-500', digits: 'text-green-600' }, dm: { letters: 'text-green-600', digits: 'text-yellow-500' },
      eg: { letters: 'text-red-600', digits: 'text-slate-950' }, sv: { letters: 'text-blue-700', digits: 'text-yellow-500' },
      er: { letters: 'text-red-600', digits: 'text-green-600' }, ee: { letters: 'text-blue-700', digits: 'text-slate-950' },
      et: { letters: 'text-blue-700', digits: 'text-slate-950' }, fj: { letters: 'text-sky-500', digits: 'text-red-600' },
      ga: { letters: 'text-green-600', digits: 'text-yellow-500' }, gm: { letters: 'text-red-600', digits: 'text-green-600' },
      ge: { letters: 'text-red-600', digits: 'text-slate-950' }, gh: { letters: 'text-green-600', digits: 'text-yellow-500' },
      gd: { letters: 'text-red-600', digits: 'text-yellow-500' }, gt: { letters: 'text-sky-500', digits: 'text-slate-950' },
      gn: { letters: 'text-green-600', digits: 'text-yellow-500' }, gw: { letters: 'text-red-600', digits: 'text-green-600' },
      gy: { letters: 'text-green-600', digits: 'text-yellow-500' }, ht: { letters: 'text-blue-700', digits: 'text-red-600' },
      hn: { letters: 'text-sky-500', digits: 'text-slate-950' }, is: { letters: 'text-blue-700', digits: 'text-red-600' },
      ir: { letters: 'text-green-600', digits: 'text-red-600' }, iq: { letters: 'text-red-600', digits: 'text-green-600' },
      il: { letters: 'text-blue-700', digits: 'text-slate-950' }, jm: { letters: 'text-green-600', digits: 'text-yellow-500' },
      jo: { letters: 'text-red-600', digits: 'text-green-600' }, kz: { letters: 'text-sky-500', digits: 'text-yellow-500' },
      ke: { letters: 'text-red-600', digits: 'text-green-600' }, kw: { letters: 'text-green-600', digits: 'text-red-600' },
      kg: { letters: 'text-red-600', digits: 'text-yellow-500' }, la: { letters: 'text-red-600', digits: 'text-blue-700' },
      lv: { letters: 'text-red-600', digits: 'text-slate-950' }, lb: { letters: 'text-red-600', digits: 'text-green-600' },
      ls: { letters: 'text-blue-700', digits: 'text-green-600' }, lr: { letters: 'text-red-600', digits: 'text-blue-700' },
      ly: { letters: 'text-green-600', digits: 'text-red-600' }, li: { letters: 'text-red-600', digits: 'text-blue-700' },
      lt: { letters: 'text-yellow-500', digits: 'text-green-600' }, lu: { letters: 'text-sky-500', digits: 'text-red-600' },
      mg: { letters: 'text-red-600', digits: 'text-green-600' }, mw: { letters: 'text-red-600', digits: 'text-slate-950' },
      my: { letters: 'text-blue-700', digits: 'text-red-600' }, mv: { letters: 'text-red-600', digits: 'text-green-600' },
      ml: { letters: 'text-green-600', digits: 'text-yellow-500' }, mt: { letters: 'text-red-600', digits: 'text-slate-950' },
      mr: { letters: 'text-green-600', digits: 'text-yellow-500' }, mu: { letters: 'text-red-600', digits: 'text-green-600' },
      md: { letters: 'text-blue-700', digits: 'text-red-600' }, mc: { letters: 'text-red-600', digits: 'text-slate-950' },
      mn: { letters: 'text-red-600', digits: 'text-blue-700' }, me: { letters: 'text-red-600', digits: 'text-yellow-500' },
      ma: { letters: 'text-red-600', digits: 'text-green-600' }, mz: { letters: 'text-green-600', digits: 'text-red-600' },
      mm: { letters: 'text-yellow-500', digits: 'text-green-600' }, na: { letters: 'text-blue-700', digits: 'text-red-600' },
      np: { letters: 'text-red-600', digits: 'text-blue-700' }, ne: { letters: 'text-orange-600', digits: 'text-green-600' },
      ng: { letters: 'text-green-600', digits: 'text-slate-950' }, kp: { letters: 'text-red-600', digits: 'text-blue-700' },
      mk: { letters: 'text-red-600', digits: 'text-yellow-500' }, om: { letters: 'text-red-600', digits: 'text-green-600' },
      pk: { letters: 'text-green-600', digits: 'text-slate-950' }, ps: { letters: 'text-red-600', digits: 'text-green-600' },
      ph: { letters: 'text-blue-700', digits: 'text-red-600' }, qa: { letters: 'text-purple-800', digits: 'text-slate-950' },
      rw: { letters: 'text-sky-500', digits: 'text-yellow-500' }, kn: { letters: 'text-green-600', digits: 'text-red-600' },
      lc: { letters: 'text-sky-500', digits: 'text-yellow-500' }, vc: { letters: 'text-blue-700', digits: 'text-green-600' },
      ws: { letters: 'text-red-600', digits: 'text-blue-700' }, sm: { letters: 'text-blue-700', digits: 'text-red-600' },
      st: { letters: 'text-green-600', digits: 'text-yellow-500' }, sa: { letters: 'text-green-600', digits: 'text-slate-950' },
      sn: { letters: 'text-green-600', digits: 'text-yellow-500' }, rs: { letters: 'text-red-600', digits: 'text-blue-700' },
      sc: { letters: 'text-sky-500', digits: 'text-yellow-500' }, sl: { letters: 'text-green-600', digits: 'text-blue-700' },
      sg: { letters: 'text-red-600', digits: 'text-slate-950' }, sk: { letters: 'text-blue-700', digits: 'text-red-600' },
      si: { letters: 'text-blue-700', digits: 'text-red-600' }, so: { letters: 'text-sky-500', digits: 'text-slate-950' },
      za: { letters: 'text-green-600', digits: 'text-yellow-500' }, ss: { letters: 'text-red-600', digits: 'text-green-600' },
      lk: { letters: 'text-orange-600', digits: 'text-green-600' }, sd: { letters: 'text-red-600', digits: 'text-green-600' },
      sr: { letters: 'text-green-600', digits: 'text-red-600' }, sz: { letters: 'text-blue-700', digits: 'text-red-600' },
      sy: { letters: 'text-red-600', digits: 'text-green-600' }, tj: { letters: 'text-red-600', digits: 'text-green-600' },
      tz: { letters: 'text-green-600', digits: 'text-yellow-500' }, th: { letters: 'text-red-600', digits: 'text-blue-700' },
      tl: { letters: 'text-red-600', digits: 'text-yellow-500' }, tg: { letters: 'text-green-600', digits: 'text-yellow-500' },
      to: { letters: 'text-red-600', digits: 'text-slate-950' }, tt: { letters: 'text-red-600', digits: 'text-slate-950' },
      tn: { letters: 'text-red-600', digits: 'text-slate-950' }, tm: { letters: 'text-green-600', digits: 'text-slate-950' },
      ug: { letters: 'text-yellow-500', digits: 'text-black' }, ae: { letters: 'text-green-600', digits: 'text-red-600' },
      uz: { letters: 'text-sky-500', digits: 'text-green-600' }, vu: { letters: 'text-green-600', digits: 'text-red-600' },
      ye: { letters: 'text-red-600', digits: 'text-slate-950' }, zm: { letters: 'text-green-600', digits: 'text-orange-600' },
      zw: { letters: 'text-green-600', digits: 'text-yellow-500' }
    };
    const palette = palettes[key] || { letters: 'text-slate-950', digits: 'text-slate-950' };
    return /\d/.test(character) ? palette.digits : palette.letters;
  };
  const readCallsign = () => (localStorage.getItem('community_chat_sd') || '').trim().toUpperCase();
  const [callsign, setCallsign] = useState(() => readCallsign());
  const [accountIdentities, setAccountIdentities] = useState<AccountIdentity[]>([]);
  const [activeIdentityCallsign, setActiveIdentityCallsign] = useState(() => (localStorage.getItem('community_chat_active_callsign') || readCallsign() || localStorage.getItem('user_callsign') || '').trim().toUpperCase());
  const [deviceSyncStatus, setDeviceSyncStatus] = useState<'checking' | 'authorized' | 'needs_sync' | 'no_account'>('checking');
  const [deviceSyncCode, setDeviceSyncCode] = useState('');
  const [deviceSyncBusy, setDeviceSyncBusy] = useState(false);
  const [deviceSyncNotice, setDeviceSyncNotice] = useState('');
  const chooseGlobalIdentity = (next: string) => {
    const selected = accountIdentities.find((item) => item.callsign === next);
    if (!selected) return;
    localStorage.setItem('community_chat_active_callsign', selected.callsign);
    setActiveIdentityCallsign(selected.callsign);
    setCallsign(selected.callsign);
    window.dispatchEvent(new CustomEvent('community-active-identity-changed', { detail: { callsign: selected.callsign } }));
  };
  const [country, setCountry] = useState(() => localStorage.getItem('user_country')?.trim().toLowerCase() || 'argentina');
  // El encabezado queda bloqueado en la imagen que ya estaba mostrándose.
  // La galería de eQSL es independiente y nunca debe reemplazar esta imagen.
  const readHeaderImage = () => {
    // El encabezamiento usa exclusivamente su propia imagen, no la imagen anclada
    // como fondo eQSL. La selección explícita tiene prioridad sobre copias antiguas.
    const explicitlyChosen = localStorage.getItem('app_header_image');
    if (explicitlyChosen) {
      if (localStorage.getItem('app_header_image_locked') !== explicitlyChosen) {
        localStorage.setItem('app_header_image_locked', explicitlyChosen);
      }
      return explicitlyChosen;
    }
    return localStorage.getItem('app_header_image_locked') || '';
  };
  const [headerImage, setHeaderImage] = useState(() => readHeaderImage());
  const [appIcon, setAppIcon] = useState(() => localStorage.getItem('app_icon_image') || '');

  useEffect(() => {
    let active = true;
    let checkTimer = 0;
    const checkPublicProfileCompletion = async () => {
      const token = localStorage.getItem('community_chat_identity_token') || '';
      const callsign = (activeIdentityCallsign || readCallsign() || localStorage.getItem('user_callsign') || '').trim().toUpperCase();
      const hintSeenKey = `lb_profile_photo_hint_seen:${callsign || 'default'}`;
      if (localStorage.getItem(hintSeenKey) === '1') { if (active) setShowProfileSetupHint(false); return; }
      if (!supabase || !token || callsign.length < 3) { if (active) setShowProfileSetupHint(false); return; }
      try {
        const { data, error } = await supabase.rpc('community_public_profile_details', { p_callsigns: [callsign] });
        if (!active || error) return;
        const row = Array.isArray(data) ? data.find((item: any) => String(item.callsign || '').trim().toUpperCase() === callsign) : null;
        const hasGrid = Boolean(String(row?.grid_locator || row?.maidenhead_locator || localStorage.getItem('user_grid_locator') || '').trim());
        const hasQra = Boolean(String(row?.qra_operator || localStorage.getItem('radio_license_holder_name') || '').trim());
        setShowProfileSetupHint(!(hasGrid && hasQra));
      } catch { /* Si no se puede consultar, no se interrumpe el uso de LogBook. */ }
    };
    void checkPublicProfileCompletion();
    const onProfileUpdated = () => { window.clearTimeout(checkTimer); checkTimer = window.setTimeout(() => void checkPublicProfileCompletion(), 250); };
    window.addEventListener('user-profile-updated', onProfileUpdated);
    window.addEventListener('community-active-identity-changed', onProfileUpdated);
    return () => { active = false; window.clearTimeout(checkTimer); window.removeEventListener('user-profile-updated', onProfileUpdated); window.removeEventListener('community-active-identity-changed', onProfileUpdated); };
  }, [activeIdentityCallsign]);

  useEffect(() => {
    let active = true;
    const loadAccountIdentities = async () => {
      const token = localStorage.getItem('community_chat_identity_token') || '';
      const root = (readCallsign() || localStorage.getItem('user_callsign') || '').trim().toUpperCase();
      if (!supabase || !token) return;
      if (root) {
        const { data: syncData } = await supabase.rpc('community_device_sync_status', { p_callsign: root, p_token: token });
        if (!active) return;
        const status = String(syncData?.status || 'no_account');
        setDeviceSyncStatus(status === 'needs_sync' ? 'needs_sync' : status === 'authorized' ? 'authorized' : 'no_account');
      }
      const { data, error } = await supabase.rpc('community_account_identities', { p_token: token });
      if (!active) return;
      if (error || !Array.isArray(data)) return;
      const options: AccountIdentity[] = data
        .filter((item: any) => item && typeof item.callsign === 'string')
        .map((item: any) => ({
          callsign: String(item.callsign).trim().toUpperCase(),
          identity_type: item.identity_type === '11m' ? '11m' : 'ham',
          is_primary: item.is_primary === true,
        }));
      setAccountIdentities(options);
      if (options.length) setDeviceSyncStatus('authorized');
      if (!options.length) return;
      const stored = (localStorage.getItem('community_chat_active_callsign') || '').trim().toUpperCase();
      const selected = options.find((item) => item.callsign === stored) || options.find((item) => item.is_primary) || options[0];
      if (selected) setActiveIdentityCallsign(selected.callsign);
    };
    const onIdentitiesLoaded = (event: Event) => {
      const detail = (event as CustomEvent<{ identities?: AccountIdentity[]; activeCallsign?: string }>).detail;
      const options = Array.isArray(detail?.identities) ? detail.identities : [];
      setAccountIdentities(options);
      const stored = (localStorage.getItem('community_chat_active_callsign') || detail?.activeCallsign || '').trim().toUpperCase();
      const selected = options.find((item) => item.callsign === stored) || options.find((item) => item.is_primary) || options[0];
      if (selected) setActiveIdentityCallsign(selected.callsign);
    };
    const onActiveIdentityChanged = (event: Event) => {
      const next = String((event as CustomEvent<{ callsign?: string }>).detail?.callsign || '').trim().toUpperCase();
      if (next) setActiveIdentityCallsign(next);
    };
    const onProfileUpdated = () => { void loadAccountIdentities(); };
    void loadAccountIdentities();
    window.addEventListener('community-account-identities-loaded', onIdentitiesLoaded);
    window.addEventListener('community-active-identity-changed', onActiveIdentityChanged);
    window.addEventListener('user-profile-updated', onProfileUpdated);
    window.addEventListener('storage', onProfileUpdated);
    return () => {
      active = false;
      window.removeEventListener('community-account-identities-loaded', onIdentitiesLoaded);
      window.removeEventListener('community-active-identity-changed', onActiveIdentityChanged);
      window.removeEventListener('user-profile-updated', onProfileUpdated);
      window.removeEventListener('storage', onProfileUpdated);
    };
  }, []);

  const requestDeviceSync = async () => {
    const root = (readCallsign() || localStorage.getItem('user_callsign') || '').trim().toUpperCase();
    const token = localStorage.getItem('community_chat_identity_token') || '';
    if (!supabase || !root || !token || deviceSyncBusy) return;
    setDeviceSyncBusy(true);
    setDeviceSyncNotice('');
    const { data, error } = await supabase.rpc('request_community_device_sync', { p_callsign: root, p_new_token: token });
    setDeviceSyncBusy(false);
    if (error || !data?.ok) {
      const reason = data?.reason;
      setDeviceSyncNotice(reason === 'trusted_device_unavailable'
        ? 'No se encontró el dispositivo autorizado principal. Abrí LogBook en ese equipo y volvé a intentar.'
        : reason === 'already_authorized'
          ? 'Este dispositivo ya está sincronizado. Actualizando identidades…'
          : 'No se pudo enviar la solicitud. Comprobá que el otro dispositivo autorizado esté disponible.');
      if (reason === 'already_authorized') window.dispatchEvent(new Event('user-profile-updated'));
      return;
    }
    setDeviceSyncNotice('Solicitud enviada. Abrí Mensajes privados en el otro dispositivo y buscá el aviso de sincronización.');
  };

  const redeemDeviceSync = async () => {
    const root = (readCallsign() || localStorage.getItem('user_callsign') || '').trim().toUpperCase();
    const token = localStorage.getItem('community_chat_identity_token') || '';
    const code = deviceSyncCode.trim().toUpperCase();
    if (!supabase || !root || !token || !/^[A-F0-9]{8}$/.test(code) || deviceSyncBusy) return;
    setDeviceSyncBusy(true);
    setDeviceSyncNotice('');
    const { data, error } = await supabase.rpc('redeem_community_device_sync', {
      p_callsign: root, p_code: code, p_new_token: token,
    });
    setDeviceSyncBusy(false);
    if (error || !data?.ok || typeof data?.identity_token !== 'string') {
      const reason = data?.reason;
      setDeviceSyncNotice(reason === 'expired_or_invalid' || reason === 'invalid_code'
        ? 'El código no es válido o venció. Generá una nueva solicitud desde este dispositivo.'
        : 'No se pudo completar la sincronización. No se modificó ningún dispositivo anterior.');
      return;
    }
    localStorage.setItem('community_chat_identity_token', data.identity_token);
    localStorage.setItem('community_chat_sd', root);
    localStorage.setItem('community_chat_active_callsign', root);
    setDeviceSyncCode('');
    setDeviceSyncStatus('authorized');
    setDeviceSyncNotice('Dispositivo sincronizado. Recuperando tus identidades…');
    window.dispatchEvent(new CustomEvent('community-identity-token-updated', { detail: { token: data.identity_token } }));
    window.dispatchEvent(new Event('user-profile-updated'));
  };

  useEffect(() => {
    const syncCallsign = async () => {
      const savedCallsign = readCallsign();
      setCallsign(savedCallsign);
      // If the local label was lost but this device still has its identity token,
      // recover the callsign associated with that token from the public-chat RPC.
      if (!savedCallsign && supabase) {
        const token = localStorage.getItem('community_chat_identity_token') || '';
        if (token) {
          const { data, error } = await supabase.rpc('resolve_community_callsign', { p_token: token });
          const recovered = !error && typeof data === 'string' ? data.trim().toUpperCase() : '';
          if (recovered) {
            localStorage.setItem('community_chat_sd', recovered);
            setCallsign(recovered);
            window.dispatchEvent(new Event('user-profile-updated'));
          }
        }
      }
      setCountry(localStorage.getItem('user_country')?.trim().toLowerCase() || 'argentina');
      setShareLanguage(normalizeLanguage(localStorage.getItem('app_language')) || detectBrowserLanguage());
      setHeaderImage(readHeaderImage());
      const nextIcon = localStorage.getItem('app_icon_image') || '';
      setAppIcon(nextIcon);
      document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"]').forEach((link) => { link.href = nextIcon || '/icon.svg'; });
    };
    syncCallsign();
    window.addEventListener('user-profile-updated', syncCallsign);
    window.addEventListener('storage', syncCallsign);
    window.addEventListener('user-branding-updated', syncCallsign);
    return () => {
      window.removeEventListener('user-profile-updated', syncCallsign);
      window.removeEventListener('storage', syncCallsign);
      window.removeEventListener('user-branding-updated', syncCallsign);
    };
  }, []);

  useEffect(() => {
    document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"]').forEach((link) => {
      link.href = appIcon || '/icon.svg';
    });
  }, [appIcon]);

  useEffect(() => {
    const checkInstalled = () => {
      // Detectar únicamente el modo de ejecución independiente. La marca histórica
      // de localStorage podía ocultar "Instalar app" incluso después de desinstalarla.
      const runningStandalone = window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches ||
        (navigator as any).standalone === true;
      setIsInstalled(runningStandalone);
      if (!runningStandalone) localStorage.removeItem('logbook_pwa_installed');
    };
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const checkInstallHint = () => setShowInstallHint(localStorage.getItem('logbook_install_header_hint') === '1');
    const clearInstallHint = () => {
      localStorage.removeItem('logbook_install_header_hint');
      setShowInstallHint(false);
    };
    const onAppInstalled = () => {
      clearInstallHint();
      setIsInstalled(true);
      setInstallPrompt(null);
    };
    checkInstalled();
    checkInstallHint();
    window.addEventListener('logbook-install-hint', checkInstallHint);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('logbook-install-hint', checkInstallHint);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const registerInstallation = async () => {
      if (!supabase) return;
      try {
        let installId = localStorage.getItem('logbook_installation_id');
        if (!installId) {
          installId = crypto.randomUUID();
          localStorage.setItem('logbook_installation_id', installId);
        }
        const { error: installationError } = await supabase.rpc('register_app_installation', { p_install_id: installId });
        if (installationError) throw installationError;
        const { data, error } = await supabase.rpc('count_unique_registered_community_users');
        if (error) throw error;
        const count = Number(data);
        if (!cancelled && Number.isFinite(count) && count >= 0) setAppUserCount(count);
      } catch (error) {
        console.warn('No se pudo actualizar el contador de usuarios de LogBook.', error);
      }
    };
    void registerInstallation();
    return () => { cancelled = true; };
  }, []);
  // La presencia global representa sesiones activas en LogBook, no participantes del chat ni de LB COMUNICACIÓN.
  // El roster contiene identidades activas únicas y se filtra según las modalidades vinculadas a esta cuenta.
  useEffect(() => {
    const handleOnlineUsers = (event: Event) => {
      const detail = (event as CustomEvent<{ users?: OnlineIdentity[] }>).detail;
      const unique = new Map<string, OnlineIdentity>();
      (Array.isArray(detail?.users) ? detail.users : []).forEach((user) => {
        const callsign = String(user?.callsign || '').trim().toUpperCase();
        if (!callsign) return;
        const room: 'ham' | '11m' = user.room === '11m' ? '11m' : 'ham';
        unique.set(callsign, { callsign, room });
      });
      const users = Array.from(unique.values()).sort((a, b) => a.callsign.localeCompare(b.callsign));
      setOnlineIdentities(users);
    };
    window.addEventListener('logbook-online-users', handleOnlineUsers);
    return () => window.removeEventListener('logbook-online-users', handleOnlineUsers);
  }, []);
  const allowedOnlineTypes = new Set(accountIdentities.map((identity) => identity.identity_type));
  const onlineHamIdentities = onlineIdentities.filter((identity) => identity.room === 'ham' && allowedOnlineTypes.has('ham'));
  const online11mIdentities = onlineIdentities.filter((identity) => identity.room === '11m' && allowedOnlineTypes.has('11m'));
  const visibleOnlineIdentityCount = onlineHamIdentities.length + online11mIdentities.length;
  const [newRegistrationAdmin, setNewRegistrationAdmin] = useState(() =>
    (localStorage.getItem('community_chat_sd') || localStorage.getItem('user_callsign') || '').trim().toUpperCase() === 'LU1TSB'
  );
  const [newRegistrationUnread, setNewRegistrationUnread] = useState(0);
  const [newRegistrationList, setNewRegistrationList] = useState<string[]>([]);
  const [newRegistrationOpen, setNewRegistrationOpen] = useState(false);
  const [newRegistrationLoading, setNewRegistrationLoading] = useState(false);

  useEffect(() => {
    const refreshAdmin = () => {
      const root = (localStorage.getItem('community_chat_sd') || localStorage.getItem('user_callsign') || '').trim().toUpperCase();
      setNewRegistrationAdmin(root === 'LU1TSB');
    };
    refreshAdmin();
    window.addEventListener('user-profile-updated', refreshAdmin);
    window.addEventListener('storage', refreshAdmin);
    return () => {
      window.removeEventListener('user-profile-updated', refreshAdmin);
      window.removeEventListener('storage', refreshAdmin);
    };
  }, []);

  useEffect(() => {
    const registrationClient = supabase;
    if (!newRegistrationAdmin || !registrationClient) {
      setNewRegistrationUnread(0);
      setNewRegistrationList([]);
      return;
    }
    let active = true;
    const loadNotices = async () => {
      const token = localStorage.getItem('community_chat_identity_token') || '';
      if (!token) return;
      const { data, error } = await registrationClient.rpc('get_new_community_registration_notices', { p_token: token });
      if (!active || error || !data) return;
      const callsigns = Array.isArray(data.callsigns)
        ? data.callsigns.map((item: any) => String(item?.callsign || '').trim().toUpperCase()).filter(Boolean)
        : [];
      setNewRegistrationUnread(Math.max(0, Number(data.unread_count) || 0));
      setNewRegistrationList(callsigns);
    };
    void loadNotices();
    const timer = window.setInterval(() => void loadNotices(), 60000);
    const onIdentityTokenUpdated = () => void loadNotices();
    window.addEventListener('community-identity-token-updated', onIdentityTokenUpdated);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('community-identity-token-updated', onIdentityTokenUpdated);
    };
  }, [newRegistrationAdmin]);

  const toggleNewRegistrationList = async () => {
    const opening = !newRegistrationOpen;
    setNewRegistrationOpen(opening);
    if (!opening || !supabase) return;
    setNewRegistrationLoading(true);
    const token = localStorage.getItem('community_chat_identity_token') || '';
    if (token) {
      const { data, error } = await supabase.rpc('get_new_community_registration_notices', { p_token: token });
      if (!error && data) {
        const callsigns = Array.isArray(data.callsigns)
          ? data.callsigns.map((item: any) => String(item?.callsign || '').trim().toUpperCase()).filter(Boolean)
          : [];
        setNewRegistrationList(callsigns);
        const { error: markError } = await supabase.rpc('mark_new_community_registration_notices_seen', { p_token: token });
        if (!markError) setNewRegistrationUnread(0);
      }
    }
    setNewRegistrationLoading(false);
  };




  const handleAppUpdate = async () => {
    if (appUpdateBusy) return;
    if (!navigator.onLine) {
      setAppUpdateState('offline');
      return;
    }

    setAppUpdateBusy(true);
    setAppUpdateState('checking');
    let timeoutId = 0;
    let checkTimeout = 0;
    try {
      const registration = 'serviceWorker' in navigator
        ? await navigator.serviceWorker.getRegistration()
        : null;
      if (registration) {
        updateRegistrationRef.current = registration;
        // Solicitar una comprobación nueva; no activar ni recargar hasta que
        // la persona haya pulsado este botón y la versión esté descargada.
        try {
          await Promise.race([
            registration.update(),
            new Promise<void>((resolve) => { timeoutId = window.setTimeout(resolve, 5000); }),
          ]);
        } catch { /* La comprobación del HTML sirve como respaldo. */ }
        // Esperar a que termine la descarga del worker antes de decidir recargar.
        if (registration.installing) {
          const installingWorker = registration.installing;
          await Promise.race([
            new Promise<void>((resolve) => {
              if (installingWorker.state === 'installed' || installingWorker.state === 'redundant') { resolve(); return; }
              const onStateChange = () => {
                if (installingWorker.state === 'installed' || installingWorker.state === 'redundant') {
                  installingWorker.removeEventListener('statechange', onStateChange);
                  resolve();
                }
              };
              installingWorker.addEventListener('statechange', onStateChange);
            }),
            new Promise<void>((resolve) => { timeoutId = window.setTimeout(resolve, 10000); }),
          ]);
          if (timeoutId) { window.clearTimeout(timeoutId); timeoutId = 0; }
        }
      }

      const controller = new AbortController();
      checkTimeout = window.setTimeout(() => controller.abort(), 5000);
      const response = await fetch(`/index.html?lb_update_check=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`update-check-http-${response.status}`);
      const latestHtml = await response.text();
      const latestDocument = new DOMParser().parseFromString(latestHtml, 'text/html');
      const assetSelector = 'script[type="module"][src], link[rel="stylesheet"][href]';
      const getAssetSignature = (source: Document) =>
        Array.from(source.querySelectorAll(assetSelector))
          .map((element) => {
            const value = element instanceof HTMLScriptElement ? element.src : (element as HTMLLinkElement).href;
            return value ? new URL(value, window.location.origin).pathname : '';
          })
          .filter(Boolean)
          .sort()
          .join('|');
      const latestSignature = getAssetSignature(latestDocument);
      const currentSignature = getAssetSignature(document);
      const waitingWorker = registration?.waiting;

      if (waitingWorker) {
        // Guardar sección abierta y desplazamiento antes de activar el worker.
        const expandedSections = Array.from(document.querySelectorAll<HTMLElement>('.lb-main-section-toggle[aria-expanded="true"]'))
          .map((item) => (item.textContent || '').replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        const openDetails = Array.from(document.querySelectorAll<HTMLDetailsElement>('details'))
          .map((item, index) => item.open ? index : -1).filter((index) => index >= 0);
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        try {
          sessionStorage.setItem('logbook_update_restore_v1', JSON.stringify({
            scrollY: window.scrollY,
            expandedSections,
            openDetails,
            focusId: active?.id || '',
          }));
        } catch { /* No impedir una actualización si el almacenamiento de sesión está bloqueado. */ }

        updateRequestedRef.current = true;
        const controllerChanged = new Promise<void>((resolve) => {
          const onChange = () => {
            navigator.serviceWorker.removeEventListener('controllerchange', onChange);
            resolve();
          };
          navigator.serviceWorker.addEventListener('controllerchange', onChange, { once: true });
          window.setTimeout(() => {
            navigator.serviceWorker.removeEventListener('controllerchange', onChange);
            resolve();
          }, 8000);
        });
        waitingWorker.postMessage({ type: 'LOGBOOK_ACTIVATE_UPDATE' });
        await controllerChanged;
        // Si el navegador no notificó controllerchange, recargar igualmente:
        // la navegación toma el shell más reciente del servidor.
        window.location.reload();
        return;
      }

      if (registration?.installing && !registration.waiting) {
        // La descarga todavía no terminó: no recargar con el worker anterior.
        setAppUpdateState('pending');
        return;
      }

      if (latestSignature && currentSignature && latestSignature !== currentSignature) {
        const expandedSections = Array.from(document.querySelectorAll<HTMLElement>('.lb-main-section-toggle[aria-expanded="true"]'))
          .map((item) => (item.textContent || '').replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        const openDetails = Array.from(document.querySelectorAll<HTMLDetailsElement>('details'))
          .map((item, index) => item.open ? index : -1).filter((index) => index >= 0);
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        try {
          sessionStorage.setItem('logbook_update_restore_v1', JSON.stringify({
            scrollY: window.scrollY, expandedSections, openDetails, focusId: active?.id || '',
          }));
        } catch { /* sesión privada */ }
        window.location.reload();
        return;
      }

      setAppUpdateState('current');
    } catch (error) {
      console.warn('No se pudo comprobar la actualización de LogBook:', error);
      setAppUpdateState(navigator.onLine ? 'error' : 'offline');
    } finally {
      if (checkTimeout) window.clearTimeout(checkTimeout);
      if (timeoutId) window.clearTimeout(timeoutId);
      setAppUpdateBusy(false);
    }
  };

  const handleInstall = () => {
    if (isInstalled) {
      setInstallHelpOpen(true);
      return;
    }
    if (installPrompt) {
      void (async () => {
        try {
          await installPrompt.prompt();
          const choice = await installPrompt.userChoice;
          if (choice?.outcome === 'accepted') {
            // La instalación queda confirmada por el evento appinstalled.
            setInstallHelpOpen(true);
          } else {
            setInstallHelpOpen(true);
          }
        } catch (error) {
          console.warn('No se pudo abrir el diálogo de instalación:', error);
          setInstallHelpOpen(true);
        } finally {
          setInstallPrompt(null);
        }
      })();
      return;
    }
    // Si el navegador no ofrece el diálogo PWA, mostrar instrucciones claras
    // para crear el acceso directo desde su propio menú, sin alertas bloqueantes.
    setInstallHelpOpen(true);
  };

  return (
    <>
    <header className="relative bg-slate-900/90 border-b border-slate-800">
      <div className="relative w-full px-2 sm:px-4 pt-3.5 pb-3.5 flex flex-col gap-0">
        {/* Fila superior reservada para reloj, clima e indicativo; no se superpone con el logo. */}
        <div className="w-full flex items-center justify-between gap-3 rounded-t-xl border-b border-sky-500/70 bg-black px-3 py-2 sm:px-5 sm:py-3 shadow-[0_4px_18px_rgba(0,170,255,0.18)]">
          <div className="min-w-0 flex-1 flex flex-row items-center gap-2">
            {(activeIdentityCallsign || callsign) && (accountIdentities.length > 1 ? (
              <div className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label="Seleccionar identidad activa">
                {accountIdentities.map((identity) => {
                  const identityCountry = countryForCallsign(identity.callsign, undefined, identity.identity_type === '11m') || country;
                  const isActive = identity.callsign === activeIdentityCallsign;
                  return (
                    <button
                      key={identity.callsign}
                      type="button"
                      data-no-translate="true"
                      translate="no"
                      aria-label={`Usar identidad ${identity.callsign}`}
                      aria-pressed={isActive}
                      onClick={() => chooseGlobalIdentity(identity.callsign)}
                      className={`inline-flex min-h-9 min-w-0 shrink-0 items-center justify-center gap-1 rounded-lg border px-2 py-1 font-mono text-xs font-black shadow-[0_0_14px_rgba(0,170,255,0.16)] transition sm:min-h-12 sm:gap-1.5 sm:px-3 sm:text-base ${isActive ? 'border-emerald-300 bg-sky-950 text-white ring-2 ring-emerald-400/80' : 'border-sky-400/60 bg-slate-950 text-white opacity-85 hover:border-sky-300 hover:opacity-100'}`}
                      title={`${identity.identity_type === '11m' ? '11 metros' : 'Radioaficionado'} · ${identity.callsign}${isActive ? ' · identidad activa' : ' · pulsar para activar'}`}
                    >
                      <span aria-hidden="true">{flagForCallsign(identity.callsign, identityCountry, identity.identity_type === '11m')}</span>
                      <span>{identity.callsign.split('').map((character, index) => (
                        <span key={index} className={getCallsignCharacterClass(character, identityCountry)}>{character}</span>
                      ))}</span>
                      {isActive && <span className="ml-0.5 rounded-full bg-emerald-400 px-1 text-[9px] leading-4 text-slate-950 sm:text-[10px]">✓</span>}
                    </button>
                  );
                })}
              </div>
            ) : (
              <span data-no-translate="true" translate="no" className="inline-flex min-h-9 sm:min-h-12 min-w-0 shrink items-center justify-center rounded-lg border border-sky-400/70 bg-slate-950 px-2 sm:px-4 py-1.5 sm:py-2 font-mono text-sm sm:text-2xl font-black shadow-[0_0_14px_rgba(0,170,255,0.16)] break-all" title={`Señal distintiva: ${activeIdentityCallsign || callsign}`}>
                {(activeIdentityCallsign || callsign).split('').map((character, index) => (
                  <span key={index} className={getCallsignCharacterClass(character, country)}>{character}</span>
                ))}
              </span>
            ))}
            {deviceSyncStatus === 'needs_sync' && (readCallsign() || localStorage.getItem('user_callsign')) && (
              <div className="flex max-w-[14rem] flex-col gap-1 rounded-lg border border-amber-400/70 bg-slate-950 p-1.5 text-white" aria-label="Sincronización de dispositivos">
                <button type="button" disabled={deviceSyncBusy} onClick={() => void requestDeviceSync()} className="rounded-md bg-amber-600 px-2 py-1.5 text-[10px] font-bold text-white disabled:opacity-50">
                  {deviceSyncBusy ? 'Procesando…' : 'Sincronizar sus dispositivos'}
                </button>
                <div className="flex gap-1">
                  <input value={deviceSyncCode} onChange={(event) => setDeviceSyncCode(event.target.value.toUpperCase().replace(/[^A-F0-9]/g, '').slice(0,8))} maxLength={8} placeholder="Código de 8 caracteres" aria-label="Código recibido en mensajes privados" className="min-w-0 w-full rounded border border-slate-600 bg-slate-900 px-1.5 py-1 font-mono text-[10px] tracking-widest text-white" />
                  <button type="button" disabled={deviceSyncBusy || deviceSyncCode.length !== 8} onClick={() => void redeemDeviceSync()} className="rounded bg-emerald-700 px-2 py-1 text-[10px] font-bold disabled:opacity-40">Vincular</button>
                </div>
                {deviceSyncNotice && <p role="status" className="text-[10px] leading-tight text-amber-100">{deviceSyncNotice}</p>}
              </div>
            )}
            <LanguageSelector
              value={shareLanguage === 'auto' ? (normalizeLanguage(localStorage.getItem('app_language')) || detectBrowserLanguage()) : shareLanguage}
              className="min-w-0 max-w-[8.5rem] flex-none sm:max-w-[12rem]"
              onChange={(nextLanguage) => {
                localStorage.setItem('app_language', nextLanguage);
                setShareLanguage(nextLanguage);
                document.documentElement.lang = nextLanguage;
                window.dispatchEvent(new Event('user-profile-updated'));
              }}
            />
            <button type="button" onClick={() => {
              // En la aplicación nativa, cerrar directamente sin cuadros de "Aceptar".
              const nativeApp = (window as Window & { LogBookApp?: { closeApp?: () => void } }).LogBookApp;
              if (nativeApp?.closeApp) {
                try {
                  nativeApp.closeApp();
                  return;
                } catch (error) {
                  console.warn('No se pudo cerrar desde el contenedor nativo; se usará la salida reversible del navegador.', error);
                }
              }

              // En una pestaña/PWA el navegador puede bloquear window.close().
              // Salir a una página vacía sin reemplazar la entrada actual: Atrás
              // devuelve a LogBook si el cierre se pulsó por error. No mostrar alertas.
              window.close();
              window.location.href = 'about:blank';
            }} aria-label="Cerrar app" title="Cerrar" className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-red-700 bg-red-600 px-2.5 text-black hover:bg-red-500">
              <X className="h-4 w-4 stroke-[3]" />
              <span className="text-xs font-bold">Cerrar</span>
            </button>
          </div>
        </div>
        {/* Encabezamiento panorámico; la brújula se abre en un panel independiente */}
        <div className="-mt-3 flex w-full min-w-0 items-center overflow-hidden rounded-b-xl border-b border-sky-500/60 bg-black">
          <div className="min-w-0 flex-1 overflow-hidden">
            <img src="/logbook-header.svg?v=20261029b" alt="LOGBOOK eQSL EXPRESS" className="block w-full h-auto max-h-none object-contain object-center mx-auto" style={{ transform: "translateZ(0)", backfaceVisibility: "hidden" }} />
          </div>
        </div>
        <div className="relative mt-1 flex min-h-5 w-full items-center justify-center gap-2 bg-slate-700/80 py-0.5 text-[11px] leading-tight">
          {newRegistrationAdmin && <button type="button" onClick={() => void toggleNewRegistrationList()} aria-label="Nuevos usuarios registrados" aria-expanded={newRegistrationOpen} aria-controls="logbook-new-registration-list" title="Nuevos usuarios registrados" className="relative inline-flex h-6 w-7 items-center justify-center rounded text-white hover:bg-slate-600 focus:outline-none focus:ring-1 focus:ring-red-300">
            <Bell className="h-4 w-4" />
            {newRegistrationUnread > 0 && <span className="absolute -right-1 -top-1 inline-flex min-w-4 h-4 items-center justify-center rounded-full border border-emerald-300 bg-emerald-600 px-1 text-[9px] font-black leading-none text-white">{newRegistrationUnread > 99 ? '99+' : newRegistrationUnread}</span>}
          </button>}
          <span className="font-semibold tracking-wide text-sky-300">USUARIOS</span>
          <span className="font-bold tabular-nums text-emerald-300" aria-live="polite">{appUserCount === null ? '—' : appUserCount.toLocaleString('es-ES')}</span>
          {newRegistrationAdmin && newRegistrationOpen && <div id="logbook-new-registration-list" role="dialog" aria-label="Nuevos usuarios registrados" className="absolute left-1/2 top-full z-[90] mt-1 w-[min(18rem,calc(100vw-1rem))] -translate-x-1/2 rounded-xl border border-slate-600 bg-slate-950 p-3 text-left text-white shadow-2xl">
            <div className="mb-2 flex items-center justify-between gap-2">
              <strong className="text-xs text-sky-300">Nuevos usuarios registrados</strong>
              <button type="button" onClick={() => setNewRegistrationOpen(false)} aria-label="Cerrar lista" className="rounded px-2 py-1 text-slate-300 hover:bg-slate-800"><X className="h-4 w-4" /></button>
            </div>
            {newRegistrationLoading ? <p className="py-2 text-xs text-slate-400">Cargando…</p> : newRegistrationList.length ? <ul className="max-h-64 space-y-1 overflow-y-auto">{newRegistrationList.map((station) => <li key={station}><button type="button" onClick={() => { setNewRegistrationOpen(false); openUserProfile(station); }} className="w-full rounded-md border border-slate-800 bg-slate-900 px-2 py-2 text-left font-mono text-sm font-bold text-sky-300 hover:border-sky-500 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-400" aria-label={`Abrir perfil de ${station}`} title={`Ver perfil de ${station}`}>{station}</button></li>)}</ul> : <p className="py-2 text-xs text-slate-400">Todavía no hay registros nuevos.</p>}
          </div>}
          <span className="mx-1 h-3 w-px bg-slate-400/60" aria-hidden="true" />
          <button type="button" onClick={() => setOnlineRosterOpen((open) => !open)} aria-expanded={onlineRosterOpen} aria-controls="logbook-online-roster" className="inline-flex items-center gap-1 font-semibold tracking-wide text-emerald-300 hover:text-emerald-200 focus:outline-none focus:ring-1 focus:ring-emerald-300 rounded">
            EN LÍNEA
            <span className="inline-flex items-center gap-1 font-bold tabular-nums text-emerald-300" aria-live="polite">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              {visibleOnlineIdentityCount.toLocaleString('es-ES')}
            </span>
          </button>
        </div>
        {onlineRosterOpen && <div id="logbook-online-roster" className="absolute right-2 top-full z-[80] mt-1 w-[min(22rem,calc(100vw-1rem))] rounded-xl border border-slate-600 bg-slate-950 p-3 text-xs text-white shadow-2xl">
          <div className="mb-2 flex items-center justify-between gap-2">
            <strong className="text-sm text-emerald-300">Usuarios en línea en LogBook</strong>
            <button type="button" onClick={() => setOnlineRosterOpen(false)} className="rounded px-2 py-1 text-slate-300 hover:bg-slate-800" aria-label="Cerrar lista">✕</button>
          </div>
          {allowedOnlineTypes.has('ham') && <section className="mb-3">
            <h3 className="mb-1 font-bold text-sky-300">Radioaficionados en línea ({onlineHamIdentities.length})</h3>
            {onlineHamIdentities.length ? <ul className="flex flex-wrap gap-1.5">{onlineHamIdentities.map((identity) => <li key={'ham-'+identity.callsign} className="rounded-full border border-slate-700 bg-slate-800 px-2 py-1 font-mono">{flagForCallsign(identity.callsign)} {identity.callsign}</li>)}</ul> : <p className="text-slate-400">No hay radioaficionados conectados.</p>}
          </section>}
          {allowedOnlineTypes.has('11m') && <section>
            <h3 className="mb-1 font-bold text-amber-300">11 metros en línea ({online11mIdentities.length})</h3>
            {online11mIdentities.length ? <ul className="flex flex-wrap gap-1.5">{online11mIdentities.map((identity) => <li key={'11m-'+identity.callsign} className="rounded-full border border-slate-700 bg-slate-800 px-2 py-1 font-mono">{flagForCallsign(identity.callsign)} {identity.callsign}</li>)}</ul> : <p className="text-slate-400">No hay estaciones de 11 metros conectadas.</p>}
          </section>}
          {!allowedOnlineTypes.size && <p className="text-slate-400">Cargando las identidades de esta cuenta…</p>}
        </div>}
      </div>
    </header>
      {/* Controles esenciales: permanecen accesibles al desplazarse por la página. */}
      <div className="relative z-40 border-b border-slate-800 bg-slate-900 shadow-md">
        <div className="relative w-full px-2 sm:px-4 py-0.5 sm:py-1 flex flex-col gap-0.5">
        {/* Zona de instalación, compartir app, brújula y ajustes */}
        <div className="flex w-full flex-wrap sm:flex-nowrap items-center justify-center gap-1 sm:gap-1.5">
          {!isInstalled && <div className="relative inline-flex">
            {showInstallHint && <span aria-hidden="true" className="pointer-events-none absolute -top-7 left-1/2 z-50 -translate-x-1/2 animate-bounce text-2xl drop-shadow-lg">👇</span>}
            <button
              type="button"
              onClick={() => {
                if (showInstallHint) {
                  localStorage.removeItem('logbook_install_header_hint');
                  setShowInstallHint(false);
                }
                void handleInstall();
              }}
              className={"inline-flex min-h-9 items-center gap-1.5 px-2 sm:px-3 py-1 text-slate-950 text-[11px] sm:text-xs font-bold rounded-lg shadow-sm transition-all cursor-pointer " + (showInstallHint ? "animate-pulse bg-emerald-300 ring-4 ring-white scale-105" : "bg-amber-500 hover:bg-amber-400")}
              title="Instalar LB EQSL EXPRESS en este equipo"
              aria-label={showInstallHint ? "Paso recomendado: instalar LogBook o crear un acceso directo" : "Instalar LogBook eQSL EXPRESS"}
            >
              <Download className="w-4 h-4" />
              <span className="flex flex-col items-start leading-tight">
                <span>Instalar app</span>
                <span className="hidden sm:inline text-[10px] font-medium opacity-90">Muy liviana: ocupa muy poco espacio</span>
              </span>
            </button>
          </div>}

          {/* Compartir app y sus accesos meteorológicos en una columna alineada */}
          <div className="flex min-w-0 flex-col items-stretch gap-0">
            <div className="relative">
              <button
                type="button"
                ref={shareButtonRef}
                onClick={toggleShareMenu}
                aria-expanded={shareMenuOpen}
                aria-haspopup="menu"
                className="inline-flex min-h-9 w-full min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-slate-500 bg-emerald-600 px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-white shadow-sm transition-all cursor-pointer hover:bg-emerald-500"
                title="Compartir LOGBOOK eQSL EXPRESS en tus redes"
              >
                <Share2 className="w-4 h-4" />
                <span>Compartir app</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {shareMenuOpen && (
                <div role="menu" style={{ ...shareMenuPosition, overflowY: "auto", overscrollBehavior: "contain", touchAction: "pan-y", WebkitOverflowScrolling: "touch" }} className="rounded-xl border border-slate-700 bg-slate-900 p-2 shadow-2xl">
                  <div className="sticky top-0 z-10 -mx-2 -mt-2 mb-1 flex justify-end bg-slate-900 px-2 pt-2">
                    <button type="button" onClick={() => setShareMenuOpen(false)} aria-label="Cerrar menú de compartir" title="Cerrar"
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-red-400 bg-red-600 text-white shadow hover:bg-red-500">
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                  <ShareLanguageSelector value={shareLanguage} onChange={setShareLanguage} label="Idioma del mensaje" />
                  <section className="pt-2">
                    <p className="px-2 py-1.5 text-xs font-bold text-white">LOGBOOK eQSL EXPRESS</p>
                    <p className="px-2 pb-1 text-[11px] text-slate-400">Elegí dónde compartir</p>
                    <div className="grid grid-cols-2 gap-1">
                      {makeShareOptions(shareUrl, shareText, 'LOGBOOK eQSL EXPRESS').map((option) => (
                        <button key={'logbook-' + option.name} type="button" role="menuitem"
                          onClick={() => handleShareChoice(option.name, option.url(), shareUrl, shareText, 'LOGBOOK eQSL EXPRESS')}
                          className="flex items-center gap-2 rounded-lg px-2 py-2 text-left text-xs text-slate-100 hover:bg-slate-800">
                          <span className={option.color + " flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white"}>{option.mark}</span>
                          <span>{option.name}</span>
                        </button>
                      ))}
                    </div>
                    <button type="button" onClick={() => { void copyShareLink(shareUrl, shareText); setShareMenuOpen(false); }}
                      className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800">
                      <Copy className="h-4 w-4" /> Copiar link
                    </button>
                  </section>
                  <section className="border-b border-slate-700 pb-2">
                    <p className="px-2 py-1.5 text-xs font-bold text-white">LOGBOOK FT8 BRIDGE</p>
                    <p className="px-2 pb-1 text-[11px] text-slate-400">Compartí la guía de instalación y sincronización</p>
                    {isWindowsDevice ? (
                      <a href={bridgeInstallerUrl} onClick={() => { try { localStorage.setItem('ft8_bridge_installer_started', '1'); } catch { /* almacenamiento opcional */ } }}
                        className="mb-2 flex w-full items-center gap-2 rounded-lg border border-cyan-500/50 bg-cyan-950/70 px-3 py-2.5 text-xs font-bold text-cyan-100 hover:bg-cyan-900">
                        <Download className="h-4 w-4 shrink-0" /> Descargar e instalar FT8 Bridge para Windows
                      </a>
                    ) : isMobileDevice ? null : (
                      <p className="mb-2 rounded-lg border border-amber-500/40 bg-amber-950/50 px-3 py-2 text-[11px] leading-5 text-amber-100">
                        FT8 Bridge es un programa para Windows. Para instalarlo, abrí LogBook desde una PC con Windows.
                      </p>
                    )}
                    <button type="button" onClick={() => setFt8BridgeInfoOpen(true)}
                      className="mb-2 flex w-full items-center gap-2 rounded-lg border border-cyan-500/50 bg-cyan-950/70 px-3 py-2.5 text-xs font-bold text-cyan-100 hover:bg-cyan-900">
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-cyan-200 text-[10px] font-black">i</span>
                      PARA QUÉ SIRVE FT8 BRIDGE
                    </button>
                    <div className="grid grid-cols-2 gap-1">
                      {makeShareOptions(bridgeShareUrl, bridgeShareText, 'LOGBOOK FT8 BRIDGE').map((option) => (
                        <button key={'bridge-' + option.name} type="button" role="menuitem"
                          onClick={() => handleShareChoice(option.name, option.url(), bridgeShareUrl, bridgeShareText, 'LOGBOOK FT8 BRIDGE')}
                          className="flex items-center gap-2 rounded-lg px-2 py-2 text-left text-xs text-slate-100 hover:bg-slate-800">
                          <span className={option.color + " flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white"}>{option.mark}</span>
                          <span>{option.name}</span>
                        </button>
                      ))}
                    </div>
                    <button type="button" onClick={() => { void copyShareLink(bridgeShareUrl); setShareMenuOpen(false); }}
                      className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800">
                      <Copy className="h-4 w-4" /> Copiar link
                    </button>
                  </section>

                </div>
              )}
              {shareCopied && <div role="status" aria-live="polite" className="fixed bottom-5 left-1/2 z-[120] -translate-x-1/2 rounded-full bg-slate-800 px-4 py-2 text-sm font-medium text-white shadow-lg">Copiado</div>}
              {ft8BridgeInfoOpen && (
                <div className="fixed inset-0 z-[20000] overflow-y-auto bg-slate-950 text-slate-100" role="dialog" aria-modal="true" aria-labelledby="ft8-bridge-info-title">
                  <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-cyan-900 bg-slate-950/95 px-4 py-3 backdrop-blur">
                    <h2 id="ft8-bridge-info-title" className="text-base font-black tracking-wide text-cyan-200 sm:text-xl">PARA QUÉ SIRVE FT8 BRIDGE</h2>
                    <button type="button" onClick={() => setFt8BridgeInfoOpen(false)} aria-label="Cerrar explicación y volver a compartir" title="Cerrar"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-red-400 bg-red-600 text-white shadow hover:bg-red-500">
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                  <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
                    <section className="rounded-2xl border border-cyan-800 bg-slate-900 p-5 sm:p-7">
                      <p className="mb-2 text-xs font-black uppercase tracking-[0.2em] text-cyan-300">Apartado 1</p>
                      <h3 className="text-xl font-black text-white sm:text-2xl">¿Qué es y para qué sirve?</h3>
                      <p className="mt-4 text-sm leading-7 text-slate-200 sm:text-base">FT8 Bridge es el programa que conecta JTDX, funcionando en una PC con Windows, con LOGBOOK eQSL EXPRESS. Recibe los datos de los contactos FT8 que JTDX registra y los sincroniza con tu cuenta de LogBook para que puedas incorporarlos al libro de guardia sin tener que volver a escribirlos manualmente.</p>
                      <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-6 text-slate-300 sm:text-base">
                        <li>Transfiere a LogBook los datos de tus contactos FT8 registrados en JTDX.</li>
                        <li>Ayuda a mantener sincronizado tu libro de guardia entre el programa de radio y LogBook.</li>
                        <li>No reemplaza JTDX ni controla la transmisión de radio: actúa como puente para recibir y enviar los datos de los QSOs.</li>
                        <li>La PC debe permanecer encendida y FT8 Bridge abierto mientras quieras mantener la conexión activa.</li>
                      </ul>
                    </section>
                    <section className="rounded-2xl border border-emerald-800 bg-slate-900 p-5 sm:p-7">
                      <p className="mb-2 text-xs font-black uppercase tracking-[0.2em] text-emerald-300">Apartado 2</p>
                      <h3 className="text-xl font-black text-white sm:text-2xl">Instalación, sincronización con JTDX y modo de uso</h3>
                      <ol className="mt-4 list-decimal space-y-4 pl-5 text-sm leading-7 text-slate-200 sm:text-base">
                        <li><strong className="text-white">Instalá FT8 Bridge en Windows.</strong> Desde una PC con Windows 10 u 11, descargá el instalador desde el botón correspondiente y ejecutalo. Seguí las indicaciones del instalador y, al terminar, abrí FT8 Bridge.</li>
                        <li><strong className="text-white">Prepará LogBook.</strong> Abrí LOGBOOK eQSL EXPRESS en el navegador donde tengas validada tu identidad. Entrá al panel «LOGBOOK FT8 BRIDGE» y pulsá «Generar código de vinculación».</li>
                        <li><strong className="text-white">Vinculá la PC.</strong> Introducí en FT8 Bridge el código que generó LogBook. Es de un solo uso y vence a los 10 minutos. Una vez vinculados, mantené FT8 Bridge abierto.</li>
                        <li><strong className="text-white">Configurá JTDX.</strong> En JTDX abrí la configuración de informes/Reporting y habilitá el envío de datos UDP hacia la dirección <code className="rounded bg-slate-800 px-1.5 py-0.5 text-cyan-200">127.0.0.1</code> y el puerto <code className="rounded bg-slate-800 px-1.5 py-0.5 text-cyan-200">2237</code>. Guardá los cambios. La dirección corresponde a la misma PC donde se ejecuta FT8 Bridge.</li>
                        <li><strong className="text-white">Usalo durante tus contactos.</strong> Dejá abiertos JTDX y FT8 Bridge mientras operás. Cuando registres un QSO en JTDX, FT8 Bridge recibirá sus datos y los enviará a LogBook si la conexión está activa.</li>
                        <li><strong className="text-white">Comprobá la sincronización.</strong> Revisá el panel FT8 Bridge en LogBook y utilizá «Actualizar QSOs» si necesitás solicitar la importación de los contactos pendientes. Comprobá que el QSO figure en tu libro de guardia.</li>
                      </ol>
                      <p className="mt-5 rounded-xl border border-amber-700/60 bg-amber-950/50 p-4 text-sm leading-6 text-amber-100"><strong>Importante:</strong> FT8 Bridge se instala únicamente en Windows; no se instala en Android ni iPhone. Podés consultar esta explicación desde el celular, pero la instalación y la conexión con JTDX se realizan en la PC.</p>
                    </section>
                    <button type="button" onClick={() => setFt8BridgeInfoOpen(false)} className="min-h-12 w-full rounded-xl bg-cyan-700 px-5 py-3 text-sm font-black text-white hover:bg-cyan-600">VOLVER AL DESPLEGABLE DE COMPARTIR</button>
                  </div>
                </div>
              )}
            </div>

          </div>

          {/* Botón para desplegar la brújula */}
          <button
            type="button"
            onClick={() => {
              const nextOpen = !compassOpen;
              setCompassOpen(nextOpen);
              if (nextOpen && compassHeading === null) void activateCompass();
            }}
            aria-expanded={compassOpen}
            className="inline-flex min-h-9 min-w-0 shrink items-center justify-center gap-1 rounded-lg border border-slate-500 bg-amber-500 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-bold text-slate-950 shadow-sm hover:bg-amber-400"
            title="Abrir brújula del dispositivo"
          >
            <Compass className="h-4 w-4" /> Brújula
          </button>

        {/* Botón Ajustes */}

          <button
            type="button"
            onClick={() => void handleAppUpdate()}
            disabled={appUpdateBusy || (appUpdateState === 'checking' && !updateRegistrationRef.current)}
            aria-label={appUpdateState === 'pending' ? 'Hay una actualización pendiente. Pulsá para instalarla' : appUpdateState === 'offline' ? 'Sin conexión para comprobar actualizaciones' : appUpdateState === 'error' ? 'No se pudo comprobar la actualización' : appUpdateState === 'checking' ? 'Comprobando actualizaciones' : 'LogBook está actualizado. Comprobar de nuevo'}
            className={'inline-flex min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[10px] sm:text-xs font-bold transition-colors ' +
              (appUpdateState === 'pending' ? 'lb-update-pending border-red-300 bg-red-600 text-white hover:bg-red-500' :
              appUpdateState === 'checking' ? 'border-amber-400 bg-amber-500 text-slate-950' :
              appUpdateState === 'offline' ? 'border-slate-600 bg-slate-700 text-slate-300' :
              appUpdateState === 'error' ? 'border-amber-500 bg-slate-800 text-amber-300' :
              'border-emerald-400 bg-emerald-700 text-white hover:bg-emerald-600')}
            title={appUpdateState === 'pending' ? 'Nueva versión disponible. Pulsá para actualizar.' : appUpdateState === 'checking' ? 'Comprobando actualizaciones…' : appUpdateState === 'offline' ? 'Sin conexión' : appUpdateState === 'error' ? 'No se pudo comprobar. Pulsá para reintentar.' : 'LogBook está al día.'}
          >
            <RefreshCw className={'h-4 w-4 ' + (appUpdateBusy || appUpdateState === 'checking' ? 'animate-spin' : '')} />
            <span className="hidden sm:inline">{appUpdateState === 'pending' ? 'Nueva versión' : appUpdateState === 'checking' ? 'Comprobando' : appUpdateState === 'offline' ? 'Sin conexión' : appUpdateState === 'error' ? 'Reintentar' : 'Al día'}</span>
          </button>
          <div className="relative">
            {showProfileSetupHint && <span aria-hidden="true" className="pointer-events-none absolute -top-8 left-1/2 z-50 -translate-x-1/2 animate-bounce text-3xl drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">👇</span>}
            <button
              type="button"
              onClick={() => {
                const hintCallsign = (activeIdentityCallsign || readCallsign() || localStorage.getItem('user_callsign') || '').trim().toUpperCase();
                localStorage.setItem(`lb_profile_photo_hint_seen:${hintCallsign || 'default'}`, '1');
                setShowProfileSetupHint(false);
                onOpenSettings();
              }}
              className={"inline-flex min-h-9 min-w-9 items-center justify-center p-1.5 text-slate-100 rounded-lg border transition-all cursor-pointer " + (showProfileSetupHint ? "animate-pulse bg-amber-300 border-white text-slate-950 ring-4 ring-amber-400 shadow-[0_0_18px_rgba(251,191,36,0.95)] scale-110" : "bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border-slate-500")}
              title={showProfileSetupHint ? "Abrí Ajustes para ver el campo de foto de perfil" : "Ajustes de estación"}
              aria-label={showProfileSetupHint ? "Abrí Ajustes para ver el campo de foto de perfil" : "Ajustes de estación"}
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      <div className="mt-0.5 flex w-full flex-wrap items-center justify-center gap-1 sm:gap-1.5">
        {/* Información UTC y meteorológica debajo de la fila principal de accesos */}
            <div className="flex flex-row items-center justify-start gap-0 whitespace-nowrap">
        <div className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-500 bg-black px-2 sm:px-3 py-1.5 font-mono text-[11px] sm:text-sm font-bold shadow-sm" title={`Hora UTC: ${localDate}`}>
          <span className="rounded-sm bg-white px-1.5 py-0.5 text-black">UTC</span>
          <span className="whitespace-nowrap text-white">{utcClock}</span>
        </div>
        <div className="flex min-h-9 shrink-0 flex-nowrap items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/95 px-2 sm:px-2.5 py-1 text-[11px] sm:text-sm font-bold text-white shadow-sm" title="Temperatura y humedad actuales estimadas para la ubicación detectada por Internet"><span className="inline-flex items-center gap-1" title={localWeather ? `Temperatura: ${localWeather.temperature}°C` : weatherStatus}><Thermometer className="h-4 w-4 text-red-400" />{localWeather ? `${localWeather.temperature}°C` : '— °C'}</span><span className="inline-flex items-center gap-1" title={localWeather ? `Humedad: ${localWeather.humidity}%` : weatherStatus}><Droplets className="h-4 w-4 text-sky-400" />{localWeather ? `${localWeather.humidity}%` : '— %'}</span>{!localWeather && <span className="text-[10px] font-normal text-slate-300">{weatherStatus}</span>}</div>
        <button type="button" onClick={toggleForecast} aria-expanded={forecastOpen} className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-cyan-500 bg-cyan-950 px-2 sm:px-3 py-1 text-[11px] sm:text-xs font-bold text-cyan-100 shadow-sm hover:bg-cyan-900">
          <span className="inline-flex items-center gap-1"><CloudSun className="h-4 w-4" /> Clima</span>
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${forecastOpen ? 'rotate-180' : ''}`} />
        </button>
        {forecastOpen && <div className="absolute left-0 top-full z-50 mt-2 w-[min(22rem,calc(100vw-1.5rem))] max-w-[calc(100vw-1.5rem)] rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-white shadow-lg">
          <div className="mb-2 flex items-center justify-between gap-2">
            <strong className="text-xs">Pronóstico para 7 días</strong>
            <button type="button" onClick={() => { setWeeklyForecast([]); setForecastStatus(''); setForecastOpen(false); window.setTimeout(() => { setForecastOpen(true); if (navigator.geolocation) navigator.geolocation.getCurrentPosition(p => { void loadWeeklyForecast(p.coords.latitude, p.coords.longitude); }, () => { if (ipCoordinates) void loadWeeklyForecast(ipCoordinates.latitude, ipCoordinates.longitude); else setForecastStatus('No se pudo obtener la ubicación.'); }, { timeout: 8000, maximumAge: 1800000 }); else if (ipCoordinates) void loadWeeklyForecast(ipCoordinates.latitude, ipCoordinates.longitude); }, 0); }} className="text-[10px] text-cyan-300 underline">Actualizar</button>
          </div>
          {forecastLoading && <p className="flex items-center gap-2 py-2 text-xs text-slate-300"><LoaderCircle className="h-4 w-4 animate-spin" /> Cargando pronóstico…</p>}
          {!forecastLoading && weeklyForecast.length > 0 && <div className="space-y-1.5">
            {weeklyForecast.map((day) => <div key={day.date} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-t border-slate-700 py-1.5 text-xs">
              <div className="flex min-w-0 items-center gap-2"><WeatherIcon code={day.code} /><span className="truncate">{new Date(day.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: '2-digit' })}<span className="block text-[10px] text-slate-400">{describeWeatherCode(day.code)}</span></span></div>
              <span className="whitespace-nowrap font-mono"><span className="text-red-300">{Math.round(day.max)}°</span> / <span className="text-sky-300">{Math.round(day.min)}°</span></span>
              <span className="whitespace-nowrap text-sky-200" title="Probabilidad máxima de precipitación">{Number.isFinite(day.rain) ? Math.round(day.rain) + '%' : '—'}</span>
            </div>)}
          </div>}
          {!forecastLoading && forecastStatus && <p className="mt-2 text-[10px] text-slate-300">{forecastStatus}</p>}
          <p className="mt-2 border-t border-slate-700 pt-2 text-[10px] text-slate-400">Datos meteorológicos por ubicación del dispositivo. Si no autorizás la ubicación, se intentará usar la ubicación aproximada por Internet. Fuente: Open-Meteo.</p>
        </div>}
            </div>
        </div>
          </div>
      </div>

      {installHelpOpen && (
        <div className="fixed inset-0 z-[10020] flex items-center justify-center bg-slate-950/85 p-4" role="dialog" aria-modal="true" aria-labelledby="install-help-title">
          <section className="w-full max-w-md rounded-2xl border border-amber-400 bg-slate-900 p-5 text-white shadow-2xl">
            <h2 id="install-help-title" className="text-center text-lg font-black text-amber-300">Instalar LogBook o crear acceso directo</h2>
            {isInstalled ? (
              <p className="mt-3 rounded-xl bg-emerald-950 p-3 text-sm text-emerald-100">LogBook ya está instalada en este dispositivo. Abrila desde el icono de la pantalla de inicio.</p>
            ) : /iphone|ipad|ipod/i.test(navigator.userAgent) ? (
              <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm"><li>Abrí esta página en Safari.</li><li>Tocá el botón Compartir.</li><li>Elegí «Añadir a pantalla de inicio» y confirmá.</li></ol>
            ) : /iphone|ipad|ipod/i.test(navigator.userAgent) ? (
              <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm"><li>Abrí LogBook en Safari (no desde el navegador interno de otra aplicación).</li><li>Tocá Compartir.</li><li>Elegí «Añadir a pantalla de inicio» y confirmá.</li></ol>
            ) : /android/i.test(navigator.userAgent) ? (
              /;\\s*wv\\)|\\bwv\\b|FBAN|FBAV|Instagram|WhatsApp/i.test(navigator.userAgent) ? (
                <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm"><li>Este parece ser un navegador integrado dentro de otra aplicación.</li><li>Abrí el menú de esa aplicación y elegí «Abrir en Chrome» o «Abrir en navegador».</li><li>Ya en Chrome, abrí el menú ⋮ y elegí «Instalar aplicación» o «Añadir a pantalla de inicio».</li></ol>
              ) : /SamsungBrowser/i.test(navigator.userAgent) ? (
                <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm"><li>Abrí el menú ☰ de Samsung Internet.</li><li>Buscá «Añadir página a» y elegí «Pantalla Inicio» (el texto puede variar según la versión).</li><li>Confirmá para crear el icono de LogBook.</li></ol>
              ) : /Firefox/i.test(navigator.userAgent) ? (
                <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm"><li>Abrí el menú ⋮ de Firefox.</li><li>Elegí «Instalar» o «Añadir a pantalla de inicio», si aparece.</li><li>Si no aparece esa opción, abrí LogBook en Chrome y repetí el proceso desde su menú.</li></ol>
              ) : (
                <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm"><li>En Chrome, tocá el menú ⋮ de arriba a la derecha.</li><li>Elegí «Instalar aplicación» o «Añadir a pantalla de inicio».</li><li>Confirmá la operación. El icono quedará en la pantalla de inicio.</li></ol>
              )
            ) : (
              <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm"><li>En Chrome o Edge, buscá el icono de instalar en la barra de direcciones o abrí el menú del navegador.</li><li>Elegí «Instalar LogBook»; si no aparece, en Chrome usá «Guardar y compartir» → «Crear acceso directo», y en Edge buscá «Aplicaciones» → «Instalar este sitio como una aplicación».</li><li>Confirmá la operación.</li></ol>
            )}
            <p className="mt-3 text-xs text-slate-400">Los nombres pueden variar según la versión. Si no aparece la instalación, siempre podés crear un acceso directo desde el menú del navegador. No necesitás correo ni teléfono.</p>
            <button type="button" onClick={() => setInstallHelpOpen(false)} className="mt-5 min-h-12 w-full rounded-xl bg-amber-400 px-4 py-3 font-black text-slate-950">Entendido</button>
          </section>
        </div>
      )}
      {compassOpen && (
        <section aria-label="Brújula del dispositivo" className="mx-auto mt-3 w-full max-w-sm rounded-2xl border border-amber-400 bg-slate-950 p-4 text-white shadow-xl">
          <div className="flex flex-col items-center gap-3">
            <h2 className="text-sm font-bold">Brújula del dispositivo</h2>
            <button type="button" onClick={() => { void activateCompass(); }} title="Activar o reintentar el sensor"
              className="relative flex h-48 w-48 items-center justify-center rounded-full border-4 border-slate-300 bg-white text-slate-900 shadow-inner"
              style={{ touchAction: 'manipulation' }}>
              <span className="absolute top-3 text-lg font-black text-red-600">N</span>
              <span className="absolute bottom-3 text-lg font-black">S</span>
              <span className="absolute left-3 text-lg font-black">O</span>
              <span className="absolute right-3 text-lg font-black">E</span>
              <span className="absolute inset-7 rounded-full border border-slate-300" />
              <svg aria-label="Aguja: punta roja hacia el norte" viewBox="0 0 100 100" className="h-24 w-24 transition-transform duration-150" style={{ transform: `rotate(${compassHeading === null ? 0 : -compassHeading}deg)` }}>
                <circle cx="50" cy="50" r="4" fill="#334155" />
                <path d="M50 8 L62 51 L50 45 L38 51 Z" fill="#dc2626" stroke="#991b1b" strokeWidth="1.5" />
                <path d="M50 92 L38 49 L50 55 L62 49 Z" fill="#334155" stroke="#0f172a" strokeWidth="1.5" />
                <circle cx="50" cy="50" r="3" fill="#f8fafc" stroke="#334155" strokeWidth="1.5" />
              </svg>
            </button>
            <p className="text-2xl font-black tabular-nums">{compassHeading === null ? (isFixedDevice ? 'N ↑' : '—°') : `${Math.round(compassHeading)}°`}</p>
            <p role="status" className="text-center text-xs text-slate-300">{compassStatus}</p>
            {compassHeading === null && !isFixedDevice && (
              <button type="button" onClick={() => { void activateCompass(); }}
                className="w-full rounded-xl border border-cyan-400 bg-cyan-700 px-4 py-2 text-sm font-bold text-white hover:bg-cyan-600">
                Activar / conceder permiso de brújula
              </button>
            )}
            <button type="button" onClick={() => setCompassOpen(false)}
              className="w-full rounded-xl border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
              Cerrar brújula
            </button>
          </div>
        </section>
      )}
    </>
  );
};
