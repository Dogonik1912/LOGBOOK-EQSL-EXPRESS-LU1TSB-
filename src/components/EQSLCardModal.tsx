/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useEffect, useState } from 'react';
import { QSO } from '../types';
import { getFirma, getUserCallsign } from '../services/qrzService';
import { requestChatInvitation } from '../services/chatInvitation';
import { resolveShareLanguage, type AppLanguage } from '../services/appLanguage';
import { ShareLanguageSelector } from './ShareLanguageSelector';
import { enqueueEqslDelivery, deliverEqslJob } from '../services/offlineEqslQueue';
import { publishQsoSpot } from './LiveSpots';
import { loadLLOTAReferences } from '../services/llotaReferences';
import { supabase } from '../services/supabaseClient';
import { 
  X, 
  Download, 
  Mail, 
  Share2, 

  Sparkles, 
  Image as ImageIcon, 
  Trash2, 
  Anchor,

  ExternalLink,
  MessageSquare,
  Music2
} from 'lucide-react';

const EQSL_THEMES = [
  { id: 'navy', name: 'Clásico azul', start: '#0f172a', mid: '#1e293b', end: '#090d16', accent: '#f59e0b', motif: '📡' },
  { id: 'gold', name: 'Dorado', start: '#1c1917', mid: '#292524', end: '#0c0a09', accent: '#eab308', motif: '🏆' },
  { id: 'cyber', name: 'Radio digital', start: '#020617', mid: '#0f172a', end: '#030712', accent: '#38bdf8', motif: '〰' },
  { id: 'sunset', name: 'Puesta de sol', start: '#431407', mid: '#9a3412', end: '#111827', accent: '#fdba74', motif: '🌅' },
  { id: 'mountain', name: 'Montaña y antenas', start: '#082f49', mid: '#155e75', end: '#0f172a', accent: '#67e8f9', motif: '🏔️' },
  { id: 'aurora', name: 'Aurora boreal', start: '#052e2b', mid: '#115e59', end: '#111827', accent: '#5eead4', motif: '🌌' },
  { id: 'ocean', name: 'Mar y DX', start: '#082f49', mid: '#075985', end: '#020617', accent: '#7dd3fc', motif: '🌊' },
  { id: 'forest', name: 'Radio en el bosque', start: '#14532d', mid: '#166534', end: '#052e16', accent: '#86efac', motif: '🌲' },
  { id: 'space', name: 'Espacio y satélites', start: '#1e1b4b', mid: '#312e81', end: '#030712', accent: '#c4b5fd', motif: '🛰️' },
  { id: 'world', name: 'Mundo DX', start: '#172554', mid: '#1d4ed8', end: '#0f172a', accent: '#93c5fd', motif: '🌐' },
  { id: 'cw', name: 'Código Morse', start: '#18181b', mid: '#27272a', end: '#09090b', accent: '#f4f4f5', motif: '· − ·' },
  { id: 'field', name: 'Radio portátil', start: '#365314', mid: '#3f6212', end: '#111827', accent: '#d9f99d', motif: '⛺' },
  { id: 'vintage', name: 'Vintage radio', start: '#451a03', mid: '#78350f', end: '#1c1917', accent: '#fcd34d', motif: '📻' },
  { id: 'signal', name: 'Ondas de radio', start: '#164e63', mid: '#155e75', end: '#082f49', accent: '#a5f3fc', motif: '〰️' },
  { id: 'contest', name: 'Concurso y diplomas', start: '#312e81', mid: '#4338ca', end: '#111827', accent: '#fde68a', motif: '🥇' },
  { id: 'moon', name: 'Luna y noche', start: '#0f172a', mid: '#1e293b', end: '#020617', accent: '#e2e8f0', motif: '🌙' },
  { id: 'tropical', name: 'Tropical', start: '#064e3b', mid: '#047857', end: '#022c22', accent: '#a7f3d0', motif: '🌴' },
  { id: 'arctic', name: 'Polar', start: '#164e63', mid: '#0e7490', end: '#082f49', accent: '#cffafe', motif: '❄️' },
  { id: 'red', name: 'Alta potencia', start: '#450a0a', mid: '#991b1b', end: '#1c1917', accent: '#fecaca', motif: '⚡' },
  { id: 'yl-radio', name: 'YL · Ondas y estrellas', start: '#4a044e', mid: '#86198f', end: '#1e1b4b', accent: '#f5d0fe', motif: 'YL' },
  { id: 'yl-dx', name: 'YL · Mundo DX', start: '#172554', mid: '#1d4ed8', end: '#312e81', accent: '#bfdbfe', motif: 'YL' },
  { id: 'yl-portable', name: 'YL · Aurora y naturaleza', start: '#14532d', mid: '#0f766e', end: '#082f49', accent: '#a7f3d0', motif: 'YL' },
  { id: 'yl-contest', name: 'YL · Brillo y concurso', start: '#7f1d1d', mid: '#9d174d', end: '#312e81', accent: '#fbcfe8', motif: 'YL' },
  { id: 'yl-antenna', name: 'YL · Antenas al atardecer', start: '#78350f', mid: '#b45309', end: '#431407', accent: '#fde68a', motif: 'YL' },
];

interface EQSLCardModalProps {
  qso: QSO | null;
  isOpen: boolean;
  onClose: () => void;
  origin?: 'archivo' | 'guardia';
  deliveryMethod?: 'email' | 'whatsapp' | 'telegram' | 'tiktok' | 'eqsl_post' | null;
  onMarkSent?: (qso: QSO) => void;
}

