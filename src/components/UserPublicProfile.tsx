import React, { useEffect, useState } from 'react';
import { MapPin, MessageCircle, X, Map as MapIcon, Share2, Trash2, Heart } from 'lucide-react';
import { DistanceShareModal } from './DistanceShareModal';
import { supabase } from '../services/supabaseClient';
import { countryForCallsign, flagForCallsign, is11MeterStationIdentifier } from '../services/callsignCountry';
import { isValidMaidenheadLocator, maidenheadToPoint } from '../services/dxDistance';

type PublicProfile = { callsign: string; photo: string; qraOperator: string; grid: string; location: string; elevation: number | null; loading: boolean };
type ProfileIdentity = { callsign: string; identity_type: 'ham' | '11m' };
type ProfileContact = { stationType: 'ham' | '11m'; remoteCallsign: string; country: string; division: string; band: string };
type ProfileGalleryItem = { sourceShareId: string; senderCallsign: string; stationType: 'ham' | '11m'; receivedAt: string; card: { from?: string; to?: string; date?: string; band?: string; mode?: string; frequency?: string; imageDataUrl?: string } };

const displayEqslMode = (mode?: string) => String(mode || '').trim().toUpperCase() === 'VOI' ? 'DIGITALVOICE' : (mode || '');

// Corrige los píxeles del campo MODE original en tarjetas históricas.
// No agrega etiquetas ni elementos superpuestos: sustituye el valor dentro
// de la misma celda blanca de la franja técnica de la eQSL.
const EqslModeImage: React.FC<{ src: string; mode?: string; alt: string; className: string }> = ({ src, mode, alt, className }) => {
  const [correctedSrc, setCorrectedSrc] = useState(src);
  useEffect(() => {
    let active = true;
    setCorrectedSrc(src);
    if (String(mode || '').trim().toUpperCase() !== 'DIGITALVOICE' || !src) return () => { active = false; };
    const image = new Image();
    image.onload = () => {
      if (!active) return;
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth || 1200;
      canvas.height = image.naturalHeight || 750;
      const context = canvas.getContext('2d');
      if (!context) return;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const scale = canvas.width / 1200;
      const footerY = canvas.height - 150 * scale;
      const cellLeft = 3 * (canvas.width / 5);
      const cellWidth = canvas.width / 5;
      context.fillStyle = '#ffffff';
      context.fillRect(cellLeft + 15 * scale, footerY + 83 * scale, cellWidth - 30 * scale, 36 * scale);
      context.fillStyle = '#111111';
      context.font = `bold ${17 * scale}px monospace`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText('DIGITALVOICE', cellLeft + cellWidth / 2, footerY + 101 * scale, cellWidth - 24 * scale);
      try { if (active) setCorrectedSrc(canvas.toDataURL('image/jpeg', 0.92)); } catch { /* Mantener la imagen original si el formato no permite editarla. */ }
    };
    image.onerror = () => { if (active) setCorrectedSrc(src); };
    image.src = src;
    return () => { active = false; };
  }, [src, mode]);
  return <img src={correctedSrc} alt={alt} className={className} />;
};
type ProfileLike = { callsign: string; createdAt?: string };
type PublicProfileOverview = { identities: ProfileIdentity[]; contacts: ProfileContact[]; gallery: ProfileGalleryItem[]; likes?: ProfileLike[]; likesCount?: number; viewerLiked?: boolean };

type GridPoint = { latitude: number; longitude: number };
const localityCache = new Map<string, string>();

function maidenheadCenter(locator: string): GridPoint | null {
  const value = String(locator || '').trim().toUpperCase();
  if (!/^[A-R]{2}[0-9]{2}([A-X]{2}([0-9]{2}([A-X]{2})?)?)?$/.test(value)) return null;
  let lon = -180, lat = -90, lonSize = 20, latSize = 10;
  lon += (value.charCodeAt(0) - 65) * lonSize; lat += (value.charCodeAt(1) - 65) * latSize;
  lonSize /= 10; latSize /= 10;
  lon += Number(value[2]) * lonSize; lat += Number(value[3]) * latSize;
  if (value.length >= 6) { lonSize /= 24; latSize /= 24; lon += (value.charCodeAt(4) - 65) * lonSize; lat += (value.charCodeAt(5) - 65) * latSize; }
  if (value.length >= 8) { lonSize /= 10; latSize /= 10; lon += Number(value[6]) * lonSize; lat += Number(value[7]) * latSize; }
  if (value.length >= 10) { lonSize /= 24; latSize /= 24; lon += (value.charCodeAt(8) - 65) * lonSize; lat += (value.charCodeAt(9) - 65) * latSize; }
  return { latitude: lat + latSize / 2, longitude: lon + lonSize / 2 };
}

