import React, { useEffect, useRef, useState } from 'react';
import { json2satrec, propagate, gstime, eciToGeodetic } from 'satellite.js';

type OrbitalItem = { name: string; norad: number; omm: Record<string, any> };
type Geo = { lat: number; lon: number; altitude: number };
type Observer = { lat: number; lon: number; alt: number } | null;
type Station = { callsign: string; gridLocator: string; norad: number };
type MapStyle = 'satellite' | 'relief' | 'streets';
const STATION_LABELS: Record<string, string> = {
  es: 'TU ESTACIÓN', en: 'YOUR STATION', 'en-us': 'YOUR STATION',
  pt: 'A SUA ESTAÇÃO', 'pt-br': 'SUA ESTAÇÃO', fr: 'VOTRE STATION',
  de: 'DEINE STATION', it: 'LA TUA STAZIONE', nl: 'JOUW STATION',
  pl: 'TWOJA STACJA', ru: 'ВАША СТАНЦИЯ', uk: 'ВАША СТАНЦІЯ',
  zh: '您的电台', ja: 'あなたの局', ko: '내 기지국', ar: 'محطتك',
  hi: 'आपका स्टेशन', tr: 'İSTASYONUNUZ', sv: 'DIN STATION',
  no: 'DIN STASJON', da: 'DIN STATION', fi: 'ASEMASI',
  cs: 'VAŠE STANICE', el: 'Ο ΣΤΑΘΜΟΣ ΣΑΣ', ro: 'STAȚIA TA',
  hu: 'AZ ÁLLOMÁSOD', id: 'STASIUN ANDA', th: 'สถานีของคุณ'
};
function getStationLabel() {
  const language = String(localStorage.getItem('app_language') || 'es').toLowerCase();
  return STATION_LABELS[language] || STATION_LABELS[language.split('-')[0]] || STATION_LABELS.es;
}