export const EQSLCardModal: React.FC<EQSLCardModalProps> = ({
  qso,
  isOpen,
  onClose,
  origin = 'guardia',
  deliveryMethod = null,
  onMarkSent,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inboxDeliveryStatus = useRef<boolean | 'queued' | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [theme, setTheme] = useState<string>(() => localStorage.getItem('eqsl_theme') || 'navy');
  const [customBgImage, setCustomBgImage] = useState<string | null>(() => localStorage.getItem('eqsl_custom_bg') || null);
  const [imagePositionX, setImagePositionX] = useState<number>(() => Number(localStorage.getItem('eqsl_image_position_x') || 0));
  const [imagePositionY, setImagePositionY] = useState<number>(() => Number(localStorage.getItem('eqsl_image_position_y') || 0));
  const [imageZoom, setImageZoom] = useState<number>(() => Number(localStorage.getItem('eqsl_image_zoom') || 0));
  const gesturePointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const lastDragPoint = useRef<{ x: number; y: number } | null>(null);
  const pinchStartDistance = useRef(0);
  const pinchStartZoom = useRef(0);

  const handleImagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!customBgImage) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesturePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (gesturePointers.current.size === 1) {
      lastDragPoint.current = { x: event.clientX, y: event.clientY };
    } else if (gesturePointers.current.size === 2) {
      const points = Array.from(gesturePointers.current.values());
      pinchStartDistance.current = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      pinchStartZoom.current = imageZoom;
      lastDragPoint.current = null;
    }
  };

  const handleImagePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!customBgImage || !gesturePointers.current.has(event.pointerId)) return;
    event.preventDefault();
    gesturePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (gesturePointers.current.size >= 2) {
      const points = Array.from(gesturePointers.current.values());
      const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      if (pinchStartDistance.current > 0) {
        const nextZoom = Math.max(0, Math.min(150, pinchStartZoom.current + (distance - pinchStartDistance.current) / 2));
        setImageZoom(nextZoom);
        localStorage.setItem('eqsl_image_zoom', String(nextZoom));
      }
      return;
    }
    if (lastDragPoint.current) {
      const dx = event.clientX - lastDragPoint.current.x;
      const dy = event.clientY - lastDragPoint.current.y;
      const rect = event.currentTarget.getBoundingClientRect();
      const nextX = Math.max(-100, Math.min(100, imagePositionX - (dx * 200 / Math.max(1, rect.width))));
      const nextY = Math.max(-100, Math.min(100, imagePositionY - (dy * 200 / Math.max(1, rect.height))));
      setImagePositionX(nextX);
      setImagePositionY(nextY);
      localStorage.setItem('eqsl_image_position_x', String(nextX));
      localStorage.setItem('eqsl_image_position_y', String(nextY));
      lastDragPoint.current = { x: event.clientX, y: event.clientY };
    }
  };

  const handleImagePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    gesturePointers.current.delete(event.pointerId);
    lastDragPoint.current = gesturePointers.current.size === 1 ? Array.from(gesturePointers.current.values())[0] : null;
    if (gesturePointers.current.size < 2) pinchStartDistance.current = 0;
  };
  const [galleryImages, setGalleryImages] = useState<Array<{ id: string; name: string; dataUrl: string }>>(() => {
    try { return JSON.parse(localStorage.getItem('eqsl_gallery_images') || '[]'); } catch { return []; }
  });
  const [eqslPostSent, setEqslPostSent] = useState(false);
  const [eqslPostSending, setEqslPostSending] = useState(false);
  const [showTqslGuide, setShowTqslGuide] = useState(false);
  const [tqslGuideStep, setTqslGuideStep] = useState(0);
  const [themeNotice, setThemeNotice] = useState('');
  const [signatureEnabled, setSignatureEnabled] = useState(() => localStorage.getItem('eqsl_signature_enabled') !== 'false');
  const [signatureText, setSignatureText] = useState(() => getFirma().slice(0, 30));
  const [shareLanguage, setShareLanguage] = useState<'auto' | AppLanguage>('auto');
  const [qrzEmailOverride, setQrzEmailOverride] = useState('');
  const [qrzClipboardStatus, setQrzClipboardStatus] = useState('');
  const pasteQrzEmail = async () => {
    setQrzClipboardStatus('');
    try {
      if (!navigator.clipboard?.readText) throw new Error('clipboard-unavailable');
      const copiedText = (await navigator.clipboard.readText()).trim();
      const emailMatch = copiedText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
      if (!emailMatch) {
        setQrzClipboardStatus('No se encontró una dirección de correo en el portapapeles. Copiá el email desde QRZ y volvé a pulsar aquí.');
        return;
      }
      setQrzEmailOverride(emailMatch[0]);
      setQrzClipboardStatus('Correo pegado. Verificá la dirección antes de continuar.');
    } catch {
      setQrzClipboardStatus('El navegador no permitió leer el portapapeles. Copiá el correo en QRZ y pegalo manualmente al continuar.');
    }
  };
  useEffect(() => {
    if (!isOpen) return;
    setShareLanguage('auto');
    setQrzEmailOverride('');
    setQrzClipboardStatus('');
    const automaticSignature = qso?.stationCallsign ? `73 cordiales de ${qso.stationCallsign}` : getFirma();
    setSignatureText((localStorage.getItem('eqsl_signature_text') || automaticSignature).slice(0, 30));
  }, [isOpen, qso?.callsign, qso?.stationCallsign]);

  const myCallsign = getUserCallsign();
  // Distinguir los QSOs de banda ciudadana para mostrar la señal de estación CB.
  const isCBQSO = /11\s*metros|11m|27\s*mhz|banda ciudadana|\bcb\b/i.test(String(qso?.band || ''));
  const isValidHamCallsign = (value: string) => /^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(?:[/][A-Z0-9]{1,5})?$/.test(value.trim().toUpperCase());
  const isValidCBCallsign = (value: string) => /^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$/.test(value.trim().toUpperCase());
  // Un QSO histórico puede pertenecer a otra identidad que la activa ahora.
  // Elegir siempre una señal propia válida del mismo tipo de banda que el contacto.
  const senderCandidates = isCBQSO
    ? [qso?.stationCallsign, localStorage.getItem('cb_station_callsign'), localStorage.getItem('community_chat_active_callsign'), localStorage.getItem('community_chat_sd'), myCallsign]
    : [qso?.stationCallsign, localStorage.getItem('ham_station_callsign'), localStorage.getItem('user_callsign'), localStorage.getItem('community_chat_active_callsign'), myCallsign];
  const cardSenderCallsign = String(senderCandidates.find((value) => {
    const candidate = String(value || '').trim().toUpperCase();
    return isCBQSO ? isValidCBCallsign(candidate) : isValidHamCallsign(candidate);
  }) || '').trim().toUpperCase();
  const myName = localStorage.getItem('user_name')?.trim() || '';
  const myQth = localStorage.getItem('user_qth') || 'Argentina';
  const myGrid = localStorage.getItem('user_grid') || 'GF05te';

  // Importar una o varias imágenes a la galería de diseños eQSL sin anclar ninguna automáticamente.
  // El usuario decide después qué miniatura anclar para los próximos envíos.
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((file) => file.type.startsWith('image/'));
    e.target.value = '';
    if (!files.length) return;

    const compressImage = (file: File) => new Promise<{ id: string; name: string; dataUrl: string } | null>((resolve) => {
      const reader = new FileReader();
      reader.onerror = () => resolve(null);
      reader.onload = (event) => {
        const source = event.target?.result as string;
        if (!source) return resolve(null);
        const image = new Image();
        image.onerror = () => resolve(null);
        image.onload = () => {
          // Comprimir con límites más bajos para que varias fotos quepan en el almacenamiento
          // local del navegador, especialmente en móviles Android.
          const maxWidth = 900;
          const maxHeight = 560;
          const scale = Math.min(1, maxWidth / image.width, maxHeight / image.height);
          const resized = document.createElement('canvas');
          resized.width = Math.max(1, Math.round(image.width * scale));
          resized.height = Math.max(1, Math.round(image.height * scale));
          const context = resized.getContext('2d');
          if (!context) return resolve(null);
          context.drawImage(image, 0, 0, resized.width, resized.height);
          resolve({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${file.name}`,
            name: file.name,
            dataUrl: resized.toDataURL('image/jpeg', 0.62),
          });
        };
        image.src = source;
      };
      reader.readAsDataURL(file);
    });

    const imported: Array<{ id: string; name: string; dataUrl: string }> = [];
    for (const file of files) {
      const entry = await compressImage(file);
      if (entry) imported.push(entry);
    }
    if (!imported.length) {
      window.alert('No se pudieron leer las imágenes seleccionadas. Probá con archivos JPG o PNG.');
      return;
    }

    const saved = (() => {
      try { return JSON.parse(localStorage.getItem('eqsl_gallery_images') || '[]'); }
      catch { return []; }
    })() as Array<{ id: string; name: string; dataUrl: string }>;
    const next = [...saved, ...imported];
    try {
      localStorage.setItem('eqsl_gallery_images', JSON.stringify(next));
      setGalleryImages(next);
      setThemeNotice(`Se añadieron ${imported.length} imagen(es) a Diseños eQSL. Tocá “Anclar” en la que quieras usar para enviar.`);
    } catch {
      // No reemplazar ni anclar la selección actual si el almacenamiento está lleno.
      window.alert('No hay espacio suficiente para guardar todas las imágenes. Elegí menos imágenes o archivos más pequeños; no se cambió el diseño anclado.');
    }
  };

  const handleThemeChange = (nextTheme: string) => {
    setTheme(nextTheme);
    localStorage.setItem('eqsl_theme', nextTheme);
    setCustomBgImage(null);
    localStorage.removeItem('eqsl_custom_bg');
    const selected = EQSL_THEMES.find((item) => item.id === nextTheme);
    setThemeNotice(`“${selected?.name || nextTheme}” quedó seleccionada como tu eQSL predeterminada.`);
    window.setTimeout(() => setThemeNotice(''), 3500);
  };

  const handleSelectGalleryImage = (dataUrl: string, name = 'foto de galería') => {
    setCustomBgImage(dataUrl);
    localStorage.setItem('eqsl_custom_bg', dataUrl);
    setImagePositionX(0);
    setImagePositionY(0);
    setImageZoom(0);
    localStorage.setItem('eqsl_image_position_x', '0');
    localStorage.setItem('eqsl_image_position_y', '0');
    localStorage.setItem('eqsl_image_zoom', '0');
    setThemeNotice(`⚓ ANCLADA PARA ENVIAR: ${name}. Se mantendrá seleccionada hasta que elijas otro diseño.`);
  };

  const handleDeleteGalleryImage = (id: string) => {
    const next = galleryImages.filter((item) => item.id !== id);
    setGalleryImages(next);
    localStorage.setItem('eqsl_gallery_images', JSON.stringify(next));
    const removed = galleryImages.find((item) => item.id === id);
    if (removed?.dataUrl === customBgImage) {
      setCustomBgImage(null);
      localStorage.removeItem('eqsl_custom_bg');
    }
  };

  const handleRemoveCustomImage = () => {
    setCustomBgImage(null);
    localStorage.removeItem('eqsl_custom_bg');
  };

  const officialLLOTANameRef = useRef<{ code: string; name: string } | null>(null);

  // Antes de generar o enviar una eQSL, confirmar el nombre del lugar contra el
  // catálogo oficial. Si no se puede confirmar, no enviar una tarjeta incompleta.
  const ensureOfficialLLOTAName = async () => {
    const code = String(qso?.llotaReference || '').trim().toUpperCase();
    if (!code) return;
    const cached = officialLLOTANameRef.current;
    if (cached?.code === code && cached.name) return;
    const catalogue = await loadLLOTAReferences(true);
    const official = catalogue.find((item) => item.code.toUpperCase() === code);
    const officialName = String(official?.name || '').trim();
    if (!officialName) {
      throw new Error('No se pudo confirmar el nombre de esta referencia en el catálogo oficial LLOTA. No se envió la eQSL para evitar datos incompletos. Actualizá el catálogo e intentá nuevamente.');
    }
    officialLLOTANameRef.current = { code, name: officialName };
  };

  // Cada eQSL refleja exclusivamente la actividad seleccionada y guardada en ESTE QSO.
  // No recuperar referencias persistidas del dispositivo: un QSO sin referencia es
  // un contacto normal, sin actividad especial.
  const getEffectiveActivityReferences = () => {
    const resolveOfficialLLOTAName = (code?: string, savedName?: string) => {
      const cleanCode = String(code || '').trim().toUpperCase();
      const cleanSavedName = String(savedName || '').trim();
      if (!cleanCode) return cleanSavedName;
      const resolved = officialLLOTANameRef.current;
      if (resolved?.code === cleanCode && resolved.name) return resolved.name;
      // Si el QSO antiguo guardó el código pero no el nombre, recuperarlo
      // exclusivamente del catálogo oficial LLOTA cacheado por el selector.
      try {
        const catalog = JSON.parse(localStorage.getItem('logbook_llota_reference_catalog_v1') || 'null');
        const official = Array.isArray(catalog?.items)
          ? catalog.items.find((item: { code?: string }) => String(item?.code || '').trim().toUpperCase() === cleanCode)
          : null;
        const officialName = String(official?.name || '').trim();
        if (officialName) return officialName;
      } catch {
        // Mantener el nombre guardado si el caché no se puede leer.
      }
      return cleanSavedName;
    };
    return [
      { label: 'LLOTA', code: qso?.llotaReference, name: resolveOfficialLLOTAName(qso?.llotaReference, qso?.llotaReferenceName) },
      { label: 'SOTA', code: qso?.sotaReference, name: qso?.sotaReferenceName },
      { label: 'IOTA', code: qso?.iotaReference, name: qso?.iotaReferenceName },
    ].filter((item) => Boolean(item.code?.trim()));
  };

  // Dibujar la tarjeta eQSL en el canvas HTML5 con máxima calidad (1200x750)
  const renderCard = (): Promise<void> => new Promise((resolve) => {
    if (!qso || !canvasRef.current) { resolve(); return; }
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) { resolve(); return; }

    const width = 1200;
    const height = 750;
    canvas.width = width;
    canvas.height = height;

    const drawCardContent = () => {
      // Franja inferior blanca: primero identifica ambos corresponsales y luego los datos técnicos.
      const activityReferences = getEffectiveActivityReferences();
      // Reservar espacio suficiente para identificar la actividad, el lugar y el código
      // en líneas independientes dentro de la imagen final de la eQSL.
      const footerH = activityReferences.length ? 205 + Math.max(0, activityReferences.length - 1) * 58 : 150;
      const footerY = height - footerH;

      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, footerY, width, footerH);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#111111';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText('ESTACIÓN QUE ENVÍA', width * 0.25, footerY + 17, width * 0.48);
      ctx.fillText('ESTACIÓN QUE RECIBE', width * 0.75, footerY + 17, width * 0.48);
      ctx.font = 'bold 21px monospace';
      ctx.fillText(cardSenderCallsign || 'NO INDICADA', width * 0.25, footerY + 40, width * 0.48);
      ctx.fillText(qso.callsign || 'NO INDICADA', width * 0.75, footerY + 40, width * 0.48);
      ctx.strokeStyle = '#d1d5db';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(width / 2, footerY + 7);
      ctx.lineTo(width / 2, footerY + 48);
      ctx.stroke();

      const cols = [
        { label: 'FECHA (UTC)', val: qso.date },
        { label: 'HORA (UTC)', val: `${qso.time} UTC` },
        { label: 'BANDA / FREQ', val: `${qso.band} (${qso.frequency} MHz)` },
        { label: 'MODO', val: qso.mode?.trim().toUpperCase() === 'VOI' ? 'DIGITALVOICE' : qso.mode },
        { label: 'RST ENVIADA / REC.', val: `${qso.rstSent || '59'} / ${qso.rstRcvd || '59'}` },
      ];

      const colWidth = width / cols.length;
      cols.forEach((col, idx) => {
        const cx = idx * colWidth + colWidth / 2;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#111111';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(col.label, cx, footerY + 72, colWidth - 12);
        ctx.font = 'bold 17px monospace';
        ctx.fillText(col.val, cx, footerY + 101, colWidth - 12);

        if (idx < cols.length - 1) {
          ctx.strokeStyle = '#d1d5db';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo((idx + 1) * colWidth, footerY + 58);
          ctx.lineTo((idx + 1) * colWidth, footerY + 119);
          ctx.stroke();
        }
      });

      activityReferences.forEach((activity, index) => {
        const activityY = footerY + 145 + index * 58;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#0f766e';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText(`TIPO DE ACTIVIDAD: ${activity.label}`, width / 2, activityY, width - 32);
        ctx.fillStyle = '#111827';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText(`LUGAR: ${activity.name?.trim() || 'NO INDICADO'}`, width / 2, activityY + 18, width - 32);
        ctx.fillStyle = '#0f766e';
        ctx.font = 'bold 14px monospace';
        ctx.fillText(`REFERENCIA: ${activity.code}`, width / 2, activityY + 36, width - 32);
      });
      // Marca de agua obligatoria, discreta, en la esquina inferior derecha.
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillStyle = '#000000';
      ctx.fillText('LogBook eQSL EXPRESS', width - 12, height - 5);
      ctx.restore();
    };

    if (customBgImage) {
      const img = new Image();
      img.onload = () => {
        // Dibujar imagen cubriendo el canvas respetando proporción
        const scale = Math.max(width / img.width, height / img.height) * (1 + imageZoom / 100);
        const scaledWidth = img.width * scale;
        const scaledHeight = img.height * scale;
        // Los controles permiten desplazar la foto dentro del recorte sin deformarla.
        const x = (width - scaledWidth) / 2 + ((width - scaledWidth) / 2) * (imagePositionX / 100);
        const y = (height - scaledHeight) / 2 + ((height - scaledHeight) / 2) * (imagePositionY / 100);
        ctx.drawImage(img, x, y, img.width * scale, img.height * scale);

        // La imagen elegida se conserva limpia, sin oscurecerla ni añadir marcos.

        drawCardContent();
        resolve();
      };
      img.onerror = () => resolve();
      img.src = customBgImage;
    } else {
      // Plantillas temáticas: 19 motivos de radioafición.
      const selectedTheme = EQSL_THEMES.find((item) => item.id === theme) || EQSL_THEMES[0];
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, selectedTheme.start);
      grad.addColorStop(0.52, selectedTheme.mid);
      grad.addColorStop(1, selectedTheme.end);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Ondas decorativas y símbolo asociado al motivo elegido.
      ctx.save();
      ctx.globalAlpha = 0.18;
      ctx.strokeStyle = selectedTheme.accent;
      ctx.lineWidth = 3;
      for (let ring = 0; ring < 5; ring++) {
        ctx.beginPath();
        ctx.ellipse(width - 180, 150, 90 + ring * 45, 38 + ring * 25, -0.25, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = selectedTheme.accent;
      ctx.font = 'bold 88px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(selectedTheme.motif, 70, 150);
      ctx.restore();

      ctx.strokeStyle = selectedTheme.accent;
      ctx.lineWidth = 6;
      ctx.strokeRect(30, 30, width - 60, height - 60);
      ctx.strokeStyle = selectedTheme.accent + '66';
      ctx.lineWidth = 2;
      ctx.strokeRect(42, 42, width - 84, height - 84);

      drawCardContent();
      resolve();
    }
  });

  useEffect(() => {
    // Cada QSO nuevo empieza con el botón eQSL POST disponible.
    setEqslPostSent(false);
    setEqslPostSending(false);
  }, [isOpen, qso?.id, qso?.callsign, qso?.date, qso?.time]);

  useEffect(() => {
    if (isOpen && qso) {
      // La firma predeterminada siempre usa la SD del usuario actual, no una firma antigua guardada.
      const currentSignature = `73 cordiales de ${cardSenderCallsign}`.slice(0, 30);
      setSignatureText(currentSignature);
      localStorage.setItem('eqsl_signature_text', currentSignature);
      // Restaurar el diseño anclado: no cambiarlo automáticamente al abrir otro QSO.
      setTheme(localStorage.getItem('eqsl_theme') || 'navy');
      setCustomBgImage(localStorage.getItem('eqsl_custom_bg') || null);
      try { setGalleryImages(JSON.parse(localStorage.getItem('eqsl_gallery_images') || '[]')); } catch { setGalleryImages([]); }
    }
  }, [isOpen, qso]);

  useEffect(() => {
    if (isOpen && qso) {
      const timer = window.setTimeout(() => { void renderCard(); }, 50);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, qso, theme, customBgImage, imagePositionX, imagePositionY, imageZoom, signatureText, signatureEnabled]);

  if (!isOpen || !qso) return null;

  // Enlace para que el corresponsal que reciba el mensaje pueda responder con su propia eQSL
  const getReplyUrl = () => {
    const origin = window.location.origin;
    // El enlace de respuesta solo lleva los datos necesarios del QSO; nunca expone correo ni teléfono.
    const params = new URLSearchParams({
      reply_to: cardSenderCallsign,
      to_call: qso.callsign,
      date: qso.date,
      time: qso.time,
      band: qso.band,
      freq: qso.frequency,
      mode: qso.mode?.trim().toUpperCase() === 'VOI' ? 'DIGITALVOICE' : qso.mode,
      rst: qso.rstSent || '59',
    });
    return `${origin}/?${params.toString()}`;
  };

  const getShareInvitation = () => {
    const lang = resolveShareLanguage(shareLanguage, qso.callsign);
    const copy: Record<string, [string, string]> = {
      es: ['HAY UNA eQSL para ti. Responde de manera rápida y gratuita en eQSL EXPRESS.', 'Abre la tarjeta y pulsa el botón para responder:'],
      en: ['YOU HAVE AN eQSL! Reply quickly and free with eQSL EXPRESS.', 'Open the card and tap the button to reply:'],
      pt: ['VOCÊ TEM UMA eQSL! Responda de forma rápida e gratuita com eQSL EXPRESS.', 'Abra o cartão e toque no botão para responder:'],
      'pt-br': ['VOCÊ RECEBEU UMA eQSL! Responda de forma rápida e gratuita pelo eQSL EXPRESS.', 'Abra o cartão e toque no botão para responder:'],
      fr: ['VOUS AVEZ REÇU UNE eQSL ! Répondez rapidement et gratuitement avec eQSL EXPRESS.', 'Ouvrez la carte et appuyez sur le bouton pour répondre :'],
      de: ['DU HAST EINE eQSL! Antworte schnell und kostenlos mit eQSL EXPRESS.', 'Öffne die Karte und tippe zum Antworten auf die Schaltfläche:'],
      it: ['HAI RICEVUTO UNA eQSL! Rispondi rapidamente e gratuitamente con eQSL EXPRESS.', 'Apri la cartolina e premi il pulsante per rispondere:'],
      nl: ['JE HEBT EEN eQSL! Reageer snel en gratis met eQSL EXPRESS.', 'Open de kaart en tik op de knop om te antwoorden:'],
      ru: ['ВЫ ПОЛУЧИЛИ eQSL! Ответьте быстро и бесплатно с eQSL EXPRESS.', 'Откройте карточку и нажмите кнопку ответа:'],
      ja: ['eQSLが届きました！eQSL EXPRESSで素早く無料で返信できます。', 'カードを開き、返信ボタンを押してください：'],
      zh: ['您收到了一张 eQSL！使用 eQSL EXPRESS 即可快速免费回复。', '打开卡片并点击回复按钮：'],
      pl: ['MASZ eQSL! Odpowiedz szybko i bezpłatnie dzięki eQSL EXPRESS.', 'Otwórz kartę i naciśnij przycisk odpowiedzi:'],
      sv: ['DU HAR FÅTT EN eQSL! Svara snabbt och gratis med eQSL EXPRESS.', 'Öppna kortet och tryck på svarsknappen:'],
      no: ['DU HAR FÅTT EN eQSL! Svar raskt og gratis med eQSL EXPRESS.', 'Åpne kortet og trykk på svarknappen:'],
      da: ['DU HAR MODTAGET EN eQSL! Svar hurtigt og gratis med eQSL EXPRESS.', 'Åbn kortet, og tryk på svarknappen:'],
      fi: ['SAIT eQSL-KORTIN! Vastaa nopeasti ja maksutta eQSL EXPRESSillä.', 'Avaa kortti ja paina vastauspainiketta:'],
      cs: ['DOSTALI JSTE eQSL! Odpovězte rychle a zdarma s eQSL EXPRESS.', 'Otevřete kartu a stiskněte tlačítko odpovědi:'],
      sk: ['DOSTALI STE eQSL! Odpovedzte rýchlo a zadarmo s eQSL EXPRESS.', 'Otvorte kartu a stlačte tlačidlo odpovede:'],
      hu: ['eQSL-T KAPTÁL! Válaszolj gyorsan és ingyen az eQSL EXPRESS segítségével.', 'Nyisd meg a kártyát, és koppints a válasz gombra:'],
      ro: ['AI PRIMIT O eQSL! Răspundeți rapid și gratuit cu eQSL EXPRESS.', 'Deschideți cardul și apăsați butonul de răspuns:'],
      tr: ['BİR eQSL ALDINIZ! eQSL EXPRESS ile hızlı ve ücretsiz yanıt verin.', 'Kartı açın ve yanıtlamak için düğmeye dokunun:'],
      el: ['ΛΑΒΑΤΕ ΜΙΑ eQSL! Απαντήστε γρήγορα και δωρεάν με το eQSL EXPRESS.', 'Ανοίξτε την κάρτα και πατήστε το κουμπί απάντησης:'],
      uk: ['ВИ ОТРИМАЛИ eQSL! Відповідайте швидко й безкоштовно через eQSL EXPRESS.', 'Відкрийте картку й натисніть кнопку відповіді:'],
      hr: ['PRIMILI STE eQSL! Odgovorite brzo i besplatno uz eQSL EXPRESS.', 'Otvorite karticu i pritisnite gumb za odgovor:'],
      sr: ['DOBILI STE eQSL! Odgovorite brzo i besplatno uz eQSL EXPRESS.', 'Otvorite karticu i pritisnite dugme za odgovor:'],
      ca: ['HAS REBUT UNA eQSL! Respon ràpidament i gratuïtament amb eQSL EXPRESS.', 'Obre la targeta i prem el botó per respondre:'],
      ko: ['eQSL을 받았습니다! eQSL EXPRESS에서 빠르고 무료로 답장하세요.', '카드를 열고 답장 버튼을 누르세요:'],
      ar: ['لقد تلقيت بطاقة eQSL! يمكنك الرد بسرعة ومجانًا عبر eQSL EXPRESS.', 'افتح البطاقة واضغط على زر الرد:'],
      hi: ['आपको eQSL मिला है! eQSL EXPRESS से जल्दी और मुफ्त जवाब दें।', 'कार्ड खोलें और जवाब देने के लिए बटन दबाएँ:'],
      id: ['ANDA MENERIMA eQSL! Balas dengan cepat dan gratis melalui eQSL EXPRESS.', 'Buka kartu dan tekan tombol balas:'],
      th: ['คุณได้รับ eQSL แล้ว! ตอบกลับได้อย่างรวดเร็วและฟรีผ่าน eQSL EXPRESS', 'เปิดการ์ดแล้วแตะปุ่มตอบกลับ:'],
    };
    return copy[lang] || copy.en;
  };

  // Crear un enlace público corto. Los datos del QSO se guardan temporalmente en el servidor,
  // no se codifican dentro de la URL ni se incluyen datos privados de contacto.
  const getReceivedCardUrl = async (registerInAppInbox = false) => {
    // Confirmar primero el nombre oficial del lugar y luego renderizar la tarjeta.
    // Así nunca se comparte una eQSL LLOTA con el lugar vacío o inventado.
    await ensureOfficialLLOTAName();
    await renderCard();
    const cardData = {
      from: cardSenderCallsign,
      to: qso.callsign,
      date: qso.date,
      time: qso.time,
      band: qso.band,
      frequency: qso.frequency,
      mode: qso.mode?.trim().toUpperCase() === 'VOI' ? 'DIGITALVOICE' : qso.mode,
      rstSent: qso.rstSent || '59',
      rstRcvd: qso.rstRcvd || '59',
      qth: myQth,
      grid: myGrid,
      // Compartir la tarjeta ya renderizada: conserva imagen, recorte, posición y diseño exactos.
      imageDataUrl: canvasRef.current?.toDataURL('image/jpeg', 0.9) || '',
      ...(() => {
        const activities = getEffectiveActivityReferences();
        const llota = activities.find((item) => item.label === 'LLOTA');
        const sota = activities.find((item) => item.label === 'SOTA');
        const iota = activities.find((item) => item.label === 'IOTA');
        return {
          ...(llota?.code ? { llotaReference: llota.code, llotaReferenceName: llota.name || '' } : {}),
          ...(sota?.code ? { sotaReference: sota.code, sotaReferenceName: sota.name || '' } : {}),
          ...(iota?.code ? { iotaReference: iota.code, iotaReferenceName: iota.name || '' } : {}),
        };
      })(),
    };
    if (registerInAppInbox) {
      const identityCallsign = (localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase();
      if (!identityCallsign) {
        inboxDeliveryStatus.current = false;
        throw new Error('Primero guardá y verificá tu señal distintiva en el chat comunitario de este dispositivo.');
      }
      const job = await enqueueEqslDelivery(cardData, {
        from: String(cardData.from), senderIdentity: identityCallsign, to: String(cardData.to), isResponse: false,
        date: String(cardData.date), band: String(cardData.band), mode: String(cardData.mode),
        language: resolveShareLanguage(shareLanguage, qso.callsign),
      });
      inboxDeliveryStatus.current = navigator.onLine && await deliverEqslJob(job.id, true) ? true : 'queued';
      return '';
    }
    const response = await fetch('/api/eqsl-share', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...cardData, clientDeliveryId: qso.id }),
    });
    const result = await response.json();
    if (!response.ok || !result.id) throw new Error(result.error || 'No se pudo crear el enlace corto de la eQSL.');
    return `${window.location.origin}/?e=${encodeURIComponent(result.id)}`;
  };

  const returnToHome = () => {
    window.history.replaceState({}, '', '/');
    onClose();
  };

  const handleSendEQSLPost = async () => {
    if (eqslPostSent || eqslPostSending || !isQsoValidForEQSL()) return;
    setEqslPostSending(true);
    try {
      const identityToken = (localStorage.getItem('community_chat_identity_token') || '').trim();
      if (!identityToken) throw new Error('No se pudo verificar el registro del corresponsal. Volvé a validar tu indicativo.');
      const recipientCheck = await fetch(`/api/directory?action=check&callsign=${encodeURIComponent(String(qso.callsign || '').trim().toUpperCase())}`, {
        method: 'GET', cache: 'no-store', headers: { 'x-identity-token': identityToken },
      });
      const recipientResult = recipientCheck.ok ? await recipientCheck.json() : null;
      if (recipientResult?.registered !== true) {
        throw new Error('El usuario no está registrado en la app. No se envió la eQSL POST.');
      }
      await getReceivedCardUrl(true);
      if (inboxDeliveryStatus.current === true || inboxDeliveryStatus.current === 'queued') {
        onMarkSent?.({ ...qso, qslSent: true });
      }
      if (inboxDeliveryStatus.current === true) {
        // Un envío eQSL POST entregado también habilita el contacto en LIVE SPOT.
        await publishQsoSpot(qso);
        // Confirmación visual en el propio botón: sin cartel y sin segundo envío del mismo QSO.
        setEqslPostSent(true);
        returnToHome();
      } else if (inboxDeliveryStatus.current === 'queued') {
        window.alert(navigator.onLine ? 'La eQSL quedó guardada. El envío automático no pudo confirmarse; autorizá el reintento desde el aviso de eQSL pendientes.' : 'La eQSL quedó guardada en este dispositivo. Se enviará al recuperar la conexión.');
        returnToHome();
      } else if (inboxDeliveryStatus.current === false) {
        window.alert('No se pudo entregar al buzón. Podés usar WhatsApp, Telegram o correo como alternativa.');
      } else {
        window.alert('Para usar eQSL POST, primero guardá y verificá tu señal distintiva en el chat comunitario de este dispositivo.');
      }
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'No se pudo enviar la eQSL al buzón.');
    } finally {
      setEqslPostSending(false);
    }
  };

  // Descargar archivo PNG
  const handleDownloadPNG = () => {
    if (!isQsoValidForEQSL() || !canvasRef.current) return;
    const link = document.createElement('a');
    link.download = `eQSL_${myCallsign}_${qso.callsign}_${qso.date}.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  // Registra la estación que inicia una acción eQSL. No afirma que el proveedor externo haya entregado el mensaje.
  const trackEQSLActivity = () => {
    const callsign = String(myCallsign || '').trim().toUpperCase();
    if (!callsign) return;
    fetch('/api/directory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'activity', callsign }),
    }).catch(() => {});
  };

  // Guardar los datos introducidos en la pantalla de envío, solo en la libreta privada local.
  // PRIORIDAD 1: Compartir por WhatsApp con firma dinámica y link de respuesta eQSL
  const handleShareWhatsApp = async () => {
    if (!qso) return;
    trackEQSLActivity();
    let receivedCardLink = '';
    try {
      receivedCardLink = await getReceivedCardUrl();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'No se pudo crear el enlace corto. Intentá nuevamente.');
      return;
    }
    const [invitation, openInstruction] = getShareInvitation();
    const message = `📻 ${invitation} (${myCallsign}).\n${openInstruction} ${receivedCardLink}`;
    const canvas = canvasRef.current;
    if (canvas && typeof navigator.share === 'function' && typeof File !== 'undefined') {
      try {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (blob) {
          const imageFile = new File([blob], `eQSL_${myCallsign}_${qso.callsign}.png`, { type: 'image/png' });
          if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [imageFile] })) {
            await navigator.share({ files: [imageFile], title: 'Tarjeta eQSL', text: message });
            onMarkSent?.({ ...qso, qslSent: true });
            requestChatInvitation('send');
            returnToHome();
            return;
          }
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
    onMarkSent?.({ ...qso, qslSent: true });
    requestChatInvitation('send');
    returnToHome();
  };


  // Compartir por TikTok: únicamente la imagen eQSL y el enlace público de la tarjeta.
  const handleShareTikTok = async () => {
    if (!isQsoValidForEQSL() || !canvasRef.current) return;
    trackEQSLActivity();

    let receivedCardLink = '';
    try {
      receivedCardLink = await getReceivedCardUrl();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'No se pudo crear el enlace corto. Intentá nuevamente.');
      return;
    }

    const blob = await new Promise<Blob | null>((resolve) => canvasRef.current?.toBlob(resolve, 'image/png'));
    if (!blob) {
      window.alert('No se pudo preparar la imagen eQSL. Intentá nuevamente.');
      return;
    }

    const imageFile = new File([blob], `eQSL_${myCallsign}_${qso.callsign}.png`, { type: 'image/png' });
    if (typeof navigator.share === 'function' &&
        (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [imageFile] }))) {
      try {
        // El único texto compartido es el enlace de la app; no se agrega ningún mensaje.
        await navigator.share({ files: [imageFile], text: receivedCardLink });
        onMarkSent?.({ ...qso, qslSent: true });
        returnToHome();
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }

    // Alternativa para navegadores sin compartir archivos: descargar la eQSL y copiar solo el enlace.
    try {
      await navigator.clipboard.writeText(receivedCardLink);
    } catch {
      window.prompt('Copiá el enlace de la eQSL:', receivedCardLink);
    }
    const downloadLink = document.createElement('a');
    downloadLink.download = imageFile.name;
    downloadLink.href = URL.createObjectURL(blob);
    downloadLink.click();
    window.setTimeout(() => URL.revokeObjectURL(downloadLink.href), 15000);
    window.open('https://www.tiktok.com/', '_blank', 'noopener,noreferrer');
    onMarkSent?.({ ...qso, qslSent: true });
    window.alert('La eQSL se descargó y el enlace quedó copiado. En TikTok, adjuntá la imagen y pegá únicamente el enlace.');
    returnToHome();
  };

  const handleShareTelegram = async () => {
    if (!isQsoValidForEQSL()) return;
    trackEQSLActivity();
    let receivedCardLink = '';
    try {
      receivedCardLink = await getReceivedCardUrl();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'No se pudo crear el enlace corto. Intentá nuevamente.');
      return;
    }
    const [invitation, openInstruction] = getShareInvitation();
    const text = `📻 ${invitation} (${myCallsign}).\n${openInstruction} ${receivedCardLink}`;
    const url = 'https://t.me/share/url?url=' + encodeURIComponent(receivedCardLink) + '&text=' + encodeURIComponent(text);
    window.open(url, '_blank', 'noopener,noreferrer');
    onMarkSent?.({ ...qso, qslSent: true });
    requestChatInvitation('send');
    returnToHome();
  };

  const handleSendEmail = async () => {
    if (!isQsoValidForEQSL()) return;
    let targetEmail = String(qrzEmailOverride || qso.email || '').trim();
    const senderIdentityToken = localStorage.getItem('community_chat_identity_token') || '';
    const senderCallsign = String(myCallsign || '').trim().toUpperCase();
    const recipientCallsign = String(qso.callsign || '').trim().toUpperCase();
    if (!targetEmail && supabase && senderIdentityToken && senderCallsign && recipientCallsign) {
      try {
        const { data } = await supabase.rpc('lookup_community_eqsl_email', {
          p_callsign: senderCallsign, p_token: senderIdentityToken, p_target_callsign: recipientCallsign,
        });
        if (data?.ok && typeof data.email === 'string') targetEmail = data.email.trim();
      } catch { /* Si el directorio no responde, se solicita el correo manualmente. */ }
    }

    // En el Libro de guardia el correo puede no haberse cargado al registrar
    // el QSO. No dejar el botón sin respuesta: pedir el destinatario y validar.
    if (origin === 'guardia' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      const enteredEmail = window.prompt('Ingresá el correo electrónico del corresponsal para preparar la eQSL:', targetEmail);
      if (enteredEmail === null) return;
      targetEmail = enteredEmail.trim();
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      window.alert('Ingresá una dirección de correo válida para enviar la eQSL.');
      return;
    }

    // El recorrido del Libro de guardia abre el cliente de correo directamente
    // desde esta pestaña después de generar el enlace; evita una pestaña about:blank
    // que en algunos navegadores móviles queda detenida y parece bloquear el envío.
    if (origin === 'guardia') {
      trackEQSLActivity();
      let receivedCardLink = '';
      try {
        receivedCardLink = await getReceivedCardUrl();
      } catch (error) {
        window.alert(error instanceof Error ? error.message : 'No se pudo crear el enlace corto. Intentá nuevamente.');
        return;
      }
      const subject = encodeURIComponent(`eQSL de ${myCallsign}`);
      const qsoDetails = `QSO: ${qso.callsign} · Fecha: ${qso.date} · Hora: ${qso.time} UTC · Banda: ${qso.band} · Frecuencia: ${qso.frequency} MHz · Modo: ${qso.mode} · RST: ${qso.rstSent || '59'}/${qso.rstRcvd || '59'}`;
      const body = encodeURIComponent(
        `📻 ${getShareInvitation()[0]} (${myCallsign}).\n${qsoDetails}\n${getShareInvitation()[1]} ${receivedCardLink}`
      );
      if (supabase && senderIdentityToken) {
        try { await supabase.rpc('record_community_eqsl_recipient_email', { p_sender_callsign: senderCallsign, p_token: senderIdentityToken, p_recipient_callsign: recipientCallsign, p_email: targetEmail }); } catch { /* El borrador de correo sigue disponible si el directorio no responde. */ }
      }
      requestChatInvitation('send');
      window.location.href = `mailto:${encodeURIComponent(targetEmail)}?subject=${subject}&body=${body}`;
      // Registrar el envío iniciado desde el Libro de Guardia en el mismo QSO.
      onMarkSent?.({ ...qso, email: targetEmail, qslSent: true });
      returnToHome();
      return;
    }

    // Mantener el mismo registro de estado para el envío iniciado desde Archivo de log.
    const mailWindow = window.open('about:blank', '_blank');
    trackEQSLActivity();
    let receivedCardLink = '';
    try {
      receivedCardLink = await getReceivedCardUrl();
    } catch (error) {
      if (mailWindow && !mailWindow.closed) mailWindow.close();
      window.alert(error instanceof Error ? error.message : 'No se pudo crear el enlace corto. Intentá nuevamente.');
      return;
    }
    const subject = encodeURIComponent(`eQSL de ${myCallsign}`);
    const body = encodeURIComponent(
      `📻 ${getShareInvitation()[0]} (${myCallsign}).\n${getShareInvitation()[1]} ${receivedCardLink}`
    );
    const mailto = `mailto:${encodeURIComponent(targetEmail)}?subject=${subject}&body=${body}`;
    if (supabase && senderIdentityToken) {
      try { await supabase.rpc('record_community_eqsl_recipient_email', { p_sender_callsign: senderCallsign, p_token: senderIdentityToken, p_recipient_callsign: recipientCallsign, p_email: targetEmail }); } catch { /* El borrador de correo sigue disponible si el directorio no responde. */ }
    }
    requestChatInvitation('send');
    if (mailWindow && !mailWindow.closed) mailWindow.location.href = mailto;
    else window.location.href = mailto;
    // Mantener sincronizado el estado del QSO al iniciar el envío por correo.
    onMarkSent?.({ ...qso, email: targetEmail, qslSent: true });
    returnToHome();
  };

  const isQsoValidForEQSL = () => Boolean(qso);
  const frequencyMHz = Number.parseFloat(String(qso?.frequency || '').replace(',', '.'));
  const isElevenMetersQSO = /11\\s?m|11\\s?metros|\\bcb\\b/i.test(String(qso?.band || '')) ||
    (Number.isFinite(frequencyMHz) && frequencyMHz >= 26.965 && frequencyMHz <= 27.999);

  return (
    <div className="fixed inset-0 z-[210] flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-xs overflow-y-auto">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-4xl w-full p-5 sm:p-6 shadow-2xl text-slate-100 my-auto">
        {/* Cabecera del modal */}
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-amber-500/10 text-amber-400 rounded-lg">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">
                Tarjeta eQSL Express · {qso.callsign}
              </h2>
              <p className="text-xs text-slate-400">
                Generador de tarjeta gráfica con foto personalizada y opción de respuesta recíproca
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Cerrar */}

            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {!isElevenMetersQSO && <button
          type="button"
          onClick={() => { setTqslGuideStep(0); setShowTqslGuide(true); }}
          className="mb-4 flex w-full items-center justify-center gap-2 rounded-xl border-2 border-cyan-400 bg-cyan-950 px-4 py-3.5 text-center text-sm font-extrabold leading-5 text-cyan-100 shadow-lg hover:bg-cyan-900"
        >
          CERTIFICADO PERSONAL LoTW / TQSL · SOLICITAR CON ARRL
        </button>}
        {/* Galería unificada: diseños incluidos en la app y fotos subidas por el usuario. */}
        <div className="mb-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-200">Diseños eQSL predeterminados</p>
            <span className="text-[10px] text-slate-500">{EQSL_THEMES.length + galleryImages.length} diseños</span>
          </div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/80 p-2">
            <p className="text-[11px] text-slate-300">Todas las fotos que cargues aparecerán en esta galería. Cargar una foto no la ancla automáticamente.</p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleImageUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => {
                if (fileInputRef.current) {
                  fileInputRef.current.value = '';
                  fileInputRef.current.click();
                }
              }}
              className="inline-flex shrink-0 items-center gap-1.5 px-3 py-2 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 font-medium rounded-lg border border-amber-500/30 transition-colors cursor-pointer"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              Añadir fotos de galería
            </button>
          </div>
          <div className="mb-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {EQSL_THEMES.map((item) => {
              const selected = !customBgImage && theme === item.id;
              return (
                <button key={item.id} type="button" onClick={() => handleThemeChange(item.id)} className={`relative overflow-hidden rounded-lg border text-left transition ${selected ? 'border-amber-400 ring-2 ring-amber-400/60' : 'border-slate-700 hover:border-slate-500'}`} title={`Seleccionar ${item.name} para enviar`}>
                  <span className="flex h-24 flex-col items-center justify-center gap-1" style={{ background: `linear-gradient(135deg, ${item.start}, ${item.mid}, ${item.end})` }}>
                    <span className="text-3xl" style={{ color: item.accent }}>{item.motif}</span>
                    <span className="text-[10px] font-bold text-white">{item.name}</span>
                  </span>
                  {selected && <span className="block bg-amber-400 px-2 py-1 text-center text-[10px] font-black text-slate-950">⚓ ANCLADA PARA ENVIAR</span>}
                </button>
              );
            })}
          </div>
          <p className="mb-2 text-[11px] text-slate-400">Fotos guardadas de tu galería</p>
          {galleryImages.length === 0 ? (
            <p className="text-xs text-slate-400">Podés cargar varias imágenes juntas. Aparecerán aquí como diseños disponibles; elegí “Anclar” en la que quieras usar para enviar.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {galleryImages.map((item) => {
                const selected = customBgImage === item.dataUrl;
                return (
                  <div key={item.id} className={`overflow-hidden rounded-lg border ${selected ? 'border-amber-400 ring-2 ring-amber-400/50' : 'border-slate-700'}`}>
                    <div className="block w-full text-left" title={item.name}>
                      <img src={item.dataUrl} alt={item.name} className="h-24 w-full object-cover" />
                      <span className="block truncate px-2 pt-1 text-[10px] text-slate-200">{item.name}</span>
                    </div>
                    <div className="flex items-center justify-between gap-1 border-t border-slate-800 p-1.5">
                      <button type="button" onClick={() => handleSelectGalleryImage(item.dataUrl, item.name)} className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-bold ${selected ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-amber-300 hover:bg-slate-700'}`} title="Anclar esta imagen para enviar">
                        <Anchor className="h-3 w-3" /> {selected ? 'Anclada' : 'Anclar'}
                      </button>
                      <button type="button" onClick={() => handleDeleteGalleryImage(item.id)} className="rounded-md px-1.5 py-1 text-[10px] text-rose-300 hover:bg-rose-950/50" title="Eliminar imagen">
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                    {selected && <span className="block bg-amber-400/10 px-2 pb-1.5 text-[10px] font-semibold text-amber-300">⚓ ANCLADA PARA ENVIAR</span>}
                  </div>
                );
              })}
            </div>
          )}
          {themeNotice && <p className="mt-2 text-[11px] text-amber-300">{themeNotice}</p>}
        </div>







        {/* Configuración de firma personalizada por usuario. */}
        <div className="mb-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2">
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <input
              type="checkbox"
              checked={signatureEnabled}
              onChange={(e) => {
                const enabled = e.target.checked;
                setSignatureEnabled(enabled);
                localStorage.setItem('eqsl_signature_enabled', String(enabled));
              }}
              className="h-4 w-4 accent-amber-400"
            />
            Firma activa en la tarjeta
          </label>
          <label htmlFor="eqsl-signature-text" className="block text-xs text-slate-400">Texto de firma (máximo 30 caracteres)</label>
          <input
            id="eqsl-signature-text"
            type="text"
            maxLength={30}
            value={signatureText}
            onChange={(e) => {
              const value = e.target.value.slice(0, 30);
              setSignatureText(value);
              localStorage.setItem('eqsl_signature_text', value);
            }}
            placeholder="Ej. 73 cordiales de LU1TSB"
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
          />
          <p className="text-[11px] text-slate-500">La firma se guarda en este dispositivo. La tarjeta conserva la imagen y el diseño elegidos e incluye la marca de agua obligatoria LogBook eQSL EXPRESS.</p>
        </div>

        {/* Vista previa Canvas */}
        <div
          className={`relative w-full rounded-xl overflow-hidden border border-slate-800 bg-slate-950 shadow-inner flex items-center justify-center p-2 mb-4 ${customBgImage ? 'touch-none cursor-grab active:cursor-grabbing' : ''}`}
          onPointerDown={handleImagePointerDown}
          onPointerMove={handleImagePointerMove}
          onPointerUp={handleImagePointerUp}
          onPointerCancel={handleImagePointerUp}
        >
          <canvas ref={canvasRef} className="w-full h-auto max-h-[440px] object-contain rounded-lg shadow-2xl pointer-events-none" />
          {customBgImage && <span className="absolute bottom-3 left-3 rounded-md bg-black/65 px-2 py-1 text-[11px] text-white pointer-events-none">Arrastrá para mover · pellizcá para ampliar o reducir</span>}
        </div>
        {getEffectiveActivityReferences().length > 0 && <div className="mb-4 rounded-xl border border-teal-500/50 bg-teal-950/40 p-3">
          <p className="mb-2 text-xs font-extrabold uppercase tracking-wider text-teal-200">Datos de actividad incluidos en la eQSL</p>
          {getEffectiveActivityReferences().map((item) => <div key={item.label} className="space-y-0.5 text-sm text-white">
            <p><strong className="text-teal-200">TIPO DE ACTIVIDAD:</strong> {item.label}</p>
            <p><strong className="text-teal-200">NOMBRE DEL LUGAR:</strong> {item.name?.trim() || 'NO INDICADO EN EL CATÁLOGO'}</p>
            <p><strong className="text-teal-200">REFERENCIA:</strong> {item.code}</p>
          </div>)}
        </div>}

        {/* Destinatario y opción de respuesta */}
        <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="text-xs text-slate-300 space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-slate-400">Destinatario:</span>
              <strong className="text-amber-300 font-mono text-sm">{qso.callsign}</strong>
            </div>
            {origin === 'guardia' && <div className="mt-2 space-y-2">
              <a href={'https://www.qrz.com/db/' + encodeURIComponent(qso.callsign.trim().toUpperCase())} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300 hover:text-amber-200">
                <ExternalLink className="h-3.5 w-3.5" /> ABRIR PERFIL EN QRZ
              </a>
              <button type="button" onClick={pasteQrzEmail} className="block w-full rounded-lg border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs font-extrabold text-amber-200 hover:bg-amber-900/60">PEGAR EMAIL COPIADO DE QRZ</button>
              {qrzEmailOverride && <p className="text-[11px] text-emerald-300">Correo QRZ: {qrzEmailOverride}</p>}
              {qrzClipboardStatus && <p role="status" className="text-[11px] leading-4 text-slate-300">{qrzClipboardStatus}</p>}
            </div>}
          </div>

          <div className="flex items-center gap-2">


          </div>
        </div>

        {!(origin === 'archivo' && deliveryMethod) && <ShareLanguageSelector value={shareLanguage} onChange={setShareLanguage} recipientCallsign={qso.callsign} />}
        {/* Botones de acción principales */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
          <div className="text-xs text-slate-400">
            Firma: <span className="text-amber-300 font-semibold">{signatureEnabled ? (signatureText || 'sin texto') : 'desactivada'}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {origin === 'archivo' && deliveryMethod ? (
              <button
                type="button"
                onClick={() => {
                  if (deliveryMethod === 'email') void handleSendEmail();
                  else if (deliveryMethod === 'whatsapp') void handleShareWhatsApp();
                  else if (deliveryMethod === 'telegram') void handleShareTelegram();
                  else if (deliveryMethod === 'tiktok') void handleShareTikTok();
                  else if (deliveryMethod === 'eqsl_post') void handleSendEQSLPost();
                }}
                className="eqsl-send-attention inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-6 py-4 text-base font-extrabold text-white shadow-lg hover:bg-emerald-400 animate-pulse"
              >
                <span aria-hidden="true">👉</span> ENVIAR eQSL
              </button>
            ) : (
              <>
                <button type="button" onClick={handleSendEQSLPost} disabled={eqslPostSent || eqslPostSending} className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg shadow-sm transition-colors ${eqslPostSent ? 'bg-red-600 text-white cursor-not-allowed' : eqslPostSending ? 'bg-amber-300 text-slate-950 cursor-wait' : 'bg-amber-400 hover:bg-amber-300 text-slate-950 cursor-pointer'}`}><Mail className="w-4 h-4" /> {eqslPostSent ? 'eQSL ENVIADA' : eqslPostSending ? 'ENVIANDO…' : 'eQSL POST'}</button>
                <button type="button" onClick={handleDownloadPNG} className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold rounded-lg border border-slate-700 transition-colors cursor-pointer"><Download className="w-4 h-4 text-amber-400" /> Descargar PNG</button>
                <button type="button" onClick={handleSendEmail} className="inline-flex items-center gap-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors cursor-pointer"><Mail className="w-4 h-4" /> Enviar por Email</button>
                <button type="button" onClick={handleShareTelegram} className="inline-flex items-center gap-1.5 px-4 py-2 bg-sky-700 hover:bg-sky-600 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors cursor-pointer"><MessageSquare className="w-4 h-4" /> Telegram</button>
                <button type="button" onClick={handleShareTikTok} className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors cursor-pointer"><Music2 className="w-4 h-4" /> TikTok</button>
                <button type="button" onClick={handleShareWhatsApp} className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors cursor-pointer"><Share2 className="w-4 h-4" /> WhatsApp</button>
              </>
            )}
          </div>
        </div>
        {showTqslGuide && (
          <div className="fixed inset-0 z-[240] flex items-center justify-center bg-black/90 p-4" role="dialog" aria-modal="true" aria-label="Asistente para solicitar certificado LoTW">
            <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-cyan-400/50 bg-slate-950 p-5 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div><p className="text-xs font-bold uppercase tracking-wider text-cyan-300">LogBook eQSL EXPRESS · LoTW</p><h3 className="mt-1 text-lg font-extrabold text-white">Asistente para tu certificado personal TQSL</h3><p className="mt-1 text-xs text-slate-400">Paso {tqslGuideStep + 1} de 4</p></div>
                <button type="button" onClick={() => setShowTqslGuide(false)} className="rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-800" aria-label="Cerrar asistente">✕</button>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-cyan-400 transition-all" style={{width: ((tqslGuideStep + 1) * 25) + '%'}} /></div>
              {tqslGuideStep === 0 && <section className="mt-4 space-y-3 text-sm leading-6 text-slate-200">
                <h4 className="text-base font-bold text-white">1. Descargá TQSL desde ARRL</h4>
                <p>Instalá el programa gratuito TrustedQSL (TQSL) en una computadora Windows, macOS o Linux. Este trámite no se completa solamente desde el navegador del teléfono.</p>
                <a href="https://www.arrl.org/tqsl-download" target="_blank" rel="noopener noreferrer" className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-700 px-4 py-3 font-bold text-white hover:bg-cyan-600">DESCARGAR TQSL DESDE ARRL <ExternalLink className="h-4 w-4" /></a>
              </section>}
              {tqslGuideStep === 1 && <section className="mt-4 space-y-3 text-sm leading-6 text-slate-200">
                <h4 className="text-base font-bold text-white">2. Crear la solicitud de certificado</h4>
                <ol className="list-decimal space-y-2 pl-5"><li>Abrí TQSL Certificates.</li><li>Elegí <strong>Request New Callsign Certificate</strong>.</li><li>Ingresá tu indicativo, entidad DXCC, nombre legal, domicilio y correo.</li><li>Generá el archivo de solicitud TQ5 y conservá el archivo en ese equipo.</li></ol>
                <a href="https://lotw.arrl.org/lotw-help/addcertreq/?lang=en" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-semibold text-cyan-300 underline">Instrucciones oficiales <ExternalLink className="h-3.5 w-3.5" /></a>
              </section>}
              {tqslGuideStep === 2 && <section className="mt-4 space-y-3 text-sm leading-6 text-slate-200">
                <h4 className="text-base font-bold text-white">3. Verificar tu identidad ante ARRL</h4>
                <p>Para indicativos emitidos fuera de Estados Unidos, ARRL puede solicitar copia de tu licencia de radioaficionado y de otro documento oficial que acredite tu nombre y domicilio.</p>
                <p>La documentación se envía directamente a <a className="font-bold text-cyan-300 underline" href="mailto:LoTW-help@arrl.org">LoTW-help@arrl.org</a> o por los medios oficiales indicados por ARRL.</p>
                <p className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-3 text-emerald-100"><strong>Privacidad:</strong> LogBook no recibe ni almacena tus documentos. Se entregan directamente a ARRL.</p>
                <a href="https://lotw.arrl.org/lotw-help/authentication/?lang=en" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-semibold text-cyan-300 underline">Requisitos oficiales de identidad <ExternalLink className="h-3.5 w-3.5" /></a>
              </section>}
              {tqslGuideStep === 3 && <section className="mt-4 space-y-3 text-sm leading-6 text-slate-200">
                <h4 className="text-base font-bold text-white">4. Instalar y proteger tu certificado</h4>
                <p>Cuando ARRL apruebe la solicitud, recibirás instrucciones y el archivo TQ6. Importalo en TQSL desde el mismo equipo donde generaste el TQ5. Configurá tu Station Location y hacé una copia de seguridad protegida.</p>
                <p className="rounded-lg border border-cyan-500/40 bg-cyan-950/30 p-3 text-cyan-100">El certificado es personal. La clave privada debe permanecer bajo tu control y nunca debe compartirse con LogBook. La emisión y aprobación dependen exclusivamente de ARRL.</p>
                <a href="https://lotw.arrl.org/lotw-help/getting-started/?lang=en" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-semibold text-cyan-300 underline">Abrir guía oficial LoTW <ExternalLink className="h-3.5 w-3.5" /></a>
              </section>}
              <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-800 pt-4">
                <button type="button" onClick={() => setTqslGuideStep((step) => Math.max(0, step - 1))} disabled={tqslGuideStep === 0} className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-bold text-slate-200 disabled:opacity-30">Anterior</button>
                {tqslGuideStep < 3 ? <button type="button" onClick={() => setTqslGuideStep((step) => Math.min(3, step + 1))} className="rounded-lg bg-cyan-600 px-5 py-2 text-sm font-extrabold text-white hover:bg-cyan-500">Siguiente paso</button> : <button type="button" onClick={() => setShowTqslGuide(false)} className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-extrabold text-white hover:bg-emerald-500">Finalizar</button>}
              </div>
              <p className="mt-3 text-center text-[11px] text-slate-500">Asistente informativo. LogBook no emite certificados ni interviene en la verificación de ARRL.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
