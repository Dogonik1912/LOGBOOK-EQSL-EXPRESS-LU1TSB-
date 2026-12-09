import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, CalendarClock, Crosshair, MapPin, Play, Radio, RefreshCw, Satellite, Share2, Video, X } from 'lucide-react';
import { json2satrec, propagate, gstime, eciToEcf, ecfToLookAngles, eciToGeodetic } from 'satellite.js';
import { InfoHelpButton } from './InfoHelpButton';
import { SatelliteGlobe } from './SatelliteGlobe';
import { supabase } from '../services/supabaseClient';

type OrbitalItem = { name: string; norad: number; omm: Record<string, any> };
type Look = { azimuth: number; elevation: number; range: number };
type Pass = { aos: number; tca: number; los: number; maxElevation: number };
type Tx = { description?: string; alive?: boolean; downlink_low?: number | null; downlink_high?: number | null; uplink_low?: number | null; uplink_high?: number | null; mode?: string; baud?: number | null; status?: string };
type SatelliteStation = { callsign: string; gridLocator: string; norad: number; identityToken?: string };

function maidenheadToLatLon(locator: string): { lat: number; lon: number } | null {
  const value = locator.trim().toUpperCase();
  if (!/^[A-R]{2}[0-9]{2}([A-X]{2}([0-9]{2}([A-X]{2})?)?)?$/.test(value)) return null;
  let lon = -180 + (value.charCodeAt(0) - 65) * 20;
  let lat = -90 + (value.charCodeAt(1) - 65) * 10;
  lon += Number(value[2]) * 2; lat += Number(value[3]);
  let lonSize = 2, latSize = 1;
  if (value.length >= 6) { lonSize /= 24; latSize /= 24; lon += (value.charCodeAt(4) - 65) * lonSize; lat += (value.charCodeAt(5) - 65) * latSize; }
  if (value.length >= 8) { lonSize /= 10; latSize /= 10; lon += Number(value[6]) * lonSize; lat += Number(value[7]) * latSize; }
  if (value.length >= 10) { lonSize /= 24; latSize /= 24; lon += (value.charCodeAt(8) - 65) * lonSize; lat += (value.charCodeAt(9) - 65) * latSize; }
  return { lat: lat + latSize / 2, lon: lon + lonSize / 2 };
}
function latLonToMaidenhead(lat: number, lon: number, precision = 6): string {
  const length = [4, 6, 8, 10].includes(precision) ? precision : 6;
  let x = Math.min(360 - Number.EPSILON, Math.max(0, lon + 180));
  let y = Math.min(180 - Number.EPSILON, Math.max(0, lat + 90));
  let locator = '';
  let lonSize = 20, latSize = 10;
  locator += String.fromCharCode(65 + Math.floor(x / lonSize), 65 + Math.floor(y / latSize));
  x %= lonSize; y %= latSize;
  lonSize = 2; latSize = 1;
  locator += String(Math.floor(x / lonSize)) + String(Math.floor(y / latSize));
  x %= lonSize; y %= latSize;
  if (length >= 6) {
    lonSize /= 24; latSize /= 24;
    locator += String.fromCharCode(97 + Math.floor(x / lonSize), 97 + Math.floor(y / latSize));
    x %= lonSize; y %= latSize;
  }
  if (length >= 8) {
    lonSize /= 10; latSize /= 10;
    locator += String(Math.floor(x / lonSize)) + String(Math.floor(y / latSize));
    x %= lonSize; y %= latSize;
  }
  if (length >= 10) {
    lonSize /= 24; latSize /= 24;
    locator += String.fromCharCode(97 + Math.floor(x / lonSize), 97 + Math.floor(y / latSize));
  }
  return locator.toUpperCase();
}
function lookAt(item: OrbitalItem, date: Date, observer: { lat: number; lon: number; alt: number }, satrec?: ReturnType<typeof json2satrec>): Look | null {
  try {
    const record = satrec || json2satrec(item.omm as any);
    const result = propagate(record, date);
    if (!result?.position) return null;
    const position = result.position;
    const ecf = eciToEcf(position, gstime(date));
    const look = ecfToLookAngles({ latitude: observer.lat * Math.PI / 180, longitude: observer.lon * Math.PI / 180, height: observer.alt }, ecf);
    return { azimuth: look.azimuth * 180 / Math.PI, elevation: look.elevation * 180 / Math.PI, range: look.rangeSat };
  } catch { return null; }
}
function predictPasses(item: OrbitalItem, observer: { lat: number; lon: number; alt: number }, from: number): Pass[] {
  const passes: Pass[] = [];
  const step = 120_000;
  const satrec = json2satrec(item.omm as any);
  let rising: number | null = null;
  let maxElevation = -90, tca = from;
  let previous = lookAt(item, new Date(from), observer, satrec);
  for (let time = from + step; time <= from + 24 * 60 * 60 * 1000; time += step) {
    const current = lookAt(item, new Date(time), observer, satrec);
    if (!current) { previous = current; continue; }
    if (current.elevation > maxElevation) { maxElevation = current.elevation; tca = time; }
    if (previous && previous.elevation <= 0 && current.elevation > 0) {
      let low = time - step, high = time;
      for (let i = 0; i < 5; i++) {
        const middle = Math.floor((low + high) / 2);
        const sample = lookAt(item, new Date(middle), observer, satrec);
        if (sample && sample.elevation > 0) high = middle; else low = middle;
      }
      rising = high; maxElevation = current.elevation; tca = time;
    }
    if (rising !== null && previous && previous.elevation > 0 && current.elevation <= 0) {
      let low = time - step, high = time;
      for (let i = 0; i < 5; i++) {
        const middle = Math.floor((low + high) / 2);
        const sample = lookAt(item, new Date(middle), observer, satrec);
        if (sample && sample.elevation > 0) low = middle; else high = middle;
      }
      passes.push({ aos: rising, tca, los: high, maxElevation });
      rising = null; maxElevation = -90;
      if (passes.length >= 8) break;
    }
    previous = current;
  }
  return passes;
}
type SatelliteState = { lat: number; lon: number; altitude: number; speed: number };
function satelliteState(item: OrbitalItem, date: Date): SatelliteState | null {
  try {
    const record = json2satrec(item.omm as any);
    const result = propagate(record, date);
    if (!result?.position || !result?.velocity) return null;
    const geo = eciToGeodetic(result.position, gstime(date));
    const velocity = result.velocity;
    return {
      lat: geo.latitude * 180 / Math.PI,
      lon: geo.longitude * 180 / Math.PI,
      altitude: geo.height,
      speed: Math.sqrt(velocity.x ** 2 + velocity.y ** 2 + velocity.z ** 2),
    };
  } catch { return null; }
}
function fmtTime(ms: number) { return new Date(ms).toLocaleString(undefined, { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); }
function freq(value?: number | null) { if (!value) return '—'; return value >= 1_000_000 ? (value / 1_000_000).toFixed(5) + ' MHz' : value >= 1000 ? (value / 1000).toFixed(2) + ' kHz' : value + ' Hz'; }

export function SatelliteCenter() {
  const [open, setOpen] = useState(() => localStorage.getItem('logbook_satellite_panel_open') === '1');
  const [newBadgeVisible, setNewBadgeVisible] = useState(() => localStorage.getItem('logbook_satellite_seen_v1') !== '1');
  const enterSatelliteSection = () => {
    if (newBadgeVisible) {
      try { localStorage.setItem('logbook_satellite_seen_v1', '1'); } catch { /* el aviso se oculta durante esta sesión */ }
      setNewBadgeVisible(false);
    }
    setOpen(value => !value);
  };
  const [items, setItems] = useState<OrbitalItem[]>(() => {
    try {
      const cached = localStorage.getItem('logbook_satellite_catalog_v1');
      const parsed = cached ? JSON.parse(cached) : null;
      return Array.isArray(parsed?.satellites) ? parsed.satellites : [];
    } catch { return []; }
  });
  const [selected, setSelected] = useState<number | null>(() => { const value = Number(localStorage.getItem('logbook_satellite_selected_norad')); return Number.isFinite(value) && value > 0 ? value : null; });
  const [transmitters, setTransmitters] = useState<Tx[]>([]);
  const [publishedFrequenciesOpen, setPublishedFrequenciesOpen] = useState(false);
  const [upcomingPassesOpen, setUpcomingPassesOpen] = useState(false);
  const [participatingStations, setParticipatingStations] = useState<SatelliteStation[]>([]);
  const [manualStationLocators, setManualStationLocators] = useState<Record<string, string>>(() => { try { return JSON.parse(localStorage.getItem('logbook_satellite_manual_station_locators') || '{}'); } catch { return {}; } });
  const [grid, setGrid] = useState(() => (localStorage.getItem('logbook_satellite_grid') || localStorage.getItem('grid_locator') || '').toUpperCase());
  const [manualGrid, setManualGrid] = useState(grid);
  const [observer, setObserver] = useState<{ lat: number; lon: number; alt: number } | null>(null);
  const [locationStatus, setLocationStatus] = useState('Ingresá tu Grid Locator o autorizá la ubicación para calcular las pasadas.');
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState('');
  const [now, setNow] = useState(Date.now());
  const [search, setSearch] = useState(() => localStorage.getItem('logbook_satellite_search') || '');
  const [shareOpen, setShareOpen] = useState(false);
  const [contactCallsign, setContactCallsign] = useState(() => localStorage.getItem('logbook_satellite_qso_callsign') || '');
  const [contactFrequency, setContactFrequency] = useState(() => localStorage.getItem('logbook_satellite_qso_uplink') || '');
  const [contactDownlink, setContactDownlink] = useState(() => localStorage.getItem('logbook_satellite_qso_downlink') || '');
  const [contactMode, setContactMode] = useState(() => localStorage.getItem('logbook_satellite_qso_mode') || 'FM');
  const utcNow = new Date();
  const [contactDate, setContactDate] = useState(() => localStorage.getItem('logbook_satellite_qso_date') || utcNow.toISOString().slice(0, 10));
  const [contactTime, setContactTime] = useState(() => localStorage.getItem('logbook_satellite_qso_time') || utcNow.toISOString().slice(11, 16));
  const [saveStatus, setSaveStatus] = useState('');
  const [issVideoPlaying, setIssVideoPlaying] = useState(false);
  const [issVideoFeed, setIssVideoFeed] = useState<'hd' | 'standard'>('hd');

  const loadCatalog = useCallback(async (force = false) => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/satellites?action=list' + (force ? '&refresh=1' : ''), { cache: force ? 'no-store' : 'default' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo cargar el catálogo.');
      const nextItems = Array.isArray(data.satellites) ? data.satellites : [];
      setItems(nextItems);
      const fetchedAt = data.fetchedAt || new Date().toISOString();
      setUpdatedAt(fetchedAt);
      try {
        localStorage.setItem('logbook_satellite_catalog_v1', JSON.stringify({
          satellites: nextItems,
          fetchedAt
        }));
      } catch { /* la lista en memoria sigue disponible si el almacenamiento está lleno */ }
    } catch (e) { setError(e instanceof Error ? e.message : 'Error al cargar satélites.'); }
    finally { setLoading(false); }
  }, []);

  // Precarga el catálogo al montar SATELITAL, sin esperar a que el usuario abra el panel.
  // Si existe caché local, la lista ya está visible mientras se actualiza en segundo plano.
  useEffect(() => { void loadCatalog(); }, [loadCatalog]);
  // Restaura y conserva la sesión de SATELITAL entre visitas y recargas.
  useEffect(() => { try { localStorage.setItem('logbook_satellite_panel_open', open ? '1' : '0'); } catch { /* preferencias locales opcionales */ } }, [open]);
  useEffect(() => { try { if (selected === null) localStorage.removeItem('logbook_satellite_selected_norad'); else localStorage.setItem('logbook_satellite_selected_norad', String(selected)); } catch { /* preferencias locales opcionales */ } }, [selected]);
  useEffect(() => { try { localStorage.setItem('logbook_satellite_search', search); } catch { /* preferencias locales opcionales */ } }, [search]);
  useEffect(() => { try { localStorage.setItem('logbook_satellite_manual_station_locators', JSON.stringify(manualStationLocators)); } catch { /* preferencias locales opcionales */ } }, [manualStationLocators]);
  // Conserva los campos del QSO satelital al guardar y al volver a entrar.
  useEffect(() => {
    try {
      localStorage.setItem('logbook_satellite_qso_callsign', contactCallsign);
      localStorage.setItem('logbook_satellite_qso_uplink', contactFrequency);
      localStorage.setItem('logbook_satellite_qso_downlink', contactDownlink);
      localStorage.setItem('logbook_satellite_qso_mode', contactMode);
      localStorage.setItem('logbook_satellite_qso_date', contactDate);
      localStorage.setItem('logbook_satellite_qso_time', contactTime);
    } catch { /* el formulario sigue disponible en memoria */ }
  }, [contactCallsign, contactFrequency, contactDownlink, contactMode, contactDate, contactTime]);
  useEffect(() => { if (!open) return; const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, [open]);
  useEffect(() => {
    const onSaved = (event: Event) => {
      const detail = (event as CustomEvent).detail || {};
      if (detail.source !== 'satellite') return;
      setSaveStatus(detail.error ? 'No se guardó: ' + detail.error : 'QSO guardado correctamente en Archivo de log.');
    };
    window.addEventListener('logbook-qso-saved', onSaved);
    return () => window.removeEventListener('logbook-qso-saved', onSaved);
  }, []);

  const saveGrid = (value: string) => {
    const normalized = value.trim().replace(/\\s+/g, '').toUpperCase();
    const coords = maidenheadToLatLon(normalized);
    if (!coords) { setLocationStatus('Locator no válido. Ingresá 4, 6, 8 o 10 caracteres Maidenhead; por ejemplo GF05 o GF05rk.'); return; }
    setGrid(normalized); setManualGrid(normalized);
    try { localStorage.setItem('logbook_satellite_grid', normalized); localStorage.setItem('grid_locator', normalized); } catch { /* almacenamiento local no disponible */ }
    setObserver({ ...coords, alt: 0 });
    setLocationStatus('Locator ' + normalized + ' aplicado. Ya se pueden calcular azimut y pasadas.');
  };
  const requestLocation = () => {
    if (!window.isSecureContext) { setLocationStatus('El GPS requiere una conexión segura HTTPS. Abrí LogBook desde su dirección https://.'); return; }
    if (!navigator.geolocation) { setLocationStatus('Este navegador no ofrece geolocalización. Ingresá tu Grid Locator manualmente.'); return; }
    setLocationStatus('Solicitando permiso de ubicación al navegador…');
    navigator.geolocation.getCurrentPosition(position => {
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) { setLocationStatus('El dispositivo no devolvió coordenadas válidas. Probá ingresando el locator manualmente.'); return; }
      const coords = { lat, lon, alt: Math.max(0, position.coords.altitude || 0) / 1000 };
      const locator = latLonToMaidenhead(lat, lon, 6);
      setObserver(coords);
      setGrid(locator); setManualGrid(locator);
      try { localStorage.setItem('logbook_satellite_grid', locator); localStorage.setItem('grid_locator', locator); } catch { /* almacenamiento local no disponible */ }
      setLocationStatus('Ubicación detectada: locator ' + locator + '. GPS activo en este dispositivo; no se envían coordenadas a Supabase.');
    }, error => {
      const message = error.code === 1
        ? 'Permiso de ubicación denegado. Habilitá Ubicación para LogBook en los permisos del navegador y volvé a pulsar el botón.'
        : error.code === 2
          ? 'El dispositivo no pudo determinar la ubicación. Activá el GPS o la ubicación del teléfono y probá nuevamente.'
          : 'La solicitud de ubicación agotó el tiempo de espera. Comprobá que el GPS esté activo o ingresá tu locator manualmente.';
      setLocationStatus(message);
    }, { enableHighAccuracy: false, timeout: 25000, maximumAge: 60000 });
  };

  useEffect(() => {
    if (open && !observer && grid) {
      const coords = maidenheadToLatLon(grid);
      if (coords) setObserver({ ...coords, alt: 0 });
    }
  }, [open, observer, grid]);

  // Presencia satelital: sólo se publica mientras SATELITAL está abierto y hay un satélite seleccionado.
  // Se comparte el locator Maidenhead (no coordenadas GPS precisas) y sólo la identidad de radioaficionado.
  useEffect(() => {
    const client = supabase;
    const callsign = String(localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase();
    const room = localStorage.getItem('community_chat_active_room') || 'ham';
    if (!open || selected === null || !client || !callsign || room === '11m') {
      setParticipatingStations([]);
      return;
    }
    let active = true;
    const identityToken = localStorage.getItem('community_chat_identity_token') || crypto.randomUUID();
    const ownGrid = String(grid || localStorage.getItem('logbook_satellite_grid') || localStorage.getItem('grid_locator') || '').trim().toUpperCase();
    const channel = client.channel('logbook-satellite-presence', { config: { presence: { key: identityToken } } });
    const refreshStations = async () => {
      if (!active) return;
      const entries = Object.values(channel.presenceState() as Record<string, Array<{
        callsign?: string; identityToken?: string; satelliteNorad?: number; gridLocator?: string; room?: string;
      }>>).flat();
      const current = entries.filter(entry =>
        Number(entry.satelliteNorad) === selected &&
        String(entry.room || 'ham') !== '11m' &&
        String(entry.callsign || '').trim()
      );
      const unique = new Map<string, SatelliteStation>();
      current.forEach(entry => {
        const call = String(entry.callsign).trim().toUpperCase();
        const token = String(entry.identityToken || '');
        const key = call + ':' + token;
        unique.set(key, { callsign: call, gridLocator: String(entry.gridLocator || '').trim().toUpperCase(), norad: selected, identityToken: token });
      });
      const rows = Array.from(unique.values());
      const missing = Array.from(new Set(rows.filter(row => !row.gridLocator).map(row => row.callsign)));
      if (missing.length) {
        const { data } = await client.from('live_spot_grid_locators').select('callsign,grid_locator').in('callsign', missing);
        const locators = new Map((data || []).map((row: any) => [String(row.callsign).toUpperCase(), String(row.grid_locator || '').toUpperCase()]));
        let savedManual: Record<string, string> = {}; try { savedManual = JSON.parse(localStorage.getItem('logbook_satellite_manual_station_locators') || '{}'); } catch { /* almacenamiento local no disponible */ }
        rows.forEach(row => { if (!row.gridLocator) row.gridLocator = locators.get(row.callsign) || savedManual[row.callsign] || ''; });
      }
      if (active) setParticipatingStations(rows.filter(row => row.callsign !== callsign));
    };
    channel
      .on('presence', { event: 'sync' }, () => { void refreshStations(); })
      .on('presence', { event: 'join' }, () => { void refreshStations(); })
      .on('presence', { event: 'leave' }, () => { void refreshStations(); })
      .subscribe(async status => {
        if (!active || status !== 'SUBSCRIBED') return;
        try {
          await channel.track({
            callsign, identityToken, room: 'ham',
            satelliteNorad: selected,
            gridLocator: ownGrid,
            updatedAt: new Date().toISOString()
          });
          await refreshStations();
        } catch (presenceError) {
          console.warn('[LogBook SATELITAL] No se pudo publicar presencia:', presenceError);
        }
      });
    return () => {
      active = false;
      setParticipatingStations([]);
      void client.removeChannel(channel).catch(error => console.warn('[LogBook SATELITAL] No se pudo cerrar presencia:', error));
    };
  }, [open, selected, grid]);

  useEffect(() => {
    if (!open || selected === null) return;
    let active = true;
    setDetailLoading(true); setTransmitters([]);
    setSaveStatus('Buscando frecuencias publicadas para este satélite…');
    fetch('/api/satellites?action=detail&norad=' + selected)
      .then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error || 'No se pudieron cargar frecuencias.'); return data; })
      .then(data => {
        if (!active) return;
        const nextTransmitters: Tx[] = Array.isArray(data.transmitters) ? data.transmitters : [];
        setTransmitters(nextTransmitters);
        const preferred = nextTransmitters.find(tx => tx.alive !== false && (Number(tx.uplink_low) > 0 || Number(tx.downlink_low) > 0))
          || nextTransmitters.find(tx => Number(tx.uplink_low) > 0 || Number(tx.downlink_low) > 0);
        if (preferred) {
          if (!contactFrequency && Number(preferred.uplink_low) > 0) setContactFrequency((Number(preferred.uplink_low) / 1_000_000).toFixed(5));
          if (!contactDownlink && Number(preferred.downlink_low) > 0) setContactDownlink((Number(preferred.downlink_low) / 1_000_000).toFixed(5));
          const rawMode = String(preferred.mode || '').toUpperCase();
          const supported = ['FM', 'SSB', 'USB', 'LSB', 'CW', 'FT8', 'AM', 'RTTY', 'DIGITALVOICE', 'PSK31', 'APRS', 'SSTV', 'PACKET', 'AFSK', 'BPSK', 'GMSK'];
          if (supported.includes(rawMode) && contactMode === 'FM') setContactMode(rawMode);
          setSaveStatus('Frecuencias publicadas precargadas desde SatNOGS. Podés corregirlas manualmente o elegir otro transpondedor.');
        } else {
          setSaveStatus('No hay frecuencias publicadas para este satélite. Podés cargarlas manualmente.');
        }
      })
      .catch(e => { if (active) { setError(e instanceof Error ? e.message : 'Error de frecuencias.'); setSaveStatus('No se pudieron obtener frecuencias. Podés cargarlas manualmente.'); } })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [open, selected]);

  const visibleItems = useMemo(() => items.filter(item => (item.name + ' ' + item.norad).toLowerCase().includes(search.toLowerCase())).slice(0, 120), [items, search]);
  const activeItem = items.find(item => item.norad === selected) || null;
  const currentLook = useMemo(() => activeItem && observer ? lookAt(activeItem, new Date(now), observer) : null, [activeItem, observer, now]);
  const passes = useMemo(() => activeItem && observer ? predictPasses(activeItem, observer, now) : [], [activeItem, observer, now - now % 300000]);
  const currentGeo = useMemo(() => activeItem ? satelliteState(activeItem, new Date(now)) : null, [activeItem, now]);

  const selectTransponderForQso = (tx: Tx) => {
    if (tx.uplink_low && tx.uplink_low > 0) setContactFrequency((tx.uplink_low / 1_000_000).toFixed(5));
    if (tx.downlink_low && tx.downlink_low > 0) setContactDownlink((tx.downlink_low / 1_000_000).toFixed(5));
    const rawMode = String(tx.mode || '').toUpperCase();
    const supported = ['FM', 'SSB', 'USB', 'LSB', 'CW', 'FT8', 'AM', 'RTTY', 'DIGITALVOICE', 'PSK31', 'APRS', 'SSTV', 'PACKET', 'AFSK', 'FSK', 'GFSK', 'BPSK', 'GMSK'];
    setContactMode(supported.includes(rawMode) ? rawMode : 'FM');
    setSaveStatus('Transpondedor seleccionado. Uplink y Downlink siguen siendo editables; completá el indicativo y guardá el QSO.');
  };
  const saveSatelliteQso = () => {
    if (!contactCallsign.trim() || !contactFrequency.trim() || !contactMode.trim()) {
      setSaveStatus('Completá indicativo, frecuencia de transmisión y modo.'); return;
    }
    setSaveStatus('Guardando QSO…');
    window.dispatchEvent(new CustomEvent('logbook-save-satellite-qso', { detail: {
      callsign: contactCallsign.trim().toUpperCase(), frequencyMHz: contactFrequency,
      downlinkMHz: contactDownlink, mode: contactMode, qsoDate: contactDate, qsoTime: contactTime,
      satelliteName: activeItem?.name || 'Satélite', norad: activeItem?.norad,
      notes: 'Registro creado desde SATELITAL en LogBook eQSL EXPRESS'
    }}));
  };

  const share = async (channel: string) => {
    const url = window.location.origin + '/#satelital';
    const message = 'Consultá pasadas, posición y frecuencias satelitales en LogBook eQSL EXPRESS.';
    setShareOpen(false);
    if (channel === 'copy') { try { await navigator.clipboard.writeText(message + ' ' + url); } catch { setError('No se pudo copiar el enlace.'); } return; }
    if (channel === 'native' && navigator.share) { try { await navigator.share({ title: 'LOGBOOK SATELITAL', text: message, url }); } catch { /* cancelado */ } return; }
    const target = channel === 'WhatsApp' ? 'https://wa.me/?text=' + encodeURIComponent(message + ' ' + url)
      : channel === 'Telegram' ? 'https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(message)
      : channel === 'Facebook' ? 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url)
      : channel === 'X' ? 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(message) + '&url=' + encodeURIComponent(url)
      : channel === 'Instagram' ? 'https://www.instagram.com/'
      : channel === 'TikTok' ? 'https://www.tiktok.com/'
      : channel === 'Messenger' ? 'https://www.facebook.com/dialog/send?link=' + encodeURIComponent(url)
      : channel === 'Gmail' ? 'https://mail.google.com/mail/?view=cm&fs=1&su=' + encodeURIComponent('LOGBOOK SATELITAL') + '&body=' + encodeURIComponent(message + '\\n' + url)
      : channel === 'Outlook' ? 'https://outlook.live.com/mail/0/deeplink/compose?subject=' + encodeURIComponent('LOGBOOK SATELITAL') + '&body=' + encodeURIComponent(message + '\\n' + url)
      : 'mailto:?subject=' + encodeURIComponent('LOGBOOK SATELITAL') + '&body=' + encodeURIComponent(message + ' ' + url);
    window.open(target, '_blank', 'noopener,noreferrer');
  };

  useEffect(() => {
    const styleId = 'logbook-satellite-new-badge-style';
    if (document.getElementById(styleId)) return;
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = '@keyframes satellite-new-flash { 0%, 49% { background-color: #dc2626; border-color: #fca5a5; } 50%, 100% { background-color: #15803d; border-color: #86efac; } }';
    document.head.appendChild(style);
    return () => { style.remove(); };
  }, []);

  return <section className="lb-main-section-shell my-4">
    <div className="lb-main-section-row">
      <InfoHelpButton title="SATELITAL" summary="Centro integrado de seguimiento de satélites para radioaficionados: pasadas previstas, posición en el cielo y frecuencias publicadas. Los cálculos se realizan en el dispositivo con elementos orbitales recientes." steps={['Configurá tu ubicación autorizando el GPS o escribiendo tu Grid Locator Maidenhead.','Elegí un satélite del catálogo de radioaficionados y estaciones espaciales.','Consultá azimut, elevación, distancia y las próximas pasadas de las siguientes 24 horas.','Revisá las frecuencias y modos publicados por SatNOGS; verificá siempre la vigencia antes de transmitir.']} purpose="Planificar contactos por satélite, orientar la antena y consultar transpondedores y modos sin salir de LogBook. También permite ver en el globo las estaciones que están trabajando el mismo satélite en tiempo real, consultar sus indicativos y Grid Locators, ampliar sus ubicaciones y completar manualmente los locators que falten. Guardá el QSO satelital con un solo clic en nuestro Libro de Guardia y enviá la eQSL desde el Archivo de log por las vías habituales de LogBook." highlight="La predicción orbital no confirma que un transpondedor esté activo en ese instante. Las frecuencias dependen de los datos publicados por la comunidad." />
      <button type="button" aria-expanded={open} onClick={enterSatelliteSection} className="lb-main-section-toggle min-w-0 flex-1 text-left">
        <span className="lb-main-section-icon"><Satellite /></span><span className="lb-main-section-title">SATELITAL</span>
        {newBadgeVisible && <span className="ml-2 inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-[10px] font-black tracking-wide text-white shadow-sm" style={{ animation: 'satellite-new-flash 900ms steps(1,end) infinite', backgroundColor: '#dc2626' }}>¡¡NUEVO!!</span>}
      </button>
    </div>
    {open && <div className="mt-3 overflow-hidden rounded-2xl border border-slate-700 bg-gradient-to-br from-[#071326] via-[#0b1b34] to-[#171536] p-3 text-white shadow-xl sm:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="text-xl font-black tracking-wide text-cyan-200">CENTRO DE OPERACIONES SATELITALES</h2><p className="text-xs text-slate-300">Seguimiento orbital · pasadas · transpondedores</p></div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={() => setShareOpen(v => !v)} className="inline-flex items-center gap-2 rounded-xl border border-emerald-300/50 bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-600"><Share2 size={16}/> COMPARTIR</button>
          <button type="button" onClick={() => void loadCatalog(true)} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-cyan-300/40 bg-slate-800 px-3 py-2 text-xs font-bold hover:bg-slate-700 disabled:opacity-50"><RefreshCw size={15} className={loading ? 'animate-spin' : ''}/> ACTUALIZAR</button>
          <button type="button" aria-label="Cerrar SATELITAL" title="Cerrar SATELITAL" onClick={() => setOpen(false)} className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-red-300 bg-red-600 text-white shadow-sm hover:bg-red-700"><X size={19}/></button>
        </div>
      </div>
      {shareOpen && <div className="mb-4 flex flex-wrap gap-2 rounded-xl border border-slate-600 bg-slate-900 p-3">
        {['native','WhatsApp','Telegram','Instagram','X','Facebook','TikTok','Messenger','Gmail','Outlook','copy'].map(channel => <button key={channel} type="button" onClick={() => void share(channel)} className={'rounded-lg px-3 py-2 text-xs font-bold text-white hover:brightness-110 ' + (channel === 'WhatsApp' ? 'bg-green-600' : channel === 'Telegram' ? 'bg-sky-500' : channel === 'Instagram' ? 'bg-pink-600' : channel === 'Facebook' ? 'bg-blue-700' : channel === 'Messenger' ? 'bg-blue-600' : channel === 'Gmail' ? 'bg-red-600' : channel === 'Outlook' ? 'bg-sky-700' : 'bg-slate-700')}>{channel === 'native' ? 'Compartir…' : channel === 'copy' ? 'Copiar enlace' : channel}</button>)}
      </div>}
      <div className="mb-4 grid gap-3 rounded-xl border border-cyan-300/20 bg-slate-900/70 p-3 md:grid-cols-[1fr_auto]">
        <div className="min-w-0"><div className="mb-1 flex items-center gap-2 text-sm font-bold text-cyan-100"><MapPin size={16}/> UBICACIÓN DE OBSERVACIÓN</div><p className="mb-2 text-xs text-slate-300">{locationStatus}</p>
          <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); saveGrid(manualGrid); }}>
            <input value={manualGrid} onChange={event => setManualGrid(event.target.value.toUpperCase())} placeholder="Grid Locator (ej. GF05)" maxLength={10} className="min-w-0 flex-1 rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm font-mono uppercase text-white"/>
            <button type="submit" className="rounded-lg bg-cyan-700 px-3 py-2 text-xs font-bold hover:bg-cyan-600">USAR LOCATOR</button>
          </form>
        </div>
        <button type="button" onClick={requestLocation} className="inline-flex items-center justify-center gap-2 rounded-lg border border-cyan-300/40 bg-slate-800 px-3 py-2 text-xs font-bold hover:bg-slate-700"><Crosshair size={16}/> USAR MI UBICACIÓN</button>
      </div>
      {error && <div role="alert" className="mb-3 rounded-lg border border-rose-400/40 bg-rose-950/50 p-3 text-sm text-rose-100">{error}<button type="button" onClick={() => setError('')} className="float-right underline">Cerrar</button></div>}
      <div className="grid gap-3 lg:grid-cols-[minmax(250px,0.85fr)_minmax(0,1.5fr)]">
        <section className="min-w-0 rounded-xl border border-slate-700 bg-slate-900/80 p-3">
          <div className="mb-2 flex items-center justify-between gap-2"><h3 className="font-black text-cyan-100">CATÁLOGO DE SATÉLITES</h3><span className="text-[10px] text-slate-400">{items.length} objetos</span></div>
          <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar por nombre o NORAD…" className="mb-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"/>
          <div className="max-h-[390px] space-y-1 overflow-y-auto pr-1">
            {loading && <p className="px-2 py-1 text-[10px] text-cyan-200">{items.length ? 'Actualizando catálogo en segundo plano…' : 'Cargando catálogo por primera vez…'}</p>}
            {visibleItems.map(item => <button key={item.norad} type="button" onClick={() => setSelected(item.norad)} className={'flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ' + (selected === item.norad ? 'border-cyan-300 bg-cyan-950 text-cyan-100' : 'border-transparent bg-slate-800/70 text-slate-200 hover:border-slate-600 hover:bg-slate-800')}>
              <span className="min-w-0 truncate font-semibold">{item.name}</span><span className="shrink-0 font-mono text-slate-400">#{item.norad}</span>
            </button>)}
            {!visibleItems.length && <p className="p-3 text-xs text-slate-400">{loading ? 'Preparando catálogo…' : 'No hay coincidencias en el catálogo cargado.'}</p>}
          </div>
          <p className="mt-3 text-[10px] text-slate-400">Elementos orbitales: CelesTrak · consulta pública almacenada en caché. {updatedAt ? 'Actualizado: ' + new Date(updatedAt).toLocaleString() : ''}</p>
        </section>
        <section className="min-w-0 space-y-3">
          {!activeItem ? <div className="flex min-h-64 flex-col items-center justify-center rounded-xl border border-dashed border-slate-600 bg-slate-900/60 p-6 text-center"><Satellite size={42} className="mb-3 text-cyan-300"/><h3 className="font-bold text-white">Seleccioná un satélite</h3><p className="mt-1 max-w-sm text-xs text-slate-400">Se mostrarán su posición actual, próximas pasadas y datos de radio disponibles.</p></div> : <>
            <div className="rounded-xl border border-cyan-300/25 bg-slate-900/80 p-3">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-lg font-black text-cyan-100">{activeItem.name}</h3><p className="text-xs text-slate-400">NORAD {activeItem.norad} · Seguimiento local SGP4</p></div><span className="rounded-full border border-emerald-400/40 bg-emerald-950 px-3 py-1 text-[10px] font-bold text-emerald-200"><Activity size={12} className="mr-1 inline"/> EN SEGUIMIENTO</span></div>
              {observer ? currentLook ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[['AZIMUT',currentLook.azimuth.toFixed(1)+'°'],['ELEVACIÓN',currentLook.elevation.toFixed(1)+'°'],['DISTANCIA',(currentLook.range).toFixed(0)+' km'],['VISIBILIDAD',currentLook.elevation > 0 ? 'SOBRE HORIZONTE' : 'BAJO HORIZONTE']].map(([label,value]) => <div key={label} className="rounded-lg bg-slate-800 p-3"><p className="text-[10px] font-bold text-slate-400">{label}</p><p className="mt-1 text-base font-black text-cyan-100">{value}</p></div>)}
              </div> : <p className="text-sm text-amber-200">No se pudo calcular la posición para este instante.</p> : <p className="text-sm text-amber-200">Configurá tu ubicación para calcular la posición y las pasadas.</p>}
            </div>
            <SatelliteGlobe item={activeItem} now={now} observer={observer} currentGeo={currentGeo} stations={participatingStations} />
            <div className="rounded-xl border border-slate-700 bg-slate-900/80 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="font-black text-cyan-100">ESTACIONES TRABAJANDO ESTE SATÉLITE</h3>
                <span className="rounded-full bg-emerald-950 px-2 py-1 text-[10px] font-bold text-emerald-200">{participatingStations.length} EN LÍNEA</span>
              </div>
              {participatingStations.length ? <div className="space-y-2">
                {participatingStations.map(station => <div key={station.callsign + ':' + (station.identityToken || '')} className="grid gap-2 rounded-lg border border-slate-700 bg-slate-800/70 p-2 sm:grid-cols-[1fr_1fr_auto] sm:items-center">
                  <div><p className="text-sm font-black text-white">{station.callsign}</p><p className="text-[10px] text-slate-400">{station.gridLocator ? 'Locator ' + station.gridLocator : 'Sin Grid Locator registrado'}</p></div>
                  {!station.gridLocator && <input aria-label={'Grid Locator de ' + station.callsign} value={manualStationLocators[station.callsign] || ''} onChange={event => setManualStationLocators(current => ({ ...current, [station.callsign]: event.target.value.toUpperCase() }))} placeholder="Ingresar locator" maxLength={10} className="rounded-lg border border-slate-600 bg-slate-950 px-2 py-2 text-xs font-mono text-white"/>}
                  {!station.gridLocator && <button type="button" onClick={() => {
                    const locator = String(manualStationLocators[station.callsign] || '').trim().toUpperCase();
                    if (!maidenheadToLatLon(locator)) { setLocationStatus('Locator de ' + station.callsign + ' no válido.'); return; }
                    const next = { ...manualStationLocators, [station.callsign]: locator };
                    setManualStationLocators(next);
                    try { localStorage.setItem('logbook_satellite_manual_station_locators', JSON.stringify(next)); } catch { /* almacenamiento local no disponible */ }
                    setParticipatingStations(current => current.map(entry => entry.callsign === station.callsign ? { ...entry, gridLocator: locator } : entry));
                    setLocationStatus('Locator ' + locator + ' aplicado a ' + station.callsign + ' en este dispositivo.');
                  }} className="rounded-lg border border-cyan-300/40 bg-cyan-900/70 px-3 py-2 text-[10px] font-bold text-cyan-100">APLICAR</button>}
                </div>)}
              </div> : <p className="text-xs text-slate-400">Cuando otra estación abra SATELITAL y seleccione este mismo satélite, aparecerá aquí automáticamente.</p>}
              <p className="mt-2 text-[10px] text-slate-500">Los marcadores naranjas del globo corresponden a estaciones conectadas. Si falta el locator de una estación, podés introducirlo manualmente en este dispositivo.</p>
            </div>
            <div className="rounded-xl border border-slate-700 bg-slate-900/80 p-3">
              <div className="flex items-center gap-2">
                <button type="button" aria-expanded={upcomingPassesOpen} onClick={() => setUpcomingPassesOpen(value => !value)} className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-lg py-1 text-left hover:text-cyan-200">
                  <span className="flex min-w-0 items-center gap-2"><CalendarClock size={17} className="shrink-0 text-cyan-300"/><span className="font-black text-cyan-100">PRÓXIMAS PASADAS · 24 HORAS</span></span>
                  <span className="shrink-0 text-2xl font-black leading-none text-cyan-200" aria-hidden="true">{upcomingPassesOpen ? '▴' : '▾'}</span>
                </button>
                {upcomingPassesOpen && <button type="button" aria-label="Cerrar próximas pasadas de 24 horas" title="Cerrar" onClick={() => setUpcomingPassesOpen(false)} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-red-300 bg-red-600 text-white hover:bg-red-700"><X size={17}/></button>}
              </div>
              {upcomingPassesOpen && <div className="mt-3">
                {!observer ? <p className="text-xs text-slate-400">Falta la ubicación del observador.</p> : passes.length ? <div className="space-y-2">{passes.map((pass,index) => <div key={pass.aos} className="grid gap-1 rounded-lg border border-slate-700 bg-slate-800/70 p-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-center">
                  <div><p className="text-[10px] text-slate-400">INICIO · AOS</p><p className="text-xs font-bold">{fmtTime(pass.aos)}</p></div>
                  <div><p className="text-[10px] text-slate-400">MÁXIMA ELEVACIÓN</p><p className="text-xs font-bold text-emerald-300">{pass.maxElevation.toFixed(1)}° · {fmtTime(pass.tca)}</p></div>
                  <div><p className="text-[10px] text-slate-400">FIN · LOS</p><p className="text-xs font-bold">{fmtTime(pass.los)}</p></div>
                  <span className="rounded-md bg-cyan-950 px-2 py-1 text-center text-[10px] font-bold text-cyan-200">{Math.round((pass.los-pass.aos)/60000)} min</span>
                </div>)}</div> : <p className="text-xs text-slate-400">No se detectaron pasadas sobre el horizonte en las próximas 24 horas con los elementos actuales.</p>}
                <div className="mt-3 flex justify-end border-t border-slate-700 pt-3">
                  <button type="button" onClick={() => setUpcomingPassesOpen(false)} className="rounded-lg border border-red-300 bg-red-600 px-4 py-2 text-xs font-black text-white hover:bg-red-700">CERRAR</button>
                </div>
              </div>}
            </div>
            <div className="rounded-xl border border-slate-700 bg-slate-900/80 p-3">
              <div className="flex items-center gap-2">
                <button type="button" aria-expanded={publishedFrequenciesOpen} onClick={() => setPublishedFrequenciesOpen(value => !value)} className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-lg py-1 text-left hover:text-cyan-200">
                  <span className="font-black text-cyan-100">FRECUENCIAS Y MODOS PUBLICADOS</span>
                  <span className="shrink-0 text-2xl font-black leading-none text-cyan-200" aria-hidden="true">{publishedFrequenciesOpen ? '▴' : '▾'}</span>
                </button>
                {detailLoading && <RefreshCw size={14} className="animate-spin text-cyan-300"/>}
                {publishedFrequenciesOpen && <button type="button" aria-label="Cerrar frecuencias y modos publicados" title="Cerrar" onClick={() => setPublishedFrequenciesOpen(false)} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-red-300 bg-red-600 text-white hover:bg-red-700"><X size={17}/></button>}
              </div>
              {publishedFrequenciesOpen && <div className="mt-3">
              {transmitters.length ? <div className="space-y-2">{transmitters.map((tx,index) => <div key={index} className="rounded-lg border border-slate-700 bg-slate-800/70 p-3">
                <p className="mb-2 text-xs font-bold text-white">{tx.description || 'Transpondedor / transmisor'} <span className="ml-1 text-[10px] text-slate-400">{tx.alive === false ? '· estado no activo' : '· estado publicado activo'}</span></p>
                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4"><div><p className="text-[10px] text-slate-400">UPLINK</p><p className="font-mono text-cyan-200">{freq(tx.uplink_low)}{tx.uplink_high && tx.uplink_high !== tx.uplink_low ? ' – '+freq(tx.uplink_high) : ''}</p></div><div><p className="text-[10px] text-slate-400">DOWNLINK</p><p className="font-mono text-emerald-200">{freq(tx.downlink_low)}{tx.downlink_high && tx.downlink_high !== tx.downlink_low ? ' – '+freq(tx.downlink_high) : ''}</p></div><div><p className="text-[10px] text-slate-400">MODO</p><p className="font-bold">{tx.mode || '—'}</p></div><div><p className="text-[10px] text-slate-400">BAUD</p><p className="font-bold">{tx.baud || '—'}</p></div></div>
                {tx.uplink_low ? <button type="button" onClick={() => selectTransponderForQso(tx)} className="mt-2 rounded-lg border border-cyan-300/40 bg-cyan-900/70 px-3 py-1.5 text-[10px] font-bold text-cyan-100 hover:bg-cyan-800">USAR ESTE TRANSPONDEDOR PARA EL QSO</button> : null}
              </div>)}</div> : <p className="text-xs text-slate-400">{detailLoading ? 'Consultando SatNOGS…' : 'No hay transmisores publicados para este satélite en SatNOGS.'}</p>}
              <p className="mt-3 text-[10px] text-slate-500">Frecuencias: SatNOGS DB (CC BY-SA 4.0). La disponibilidad operativa puede cambiar; confirmar antes de transmitir.</p>
              <div className="mt-3 flex justify-end border-t border-slate-700 pt-3">
                <button type="button" onClick={() => setPublishedFrequenciesOpen(false)} className="rounded-lg border border-red-300 bg-red-600 px-4 py-2 text-xs font-black text-white hover:bg-red-700">CERRAR</button>
              </div>
              </div>}
              <div className="mt-4 rounded-xl border border-emerald-400/30 bg-emerald-950/30 p-3">
                <div className="mb-2 flex items-center gap-2"><Radio size={16} className="text-emerald-300"/><h3 className="font-black text-emerald-100">REGISTRAR QSO SATELITAL</h3></div>
                <p className="mb-3 text-xs text-slate-300">Ingresá el indicativo del corresponsal. La app precarga el primer transpondedor publicado cuando hay datos; podés elegir otro o editar manualmente Uplink y Downlink. Un toque guarda el contacto directamente en tu Archivo de log.</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="text-[10px] font-bold text-slate-300">INDICATIVO DEL CORRESPONSAL<input value={contactCallsign} onChange={event => setContactCallsign(event.target.value.toUpperCase())} placeholder="Ej. LU2ABC" maxLength={16} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm font-mono text-white"/></label>
                  <label className="text-[10px] font-bold text-slate-300">UPLINK · FRECUENCIA DE SUBIDA (MHz)<input value={contactFrequency} onChange={event => setContactFrequency(event.target.value)} inputMode="decimal" placeholder="Ej. 145.90000" className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm font-mono text-white"/></label>
                  <label className="text-[10px] font-bold text-slate-300">DOWNLINK · FRECUENCIA DE BAJADA (MHz)<input value={contactDownlink} onChange={event => setContactDownlink(event.target.value)} inputMode="decimal" placeholder="Opcional" className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm font-mono text-white"/></label>
                  <label className="text-[10px] font-bold text-slate-300">FECHA UTC<input type="date" value={contactDate} onChange={event => setContactDate(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white"/></label>
                  <label className="text-[10px] font-bold text-slate-300">HORA UTC<input type="time" value={contactTime} onChange={event => setContactTime(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white"/></label>
                  <label className="text-[10px] font-bold text-slate-300">MODO<select value={contactMode} onChange={event => setContactMode(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white">{['FM','USB','LSB','CW','APRS','SSTV','PACKET','AFSK','FSK','GFSK','BPSK','GMSK','FT8','RTTY','PSK31','DIGITALVOICE','SSB','AM'].map(mode => <option key={mode} value={mode}>{mode}</option>)}</select></label>
                </div>
                <button type="button" onClick={saveSatelliteQso} disabled={!contactCallsign.trim() || !contactFrequency.trim()} className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-black text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"><Radio size={17}/> GUARDAR QSO EN ARCHIVO DE LOG</button>
                {saveStatus && <p role="status" className="mt-2 text-xs font-semibold text-emerald-200">{saveStatus}</p>}
              </div>
            </div>
          </>}
        </section>
      </div>
      <section className="mt-4 overflow-hidden rounded-2xl border border-cyan-300/30 bg-slate-950 shadow-xl" aria-label="Transmisión en vivo desde la Estación Espacial Internacional">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cyan-300/20 bg-gradient-to-r from-cyan-950/80 to-slate-900 p-3 sm:p-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Video size={19} className="text-cyan-300"/>
              <h3 className="font-black tracking-wide text-cyan-100">ISS EN VIVO · LA TIERRA DESDE EL ESPACIO</h3>
              <span className="rounded-full border border-red-400/40 bg-red-950/70 px-2 py-0.5 text-[9px] font-black text-red-200">NASA OFICIAL</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-300">Cámara exterior de la Estación Espacial Internacional · reproductor dentro de LogBook</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {issVideoPlaying && <button type="button" onClick={() => setIssVideoFeed(feed => feed === 'hd' ? 'standard' : 'hd')} className="rounded-lg border border-cyan-300/40 bg-slate-800 px-3 py-2 text-[10px] font-bold text-cyan-100 hover:bg-slate-700">CAMBIAR CÁMARA</button>}
            <button type="button" onClick={() => setIssVideoPlaying(value => !value)} className="rounded-lg border border-cyan-200/40 bg-cyan-700 px-3 py-2 text-[10px] font-black text-white hover:bg-cyan-600">{issVideoPlaying ? 'DETENER VIDEO' : 'VER TRANSMISIÓN'}</button>
          </div>
        </div>
        {issVideoPlaying ? <div className="relative aspect-video w-full bg-black">
          <iframe
            key={issVideoFeed}
            className="absolute inset-0 h-full w-full border-0"
            src={`https://www.youtube-nocookie.com/embed/${issVideoFeed === 'hd' ? '1NnJYU17ulc' : 'zY-ep8L9KGQ'}?autoplay=1&rel=0&modestbranding=1`}
            title={issVideoFeed === 'hd' ? 'NASA: vistas HD en vivo desde la ISS' : 'NASA: video en vivo desde la ISS'}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        </div> : <button type="button" onClick={() => setIssVideoPlaying(true)} className="group flex aspect-video w-full flex-col items-center justify-center gap-3 bg-[radial-gradient(ellipse_at_center,_rgba(8,145,178,0.22),_rgba(2,6,23,1)_72%)] p-5 text-center transition hover:bg-cyan-950/40">
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-cyan-200/50 bg-cyan-700/90 text-white shadow-lg transition group-hover:scale-105"><Play size={30} fill="currentColor"/></span>
          <span className="text-sm font-black tracking-wider text-cyan-100">REPRODUCIR TRANSMISIÓN DE LA ISS</span>
          <span className="text-xs text-slate-400">El video se carga únicamente cuando pulsás reproducir</span>
        </button>}
      </section>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-700 pt-3"><div className="text-[10px] text-slate-400"><p>Predicción orbital calculada localmente · UTC: {new Date(now).toISOString().slice(11,19)}</p><p>Datos: CelesTrak + SatNOGS DB</p></div><button type="button" onClick={() => setOpen(false)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-red-300 bg-red-600 px-5 py-3 text-sm font-black text-white shadow-sm hover:bg-red-700 sm:ml-auto sm:w-auto"><X size={17}/> CERRAR SATELITAL</button></div>
    </div>}
  </section>;
}