const MAP_STYLES: Record<MapStyle, { label: string; url: string; credit: string }> = {
  satellite: { label: 'SATELITAL', url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', credit: 'Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community' },
  relief: { label: 'RELIEVE', url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', credit: 'Map data © Esri, HERE, Garmin, OpenStreetMap contributors, and the GIS User Community' },
  streets: { label: 'CALLES', url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', credit: 'Map data © Esri, HERE, Garmin, OpenStreetMap contributors, and the GIS User Community' }
};

declare global {
  interface Window {
    Cesium?: any;
    CESIUM_BASE_URL?: string;
    __logbookCesiumPromise?: Promise<any>;
  }
}

function loadCesium(): Promise<any> {
  if (window.Cesium) return Promise.resolve(window.Cesium);
  if (window.__logbookCesiumPromise) return window.__logbookCesiumPromise;
  window.CESIUM_BASE_URL = 'https://cdn.jsdelivr.net/npm/cesium/Build/Cesium/';
  if (!document.querySelector('link[data-logbook-cesium]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://cdn.jsdelivr.net/npm/cesium/Build/Cesium/Widgets/widgets.css';
    link.dataset.logbookCesium = '1';
    document.head.appendChild(link);
  }
  window.__logbookCesiumPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-logbook-cesium]');
    const finish = () => window.Cesium ? resolve(window.Cesium) : reject(new Error('CesiumJS no pudo inicializarse.'));
    if (existing) {
      existing.addEventListener('load', finish, { once: true });
      existing.addEventListener('error', () => reject(new Error('No se pudo descargar el motor 3D.')), { once: true });
      if (window.Cesium) finish();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/cesium/Build/Cesium/Cesium.js';
    script.async = true;
    script.dataset.logbookCesium = '1';
    script.onload = finish;
    script.onerror = () => reject(new Error('No se pudo descargar CesiumJS. Revisá la conexión a Internet.'));
    document.head.appendChild(script);
  });
  return window.__logbookCesiumPromise;
}

function orbitPositions(C: any, item: OrbitalItem, epoch: number) {
  const record = json2satrec(item.omm as any);
  const positions: any[] = [];
  const groundPositions: any[] = [];
  for (let offset = 0; offset <= 100 * 60_000; offset += 30_000) {
    const date = new Date(epoch + offset);
    const result = propagate(record, date);
    if (!result?.position) continue;
    const geo = eciToGeodetic(result.position, gstime(date));
    const longitude = geo.longitude * 180 / Math.PI;
    const latitude = geo.latitude * 180 / Math.PI;
    positions.push(C.Cartesian3.fromDegrees(longitude, latitude, Math.max(0, geo.height) * 1000));
    groundPositions.push(C.Cartesian3.fromDegrees(longitude, latitude, 1800));
  }
  return { positions, groundPositions };
}

export function SatelliteGlobe({ item, now, observer, currentGeo, stations = [] }: {
  item: OrbitalItem;
  now: number;
  observer: Observer;
  currentGeo: Geo | null;
  stations?: Station[];
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<any>(null);
  const satelliteEntityRef = useRef<any>(null);
  const trackEntityRef = useRef<any>(null);
  const groundTrackEntityRef = useRef<any>(null);
  const baseLayerRef = useRef<any>(null);
  const labelsLayerRef = useRef<any>(null);
  const observerEntityRef = useRef<any>(null);
  const stationEntitiesRef = useRef<Record<string, any>>({});
  const [ready, setReady] = useState(false);
  const [shouldLoad, setShouldLoad] = useState(false);
  const [status, setStatus] = useState('Globo 3D preparado; se cargará al llegar al mapa…');
  const [failed, setFailed] = useState(false);
  const [stationLabel, setStationLabel] = useState(getStationLabel);
  useEffect(() => {
    const refreshLabel = () => setStationLabel(getStationLabel());
    window.addEventListener('user-profile-updated', refreshLabel);
    window.addEventListener('storage', refreshLabel);
    return () => {
      window.removeEventListener('user-profile-updated', refreshLabel);
      window.removeEventListener('storage', refreshLabel);
    };
  }, []);
  const [mapStyle, setMapStyle] = useState<MapStyle>(() => {
    try {
      const saved = localStorage.getItem('logbook_satellite_globe_map_style');
      return saved === 'relief' || saved === 'streets' || saved === 'satellite' ? saved : 'satellite';
    } catch {
      return 'satellite';
    }
  });
  const initializedMapStyleRef = useRef<MapStyle>(mapStyle);
  const chooseMapStyle = (style: MapStyle) => {
    setMapStyle(style);
    try {
      localStorage.setItem('logbook_satellite_globe_map_style', style);
    } catch {
      // La vista sigue funcionando aunque el navegador no permita guardar preferencias.
    }
  };
  const orbitEpoch = Math.floor(now / 60_000) * 60_000;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) { setShouldLoad(true); return; }
    if (typeof IntersectionObserver === 'undefined') { setShouldLoad(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setShouldLoad(true);
        observer.disconnect();
      }
    }, { rootMargin: '280px 0px' });
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!shouldLoad) return;
    let cancelled = false;
    let viewer: any = null;
    setStatus('Cargando motor geoespacial 3D…');
    loadCesium().then(C => {
      if (cancelled || !hostRef.current) return;
      const isMobileDevice = window.innerWidth <= 768 || (navigator.maxTouchPoints || 0) > 1;
      const imageryMaximumLevel = isMobileDevice ? 17 : 19;
      viewer = new C.Viewer(hostRef.current, {
        imageryProvider: new C.UrlTemplateImageryProvider({ url: MAP_STYLES[mapStyle].url, maximumLevel: imageryMaximumLevel, credit: new C.Credit(MAP_STYLES[mapStyle].credit, true) }),
        terrainProvider: new C.EllipsoidTerrainProvider(),
        animation: false,
        timeline: false,
        baseLayerPicker: false,
        geocoder: false,
        homeButton: false,
        sceneModePicker: false,
        navigationHelpButton: false,
        fullscreenButton: false,
        infoBox: false,
        selectionIndicator: false,
        scene3DOnly: true,
        shouldAnimate: true,
        requestRenderMode: true,
        maximumRenderTimeChange: Number.POSITIVE_INFINITY
      });
      viewerRef.current = viewer;
      baseLayerRef.current = viewer.imageryLayers.get(0);
      labelsLayerRef.current = viewer.imageryLayers.addImageryProvider(new C.UrlTemplateImageryProvider({
        url: 'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        maximumLevel: isMobileDevice ? 17 : 19,
        credit: new C.Credit('Boundaries and place names © Esri, HERE, Garmin, OpenStreetMap contributors', true)
      }), 1);
      labelsLayerRef.current.alpha = 0.96;
      labelsLayerRef.current.show = false;
      viewer.scene.globe.enableLighting = true;
      viewer.scene.globe.showGroundAtmosphere = true;
      viewer.scene.globe.baseColor = C.Color.fromCssColorString('#071a2b');
      // Prioriza una respuesta inmediata al gesto táctil y conserva caché para el zoom.
      viewer.scene.globe.maximumScreenSpaceError = isMobileDevice ? 5.5 : 4.5;
      viewer.scene.globe.loadingDescendantLimit = 2;
      viewer.scene.globe.tileCacheSize = isMobileDevice ? 256 : 192;
      viewer.scene.globe.preloadAncestors = true;
      viewer.scene.globe.preloadSiblings = false;
      viewer.scene.skyAtmosphere.show = true;
      viewer.scene.fog.enabled = true;
      viewer.scene.backgroundColor = C.Color.fromCssColorString('#020817');
      // Reduce la carga de GPU en móviles; el mapa conserva su tamaño visual y la órbita.
      viewer.resolutionScale = isMobileDevice ? 0.72 : 0.9;
      const cameraControls = viewer.scene.screenSpaceCameraController;
      cameraControls.minimumZoomDistance = 800;
      cameraControls.maximumZoomDistance = 45_000_000;
      cameraControls.enableRotate = true;
      cameraControls.enableTilt = true;
      cameraControls.enableZoom = true;
      cameraControls.inertiaSpin = 0.86;
      cameraControls.inertiaTranslate = 0.84;
      // Menos inercia evita que el pellizco parezca quedarse retrasado.
      cameraControls.inertiaZoom = 0.12;
      cameraControls.zoomFactor = 5.0;
      let restoredView = false;
      try {
        const savedView = JSON.parse(localStorage.getItem('logbook_satellite_globe_camera_v1') || 'null');
        if (savedView && Number.isFinite(savedView.longitude) && Number.isFinite(savedView.latitude) && Number.isFinite(savedView.height) && savedView.height > 0) {
          viewer.camera.setView({
            destination: C.Cartesian3.fromRadians(savedView.longitude, savedView.latitude, savedView.height),
            orientation: {
              heading: Number.isFinite(savedView.heading) ? savedView.heading : C.Math.toRadians(-12),
              pitch: Number.isFinite(savedView.pitch) ? savedView.pitch : C.Math.toRadians(-68),
              roll: Number.isFinite(savedView.roll) ? savedView.roll : 0
            }
          });
          restoredView = true;
        }
      } catch { /* usa la vista inicial si la preferencia guardada no es válida */ }
      if (!restoredView) {
        viewer.camera.setView({
          destination: C.Cartesian3.fromDegrees(observer?.lon ?? 0, observer?.lat ?? 0, 19_000_000),
          orientation: { heading: C.Math.toRadians(-12), pitch: C.Math.toRadians(-68), roll: 0 }
        });
      }
      const persistCameraView = () => {
        if (!viewer || viewer.isDestroyed()) return;
        const position = viewer.camera.positionCartographic;
        if (!position || !Number.isFinite(position.height)) return;
        try {
          localStorage.setItem('logbook_satellite_globe_camera_v1', JSON.stringify({
            longitude: position.longitude, latitude: position.latitude, height: position.height,
            heading: viewer.camera.heading, pitch: viewer.camera.pitch, roll: viewer.camera.roll
          }));
        } catch { /* el globo sigue funcionando sin persistencia local */ }
      };
      viewer.camera.moveEnd.addEventListener(persistCameraView);
      const updateMapDetail = () => {
        if (!viewer || viewer.isDestroyed()) return;
        const height = viewer.camera.positionCartographic.height;
        // Tras detener el gesto, recupera detalle progresivamente según la escala.
        viewer.scene.globe.maximumScreenSpaceError = height < 2_000_000 ? (isMobileDevice ? 3.2 : 2.4) : height < 8_000_000 ? 4 : 5.5;
        if (labelsLayerRef.current) labelsLayerRef.current.show = height < 12_000_000;
        viewer.scene.requestRender();
      };
      const prioritizeGestureResponse = () => {
        if (!viewer || viewer.isDestroyed()) return;
        // Durante el pellizco se dibujan primero teselas más amplias; luego se refinan.
        viewer.scene.globe.maximumScreenSpaceError = isMobileDevice ? 10 : 7;
        viewer.scene.requestRender();
      };
      viewer.camera.moveStart.addEventListener(prioritizeGestureResponse);
      viewer.camera.moveEnd.addEventListener(updateMapDetail);
      updateMapDetail();
      satelliteEntityRef.current = viewer.entities.add({
        name: item.name,
        position: C.Cartesian3.fromDegrees(0, 0, 0),
        point: { pixelSize: 15, color: C.Color.fromCssColorString('#42f5c5'), outlineColor: C.Color.WHITE, outlineWidth: 2, scaleByDistance: new C.NearFarScalar(1e6, 1.4, 2e7, 0.8) },
        label: { text: item.name, font: 'bold 13px sans-serif', fillColor: C.Color.WHITE, outlineColor: C.Color.BLACK, outlineWidth: 3, style: C.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new C.Cartesian2(0, -25), scaleByDistance: new C.NearFarScalar(1e6, 1, 2e7, 0.55) }
      });
      groundTrackEntityRef.current = viewer.entities.add({
        name: 'Proyección terrestre de la trayectoria',
        polyline: { positions: [], width: 2, material: new C.PolylineDashMaterialProperty({ color: C.Color.fromCssColorString('#45d9ff').withAlpha(0.72), dashLength: 14 }), arcType: C.ArcType.NONE }
      });
      trackEntityRef.current = viewer.entities.add({
        name: 'Trayectoria orbital prevista · 100 minutos',
        polyline: { positions: [], width: 6, material: new C.PolylineGlowMaterialProperty({ glowPower: 0.28, color: C.Color.fromCssColorString('#ffd43b') }), arcType: C.ArcType.NONE }
      });
      if (observer) {
        observerEntityRef.current = viewer.entities.add({
          name: 'Estación del observador',
          position: C.Cartesian3.fromDegrees(observer.lon, observer.lat, 0),
          point: { pixelSize: 12, color: C.Color.CYAN, outlineColor: C.Color.WHITE, outlineWidth: 2 },
          label: { text: stationLabel, font: 'bold 11px sans-serif', fillColor: C.Color.CYAN, outlineColor: C.Color.BLACK, outlineWidth: 3, style: C.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new C.Cartesian2(0, -20) }
        });
      }
      const clickHandler = new C.ScreenSpaceEventHandler(viewer.scene.canvas);
      clickHandler.setInputAction((movement: any) => {
        const picked = viewer.scene.pick(movement.position);
        const call = picked?.id?.properties?.stationCallsign?.getValue?.(C.JulianDate.now());
        if (!call) return;
        const station = (window as any).__logbookSatelliteStations?.find((entry: Station) => entry.callsign === call);
        if (!station?.gridLocator) return;
        let lon = -180 + (station.gridLocator.charCodeAt(0) - 65) * 20 + Number(station.gridLocator[2]) * 2;
        let lat = -90 + (station.gridLocator.charCodeAt(1) - 65) * 10 + Number(station.gridLocator[3]);
        let lonSize = 2, latSize = 1;
        if (station.gridLocator.length >= 6) { lonSize /= 24; latSize /= 24; lon += (station.gridLocator.charCodeAt(4) - 65) * lonSize; lat += (station.gridLocator.charCodeAt(5) - 65) * latSize; }
        viewer.camera.flyTo({ destination: C.Cartesian3.fromDegrees(lon + lonSize / 2, lat + latSize / 2, 350000), duration: 1.2 });
      }, C.ScreenSpaceEventType.LEFT_CLICK);
      (viewer as any).__logbookStationClickHandler = clickHandler;
      setFailed(false);
      setStatus('Globo 3D activo · estaciones satelitales en línea y zoom por marcador…');
      setReady(true);
    }).catch(error => {
      if (!cancelled) { setFailed(true); setStatus(error instanceof Error ? error.message : 'No se pudo iniciar el globo 3D.'); }
    });
    return () => {
      cancelled = true;
      setReady(false);
      if (viewer && !viewer.isDestroyed()) { (viewer as any).__logbookStationClickHandler?.destroy(); viewer.destroy(); }
      viewerRef.current = null;
      satelliteEntityRef.current = null;
      trackEntityRef.current = null;
      groundTrackEntityRef.current = null;
      baseLayerRef.current = null;
      labelsLayerRef.current = null;
      observerEntityRef.current = null;
    };
  }, [item.norad, shouldLoad]);

  useEffect(() => {
    const viewer = viewerRef.current;
    const C = window.Cesium;
    if (!ready || !viewer || !C) return;
    if (initializedMapStyleRef.current === mapStyle) return;
    initializedMapStyleRef.current = mapStyle;
    const previous = baseLayerRef.current;
    if (previous) viewer.imageryLayers.remove(previous, false);
    const style = MAP_STYLES[mapStyle];
    baseLayerRef.current = viewer.imageryLayers.addImageryProvider(new C.UrlTemplateImageryProvider({ url: style.url, maximumLevel: (window.innerWidth <= 768 || (navigator.maxTouchPoints || 0) > 1) ? 17 : 19, credit: new C.Credit(style.credit, true) }), 0);
    if (labelsLayerRef.current) viewer.imageryLayers.raiseToTop(labelsLayerRef.current);
    viewer.scene.requestRender();
  }, [ready, mapStyle]);

  useEffect(() => {
    const viewer = viewerRef.current;
    const C = window.Cesium;
    if (!ready || !viewer || !C || !currentGeo) return;
    satelliteEntityRef.current.position = C.Cartesian3.fromDegrees(currentGeo.lon, currentGeo.lat, currentGeo.altitude * 1000);
    viewer.scene.requestRender();
  }, [ready, currentGeo?.lat, currentGeo?.lon, currentGeo?.altitude]);

  useEffect(() => {
    const viewer = viewerRef.current;
    const C = window.Cesium;
    if (!ready || !viewer || !C) return;
    try {
      const positions = orbitPositions(C, item, orbitEpoch);
      trackEntityRef.current.polyline.positions = positions.positions;
      groundTrackEntityRef.current.polyline.positions = positions.groundPositions;
      viewer.scene.requestRender();
      setStatus('Órbita SGP4 completa de 100 min · ' + positions.positions.length + ' puntos · cartografía detallada al acercar el zoom');
    } catch {
      setStatus('Globo 3D activo · esperando elementos orbitales válidos.');
    }
  }, [ready, item, orbitEpoch]);

  useEffect(() => {
    const viewer = viewerRef.current;
    const C = window.Cesium;
    if (!ready || !viewer || !C) return;
    if (!observer) {
      if (observerEntityRef.current) viewer.entities.remove(observerEntityRef.current);
      observerEntityRef.current = null;
      return;
    }
    const position = C.Cartesian3.fromDegrees(observer.lon, observer.lat, 0);
    if (observerEntityRef.current) {
      observerEntityRef.current.position = position;
    } else {
      observerEntityRef.current = viewer.entities.add({
        name: 'Estación del observador',
        position,
        point: { pixelSize: 12, color: C.Color.CYAN, outlineColor: C.Color.WHITE, outlineWidth: 2 },
        label: { text: stationLabel, font: 'bold 11px sans-serif', fillColor: C.Color.CYAN, outlineColor: C.Color.BLACK, outlineWidth: 3, style: C.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new C.Cartesian2(0, -20) }
      });
    }
    if (observerEntityRef.current?.label) observerEntityRef.current.label.text = stationLabel;
    viewer.scene.requestRender();
  }, [ready, observer?.lat, observer?.lon, stationLabel]);

  useEffect(() => {
    const viewer = viewerRef.current;
    const C = window.Cesium;
    if (!ready || !viewer || !C) return;
    (window as any).__logbookSatelliteStations = stations;
    const wanted = new Set(stations.filter(station => station.gridLocator).map(station => station.callsign));
    Object.entries(stationEntitiesRef.current).forEach(([callsign, entity]) => {
      if (!wanted.has(callsign)) {
        viewer.entities.remove(entity);
        delete stationEntitiesRef.current[callsign];
      }
    });
    stations.filter(station => station.gridLocator).forEach(station => {
      const locator = station.gridLocator.trim().toUpperCase();
      if (!/^[A-R]{2}[0-9]{2}([A-X]{2}([0-9]{2}([A-X]{2})?)?)?$/.test(locator)) return;
      let lon = -180 + (locator.charCodeAt(0) - 65) * 20 + Number(locator[2]) * 2;
      let lat = -90 + (locator.charCodeAt(1) - 65) * 10 + Number(locator[3]);
      let lonSize = 2, latSize = 1;
      if (locator.length >= 6) { lonSize /= 24; latSize /= 24; lon += (locator.charCodeAt(4) - 65) * lonSize; lat += (locator.charCodeAt(5) - 65) * latSize; }
      if (locator.length >= 8) { lonSize /= 10; latSize /= 10; lon += Number(locator[6]) * lonSize; lat += Number(locator[7]) * latSize; }
      if (locator.length >= 10) { lonSize /= 24; latSize /= 24; lon += (locator.charCodeAt(8) - 65) * lonSize; lat += (locator.charCodeAt(9) - 65) * latSize; }
      const position = C.Cartesian3.fromDegrees(lon + lonSize / 2, lat + latSize / 2, 0);
      const label = station.callsign + ' · ' + locator;
      const existing = stationEntitiesRef.current[station.callsign];
      if (existing) {
        existing.position = position;
        existing.label.text = label;
      } else {
        stationEntitiesRef.current[station.callsign] = viewer.entities.add({
          name: station.callsign,
          position,
          properties: { stationCallsign: station.callsign },
          point: { pixelSize: 13, color: C.Color.fromCssColorString('#ff9f43'), outlineColor: C.Color.WHITE, outlineWidth: 2 },
          label: { text: label, font: 'bold 11px sans-serif', fillColor: C.Color.fromCssColorString('#ffd39a'), outlineColor: C.Color.BLACK, outlineWidth: 3, style: C.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new C.Cartesian2(0, -21), scaleByDistance: new C.NearFarScalar(1e5, 1, 1e7, 0.5) }
        });
      }
    });
    viewer.scene.requestRender();
  }, [ready, stations]);

  const zoom = (factor: number) => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (factor < 1) viewer.camera.zoomIn(viewer.camera.positionCartographic.height * (1 - factor));
    else viewer.camera.zoomOut(viewer.camera.positionCartographic.height * (factor - 1));
    viewer.scene.requestRender();
  };
  const recenter = () => {
    const viewer = viewerRef.current;
    const C = window.Cesium;
    if (!viewer || !C) return;
    viewer.camera.flyTo({
      destination: C.Cartesian3.fromDegrees(observer?.lon ?? 0, observer?.lat ?? 0, 3_200_000),
      orientation: { heading: 0, pitch: C.Math.toRadians(-58), roll: 0 },
      duration: 1.6
    });
    viewer.scene.requestRender();
  };

  return <div className="overflow-hidden rounded-xl border border-cyan-300/30 bg-[#020817] p-3">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="font-black text-cyan-100">GLOBO ORBITAL 3D · IMAGEN SATELITAL DE ALTA RESOLUCIÓN</h3><p className="text-[10px] text-slate-400">CesiumJS · Esri World Imagery · órbita SGP4 calculada en tiempo real</p></div>
      <span className="rounded-full border border-emerald-400/40 bg-emerald-950 px-2 py-1 text-[10px] font-bold text-emerald-200"><span className="mr-1 inline-block h-2 w-2 animate-pulse rounded-full bg-emerald-400"/> 3D ACTIVO</span>
    </div>
    <div className="relative overflow-hidden rounded-xl border border-slate-700 bg-[#020817]">
      <div ref={hostRef} className="h-[420px] w-full sm:h-[620px]" aria-label={'Globo terrestre tridimensional con la trayectoria orbital de ' + item.name}/>
      <div className="absolute left-3 top-3 flex max-w-[calc(100%-5.5rem)] flex-wrap gap-1 rounded-xl border border-white/15 bg-slate-950/85 p-1.5 shadow-xl backdrop-blur">
        {(['satellite', 'relief', 'streets'] as MapStyle[]).map(style => <button key={style} type="button" onClick={() => chooseMapStyle(style)} aria-pressed={mapStyle === style} className={'rounded-lg px-2.5 py-2 text-[9px] font-black tracking-wide transition sm:text-[10px] ' + (mapStyle === style ? 'bg-cyan-300 text-slate-950 shadow' : 'text-slate-200 hover:bg-white/15')}>{MAP_STYLES[style].label}</button>)}
      </div>
      <div className="absolute right-3 top-3 flex flex-col gap-1.5">
        <button type="button" onClick={() => zoom(0.55)} aria-label="Acercar globo" className="h-9 w-9 rounded-lg border border-white/25 bg-slate-950/85 text-lg font-black text-white shadow-lg hover:bg-cyan-800">+</button>
        <button type="button" onClick={() => zoom(1.8)} aria-label="Alejar globo" className="h-9 w-9 rounded-lg border border-white/25 bg-slate-950/85 text-lg font-black text-white shadow-lg hover:bg-cyan-800">−</button>
        <button type="button" onClick={recenter} aria-label="Centrar globo" className="rounded-lg border border-white/25 bg-slate-950/85 px-2 py-2 text-[10px] font-bold text-white shadow-lg hover:bg-cyan-800">CENTRAR</button>
      </div>
      {!ready && <div className="absolute inset-0 flex items-center justify-center bg-[#020817]/85 p-5 text-center"><div><div className="mx-auto mb-3 h-9 w-9 animate-spin rounded-full border-2 border-cyan-300/25 border-t-cyan-300"/><p className="text-sm font-semibold text-cyan-100">{status}</p></div></div>}
      {failed && <div className="absolute inset-x-3 bottom-3 rounded-lg border border-amber-300/40 bg-slate-950/95 p-3 text-xs text-amber-100">{status}</div>}
    </div>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
      <span>Arrastrá con un dedo para girar · pellizcá para zoom · incliná el globo y explorá los continentes</span>
      <span>Imágenes: © Esri, Maxar, Earthstar Geographics y comunidad GIS</span>
    </div>
    <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-slate-300"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-400"/> Satélite seleccionado</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-400"/> Órbita prevista 100 min</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-sky-400"/> Proyección terrestre</span>{observer && <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-cyan-300"/> Tu estación</span>}</div>
    <p className="mt-2 text-[10px] text-slate-500">{status} · La nitidez máxima depende de la cobertura disponible para cada región y nivel de zoom.</p>
  </div>;
}