async function localityForGrid(locator: string, point: GridPoint): Promise<string> {
  const key = locator.toUpperCase();
  if (localityCache.has(key)) return localityCache.get(key) || '';

  const clean = (value: unknown) => String(value || '').trim();
  const format = (place: string, region: string, country: string) =>
    [place, region && region !== place ? region : '', country].filter(Boolean).join(', ');

  // Primero Photon: ofrece localidades cercanas y funciona bien en la mayoría de países.
  const radii = key.length <= 4 ? [30000, 50000] : key.length <= 6 ? [4000, 10000, 20000] : key.length <= 8 ? [500, 2000, 5000] : [100, 500, 1500];
  const settlementTypes = new Set(['city', 'town', 'village', 'hamlet', 'isolated_dwelling', 'suburb', 'neighbourhood']);
  for (const radius of radii) {
    try {
      const params = new URLSearchParams({ lat: String(point.latitude), lon: String(point.longitude), radius: String(radius), lang: 'es', limit: '8' });
      const response = await fetch('https://photon.komoot.io/reverse?' + params.toString());
      if (!response.ok) continue;
      const data = await response.json();
      const features = Array.isArray(data?.features) ? data.features : [];
      const ranked = [...features].sort((a: any, b: any) => {
        const aType = clean(a?.properties?.osm_value || a?.properties?.type).toLowerCase();
        const bType = clean(b?.properties?.osm_value || b?.properties?.type).toLowerCase();
        return Number(settlementTypes.has(bType)) - Number(settlementTypes.has(aType));
      });
      const properties = ranked.find((feature: any) => {
        const p = feature?.properties || {};
        return Boolean(p.locality || p.city || p.name || p.district || p.suburb || p.county);
      })?.properties || {};
      const place = clean(properties.locality || properties.city || properties.name || properties.district || properties.suburb || properties.county);
      const result = format(place, clean(properties.state || properties.county), clean(properties.country));
      if (result) {
        localityCache.set(key, result);
        return result;
      }
    } catch {
      // Si Photon falla o no conoce la zona, se consulta el proveedor alternativo.
    }
  }

  // Alternativa: Nominatim/OSM devuelve la jerarquía administrativa del punto.
  // Es especialmente útil en áreas urbanas donde Photon no devuelve resultados.
  try {
    const params = new URLSearchParams({
      format: 'jsonv2',
      lat: String(point.latitude),
      lon: String(point.longitude),
      zoom: '10',
      addressdetails: '1',
      'accept-language': 'es',
    });
    const response = await fetch('https://nominatim.openstreetmap.org/reverse?' + params.toString());
    if (response.ok) {
      const data = await response.json();
      const address = data?.address || {};
      const place = clean(
        address.city || address.town || address.village || address.municipality ||
        address.city_district || address.suburb || address.hamlet || address.county
      );
      const region = clean(address.state || address.province || address.region);
      const country = clean(address.country);
      const result = format(place, region, country);
      if (result) {
        localityCache.set(key, result);
        return result;
      }
    }
  } catch {
    // El perfil sigue disponible aunque los servicios externos no respondan.
  }
  return '';
}

export const openUserProfile = (rawCallsign: string) => {
  const callsign = String(rawCallsign || '').trim().toUpperCase().replace(/[^A-Z0-9/]/g, '');
  if (callsign.length >= 3) window.dispatchEvent(new CustomEvent('open-user-profile', { detail: { callsign } }));
};


type GridStation = { callsign: string; grid_locator: string };
type GridStationPoint = GridStation & { lat: number; lon: number };

