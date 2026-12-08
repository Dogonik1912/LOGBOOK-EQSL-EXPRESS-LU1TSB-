import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, CalendarClock, Crosshair, MapPin, Radio, RefreshCw, Satellite, Share2, X } from 'lucide-react';
import { json2satrec, propagate, gstime, eciToEcf, ecfToLookAngles, eciToGeodetic } from 'satellite.js';
import { InfoHelpButton } from './InfoHelpButton';

type OrbitalItem = { name: string; norad: number; omm: Record<string, any> };
type Look = { azimuth: number; elevation: number; range: number };
type Pass = { aos: number; tca: number; los: number; maxElevation: number };
type Tx = { description?: string; alive?: boolean; downlink_low?: number | null; downlink_high?: number | null; uplink_low?: number | null; uplink_high?: number | null; mode?: string; baud?: number | null; status?: string };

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
  const step = 60_000;
  const satrec = json2satrec(item.omm as any);
  let rising: number | null = null;
  let maxElevation = -90, tca = from;
  let previous = lookAt(item, new Date(from), observer, satrec);
  for (let time = from + step; time <= from + 24 * 60 * 60 * 1000; time += step) {
    const current = lookAt(item, new Date(time), observer, satrec);
    if (!current) { previous = current; continue; }
    if (current.elevation > maxElevation) { maxElevation = current.elevation; tca = time; }
    if (previous && previous.elevation <= 0 && current.elevation > 0) { rising = time; maxElevation = current.elevation; tca = time; }
    if (rising !== null && previous && previous.elevation > 0 && current.elevation <= 0) {
      passes.push({ aos: rising, tca, los: time, maxElevation });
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
function mapPoint(lat: number, lon: number) {
  return { x: ((lon + 180) / 360) * 960, y: ((90 - lat) / 180) * 480 };
}
function satelliteTrackPath(item: OrbitalItem, from: number): string {
  try {
    const record = json2satrec(item.omm as any);
    const segments: string[] = [];
    let segment: string[] = [];
    let previousLon: number | null = null;
    for (let offset = 0; offset <= 100 * 60_000; offset += 120_000) {
      const date = new Date(from + offset);
      const result = propagate(record, date);
      if (!result?.position) continue;
      const geo = eciToGeodetic(result.position, gstime(date));
      const lat = geo.latitude * 180 / Math.PI;
      const lon = geo.longitude * 180 / Math.PI;
      if (previousLon !== null && Math.abs(lon - previousLon) > 180) {
        if (segment.length > 1) segments.push(segment.join(' '));
        segment = [];
      }
      const point = mapPoint(lat, lon);
      segment.push((segment.length ? 'L' : 'M') + point.x.toFixed(1) + ',' + point.y.toFixed(1));
      previousLon = lon;
    }
    if (segment.length > 1) segments.push(segment.join(' '));
    return segments.join(' ');
  } catch { return ''; }
}
function fmtTime(ms: number) { return new Date(ms).toLocaleString(undefined, { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); }
function freq(value?: number | null) { if (!value) return '—'; return value >= 1_000_000 ? (value / 1_000_000).toFixed(5) + ' MHz' : value >= 1000 ? (value / 1000).toFixed(2) + ' kHz' : value + ' Hz'; }

export function SatelliteCenter() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<OrbitalItem[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [transmitters, setTransmitters] = useState<Tx[]>([]);
  const [grid, setGrid] = useState(() => (localStorage.getItem('logbook_satellite_grid') || localStorage.getItem('grid_locator') || '').toUpperCase());
  const [manualGrid, setManualGrid] = useState(grid);
  const [observer, setObserver] = useState<{ lat: number; lon: number; alt: number } | null>(null);
  const [locationStatus, setLocationStatus] = useState('Ingresá tu Grid Locator o autorizá la ubicación para calcular las pasadas.');
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState('');
  const [now, setNow] = useState(Date.now());
  const [search, setSearch] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [contactCallsign, setContactCallsign] = useState('');
  const [contactFrequency, setContactFrequency] = useState('');
  const [contactDownlink, setContactDownlink] = useState('');
  const [contactMode, setContactMode] = useState('FM');
  const [saveStatus, setSaveStatus] = useState('');
  const [imageryMode, setImageryMode] = useState<'live' | 'blue'>('live');

  const loadCatalog = useCallback(async (force = false) => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/satellites?action=list' + (force ? '&refresh=1' : ''), { cache: force ? 'no-store' : 'default' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo cargar el catálogo.');
      setItems(Array.isArray(data.satellites) ? data.satellites : []);
      setUpdatedAt(data.fetchedAt || new Date().toISOString());
    } catch (e) { setError(e instanceof Error ? e.message : 'Error al cargar satélites.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { if (open && !items.length) void loadCatalog(); }, [open, items.length, loadCatalog]);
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
    const coords = maidenheadToLatLon(value);
    if (!coords) { setLocationStatus('Grid Locator no válido. Ejemplo: GF05'); return; }
    setGrid(value.trim().toUpperCase()); setManualGrid(value.trim().toUpperCase());
    localStorage.setItem('logbook_satellite_grid', value.trim().toUpperCase());
    setObserver({ ...coords, alt: 0 });
    setLocationStatus('Ubicación configurada desde ' + value.trim().toUpperCase() + '.');
  };
  const requestLocation = () => {
    if (!navigator.geolocation) { setLocationStatus('Este navegador no ofrece geolocalización. Ingresá tu Grid Locator.'); return; }
    setLocationStatus('Esperando permiso de ubicación…');
    navigator.geolocation.getCurrentPosition(position => {
      const coords = { lat: position.coords.latitude, lon: position.coords.longitude, alt: Math.max(0, position.coords.altitude || 0) / 1000 };
      setObserver(coords);
      setLocationStatus('Ubicación precisa activa en este dispositivo. No se envía a Supabase.');
    }, () => setLocationStatus('No se concedió la ubicación. Podés continuar ingresando tu Grid Locator.'), { enableHighAccuracy: true, timeout: 12000, maximumAge: 300000 });
  };

  useEffect(() => {
    if (open && !observer && grid) {
      const coords = maidenheadToLatLon(grid);
      if (coords) setObserver({ ...coords, alt: 0 });
    }
  }, [open, observer, grid]);

  useEffect(() => {
    if (!open || selected === null) return;
    let active = true;
    setDetailLoading(true); setTransmitters([]);
    fetch('/api/satellites?action=detail&norad=' + selected)
      .then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error || 'No se pudieron cargar frecuencias.'); return data; })
      .then(data => { if (active) setTransmitters(Array.isArray(data.transmitters) ? data.transmitters : []); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : 'Error de frecuencias.'); })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [open, selected]);

  const visibleItems = useMemo(() => items.filter(item => (item.name + ' ' + item.norad).toLowerCase().includes(search.toLowerCase())).slice(0, 120), [items, search]);
  const activeItem = items.find(item => item.norad === selected) || null;
  const currentLook = useMemo(() => activeItem && observer ? lookAt(activeItem, new Date(now), observer) : null, [activeItem, observer, now]);
  const passes = useMemo(() => activeItem && observer ? predictPasses(activeItem, observer, now) : [], [activeItem, observer, now - now % 60000]);
  const currentGeo = useMemo(() => activeItem ? satelliteState(activeItem, new Date(now)) : null, [activeItem, now]);
  const trackPath = useMemo(() => activeItem ? satelliteTrackPath(activeItem, now) : '', [activeItem, now - now % 60000]);
  const satelliteMapPoint = currentGeo ? mapPoint(currentGeo.lat, currentGeo.lon) : null;
  const observerMapPoint = observer ? mapPoint(observer.lat, observer.lon) : null;

  const selectTransponderForQso = (tx: Tx) => {
    if (tx.uplink_low && tx.uplink_low > 0) setContactFrequency((tx.uplink_low / 1_000_000).toFixed(5));
    if (tx.downlink_low && tx.downlink_low > 0) setContactDownlink((tx.downlink_low / 1_000_000).toFixed(5));
    const rawMode = String(tx.mode || '').toUpperCase();
    const supported = ['FM', 'SSB', 'USB', 'LSB', 'CW', 'FT8', 'AM', 'RTTY', 'DIGITALVOICE', 'PSK31'];
    setContactMode(supported.includes(rawMode) ? rawMode : 'FM');
    setSaveStatus('Transpondedor seleccionado. Completá el indicativo y guardá el QSO.');
  };
  const saveSatelliteQso = () => {
    if (!contactCallsign.trim() || !contactFrequency.trim() || !contactMode.trim()) {
      setSaveStatus('Completá indicativo, frecuencia de transmisión y modo.'); return;
    }
    setSaveStatus('Guardando QSO…');
    window.dispatchEvent(new CustomEvent('logbook-save-satellite-qso', { detail: {
      callsign: contactCallsign.trim().toUpperCase(), frequencyMHz: contactFrequency,
      downlinkMHz: contactDownlink, mode: contactMode, satelliteName: activeItem?.name || 'Satélite',
      norad: activeItem?.norad, notes: 'Registro creado desde SATELITAL en LogBook eQSL EXPRESS'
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

  return <section className="lb-main-section-shell my-4">
    <div className="lb-main-section-row">
      <InfoHelpButton title="SATELITAL" summary="Centro integrado de seguimiento de satélites para radioaficionados: pasadas previstas, posición en el cielo y frecuencias publicadas. Los cálculos se realizan en el dispositivo con elementos orbitales recientes." steps={['Configurá tu ubicación autorizando el GPS o escribiendo tu Grid Locator Maidenhead.','Elegí un satélite del catálogo de radioaficionados y estaciones espaciales.','Consultá azimut, elevación, distancia y las próximas pasadas de las siguientes 24 horas.','Revisá las frecuencias y modos publicados por SatNOGS; verificá siempre la vigencia antes de transmitir.']} purpose="Planificar contactos por satélite, orientar la antena y consultar transpondedores y modos. Lo más importante: guardar el QSO satelital con un solo clic directamente en nuestro Libro de Guardia y, desde el Archivo de log, enviar la eQSL por las vías habituales de LogBook." highlight="La predicción orbital no confirma que un transpondedor esté activo en ese instante. Las frecuencias dependen de los datos publicados por la comunidad." />
      <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)} className="lb-main-section-toggle min-w-0 flex-1 text-left">
        <span className="lb-main-section-icon"><Satellite /></span><span className="lb-main-section-title">SATELITAL</span>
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
            <button type="submit" className="rounded-lg bg-cyan-700 px-3 py-2 text-xs font-bold hover:bg-cyan-600">USAR GRID</button>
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
            {loading && <p className="p-3 text-sm text-slate-300">Actualizando elementos orbitales…</p>}
            {!loading && visibleItems.map(item => <button key={item.norad} type="button" onClick={() => setSelected(item.norad)} className={'flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ' + (selected === item.norad ? 'border-cyan-300 bg-cyan-950 text-cyan-100' : 'border-transparent bg-slate-800/70 text-slate-200 hover:border-slate-600 hover:bg-slate-800')}>
              <span className="min-w-0 truncate font-semibold">{item.name}</span><span className="shrink-0 font-mono text-slate-400">#{item.norad}</span>
            </button>)}
            {!loading && !visibleItems.length && <p className="p-3 text-xs text-slate-400">No hay coincidencias en el catálogo cargado.</p>}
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
            <div className="overflow-hidden rounded-xl border border-cyan-300/30 bg-[#061426] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div><h3 className="font-black text-cyan-100">MAPA ORBITAL EN TIEMPO REAL</h3><p className="text-[10px] text-slate-400">Posición calculada SGP4 · trayectoria prevista para los próximos 100 minutos</p></div>
                <span className="rounded-full border border-emerald-400/40 bg-emerald-950 px-2 py-1 text-[10px] font-bold text-emerald-200"><span className="mr-1 inline-block h-2 w-2 animate-pulse rounded-full bg-emerald-400"/> ACTUALIZACIÓN EN VIVO</span>
              </div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setImageryMode('live')} aria-pressed={imageryMode === 'live'} className={`rounded-lg border px-3 py-1.5 text-[10px] font-bold ${imageryMode === 'live' ? 'border-cyan-300 bg-cyan-800 text-white' : 'border-slate-600 bg-slate-800 text-slate-300'}`}>TIERRA · IMÁGENES RECIENTES</button>
                  <button type="button" onClick={() => setImageryMode('blue')} aria-pressed={imageryMode === 'blue'} className={`rounded-lg border px-3 py-1.5 text-[10px] font-bold ${imageryMode === 'blue' ? 'border-cyan-300 bg-cyan-800 text-white' : 'border-slate-600 bg-slate-800 text-slate-300'}`}>PLANETA · MOSAICO NASA</button>
                </div>
                <span className="text-[10px] text-slate-400">{imageryMode === 'live' ? 'MODIS Terra · color real · ' + new Date(now - 2 * 86400000).toISOString().slice(0,10) : 'NASA Blue Marble · imagen de referencia'}</span>
              </div>
              <div className="relative aspect-[2/1] overflow-hidden rounded-xl border border-slate-700 bg-[#071d35]" role="img" aria-label={`Imagen terrestre NASA con posición y trayectoria orbital de ${activeItem.name}`}>
                <div className="absolute inset-0 grid grid-cols-8 grid-rows-4">
                  {Array.from({length:32},(_,index) => {
                    const row = Math.floor(index / 8), col = index % 8;
                    const date = new Date(now - 2 * 86400000).toISOString().slice(0,10);
                    const liveUrl = `https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/${date}/250m/2/${row}/${col}.jpg`;
                    const blueUrl = `https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/BlueMarble_NextGeneration/default/500m/2/${row}/${col}.jpeg`;
                    return <img key={index} src={imageryMode === 'live' ? liveUrl : blueUrl} alt="" loading="lazy" className="h-full w-full min-w-0 object-cover" onError={event => {
                      const image = event.currentTarget;
                      if (image.dataset.fallback === '1') return;
                      image.dataset.fallback = '1';
                      image.src = imageryMode === 'live' ? blueUrl : 'https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/BlueMarble_NextGeneration/default/500m/2/' + row + '/' + col + '.jpeg';
                    }}/>;
                  })}
                </div>
                <svg viewBox="0 0 960 480" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
                  {trackPath && <path d={trackPath} fill="none" stroke="#facc15" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" opacity=".98"/>}
                  {observerMapPoint && <g transform={`translate(${observerMapPoint.x},${observerMapPoint.y})`}><circle r="11" fill="#22d3ee" fillOpacity=".22" stroke="#a5f3fc" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/><circle r="3.5" fill="#fff"/></g>}
                  {satelliteMapPoint && <g transform={`translate(${satelliteMapPoint.x},${satelliteMapPoint.y})`}><circle r="21" fill="#34d399" fillOpacity=".25"/><circle r="9" fill="#34d399" stroke="#fff" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/><path d="M-25 0H-12 M12 0H25 M0 -25V-12 M0 12V25" stroke="#fff" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/></g>}
                </svg>
                <div className="absolute bottom-2 left-2 rounded-lg border border-white/20 bg-slate-950/80 px-2 py-1 text-[9px] font-semibold text-white">NASA GIBS · MODIS / Blue Marble</div>
                <div className="absolute right-2 top-2 rounded-lg border border-yellow-200/40 bg-slate-950/80 px-2 py-1 text-[9px] font-bold text-yellow-200">TRAYECTORIA SGP4</div>
              </div>
              {currentGeo ? <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ['LATITUD',currentGeo.lat.toFixed(2)+'°'],
                  ['LONGITUD',currentGeo.lon.toFixed(2)+'°'],
                  ['ALTITUD',currentGeo.altitude.toFixed(1)+' km'],
                  ['VELOCIDAD',currentGeo.speed.toFixed(2)+' km/s · '+(currentGeo.speed*3600).toFixed(0)+' km/h']
                ].map(([label,value]) => <div key={label} className="rounded-lg bg-slate-800 p-3"><p className="text-[10px] font-bold text-slate-400">{label}</p><p className="mt-1 text-sm font-black text-cyan-100">{value}</p></div>)}
              </div> : <p className="mt-2 text-xs text-amber-200">Esperando elementos orbitales válidos para calcular la posición.</p>}
              <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-slate-300"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-400"/> Satélite seleccionado</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-400"/> Trayectoria prevista</span>{observerMapPoint && <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-cyan-300"/> Tu ubicación de observación</span>}</div>
            </div>
            <div className="rounded-xl border border-slate-700 bg-slate-900/80 p-3">
              <div className="mb-3 flex items-center gap-2"><CalendarClock size={17} className="text-cyan-300"/><h3 className="font-black text-cyan-100">PRÓXIMAS PASADAS · 24 HORAS</h3></div>
              {!observer ? <p className="text-xs text-slate-400">Falta la ubicación del observador.</p> : passes.length ? <div className="space-y-2">{passes.map((pass,index) => <div key={pass.aos} className="grid gap-1 rounded-lg border border-slate-700 bg-slate-800/70 p-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-center">
                <div><p className="text-[10px] text-slate-400">INICIO · AOS</p><p className="text-xs font-bold">{fmtTime(pass.aos)}</p></div>
                <div><p className="text-[10px] text-slate-400">MÁXIMA ELEVACIÓN</p><p className="text-xs font-bold text-emerald-300">{pass.maxElevation.toFixed(1)}° · {fmtTime(pass.tca)}</p></div>
                <div><p className="text-[10px] text-slate-400">FIN · LOS</p><p className="text-xs font-bold">{fmtTime(pass.los)}</p></div>
                <span className="rounded-md bg-cyan-950 px-2 py-1 text-center text-[10px] font-bold text-cyan-200">{Math.round((pass.los-pass.aos)/60000)} min</span>
              </div>)}</div> : <p className="text-xs text-slate-400">No se detectaron pasadas sobre el horizonte en las próximas 24 horas con los elementos actuales.</p>}
            </div>
            <div className="rounded-xl border border-slate-700 bg-slate-900/80 p-3">
              <div className="mb-2 flex items-center justify-between gap-2"><h3 className="font-black text-cyan-100">FRECUENCIAS Y MODOS PUBLICADOS</h3>{detailLoading && <RefreshCw size={14} className="animate-spin text-cyan-300"/>}</div>
              {transmitters.length ? <div className="space-y-2">{transmitters.map((tx,index) => <div key={index} className="rounded-lg border border-slate-700 bg-slate-800/70 p-3">
                <p className="mb-2 text-xs font-bold text-white">{tx.description || 'Transpondedor / transmisor'} <span className="ml-1 text-[10px] text-slate-400">{tx.alive === false ? '· estado no activo' : '· estado publicado activo'}</span></p>
                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4"><div><p className="text-[10px] text-slate-400">UPLINK</p><p className="font-mono text-cyan-200">{freq(tx.uplink_low)}{tx.uplink_high && tx.uplink_high !== tx.uplink_low ? ' – '+freq(tx.uplink_high) : ''}</p></div><div><p className="text-[10px] text-slate-400">DOWNLINK</p><p className="font-mono text-emerald-200">{freq(tx.downlink_low)}{tx.downlink_high && tx.downlink_high !== tx.downlink_low ? ' – '+freq(tx.downlink_high) : ''}</p></div><div><p className="text-[10px] text-slate-400">MODO</p><p className="font-bold">{tx.mode || '—'}</p></div><div><p className="text-[10px] text-slate-400">BAUD</p><p className="font-bold">{tx.baud || '—'}</p></div></div>
                {tx.uplink_low ? <button type="button" onClick={() => selectTransponderForQso(tx)} className="mt-2 rounded-lg border border-cyan-300/40 bg-cyan-900/70 px-3 py-1.5 text-[10px] font-bold text-cyan-100 hover:bg-cyan-800">USAR ESTE TRANSPONDEDOR PARA EL QSO</button> : null}
              </div>)}</div> : <p className="text-xs text-slate-400">{detailLoading ? 'Consultando SatNOGS…' : 'No hay transmisores publicados para este satélite en SatNOGS.'}</p>}
              <p className="mt-3 text-[10px] text-slate-500">Frecuencias: SatNOGS DB (CC BY-SA 4.0). La disponibilidad operativa puede cambiar; confirmar antes de transmitir.</p>
              <div className="mt-4 rounded-xl border border-emerald-400/30 bg-emerald-950/30 p-3">
                <div className="mb-2 flex items-center gap-2"><Radio size={16} className="text-emerald-300"/><h3 className="font-black text-emerald-100">REGISTRAR QSO SATELITAL</h3></div>
                <p className="mb-3 text-xs text-slate-300">Ingresá el indicativo del corresponsal. Si elegiste un transpondedor, la frecuencia y el modo ya estarán preparados. Un toque guarda el contacto directamente en tu Archivo de log.</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="text-[10px] font-bold text-slate-300">INDICATIVO DEL CORRESPONSAL<input value={contactCallsign} onChange={event => setContactCallsign(event.target.value.toUpperCase())} placeholder="Ej. LU2ABC" maxLength={16} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm font-mono text-white"/></label>
                  <label className="text-[10px] font-bold text-slate-300">FRECUENCIA DE TRANSMISIÓN (MHz)<input value={contactFrequency} onChange={event => setContactFrequency(event.target.value)} inputMode="decimal" placeholder="Ej. 145.90000" className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm font-mono text-white"/></label>
                  <label className="text-[10px] font-bold text-slate-300">FRECUENCIA DOWNLINK (MHz)<input value={contactDownlink} onChange={event => setContactDownlink(event.target.value)} inputMode="decimal" placeholder="Opcional" className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm font-mono text-white"/></label>
                  <label className="text-[10px] font-bold text-slate-300">MODO<select value={contactMode} onChange={event => setContactMode(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white">{['FM','SSB','USB','LSB','CW','FT8','AM','RTTY','DIGITALVOICE','PSK31'].map(mode => <option key={mode} value={mode}>{mode}</option>)}</select></label>
                </div>
                <button type="button" onClick={saveSatelliteQso} disabled={!contactCallsign.trim() || !contactFrequency.trim()} className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-black text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"><Radio size={17}/> GUARDAR QSO EN ARCHIVO DE LOG</button>
                {saveStatus && <p role="status" className="mt-2 text-xs font-semibold text-emerald-200">{saveStatus}</p>}
              </div>
            </div>
          </>}
        </section>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-700 pt-3"><div className="text-[10px] text-slate-400"><p>Predicción orbital calculada localmente · UTC: {new Date(now).toISOString().slice(11,19)}</p><p>Datos: CelesTrak + SatNOGS DB</p></div><button type="button" onClick={() => setOpen(false)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-red-300 bg-red-600 px-5 py-3 text-sm font-black text-white shadow-sm hover:bg-red-700 sm:ml-auto sm:w-auto"><X size={17}/> CERRAR SATELITAL</button></div>
    </div>}
  </section>;
}