const loadProfileLeaflet = (): Promise<any> => new Promise((resolve, reject) => {
  const w = window as any;
  if (w.L) { resolve(w.L); return; }
  if (!document.querySelector('link[data-profile-leaflet]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    link.dataset.profileLeaflet = 'true';
    document.head.appendChild(link);
  }
  const existing = document.querySelector('script[data-profile-leaflet]') as HTMLScriptElement | null;
  if (existing) {
    existing.addEventListener('load', () => resolve((window as any).L), { once: true });
    existing.addEventListener('error', () => reject(new Error('No se pudo cargar el mapa.')), { once: true });
    if (w.L) resolve(w.L);
    return;
  }
  const script = document.createElement('script');
  script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
  script.async = true;
  script.dataset.profileLeaflet = 'true';
  script.onload = () => w.L ? resolve(w.L) : reject(new Error('Leaflet no está disponible.'));
  script.onerror = () => reject(new Error('No se pudo cargar el mapa.'));
  document.head.appendChild(script);
});

const distanceKmBetween = (a: {lat:number;lon:number}, b: {lat:number;lon:number}) => {
  const rad = (value: number) => value * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
};

const GridStationsMap: React.FC<{ callsign: string; grid: string; onClose: () => void; autoOpenShare?: boolean; onAutoShareConsumed?: () => void }> = ({ callsign, grid, onClose, autoOpenShare = false, onAutoShareConsumed }) => {
  const mapElement = React.useRef<HTMLDivElement>(null);
  const shareCaptureRef = React.useRef<HTMLElement>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [shareNotice, setShareNotice] = useState('');
  const [stations, setStations] = useState<GridStationPoint[]>([]);
  const [viewerDistanceKm, setViewerDistanceKm] = useState<number | null>(null);
  const [viewerCallsign, setViewerCallsign] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mapError, setMapError] = useState('');
  const origin = maidenheadToPoint(grid);
  const viewerDistanceMi = viewerDistanceKm === null ? null : viewerDistanceKm / 1.609344;

  useEffect(() => {
    let active = true;
    const loadStations = async () => {
      setLoading(true);
      setError('');
      try {
        const token = localStorage.getItem('community_chat_identity_token') || '';
        if (!token) throw new Error('Tenés que validar tu indicativo para consultar las estaciones del mapa.');
        const response = await fetch('/api/directory?action=grid-map', { headers: { 'x-identity-token': token }, cache: 'no-store' });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload?.error || 'No se pudo consultar el mapa de estaciones.');
        const byCall = new Map<string, GridStation>();
        for (const item of Array.isArray(payload?.stations) ? payload.stations : []) {
          const stationCall = String(item?.callsign || '').trim().toUpperCase();
          const stationGrid = String(item?.grid_locator || '').trim().toUpperCase();
          if (stationCall && isValidMaidenheadLocator(stationGrid)) byCall.set(stationCall, { callsign: stationCall, grid_locator: stationGrid });
        }
        byCall.set(callsign, { callsign, grid_locator: grid.toUpperCase() });
        if (!origin) throw new Error('El Grid Locator del perfil no es válido.');
        const activeCall = String(localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase();
        const localViewerGrid = String(localStorage.getItem('user_grid_locator') || '').trim().toUpperCase();
        if (activeCall && isValidMaidenheadLocator(localViewerGrid)) byCall.set(activeCall, { callsign: activeCall, grid_locator: localViewerGrid });
        const viewer = activeCall ? byCall.get(activeCall) : undefined;
        const viewerPoint = viewer ? maidenheadToPoint(viewer.grid_locator) : null;
        const mapped: GridStationPoint[] = [];
        for (const item of byCall.values()) {
          const point = maidenheadToPoint(item.grid_locator);
          if (!point) continue;
          mapped.push({ ...item, lat: point.lat, lon: point.lon });
        }
        if (active) {
          setViewerCallsign(activeCall);
          setViewerDistanceKm(viewerPoint && activeCall !== callsign ? distanceKmBetween(origin, viewerPoint) : null);
          setStations(mapped);
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'No se pudieron cargar las estaciones.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadStations();
    return () => { active = false; };
  }, [callsign, grid]);

  useEffect(() => {
    if (!stations.length || !mapElement.current) return;
    setMapReady(false);
    let map: any;
    let cancelled = false;
    void loadProfileLeaflet().then((L) => {
      if (cancelled || !mapElement.current) return;
      map = L.map(mapElement.current, { zoomControl: true, scrollWheelZoom: true, dragging: true, touchZoom: true, doubleClickZoom: true });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, crossOrigin: true, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
      const bounds: Array<[number, number]> = [];
      const reference = stations.find((item) => item.callsign === callsign);
      const viewer = viewerCallsign ? stations.find((item) => item.callsign === viewerCallsign) : undefined;
      if (reference) {
        const originCoords: [number, number] = [reference.lat, reference.lon];
        bounds.push(originCoords);
        L.marker(originCoords).addTo(map).bindPopup('<strong>Perfil consultado: ' + reference.callsign + '</strong><br>Grid: ' + reference.grid_locator)
          .on('click', () => openUserProfile(reference.callsign));
      }
      if (viewer && viewer.callsign !== callsign) {
        const viewerCoords: [number, number] = [viewer.lat, viewer.lon];
        bounds.push(viewerCoords);
        L.marker(viewerCoords).addTo(map).bindPopup('<strong>Tu estación: ' + viewer.callsign + '</strong><br>Grid: ' + viewer.grid_locator)
          .on('click', () => openUserProfile(viewer.callsign));
        if (reference) L.polyline([[reference.lat, reference.lon], viewerCoords], { color: '#06b6d4', weight: 4, opacity: 0.9 }).addTo(map);
      }
      for (const station of stations) {
        if (station.callsign === callsign || station.callsign === viewerCallsign) continue;
        const coords: [number, number] = [station.lat, station.lon];
        bounds.push(coords);
        L.marker(coords).addTo(map).bindPopup('<strong>' + station.callsign + '</strong><br>Grid: ' + station.grid_locator + '<br><button type="button" class="profile-map-open" data-callsign="' + station.callsign + '">Ver perfil</button>')
          .on('click', () => openUserProfile(station.callsign));
      }
      if (bounds.length > 1) map.fitBounds(L.latLngBounds(bounds), { padding: [35, 35], maxZoom: 8 });
      else if (reference) map.setView([reference.lat, reference.lon], 7);
      window.setTimeout(() => { if (!cancelled && map) { map.invalidateSize(); setMapReady(true); } }, 180);
    }).catch((reason) => { if (!cancelled) setMapError(reason instanceof Error ? reason.message : 'No se pudo cargar el mapa.'); });
    return () => { cancelled = true; if (map) map.remove(); };
  }, [stations, callsign, viewerCallsign]);

  useEffect(() => {
    if (!autoOpenShare || !mapReady) return;
    if (viewerDistanceKm !== null) setShareOpen(true);
    else setShareNotice('Para compartir la distancia exacta, primero guardá tu propio Grid Locator en Ajustes.');
    onAutoShareConsumed?.();
  }, [autoOpenShare, mapReady, viewerDistanceKm, onAutoShareConsumed]);

  return <><div className="fixed inset-0 z-[11050] flex items-center justify-center bg-slate-950/90 p-2 sm:p-5" role="dialog" aria-modal="true" aria-label="Mapa de estaciones con Grid Locator" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={shareCaptureRef} className="flex max-h-[96dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-cyan-500/50 bg-slate-900 text-white shadow-2xl">
      <header className="flex items-center justify-between gap-3 border-b border-slate-700 px-4 py-3">
        <div><h3 className="font-black">Estaciones con Grid Locator</h3><p className="text-xs text-slate-300">Ubicaciones de estaciones registradas · {grid.toUpperCase()}</p></div>
        <button type="button" data-share-ignore onClick={onClose} className="rounded-lg p-2 hover:bg-slate-800" aria-label="Cerrar mapa"><X className="h-5 w-5" /></button>
      </header>
      {loading ? <div className="p-5 text-sm text-slate-200">Buscando estaciones con Grid Locator…</div> : error ? <div className="p-5 text-sm text-rose-300">{error}</div> : <>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 px-4 py-2 text-sm"><span><strong>{stations.length}</strong> estaciones con Grid Locator válido</span>{viewerDistanceKm !== null && <span className="text-xs text-cyan-200">Distancia entre {callsign} y {viewerCallsign}: <strong>{viewerDistanceKm.toLocaleString('es-ES', { maximumFractionDigits: 1 })} km · {viewerDistanceMi?.toLocaleString('es-ES', { maximumFractionDigits: 1 })} mi</strong></span>}</div>
        {mapError ? <div className="p-4 text-sm text-rose-300">{mapError}</div> : <div ref={mapElement} className="h-[48dvh] min-h-[260px] w-full bg-slate-800" />}
        <div className="max-h-[24dvh] overflow-y-auto border-t border-slate-700 px-4 py-2">
          {stations.map((station) => <button type="button" key={station.callsign} onClick={() => openUserProfile(station.callsign)} className="flex w-full items-center justify-between gap-3 border-b border-slate-800 py-2 text-left text-sm last:border-0 hover:bg-slate-800/70"><span className="min-w-0"><strong className="font-mono">{station.callsign}</strong><span className="ml-2 text-xs text-slate-400">{station.grid_locator}{station.callsign === callsign ? ' · perfil consultado' : station.callsign === viewerCallsign ? ' · tu estación' : ''}</span></span><span className="shrink-0 text-xs text-cyan-300">Ver perfil</span></button>)}
        </div>
      </>}
      <footer data-share-ignore className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-700 px-4 py-3"><div className="min-w-0 flex-1">{shareNotice && <p role="status" className="text-xs text-amber-300">{shareNotice}</p>}</div><div className="flex gap-2">{viewerDistanceKm !== null && <button type="button" onClick={() => setShareOpen(true)} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-500"><Share2 className="h-4 w-4" />Compartir distancia</button>}<button type="button" onClick={onClose} className="rounded-lg bg-slate-700 px-5 py-2.5 text-sm font-bold">Cerrar</button></div></footer>
    </section>
  </div>
  {shareOpen && viewerDistanceKm !== null && <DistanceShareModal onClose={() => setShareOpen(false)} captureElement={() => shareCaptureRef.current} firstCallsign={callsign} secondCallsign={viewerCallsign} distanceKm={viewerDistanceKm} radioRecipients={is11MeterStationIdentifier(callsign) ? [] : [callsign]} elevenMeterRecipients={is11MeterStationIdentifier(callsign) ? [callsign] : []} defaultPrivateRecipient={callsign} />}
  </>;
};

export const UserPublicProfile: React.FC = () => {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [autoShare, setAutoShare] = useState(false);
  const [overview, setOverview] = useState<PublicProfileOverview | null>(null);
  const [activeType, setActiveType] = useState<'ham' | '11m'>('ham');
  const [selectedGalleryIndex, setSelectedGalleryIndex] = useState<number | null>(null);
  const [galleryDeleting, setGalleryDeleting] = useState(false);
  const [galleryDeleteError, setGalleryDeleteError] = useState('');
  const [likesOpen, setLikesOpen] = useState(false);
  const [likeLoading, setLikeLoading] = useState(false);
  const [likeError, setLikeError] = useState('');
  const [profileOpenedFromRoom, setProfileOpenedFromRoom] = useState(false);
  const [profileRoomStationCallsign, setProfileRoomStationCallsign] = useState('');
  const [profileRoomQsoNotice, setProfileRoomQsoNotice] = useState('');
  const galleryTouchStartX = React.useRef<number | null>(null);
  const [dogonSelectedRoom, setDogonSelectedRoom] = useState<'ham'|'11m'>(()=>localStorage.getItem('community_chat_active_room')==='11m'?'11m':'ham');
  const [isDogonOwner, setIsDogonOwner] = useState(false);
  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{callsign?: string; source?: string; room?: 'ham'|'11m'; stationCallsign?: string}>).detail || {};
      const callsign = String(detail.callsign || '').trim().toUpperCase();
      if (callsign.length < 3) return;
      setMapOpen(false);
      setAutoShare(false);
      setOverview(null);
      setLikesOpen(false);
      setLikeError('');
      setProfileOpenedFromRoom(detail.source === 'lb-modulation');
      setProfileRoomStationCallsign(String(detail.stationCallsign || '').trim().toUpperCase());
      setProfileRoomQsoNotice('');
      setSelectedGalleryIndex(null);
      setActiveType(is11MeterStationIdentifier(callsign) ? '11m' : 'ham');
      setProfile({ callsign, photo: '', qraOperator: '', grid: '', location: '', elevation: null, loading: true });
    };
    window.addEventListener('open-user-profile', onOpen);
    return () => window.removeEventListener('open-user-profile', onOpen);
  }, []);
  useEffect(() => {
    const onRoomQsoSaved = (event: Event) => {
      const detail = (event as CustomEvent<{callsign?: string; error?: string}>).detail || {};
      if (String(detail.callsign || '').trim().toUpperCase() !== String(profile?.callsign || '').trim().toUpperCase()) return;
      setProfileRoomQsoNotice(detail.error || 'QSO guardado en Archivo de log: 70 cm · VOI');
    };
    window.addEventListener('logbook-qso-saved', onRoomQsoSaved);
    return () => window.removeEventListener('logbook-qso-saved', onRoomQsoSaved);
  }, [profile?.callsign]);
  useEffect(() => {
    if (!profile?.callsign) return;
    let active = true;
    const callsign = profile.callsign;
    const load = async () => {
      // Las consultas de identidad y estadísticas no dependen entre sí:
      // ejecutarlas juntas evita sumar sus tiempos de espera.
      const detailsPromise = (async () => {
        if (!supabase) return null;
        try {
          const { data, error } = await supabase.rpc('community_public_profile_details', { p_callsigns: [callsign] });
          if (error) {
            console.warn('[LogBook] No se pudieron cargar los datos públicos del perfil:', error.message);
            return null;
          }
          if (!Array.isArray(data)) return null;
          return data.find((row: any) => String(row.callsign || '').trim().toUpperCase() === callsign) || null;
        } catch (error) {
          console.warn('[LogBook] Falló la consulta de datos públicos del perfil:', error);
          return null;
        }
      })();
      const overviewPromise = (async (): Promise<PublicProfileOverview | null> => {
        try {
          // Se respeta la caché pública de 60 s configurada por el servidor.
          const viewerToken = String(localStorage.getItem('community_chat_identity_token') || '').trim();
          const query = 'callsign=' + encodeURIComponent(callsign) + (viewerToken ? '&token=' + encodeURIComponent(viewerToken) : '');
          const response = await fetch('/api/directory?action=public-profile&' + query, { cache: 'no-store' });
          if (response.ok) return await response.json() as PublicProfileOverview;
        } catch {
          // La ficha básica sigue disponible si falla la consulta de estadísticas.
        }
        return null;
      })();

      const [details, loadedOverview] = await Promise.all([detailsPromise, overviewPromise]);
      if (!active) return;

      const photo = String(details?.photo_data_url || '');
      const qraOperator = String(details?.qra_operator || '').trim();
      const grid = String(details?.grid_locator || '').trim().toUpperCase();
      const point = maidenheadCenter(grid);

      setOverview(loadedOverview);
      if (loadedOverview?.identities?.length) {
        const requested = loadedOverview.identities.find(item => item.callsign === callsign);
        setActiveType(requested?.identity_type || loadedOverview.identities[0].identity_type);
      }

      // La ficha principal queda visible sin esperar geocodificación ni altitud.
      setProfile({ callsign, photo, qraOperator, grid, location: '', elevation: null, loading: false });

      // Estos datos complementarios se calculan después y actualizan solo
      // la ficha que sigue abierta, sin bloquear su presentación.
      if (point) {
        void Promise.all([
          localityForGrid(grid, point),
          (async (): Promise<number | null> => {
            try {
              const url = 'https://api.open-meteo.com/v1/elevation?latitude=' + point.latitude.toFixed(5) + '&longitude=' + point.longitude.toFixed(5);
              const response = await fetch(url);
              if (response.ok) {
                const result = await response.json();
                const value = Number(result?.elevation?.[0]);
                if (Number.isFinite(value)) return Math.round(value);
              }
            } catch {
              // La ficha permanece disponible aunque falle el servicio de elevación.
            }
            return null;
          })(),
        ]).then(([location, elevation]) => {
          if (!active) return;
          setProfile(current => current?.callsign === callsign
            ? { ...current, location, elevation }
            : current);
        }).catch(() => {
          // Los datos principales ya están visibles; un fallo secundario no los afecta.
        });
      }
    };
    void load();
    return () => { active = false; };
  }, [profile?.callsign]);
  useEffect(() => {
    let active = true;
    setIsDogonOwner(false);
    if (profile?.callsign !== 'DOGON1K') return () => { active = false; };
    const identityToken = String(localStorage.getItem('community_chat_identity_token') || '').trim();
    if (!supabase || !identityToken) return () => { active = false; };
    // Autoriza el selector con la identidad verificada del dispositivo,
    // no con el indicativo que esté seleccionado visualmente en ese momento.
    void Promise.resolve(supabase.rpc('community_dogon1k_selector_authorized', {
      p_token: identityToken,
    })).then(({ data, error }) => {
      if (active) setIsDogonOwner(!error && data === true);
    }).catch(() => {
      if (active) setIsDogonOwner(false);
    });
    return () => { active = false; };
  }, [profile?.callsign]);
  const selectDogonRoom = (next: 'ham'|'11m') => {
    if (!isDogonOwner) return;
    setDogonSelectedRoom(next);
    localStorage.setItem('community_chat_active_room',next);
    window.dispatchEvent(new CustomEvent('community-room-changed',{detail:{room:next}}));
  };
  const galleryLengthForKeyboard = (overview?.gallery || []).filter(item => item.stationType === activeType).length;
  useEffect(() => {
    if (selectedGalleryIndex === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedGalleryIndex(null);
      if (galleryLengthForKeyboard > 0 && event.key === 'ArrowRight') setSelectedGalleryIndex(index => index === null ? null : (index + 1) % galleryLengthForKeyboard);
      if (galleryLengthForKeyboard > 0 && event.key === 'ArrowLeft') setSelectedGalleryIndex(index => index === null ? null : (index - 1 + galleryLengthForKeyboard) % galleryLengthForKeyboard);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedGalleryIndex, galleryLengthForKeyboard]);
  if (!profile) return null;
  const visibleIdentities = overview?.identities?.length ? overview.identities : [{ callsign: profile.callsign, identity_type: is11MeterStationIdentifier(profile.callsign) ? '11m' as const : 'ham' as const }];
  const activeIdentity = visibleIdentities.find(item => item.identity_type === activeType) || visibleIdentities[0];
  const displayCallsign = activeIdentity?.callsign || profile.callsign;
  const is11m = activeIdentity?.identity_type === '11m';
  const activeLocalCallsign = String(localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase();
  const canManageGallery = Boolean(activeLocalCallsign && activeLocalCallsign === displayCallsign);
  const activeContacts = (overview?.contacts || []).filter(item => item.stationType === (is11m ? '11m' : 'ham'));
  const destinationMap = new Map<string, { key: string; remoteCallsign: string; country: string; division: string; bands: Set<string> }>();
  for (const item of activeContacts) {
    const countryName = countryForCallsign(item.remoteCallsign, item.country || undefined, is11m) || item.country || 'País no identificado';
    const key = is11m ? (item.division || countryName) : countryName.toLocaleLowerCase();
    const current = destinationMap.get(key) || { key, remoteCallsign: item.remoteCallsign, country: countryName, division: item.division, bands: new Set<string>() };
    if (!is11m && item.band) current.bands.add(item.band);
    destinationMap.set(key, current);
  }
  const destinations = Array.from(destinationMap.values()).sort((a, b) => a.country.localeCompare(b.country));
  const activeGallery = (overview?.gallery || []).filter(item => item.stationType === (is11m ? '11m' : 'ham'));
  const selectedGalleryItem = selectedGalleryIndex === null ? null : activeGallery[selectedGalleryIndex] || null;
  const deleteSelectedGalleryItem = async () => {
    if (!canManageGallery || !selectedGalleryItem || galleryDeleting) return;
    const confirmed = window.confirm('¿Borrar esta eQSL solamente de tu galería pública? La tarjeta seguirá en tu buzón de recibidas.');
    if (!confirmed) return;
    const identityToken = String(localStorage.getItem('community_chat_identity_token') || '').trim();
    if (!identityToken) { setGalleryDeleteError('No se pudo verificar tu identidad para borrar de la galería.'); return; }
    setGalleryDeleting(true);
    setGalleryDeleteError('');
    try {
      const response = await fetch('/api/eqsl-inbox', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete-gallery', token: identityToken, callsign: displayCallsign, id: selectedGalleryItem.sourceShareId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error || 'No se pudo borrar la eQSL de la galería.');
      setOverview(current => current ? { ...current, gallery: current.gallery.filter(item => item.sourceShareId !== selectedGalleryItem.sourceShareId) } : current);
      setSelectedGalleryIndex(null);
    } catch (error) {
      setGalleryDeleteError(error instanceof Error ? error.message : 'No se pudo borrar la eQSL de la galería.');
    } finally { setGalleryDeleting(false); }
  };

  const submitProfileLike = async () => {
    if (overview?.viewerLiked || likeLoading) return;
    const token = String(localStorage.getItem('community_chat_identity_token') || '').trim();
    if (!token) { setLikeError('Validá tu indicativo para dar Me gusta.'); return; }
    setLikeLoading(true);
    setLikeError('');
    try {
      const response = await fetch('/api/directory', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'profile-like', token, callsign: displayCallsign }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error || 'No se pudo guardar el Me gusta.');
      setOverview(current => current ? { ...current, likes: result.likes || current.likes || [], likesCount: Number(result.count ?? 0), viewerLiked: Boolean(result.viewerLiked) } : current);
    } catch (error) {
      setLikeError(error instanceof Error ? error.message : 'No se pudo guardar el Me gusta.');
    } finally { setLikeLoading(false); }
  };
  const flag = flagForCallsign(displayCallsign, undefined, is11m);
  const country = countryForCallsign(displayCallsign, undefined, is11m) || 'País no identificado';
  return <div className='fixed inset-0 z-[10050] flex items-center justify-center bg-slate-950/80 p-4' role='dialog' aria-modal='true' aria-labelledby='public-profile-title' onMouseDown={(event) => { if (event.target === event.currentTarget) setProfile(null); }}>
    <section className='w-full max-w-xl max-h-[95dvh] overflow-y-auto rounded-2xl border border-sky-400/50 bg-slate-900 p-5 text-white shadow-2xl'>
      <div className='flex items-center justify-between gap-3'><h3 id='public-profile-title' className='text-lg font-black'>Perfil del usuario</h3><button type='button' onClick={() => setProfile(null)} className='rounded-lg p-2 text-slate-300 hover:bg-slate-800' aria-label='Cerrar perfil'><X className='h-5 w-5' /></button></div>
      <div className='mt-4 flex flex-col items-center gap-2'><div className='h-24 w-24 overflow-hidden rounded-full border-2 border-sky-300 bg-slate-800'>{profile.photo ? <img src={profile.photo} alt={'Foto de '+profile.callsign} className='h-full w-full object-cover' /> : <div className='flex h-full items-center justify-center text-5xl leading-none' role='img' aria-label={'Bandera de ' + country}>{flag}</div>}</div>
        <div className='flex w-full flex-wrap items-center justify-center gap-3'>
          <h4 className='font-mono text-xl font-black tracking-wider'>{displayCallsign}</h4>
          <div className='flex items-center gap-2'>
            <button type='button' onClick={() => void submitProfileLike()} disabled={Boolean(overview?.viewerLiked) || likeLoading} aria-label={overview?.viewerLiked ? 'Me gusta registrado permanentemente' : 'Dar Me gusta'} title={overview?.viewerLiked ? 'Ya diste Me gusta a este perfil' : 'Dar Me gusta'} className='inline-flex items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-950/40 px-2.5 py-1.5 text-sm font-bold text-white transition hover:bg-rose-900/60 disabled:cursor-default disabled:opacity-100'>
              <Heart className='h-5 w-5 fill-rose-500 text-rose-500' />
              <span>{likeLoading ? 'Guardando…' : 'Me gusta'}</span>
            </button>
            <button type='button' onClick={() => setLikesOpen(open => !open)} aria-expanded={likesOpen} aria-label='Ver quién dio Me gusta' className='rounded-md px-1.5 py-1 text-sm font-semibold text-white tabular-nums hover:text-rose-200'>{overview?.likesCount ?? overview?.likes?.length ?? 0}</button>
          </div>
        </div>
        {profileOpenedFromRoom && !is11m && <div className='mt-2 w-full'>
          <button type='button' onClick={() => { setProfileRoomQsoNotice('Guardando QSO…'); window.dispatchEvent(new CustomEvent('logbook-save-room-qso', { detail: { callsign: displayCallsign, room: 'ham', stationCallsign: profileRoomStationCallsign } })); }} className='w-full rounded-lg border border-emerald-400/60 bg-emerald-700 px-4 py-2.5 text-sm font-black text-white shadow hover:bg-emerald-600'>GUARDAR QSO · 70 cm · DIGITALVOICE</button>
          {profileRoomQsoNotice && <p role='status' aria-live='polite' className='mt-2 text-center text-xs font-semibold text-emerald-200'>{profileRoomQsoNotice}</p>}
        </div>}
        {profileOpenedFromRoom && is11m && <p className='mt-2 text-center text-xs text-amber-200'>El registro 70 cm · DIGITALVOICE está disponible para contactos de la sala Radioaficionados.</p>}
        {likesOpen && <div className='w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-left'>
          <p className='mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-400'>Dieron Me gusta</p>
          {(overview?.likes || []).length ? <div className='max-h-36 overflow-y-auto'>{(overview?.likes || []).map(item => <button type='button' key={item.callsign} onClick={() => openUserProfile(item.callsign)} className='block w-full rounded-md px-2 py-1.5 text-left font-mono text-sm font-bold text-sky-200 hover:bg-slate-800 hover:text-white'>{item.callsign}</button>)}</div> : <p className='text-xs text-slate-400'>Todavía no hay Me gusta.</p>}
        </div>}
        {likeError && <p role='alert' className='w-full text-center text-xs text-rose-300'>{likeError}</p>}
        <p className='text-sm text-slate-300'>{flag} {country} · {is11m ? '11 metros' : 'Radioaficionado'}</p>
        {isDogonOwner && <div className='mt-2 w-full max-w-xs rounded-xl border border-amber-400/50 bg-slate-950 p-2 text-center'>
          <p className='mb-2 text-[11px] font-bold uppercase tracking-wide text-amber-200'>Seleccionar sala y chat</p>
          <div className='grid grid-cols-2 gap-2'>
            <button type='button' onClick={() => selectDogonRoom('ham')} aria-pressed={dogonSelectedRoom==='ham'} className={`rounded-lg border px-3 py-2 text-xs font-black ${dogonSelectedRoom==='ham'?'border-emerald-300 bg-emerald-700 text-white':'border-slate-600 bg-slate-800 text-slate-300'}`}>R · RADIOAFICIÓN</button>
            <button type='button' onClick={() => selectDogonRoom('11m')} aria-pressed={dogonSelectedRoom==='11m'} className={`rounded-lg border px-3 py-2 text-xs font-black ${dogonSelectedRoom==='11m'?'border-emerald-300 bg-emerald-700 text-white':'border-slate-600 bg-slate-800 text-slate-300'}`}>11 · METROS</button>
          </div>
        </div>}</div>
      {visibleIdentities.length > 1 && <div className='mt-4 grid grid-cols-2 gap-2'>
        <button type='button' onClick={() => setActiveType('ham')} className={`rounded-lg px-3 py-2.5 text-sm font-black ${!is11m ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-300'}`}>RADIOAFICIÓN</button>
        <button type='button' onClick={() => setActiveType('11m')} className={`rounded-lg px-3 py-2.5 text-sm font-black ${is11m ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-300'}`}>11 METROS</button>
      </div>}
      {overview && <section className='mt-4 rounded-xl border border-slate-700 bg-slate-950 p-3'>
        <h5 className='text-sm font-black uppercase tracking-wide text-sky-200'>Estadísticas de {is11m ? '11 metros' : 'radioafición'}</h5>
        <div className='mt-3 grid grid-cols-2 gap-2'>
          <div className='rounded-lg bg-slate-900 p-3 text-center'><strong className='block text-2xl tabular-nums'>{activeContacts.length}</strong><span className='text-xs text-slate-300'>Contactos registrados</span></div>
          <div className='rounded-lg bg-slate-900 p-3 text-center'><strong className='block text-2xl tabular-nums'>{destinations.length}</strong><span className='text-xs text-slate-300'>{is11m ? 'Países / divisiones' : 'Países contactados'}</span></div>
        </div>
        <div className='mt-3 space-y-1.5'>
          {destinations.length ? destinations.map(item => <div key={item.key} className='flex items-center justify-between gap-3 rounded-lg bg-slate-900 px-3 py-2 text-sm'>
            <span className='min-w-0'><span className='mr-2'>{flagForCallsign(item.remoteCallsign, item.country, is11m)}</span><strong>{is11m && item.division ? 'División ' + item.division + ' · ' : ''}{item.country}</strong></span>
            {!is11m && <span className='shrink-0 text-xs text-cyan-200'>{Array.from(item.bands).sort().join(' · ')}</span>}
          </div>) : <p className='text-xs text-slate-400'>Todavía no hay destinos registrados en esta modalidad.</p>}
        </div>
      </section>}
      {overview && <section className='mt-4 rounded-xl border border-slate-700 bg-slate-950 p-3'>
        <div className='flex items-center justify-between gap-2'><h5 className='text-sm font-black uppercase tracking-wide text-sky-200'>Galería de eQSL recibidas</h5><span className='rounded-full bg-slate-800 px-2 py-1 text-xs font-bold tabular-nums'>{activeGallery.length} recibidas</span></div>
        <p className='mt-1 text-[11px] text-slate-400'>Colección completa · Tocá una tarjeta para ampliarla y deslizar entre las recibidas.</p>
        {activeGallery.length ? <div className='mt-3 grid grid-cols-2 gap-2'>
          {activeGallery.map((item, index) => <button type='button' key={item.receivedAt + ':' + item.senderCallsign + ':' + (item.card.date || '') + ':' + index} onClick={() => setSelectedGalleryIndex(index)} className='min-w-0 overflow-hidden rounded-lg border border-slate-700 bg-slate-900 p-2 text-left transition hover:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400'>
            <strong className='block truncate text-center font-mono text-sm'>{item.senderCallsign}</strong>
            {item.card.imageDataUrl ? <div className='mt-2'><EqslModeImage src={item.card.imageDataUrl} mode={item.card.mode} alt={'eQSL recibida de ' + item.senderCallsign} className='h-28 w-full rounded bg-white object-contain' /></div> : <div className='mt-2 flex h-28 flex-col items-center justify-center rounded bg-slate-800 text-center text-xs text-slate-300'><span>{item.card.date || ''}</span><span>{item.card.band || ''} · {displayEqslMode(item.card.mode)}</span></div>}
            <p className='mt-1 text-center text-[10px] text-slate-400'>{item.card.date || ''} · {item.card.band || ''}</p>
          </button>)}
        </div> : <p className='mt-3 text-xs text-slate-400'>Todavía no hay eQSL recibidas en esta modalidad.</p>}
      </section>}
      <div className='mt-5 space-y-3 rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm'>
        <p className='flex items-center gap-2'><MapPin className='h-4 w-4 shrink-0 text-sky-300' /><span><strong>Ciudad / pueblo:</strong> {profile.loading ? 'Buscando…' : profile.location || 'No disponible para este Grid Locator'}</span></p>
        <p className='pl-6 text-slate-300'><strong>Grid Locator:</strong> {profile.grid || (profile.loading ? 'Consultando…' : 'No informado')}</p>
        {profile.qraOperator && <p className='pl-6 break-words text-slate-300'><strong>Nombre de operador:</strong> {profile.qraOperator}</p>}
        <p className='pl-6 text-slate-300'><strong>Altitud sobre el nivel del mar:</strong> {profile.loading ? 'Calculando…' : profile.elevation === null ? 'No disponible' : '≈ '+profile.elevation+' m s. n. m.'}</p>
        <p className='pl-6 text-[11px] leading-relaxed text-slate-400'>Ciudad, pueblo y altitud estimados a partir del centro de la cuadrícula Maidenhead. No representan una dirección exacta ni la altura de la antena.</p>
      </div>
      {activeType === 'ham' && isValidMaidenheadLocator(profile.grid) && <div className='mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2'><button type='button' onClick={() => { setAutoShare(false); setMapOpen(true); }} className='flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-700 px-4 py-3 font-bold text-white hover:bg-cyan-600'><MapIcon className='h-4 w-4' />VER EN EL MAPA</button><button type='button' onClick={() => { setAutoShare(true); setMapOpen(true); }} className='flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 font-bold text-white hover:bg-emerald-500'><Share2 className='h-4 w-4' />COMPARTIR DISTANCIA</button></div>}
      <button type='button' disabled={displayCallsign === (localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase()} onClick={() => { const target = displayCallsign; setProfile(null); window.dispatchEvent(new CustomEvent('open-private-message', { detail: { callsign: target } })); }} className='mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-sky-700 px-4 py-3 font-bold text-white hover:bg-sky-600 disabled:opacity-40'><MessageCircle className='h-4 w-4' />Enviar mensaje privado</button>
      <button type='button' onClick={() => setProfile(null)} className='mt-2 w-full rounded-xl border border-slate-600 px-4 py-2.5 text-sm font-semibold text-slate-200'>Cerrar</button>
    </section>
    {selectedGalleryItem && selectedGalleryIndex !== null && <div className='fixed inset-0 z-[12000] flex items-center justify-center bg-slate-950/95 p-3 sm:p-6' role='dialog' aria-modal='true' aria-label='Visor de eQSL recibidas' onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedGalleryIndex(null); }} onTouchStart={(event) => { galleryTouchStartX.current = event.touches[0]?.clientX ?? null; }} onTouchEnd={(event) => { const start = galleryTouchStartX.current; galleryTouchStartX.current = null; if (start === null) return; const delta = (event.changedTouches[0]?.clientX ?? start) - start; if (Math.abs(delta) > 45) setSelectedGalleryIndex(index => index === null ? null : (index + (delta < 0 ? 1 : -1) + activeGallery.length) % activeGallery.length); }}>
      <section className='flex max-h-[96dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-sky-400/50 bg-slate-900 text-white shadow-2xl'>
        <header className='flex items-center justify-between gap-3 border-b border-slate-700 px-4 py-3'><div className='min-w-0'><h4 className='font-black'>eQSL recibida de {selectedGalleryItem.senderCallsign}</h4><p className='text-xs text-slate-400'>{selectedGalleryIndex + 1} de {activeGallery.length}</p></div><button type='button' onClick={() => setSelectedGalleryIndex(null)} className='rounded-lg p-2 text-slate-200 hover:bg-slate-800' aria-label='Cerrar visor'><X className='h-5 w-5' /></button></header>
        <div className='flex min-h-0 flex-1 items-center justify-center bg-slate-950 p-2 sm:p-4'>
          {selectedGalleryItem.card.imageDataUrl ? <div className='max-h-[72dvh] max-w-full'><EqslModeImage src={selectedGalleryItem.card.imageDataUrl} mode={selectedGalleryItem.card.mode} alt={'eQSL recibida de ' + selectedGalleryItem.senderCallsign} className='max-h-[72dvh] max-w-full rounded-lg object-contain' /></div> : <div className='w-full rounded-xl bg-slate-800 p-8 text-center'><p className='text-lg font-bold'>{selectedGalleryItem.card.from || selectedGalleryItem.senderCallsign} → {selectedGalleryItem.card.to || displayCallsign}</p><p className='mt-3'>{selectedGalleryItem.card.date || ''}</p><p className='text-sm text-slate-300'>{selectedGalleryItem.card.band || ''} · {displayEqslMode(selectedGalleryItem.card.mode)} · {selectedGalleryItem.card.frequency || ''}</p></div>}
        </div>
        <footer className='flex flex-wrap items-center justify-between gap-3 border-t border-slate-700 p-3'><button type='button' onClick={() => setSelectedGalleryIndex(index => index === null ? null : (index - 1 + activeGallery.length) % activeGallery.length)} className='rounded-lg bg-slate-700 px-4 py-2.5 text-sm font-bold hover:bg-slate-600'>← Anterior</button><div className='min-w-0 text-center text-xs text-slate-300'>{selectedGalleryItem.card.date || ''} · {selectedGalleryItem.card.band || ''} · {displayEqslMode(selectedGalleryItem.card.mode)}</div><button type='button' onClick={() => setSelectedGalleryIndex(index => index === null ? null : (index + 1) % activeGallery.length)} className='rounded-lg bg-slate-700 px-4 py-2.5 text-sm font-bold hover:bg-slate-600'>Siguiente →</button></footer>
        {canManageGallery && <div className='border-t border-slate-700 p-3'><button type='button' disabled={galleryDeleting} onClick={() => void deleteSelectedGalleryItem()} className='mx-auto flex items-center justify-center gap-2 rounded-lg border border-rose-500/60 bg-rose-950/50 px-4 py-2.5 text-sm font-bold text-rose-200 hover:bg-rose-900 disabled:opacity-50'><Trash2 className='h-4 w-4' />{galleryDeleting ? 'Borrando…' : 'Borrar solo de la galería'}</button>{galleryDeleteError && <p role='alert' className='mt-2 text-center text-xs text-rose-300'>{galleryDeleteError}</p>}</div>}
      </section>
    </div>}
    {activeType === 'ham' && mapOpen && isValidMaidenheadLocator(profile.grid) && <GridStationsMap callsign={displayCallsign} grid={profile.grid} autoOpenShare={autoShare} onAutoShareConsumed={() => setAutoShare(false)} onClose={() => { setMapOpen(false); setAutoShare(false); }} />}
  </div>;
};
