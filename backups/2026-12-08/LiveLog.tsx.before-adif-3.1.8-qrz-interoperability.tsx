/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { QSO } from '../types';
import { getFirma, getUserCallsign } from '../services/qrzService';
import { flagForCallsign, is11MeterStationIdentifier } from '../services/callsignCountry';
import { resolveShareLanguage, translateShareText } from '../services/appLanguage';

import { InfoHelpButton } from './InfoHelpButton';
import { LogBookAssistant } from './LogBookAssistant';
import {
  Mail,
  Share2,
  Trash2,
  Send,
  Edit2,
  Check,
  Search,
  Download,
  Upload,
  Radio,
  ExternalLink,
  MessageSquare,
  Music2,
  Sparkles,
  FileText
} from 'lucide-react';

interface ContestLogRecord { id: string; name: string; type: string; finishedAt: string; stationCallsign?: string; stationType?: 'ham' | '11m'; updatedAt?: string; deletedAt?: string | null; config?: unknown; qsos?: QSO[]; }
interface LLOTAActivityLog { id: string; name: string; reference: string; activityType: string; startedAt: string; finishedAt: string; qsos: QSO[]; }

interface LiveLogProps {
  qsos: QSO[];
  contestLogs: ContestLogRecord[];
  llotaLogs: LLOTAActivityLog[];
  onUpdateQSO: (qso: QSO) => void;
  onDeleteQSO: (id: string) => void;
  onDeleteQSOs?: (ids: string[]) => void;
  onDeleteArchivedLog?: (kind: 'contest' | 'llota', id: string) => void;
  onOpenEQSL: (qso: QSO, method?: 'email' | 'whatsapp' | 'telegram' | 'tiktok' | 'eqsl_post') => void;
  onImportADIF: (newQsos: QSO[]) => void;
  onSendEQSLEmail?: (qso: QSO) => void;
}

export const LiveLog: React.FC<LiveLogProps> = ({
  qsos,
  contestLogs,
  llotaLogs,
  onUpdateQSO,
  onDeleteQSO,
  onDeleteQSOs,
  onDeleteArchivedLog,
  onOpenEQSL,
  onImportADIF,
  onSendEQSLEmail,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [editingQso, setEditingQso] = useState<QSO | null>(null);
  const [deliveryPickerQso, setDeliveryPickerQso] = useState<QSO | null>(null);
  const [exportPickerQso, setExportPickerQso] = useState<QSO | null>(null);
  const [deliveryEmail, setDeliveryEmail] = useState('');
  const [showMailFields, setShowMailFields] = useState(false);
  const [showTqslGuide, setShowTqslGuide] = useState(false);
  const [tqslGuideStep, setTqslGuideStep] = useState(0);
  const openDeliveryPicker = (qso: QSO) => { setDeliveryPickerQso(qso); setDeliveryEmail(qso.email || ''); setShowMailFields(false); };
  const chooseDeliveryMethod = (method: 'email' | 'whatsapp' | 'telegram' | 'tiktok' | 'eqsl_post') => {
    if (!deliveryPickerQso) return;
    if (method === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(deliveryEmail.trim())) return;
    onUpdateQSO({ ...deliveryPickerQso, eqslDeliveryMethod: method, ...(method === 'email' ? { email: deliveryEmail.trim() } : {}) });
    setDeliveryPickerQso(null);
  };


  const [selectedQsoIds, setSelectedQsoIds] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeLog, setActiveLog] = useState<'ham' | 'cb'>(() => is11MeterStationIdentifier(localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || '') ? 'cb' : 'ham');
  useEffect(() => {
    const onIdentityChanged = (event: Event) => {
      const next = String((event as CustomEvent<{ callsign?: string }>).detail?.callsign || '').trim().toUpperCase();
      setActiveLog(is11MeterStationIdentifier(next) ? 'cb' : 'ham');
      setSelectedContestLogId('');
      setSelectedLLOTAId('');
    };
    window.addEventListener('community-active-identity-changed', onIdentityChanged);
    return () => window.removeEventListener('community-active-identity-changed', onIdentityChanged);
  }, []);
  const [filterBand, setFilterBand] = useState('ALL');
  const [filterMode, setFilterMode] = useState('ALL');
  const [selectedContestLogId, setSelectedContestLogId] = useState('');
  const [selectedLLOTAId, setSelectedLLOTAId] = useState('');
  const selectedLLOTALog = llotaLogs.find(log => log.id === selectedLLOTAId);
  const [importCabrilloInputKey, setImportCabrilloInputKey] = useState(0);
  const displayMode = (mode?: string) => String(mode || '').trim().toUpperCase() === 'VOI' ? 'DIGITALVOICE' : (mode || '');
  const isCitizenBand = (q: QSO) => /^(11 metros|11m|27 ?mhz)$/i.test(String(q.band || '').trim()) || (() => { const f = Number(String(q.frequency || '').replace(',', '.')); return Number.isFinite(f) && f >= 26.965 && f <= 27.999; })();
  const hamQSOs = qsos.filter((q) => !q.llotaActivityId && !q.contestLogId && !q.contestLogName && !isCitizenBand(q));
  const cbQSOs = qsos.filter((q) => !q.llotaActivityId && !q.contestLogId && !q.contestLogName && isCitizenBand(q));
  const categoryQSOs = activeLog === 'cb' ? cbQSOs : hamQSOs;
  const activeContestType = activeLog === 'cb' ? '11m' : 'ham';
  const contestLogsForActive = contestLogs.filter((log) => (log.stationType || (log.qsos?.some((q) => isCitizenBand(q)) ? '11m' : 'ham')) === activeContestType);
  const selectedContestLog = contestLogsForActive.find((log) => log.id === selectedContestLogId);
  const getQsoContactName = (qso: QSO, log = selectedContestLog): string => {
    const directName = String(qso.name || '').trim();
    if (directName) return directName;
    const customFields = Array.isArray((log?.config as any)?.customFields) ? (log?.config as any).customFields : [];
    const nameField = customFields.find((field: any) => /nombre/i.test(String(field?.label || '')));
    return nameField ? String(qso.contestData?.[String(nameField.id)] || '').trim() : '';
  };
  const contestEditFields: Array<[string, string]> = selectedContestLog ? (() => {
    const config = (selectedContestLog.config || {}) as any;
    const coreFields: Array<[string, string]> = [
      ['callsign','Indicativo'],['stationCallsign','Mi indicativo'],['date','Fecha'],['time','Hora UTC'],
      ['band','Banda'],['frequency','Frecuencia MHz'],['mode','Modo'],['rstSent','RST enviado'],
      ['rstRcvd','RST recibido'],['country','País'],
    ];
    const fieldLabels: Record<string, [string, string]> = {
      name:['name','Nombre'],exchangeSent:['exchangeSent','Intercambio enviado'],
      exchangeReceived:['exchangeReceived','Intercambio recibido'],grid:['grid','Grid locator'],
      email:['email','Correo'],whatsapp:['whatsapp','WhatsApp'],whatsappRaw:['whatsappRaw','WhatsApp (formato original)'],
      whatsappUsername:['whatsappUsername','Usuario WhatsApp'],telegram:['telegram','Usuario Telegram'],
      notes:['notes','Notas'],province:['province','Provincia / estado / distrito'],
      cqZone:['cqZone','Zona CQ'],ituZone:['ituZone','Zona ITU'],power:['power','Potencia'],
      category:['category','Categoría'],iotaReference:['iotaReference','Referencia IOTA'],
      sotaReference:['sotaReference','Referencia SOTA'],
    };
    const configuredKeys = [...(Array.isArray(config.requiredQsoFields) ? config.requiredQsoFields : []),
      ...(Array.isArray(config.optionalQsoFields) ? config.optionalQsoFields : [])];
    const configuredFields = configuredKeys
      .filter((key: string, index: number, all: string[]) => all.indexOf(key) === index)
      .map((key: string) => fieldLabels[key])
      .filter((field: [string,string] | undefined): field is [string,string] => Boolean(field));
    return [...coreFields, ...configuredFields];
  })() : [
      ['callsign','Indicativo'],['stationCallsign','Mi indicativo'],['date','Fecha'],['time','Hora UTC'],['band','Banda'],['frequency','Frecuencia MHz'],['mode','Modo'],['rstSent','RST enviado'],['rstRcvd','RST recibido'],['name','Nombre'],['country','País'],['grid','Grid locator'],['email','Correo'],['whatsapp','WhatsApp'],['whatsappRaw','WhatsApp (formato original)'],['whatsappUsername','Usuario WhatsApp'],['telegram','Usuario Telegram'],['notes','Notas'],['exchangeSent','Intercambio enviado'],['exchangeReceived','Intercambio recibido'],['contestLogName','Nombre del concurso'],['contestType','Tipo de concurso'],['llotaReference','Referencia LLOTA'],['llotaReferenceName','Lugar LLOTA'],['llotaActivityType','Tipo actividad LLOTA'],['sotaReference','Referencia SOTA'],['sotaReferenceName','Lugar SOTA'],['iotaReference','Referencia IOTA'],['iotaReferenceName','Lugar IOTA']
    ];
    // Un archivo LLOTA solo puede mostrar contactos vinculados al ID exacto
  // de esa actividad. No confiar únicamente en el array archivado: puede contener
  // registros antiguos mezclados por versiones previas del log.
  const selectedLLOTAQSOs = selectedLLOTALog
    ? selectedLLOTALog.qsos.filter((q) => q.llotaActivityId === selectedLLOTALog.id)
    : [];
  const exportQSOs = selectedLLOTALog ? selectedLLOTAQSOs : selectedContestLog
    ? (selectedContestLog.qsos?.length ? selectedContestLog.qsos : qsos.filter((q) => q.contestLogId === selectedContestLog.id || (!q.contestLogId && q.contestLogName === selectedContestLog.name)))
    : categoryQSOs;
  const logQSOs = selectedLLOTALog ? selectedLLOTAQSOs : selectedContestLog ? exportQSOs : categoryQSOs;
  const visibleQSOs = logQSOs.filter((q) => {
    const term = searchTerm.trim().toLowerCase();
    return (!term || [q.callsign, getQsoContactName(q), q.date, q.time, q.band, q.frequency, q.mode, q.country, q.grid, ...Object.values(q.contestData || {})].some((v) => String(v || '').toLowerCase().includes(term))) &&
      (filterBand === 'ALL' || q.band === filterBand) &&
      (filterMode === 'ALL' || displayMode(q.mode) === filterMode);
  });
  const selectedVisibleCount = visibleQSOs.filter((q) => selectedQsoIds.includes(q.id)).length;
  const toggleSelectAllVisible = () => {
    const allVisibleSelected = visibleQSOs.length > 0 && visibleQSOs.every((q) => selectedQsoIds.includes(q.id));
    setSelectedQsoIds((current) => allVisibleSelected
      ? current.filter((id) => !visibleQSOs.some((q) => q.id === id))
      : [...new Set([...current, ...visibleQSOs.map((q) => q.id)])]);
  };
  const handleDeleteSelected = () => {
    const selectedInCurrentLog = logQSOs.filter((q) => selectedQsoIds.includes(q.id));
    if (!selectedInCurrentLog.length) return;
    if (onDeleteQSOs) onDeleteQSOs(selectedInCurrentLog.map((q) => q.id));
    else selectedInCurrentLog.forEach((q) => onDeleteQSO(q.id));
    setSelectedQsoIds((current) => current.filter((id) => !selectedInCurrentLog.some((q) => q.id === id)));
  };

  const handleDeleteCurrentArchive = () => {
    if (selectedLLOTALog && onDeleteArchivedLog) {
      const count = selectedLLOTALog.qsos.filter((q) => q.llotaActivityId === selectedLLOTALog.id).length;
      if (!window.confirm(`¿Eliminar el archivo LLOTA «${selectedLLOTALog.name} · ${selectedLLOTALog.reference}» y sus ${count} contactos? Solo se eliminarán los QSO de esta actividad. Esta acción no se puede deshacer.`)) return;
      onDeleteArchivedLog('llota', selectedLLOTALog.id);
      setSelectedLLOTAId('');
      setSelectedQsoIds([]);
      return;
    }
    if (selectedContestLog && onDeleteArchivedLog) {
      const count = exportQSOs.length;
      if (!window.confirm(`¿Eliminar el archivo «${selectedContestLog.name}» y sus ${count} contactos? Esta acción no se puede deshacer.`)) return;
      onDeleteArchivedLog('contest', selectedContestLog.id);
      setSelectedContestLogId('');
      setSelectedQsoIds([]);
    }
  };
  const [editingEmailId, setEditingEmailId] = useState<string | null>(null);
  const [tempEmailValue, setTempEmailValue] = useState('');
  const [editingWhatsappId, setEditingWhatsappId] = useState<string | null>(null);
  const [tempWhatsappValue, setTempWhatsappValue] = useState('');

  // Manejo de edición directa en columna Email (PRIORIDAD 3)
  const handleStartEditEmail = (qso: QSO) => {
    setEditingEmailId(qso.id);
    setTempEmailValue(qso.email || '');
  };

  const handleSaveEmail = (qso: QSO) => {
    onUpdateQSO({
      ...qso,
      email: tempEmailValue.trim(),
    });
    setEditingEmailId(null);
  };

  const handleKeyDownEmail = (e: React.KeyboardEvent, qso: QSO) => {
    if (e.key === 'Enter') {
      handleSaveEmail(qso);
    } else if (e.key === 'Escape') {
      setEditingEmailId(null);
    }
  };

  // Manejo de edición directa en WhatsApp
  const handleStartEditWhatsapp = (qso: QSO) => {
    setEditingWhatsappId(qso.id);
    setTempWhatsappValue(qso.whatsapp || '');
  };

  const handleSaveWhatsapp = (qso: QSO) => {
    const cleanDigits = tempWhatsappValue.replace(/[^0-9]/g, '');
    onUpdateQSO({
      ...qso,
      whatsapp: cleanDigits,
      whatsappRaw: tempWhatsappValue.trim(),
    });
    setEditingWhatsappId(null);
  };

  const handleKeyDownWhatsapp = (e: React.KeyboardEvent, qso: QSO) => {
    if (e.key === 'Enter') {
      handleSaveWhatsapp(qso);
    } else if (e.key === 'Escape') {
      setEditingWhatsappId(null);
    }
  };

  // PRIORIDAD 1: Compartir QSO con firma dinámica y targeting a número de WhatsApp si existe
  const handleShareQSOWhatsApp = async (qso: QSO) => {
    const callsign = localStorage.getItem('user_callsign') || 'LU1TSB';
    const firma = `73 cordiales de ${callsign}`;
    const language = resolveShareLanguage('auto', qso.callsign);
    const sourceText = `📻 *QSO Confirmado con ${qso.callsign}*\n` +
      `📅 Fecha: ${qso.date} ${qso.time} UTC\n` +
      `📡 Banda: ${qso.band} (${qso.frequency} MHz) - Modo: ${qso.mode}\n` +
      `📶 RST: ${qso.rstSent} / ${qso.rstRcvd}\n` +
      (qso.grid ? `🌐 Grid: ${qso.grid}\n` : '') +
      (qso.llotaReference ? `🌊 LLOTA: ${qso.llotaReference}\n` : '') +
      `\n${firma}\nLogBook eQSL Express`;
    const text = await translateShareText(sourceText, language);
    const cleanPhone = qso.whatsapp ? qso.whatsapp.replace(/[^0-9]/g, '') : '';
    const url = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    const shareWindow = window.open('about:blank', '_blank');
    if (shareWindow) shareWindow.location.href = url;
    else window.location.assign(url);
  };

  // Enviar email directo con mailto conteniendo firma dinámica
  const handleSendEmailDirect = async (qso: QSO) => {
    const myCallsign = getUserCallsign();
    const firma = getFirma();

    if (!qso.email) {
      handleStartEditEmail(qso);
      return;
    }

    const language = resolveShareLanguage('auto', qso.callsign);
    const sourceSubject = `eQSL de ${myCallsign} para ${qso.callsign} [${qso.band} ${qso.mode}]`;
    const sourceBody =
      `Estimado operador de ${qso.callsign},\n\n` +
      `Ha sido un gusto contactarte. Te adjunto los detalles de nuestro QSO registrado en LogBook eQSL Express:\n\n` +
      `• Indicativo: ${qso.callsign}\n` +
      `• Fecha: ${qso.date} a las ${qso.time} UTC\n` +
      `• Banda: ${qso.band} (${qso.frequency} MHz)\n` +
      `• Modo: ${qso.mode}\n` +
      `• RST Enviada: ${qso.rstSent} | RST Recibida: ${qso.rstRcvd}\n` +
      (qso.grid ? `• Grid Locator: ${qso.grid}\n` : '') +
      (qso.llotaReference ? `• LLOTA: ${qso.llotaReference}\n` : '') +
      `\n¡Gracias por el QSO y nos encontramos en las bandas!\n\n` +
      `${firma}`;
    const [translatedSubject, translatedBody] = await Promise.all([
      translateShareText(sourceSubject, language),
      translateShareText(sourceBody, language),
    ]);
    const subject = encodeURIComponent(translatedSubject);
    const body = encodeURIComponent(translatedBody);
    const mailto = `mailto:${qso.email}?subject=${subject}&body=${body}`;
    const mailWindow = window.open('about:blank', '_blank');
    if (mailWindow) mailWindow.location.href = mailto;
    else window.location.href = mailto;
    // Abrir el correo no confirma que el usuario haya enviado el mensaje.
  };

  // Exportar a ADIF estándar para LoTW / eQSL.cc
  const handleExportADIF = () => {
    const myCallsign = getUserCallsign();
    let adif = `ADIF Export from LogBook eQSL Express\n`;
    adif += `Generated: ${new Date().toISOString()}\n`;
    adif += `<PROGRAMID:20>LogBook eQSL Express\n`;
    adif += `<EOH>\n\n`;

    exportQSOs.forEach((q) => {
      const qDate = q.date.replace(/-/g, '');
      const qTime = q.time.replace(/:/g, '') + '00';
      adif += `<CALL:${q.callsign.length}>${q.callsign}`;
      adif += `<QSO_DATE:${qDate.length}>${qDate}`;
      adif += `<TIME_ON:${qTime.length}>${qTime}`;
      adif += `<BAND:${q.band.length}>${q.band}`;
      adif += `<FREQ:${q.frequency.length}>${q.frequency}`;
      const exportedMode = displayMode(q.mode);
      adif += `<MODE:${exportedMode.length}>${exportedMode}`;
      const rstSent = q.rstSent || '59';
      const rstRcvd = q.rstRcvd || '59';
      adif += `<RST_SENT:${rstSent.length}>${rstSent}`;
      adif += `<RST_RCVD:${rstRcvd.length}>${rstRcvd}`;
      const operatorCall = String(q.contestData?.__operatorCallsign || '').trim();
      const operatorName = String(q.contestData?.__operatorName || '').trim();
      const station = String(q.stationCallsign || myCallsign).trim();
      if (station) adif += `<STATION_CALLSIGN:${station.length}>${station}`;
      if (operatorCall) adif += `<OPERATOR:${operatorCall.length}>${operatorCall}`;
      if (operatorName) adif += `<APP_LOGBOOK_OPERATOR_NAME:${operatorName.length}>${operatorName}`;
      const stationData = q.contestStationData || {};
      const adifStationFields: Array<[string,string]> = [
        ['MY_CITY', String(stationData.location || '')], ['MY_GRIDSQUARE', String(stationData.grid || '')],
        ['MY_CQ_ZONE', String(stationData.cqZone || '')], ['MY_ITU_ZONE', String(stationData.ituZone || '')],
        ['TX_PWR', String(stationData.power || '')],
      ];
      adifStationFields.forEach(([tag,value]) => { if(value) adif += `<${tag}:${value.length}>${value}`; });
      Object.entries(q.contestData || {}).forEach(([key,value]) => {
        if (key.startsWith('__')) return;
        const tag = `APP_LOGBOOK_${key.replace(/[^A-Z0-9_]/gi,'_').toUpperCase()}`;
        const clean = String(value || '');
        if (clean) adif += `<${tag}:${clean.length}>${clean}`;
      });
      if (q.exchangeSent) adif += `<STX_STRING:${q.exchangeSent.length}>${q.exchangeSent}`;
      if (q.exchangeReceived) adif += `<SRX_STRING:${q.exchangeReceived.length}>${q.exchangeReceived}`;
      if (q.email) adif += `<EMAIL:${q.email.length}>${q.email}`;
      const contactName = getQsoContactName(q, selectedContestLog);
      if (contactName) adif += `<NAME:${contactName.length}>${contactName}`;
      if (q.country) adif += `<COUNTRY:${q.country.length}>${q.country}`;
      if (q.grid) adif += `<GRIDSQUARE:${q.grid.length}>${q.grid}`;
      if (q.notes) adif += `<COMMENT:${q.notes.length}>${q.notes}`;
      if (q.llotaReference) {
        adif += `<STATION_CALLSIGN:${myCallsign.length}>${myCallsign}`;
        adif += `<MY_SIG:5>LLOTA<MY_SIG_INFO:${q.llotaReference.length}>${q.llotaReference}`;
        const place = String(q.llotaReferenceName || '').trim();
        if (place) adif += `<MY_CITY:${place.length}>${place}`;
      }
      if (!q.contestData?.__operatorCallsign) adif += `<OPERATOR:${myCallsign.length}>${myCallsign}`;
      adif += `<EOR>\n`;
    });

    const blob = new Blob([adif], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(selectedLLOTALog ? `${selectedLLOTALog.name}_${selectedLLOTALog.reference}_${selectedLLOTALog.finishedAt.slice(0,10)}` : selectedContestLog?.name || 'LogBook').replace(/[^a-zA-Z0-9_-]+/g, '_')}_${myCallsign}.adi`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportSingleQsoADIF = (q: QSO): string => {
    const myCallsign = String(q.stationCallsign || getUserCallsign() || '').trim().toUpperCase();
    const date = String(q.date || '').replace(/-/g, '');
    const time = String(q.time || '').replace(/:/g, '');
    if (!/^[0-9]{8}$/.test(date) || !/^[0-9]{4,6}$/.test(time) || !String(q.callsign || '').trim() || !String(q.band || '').trim() || !String(q.mode || '').trim()) {
      throw new Error('Este QSO necesita indicativo, fecha UTC, hora UTC, banda y modo válidos para generar ADIF.');
    }
    const fields: Array<[string, string]> = [];
    const add = (name: string, value: unknown) => {
      const clean = String(value ?? '').trim();
      if (clean) fields.push([name, clean]);
    };
    const rawBand = String(q.band || '').trim();
    const band = /11\s*metros|11m/i.test(rawBand) ? '11M' : rawBand.replace(/\s+/g, '').toUpperCase();
    const rawMode = String(q.mode || '').trim().toUpperCase();
    const digitalModes = new Set(['FT8','FT4','JT65','JT9','JS8','MSK144','Q65','MFSK']);
    const mode = digitalModes.has(rawMode) ? (rawMode === 'MFSK' ? 'MFSK' : 'MFSK') : rawMode;
    const submode = digitalModes.has(rawMode) && rawMode !== 'MFSK' ? rawMode : '';
    add('CALL', String(q.callsign).toUpperCase());
    add('QSO_DATE', date);
    add('TIME_ON', time.length === 4 ? time + '00' : time);
    add('BAND', band);
    add('FREQ', String(q.frequency || '').replace(',', '.'));
    add('MODE', mode);
    add('SUBMODE', submode);
    add('STATION_CALLSIGN', myCallsign);
    add('OPERATOR', String(q.contestData?.__operatorCallsign || myCallsign).toUpperCase());
    add('RST_SENT', q.rstSent);
    add('RST_RCVD', q.rstRcvd);
    add('NAME', getQsoContactName(q, selectedContestLog));
    add('COUNTRY', q.country);
    add('GRIDSQUARE', q.grid);
    add('COMMENT', q.notes);
    add('EMAIL', q.email);
    add('STX_STRING', q.exchangeSent);
    add('SRX_STRING', q.exchangeReceived);
    add('QSL_SENT', q.qslSent ? 'Y' : 'N');
    add('QSL_RCVD', q.qslRcvd ? 'Y' : 'N');
    if (q.llotaReference) {
      add('MY_SIG', 'LLOTA');
      add('MY_SIG_INFO', q.llotaReference);
    }
    const stationData = q.contestStationData || {};
    add('MY_CITY', stationData.location);
    add('MY_GRIDSQUARE', stationData.grid);
    add('MY_CQ_ZONE', stationData.cqZone);
    add('MY_ITU_ZONE', stationData.ituZone);
    add('TX_PWR', stationData.power);
    const encode = (name: string, value: string) => `<${name}:${value.length}>${value}`;
    return [
      'LogBook eQSL Express · ADIF 3 compatible',
      `<ADIF_VER:5>3.1.4`,
      `<PROGRAMID:20>LogBook eQSL Express`,
      '<EOH>',
      fields.map(([name,value]) => encode(name,value)).join('') + '<EOR>',
      ''
    ].join('\r\n');
  };

  const chooseAdifPlatform = (platform: 'qrz' | 'eqsl' | 'clublog' | 'hamqth' | 'hrdlog') => {
    if (!exportPickerQso) return;
    const qso = exportPickerQso;
    const platforms = {
      qrz: 'https://logbook.qrz.com/logbook',
      eqsl: 'https://www.eqsl.cc/qslcard/ImportADIF.cfm',
      clublog: 'https://clublog.org/upload.php',
      hamqth: 'https://www.hamqth.com/prg_log_upload.php',
      hrdlog: 'https://www.hrdlog.net/Default.aspx',
    };
    let adif = '';
    try { adif = exportSingleQsoADIF(qso); }
    catch (error) { window.alert(error instanceof Error ? error.message : 'No se pudo generar el archivo ADIF.'); return; }
    const fileName = `LogBook_${String(qso.stationCallsign || getUserCallsign() || 'STATION').replace(/[^A-Z0-9_-]/gi,'_')}_${String(qso.callsign || 'QSO').replace(/[^A-Z0-9_-]/gi,'_')}_${String(qso.date || '').replace(/-/g,'')}.adi`;
    const blob = new Blob([adif], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    const destination = window.open(platforms[platform], '_blank', 'noopener,noreferrer');
    if (!destination) window.location.assign(platforms[platform]);
    setExportPickerQso(null);
  };

  // Exportar Cabrillo para concursos. El formato es genérico; algunos concursos exigen categorías/cabeceras específicas.
  const handleExportCabrillo = () => {
    if (!exportQSOs.length) return;
    const contestType = selectedContestLog?.type || 'GENERIC';
    const contestNames: Record<string, string> = {
      'CQ-WW': 'CQ WW DX CONTEST',
      'CQ-WPX': 'CQ WPX CONTEST',
      'ARRL-FIELD-DAY': 'ARRL FIELD DAY',
      'ARRL-SS': 'ARRL Sweepstakes Contest',
      'GENERIC': 'GENERIC',
    };
    const contestCode = contestNames[contestType] || contestType;
    const myCall = getUserCallsign();
    const lines = [
      'START-OF-LOG: 3.0',
      `CONTEST: ${contestCode}`,
      `CALLSIGN: ${myCall}`,
      `CATEGORY-OPERATOR: ${(selectedContestLog?.config as any)?.operatorMode === 'MULTI' ? 'MULTI-OP' : 'SINGLE-OP'}`,
      `CATEGORY-BAND: ${Array.from(new Set(exportQSOs.map((q) => String(q.band || '').toUpperCase()))).length === 1 && /^[0-9]+M$/.test(String(exportQSOs[0]?.band || '').toUpperCase()) ? String(exportQSOs[0]?.band || 'ALL').toUpperCase() : 'ALL'}`,
      'CATEGORY-MODE: MIXED',
      `CATEGORY-POWER: ${(() => { const raw=String((selectedContestLog?.config as any)?.station?.power||'').toUpperCase(); const watts=Number.parseFloat(raw); return raw.includes('QRP')?'QRP':raw.includes('HIGH')?'HIGH':raw.includes('LOW')?'LOW':Number.isFinite(watts)?(watts<=5?'QRP':watts<=150?'LOW':'HIGH'):'LOW'; })()}`,
      'CATEGORY-ASSISTED: NON-ASSISTED',
      'CATEGORY-STATION: FIXED',
      'CATEGORY-TRANSMITTER: ONE',
      `LOCATION: ${String((selectedContestLog?.config as any)?.station?.location || (selectedContestLog?.config as any)?.station?.province || '')}`,
      `GRID-LOCATOR: ${String((selectedContestLog?.config as any)?.station?.grid || '')}`,
      `OPERATORS: ${(selectedContestLog?.config as any)?.operatorMode === 'MULTI'
        ? (((selectedContestLog?.config as any)?.operators || []).slice(0, (selectedContestLog?.config as any)?.operatorCount || 1).map((o:any)=>String(o.callsign || o.sd || '').trim()).filter(Boolean).join(',') || myCall)
        : myCall}`,
      'CREATED-BY: LogBook eQSL Express',
    ];
    [...exportQSOs].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)).forEach((q) => {
      const date = q.date || '';
      const time = (q.time || '').replace(/:/g, '').slice(0, 4).padEnd(4, '0');
      const frequencyMHz = Number.parseFloat((q.frequency || '').trim());
      const freqKHz = Number.isFinite(frequencyMHz) ? String(Math.round(frequencyMHz * 1000)) : '14000';
      const mode = /^CW$/i.test(q.mode) ? 'CW' : (/^RTTY$/i.test(q.mode) ? 'RY' : (/^(FT8|FT4|PSK31|JS8|D-STAR|DMR)$/i.test(q.mode) ? 'DG' : 'PH'));
      const sentExchange = (q.exchangeSent || '').trim();
      const receivedExchange = (q.exchangeReceived || '').trim();
      const exchangeFields = sentExchange || receivedExchange
        ? ` ${sentExchange || '-'}`
        : '';
      const receivedField = sentExchange || receivedExchange
        ? ` ${receivedExchange || '-'}`
        : '';
      const operatorCall = String(q.contestData?.__operatorCallsign || '').trim() || myCall;
      lines.push(`QSO: ${freqKHz} ${mode} ${date} ${time} ${operatorCall} ${q.rstSent || '59'}${exchangeFields} ${q.callsign} ${q.rstRcvd || '59'}${receivedField} 0`);
    });
    lines.push('END-OF-LOG:');
    const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(selectedLLOTALog ? `${selectedLLOTALog.name}_${selectedLLOTALog.reference}_${selectedLLOTALog.finishedAt.slice(0,10)}` : selectedContestLog?.name || 'LogBook').replace(/[^a-zA-Z0-9_-]+/g, '_')}_${myCall}.log`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Exportar el log seleccionado como libro compatible con Excel (HTML Spreadsheet .xls).
  const handleExportExcel = () => {
    if (!exportQSOs.length) return;
    const escapeCell = (value: unknown) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const hasLLOTA = exportQSOs.some((q) => Boolean(q.llotaReference));
    const columns = ['Indicativo', 'Nombre', 'Fecha UTC', 'Hora UTC', 'Banda', 'Frecuencia MHz', 'Modo', 'RST enviado', 'RST recibido', 'Progresivo enviado', 'Progresivo recibido', 'País', 'Grid', 'Notas', ...(hasLLOTA ? ['Tipo de actividad', 'Nombre del lugar', 'Referencia LLOTA'] : [])];
    const rows = exportQSOs.map((q) => [q.callsign, getQsoContactName(q, selectedContestLog), q.date, q.time, q.band, q.frequency, displayMode(q.mode), q.rstSent, q.rstRcvd, q.exchangeSent, q.exchangeReceived, q.country, q.grid, q.notes, ...(hasLLOTA ? [q.llotaReference ? 'LLOTA' : '', q.llotaReferenceName || '', q.llotaReference || ''] : [])]);
    const html = '<html><head><meta charset="utf-8"></head><body><table><thead><tr>' + columns.map((c) => '<th>' + escapeCell(c) + '</th>').join('') + '</tr></thead><tbody>' + rows.map((row) => '<tr>' + row.map((v) => '<td>' + escapeCell(v) + '</td>').join('') + '</tr>').join('') + '</tbody></table></body></html>';
    const blob = new Blob(['\ufeff', html], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(selectedLLOTALog ? `${selectedLLOTALog.name}_${selectedLLOTALog.reference}_${selectedLLOTALog.finishedAt.slice(0,10)}` : selectedContestLog?.name || 'LogBook').replace(/[^a-zA-Z0-9_-]+/g, '_')}.xls`;
    link.click();
    URL.revokeObjectURL(url);
  };


  // Exportar el archivo seleccionado como CSV para volver a descargarlo cuando se necesite.
  const handleExportCSV = () => {
    if (!exportQSOs.length) return;
    const hasLLOTA = exportQSOs.some((q) => Boolean(q.llotaReference));
    const columns = ['Indicativo', 'Nombre', 'Fecha UTC', 'Hora UTC', 'Banda', 'Frecuencia MHz', 'Modo', 'RST enviado', 'RST recibido', 'Progresivo enviado', 'Progresivo recibido', 'País', 'Grid', 'Notas', ...(hasLLOTA ? ['Tipo de actividad', 'Nombre del lugar', 'Referencia LLOTA'] : [])];
    const cell = (value: unknown) => {
      const raw = String(value ?? '');
      return '"' + raw.replace(/"/g, '""') + '"';
    };
    const rows = exportQSOs.map((q) => [q.callsign, getQsoContactName(q, selectedContestLog), q.date, q.time, q.band, q.frequency, displayMode(q.mode), q.rstSent || '59', q.rstRcvd || '59', q.exchangeSent, q.exchangeReceived, q.country, q.grid, q.notes, ...(hasLLOTA ? [q.llotaReference ? 'LLOTA' : '', q.llotaReferenceName || '', q.llotaReference || ''] : [])]);
    const csv = '\\ufeff' + [columns, ...rows].map((row) => row.map(cell).join(',')).join('\\r\\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(selectedLLOTALog ? `${selectedLLOTALog.name}_${selectedLLOTALog.reference}_${selectedLLOTALog.finishedAt.slice(0,10)}` : selectedContestLog?.name || 'LogBook').replace(/[^a-zA-Z0-9_-]+/g, '_')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Importar Cabrillo 3.x: conserva los datos de QSO e intercambios cuando están presentes.
  const handleCabrilloImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = String(event.target?.result || '');
      const parsed: QSO[] = [];
      content.split(/\r?\n/).forEach((line) => {
        if (!/^QSO:/i.test(line.trim())) return;
        const parts = line.trim().replace(/^QSO:\s*/i, '').split(/\s+/);
        if (parts.length < 8) return;
        const [freq, rawMode, rawDate, rawTime, , rstSent, ...rest] = parts;
        const date = /^\d{8}$/.test(rawDate) ? `${rawDate.slice(0,4)}-${rawDate.slice(4,6)}-${rawDate.slice(6,8)}` : '';
        const time = /^\d{4}$/.test(rawTime) ? `${rawTime.slice(0,2)}:${rawTime.slice(2,4)}` : '';
        const callIndex = rest.findIndex((value) => /^(?:[A-Z]{1,3}[0-9][A-Z0-9/]{1,7}|[0-9][A-Z]{1,3}[0-9][A-Z0-9/]{1,7})$/i.test(value));
        if (!date || !time || callIndex < 0) return;
        const callsign = rest[callIndex].toUpperCase();
        const rstRcvd = rest[callIndex + 1] || '59';
        const exchangeSent = callIndex > 0 ? rest[0] : '';
        const exchangeReceived = rest[callIndex + 2] || '';
        const mhz = Number(freq) / 1000;
        const mode = /^CW$/i.test(rawMode) ? 'CW' : (/^(RY|DG)$/i.test(rawMode) ? 'FT8' : 'SSB');
        const numericMHz = Number.isFinite(mhz) ? mhz.toFixed(3).replace(/0+$/, '').replace(/\.$/, '') : '';
        const band = numericMHz && Number(numericMHz) >= 26.9 && Number(numericMHz) <= 28 ? '11 metros' : ({ '1.8':'160m','3.5':'80m','7':'40m','10':'30m','14':'20m','18':'17m','21':'15m','24':'12m','28':'10m','50':'6m','144':'2m','432':'70cm' }[String(Math.floor(Number(numericMHz)))] || '40m');
        parsed.push({ id: `cabrillo-${Date.now()}-${Math.random().toString(36).slice(2,7)}`, callsign, date, time, band, frequency: numericMHz || '7.120', mode, rstSent: rstSent || '59', rstRcvd, email: '', exchangeSent, exchangeReceived, qslSent: false, qslRcvd: false });
      });
      if (parsed.length) onImportADIF(parsed);
      else window.alert('No se encontraron líneas QSO válidas. El archivo debe usar líneas Cabrillo «QSO:».');
    };
    reader.readAsText(file);
    e.target.value = '';
    setImportCabrilloInputKey((k) => k + 1);
  };

  // Importar archivo ADIF
  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (!content) return;

      const records = content.split(/<EOR>/i);
      const parsed: QSO[] = [];

      records.forEach((rec) => {
        if (!rec.trim()) return;

        const getField = (name: string): string => {
          const match = rec.match(new RegExp(`<${name}:(\\d+)(?::[^>]*)?>([^<]*)`, 'i'));
          return match ? match[2].trim() : '';
        };

        const call = getField('CALL');
        if (!call) return;
        const llotaReference = (getField('MY_SIG').toUpperCase() === 'LLOTA' ? getField('MY_SIG_INFO') : (getField('MY_LLOTA_REF') || (getField('SIG').toUpperCase() === 'LLOTA' ? getField('SIG_INFO') : ''))).toUpperCase();

        const rawDate = getField('QSO_DATE');
        const formattedDate = rawDate.length === 8 
          ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`
          : new Date().toISOString().slice(0, 10);

        const rawTime = getField('TIME_ON');
        const formattedTime = rawTime.length >= 4
          ? `${rawTime.slice(0, 2)}:${rawTime.slice(2, 4)}`
          : '12:00';

        parsed.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          callsign: call.toUpperCase(),
          date: formattedDate,
          time: formattedTime,
          band: getField('BAND') || '40m',
          frequency: getField('FREQ') || '7.120',
          mode: getField('MODE') || 'SSB',
          rstSent: getField('RST_SENT') || '59',
          rstRcvd: getField('RST_RCVD') || '59',
          exchangeSent: getField('STX_STRING') || '',
          exchangeReceived: getField('SRX_STRING') || '',
          email: getField('EMAIL') || '',
          name: getField('NAME') || '',
          country: getField('COUNTRY') || '',
          grid: getField('GRIDSQUARE') || '',
          notes: getField('COMMENT') || '',
          ...(llotaReference ? { llotaReference } : {}),
          qslSent: false,
          qslRcvd: false,
        });
      });

      if (parsed.length > 0) {
        onImportADIF(parsed);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Filtrado de QSOs
  const filteredQSOs = logQSOs.filter((q) => {
    const matchesSearch =
      String(q.callsign || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(q.email || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      getQsoContactName(q, selectedContestLog).toLowerCase().includes(searchTerm.toLowerCase()) ||
      (q.country && q.country.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (q.grid && q.grid.toLowerCase().includes(searchTerm.toLowerCase()));

    const matchesBand = filterBand === 'ALL' || q.band === filterBand;
    const matchesMode = filterMode === 'ALL' || displayMode(q.mode) === filterMode;

    return matchesSearch && matchesBand && matchesMode;
  });

  return (
    <div className="mb-4 rounded-xl border border-slate-700 bg-slate-950 shadow-lg overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2">
        <InfoHelpButton
          title="Archivo de log"
          summary="Aquí se conservan los contactos registrados en tu Libro de Guardia y los registros de actividades o concursos que hayas finalizado."
          steps={[
            'Abre el archivo para consultar tus contactos y cambia entre Radioafición y 11m para ver cada lista por separado.',
            'Utiliza la búsqueda y los filtros de banda y modo para localizar un contacto.',
            'Desde las acciones de cada QSO puedes generar o compartir una eQSL, responder, editar los datos de contacto o eliminar el registro.',
            'Puedes importar y exportar tus contactos en formatos compatibles, como ADIF, CSV y Excel. Los registros de concursos también permiten exportar Cabrillo.',
            'Al finalizar una actividad LLOTA o un concurso, sus contactos quedan guardados en el archivo correspondiente para consultarlos y exportarlos.'
          ]}
          purpose="El Archivo de log te permite revisar, organizar, compartir y conservar tus contactos y las actividades que has completado."
        />
        <button
          type="button"
          onClick={() => setIsExpanded((expanded) => !expanded)}
          aria-expanded={isExpanded}
          className="lb-main-section-toggle flex min-h-7 min-w-0 flex-1 items-center justify-between gap-3 text-left text-sm font-semibold text-white"
        >
          <span className="flex min-w-0 items-center gap-2"><Radio className="h-4 w-4 shrink-0 text-cyan-300" /><span>ARCHIVO DE LOG ({qsos.length})</span></span><span className="text-lg leading-none text-slate-300" aria-hidden="true">{isExpanded ? '−' : '+'}</span>
        </button>
      </div>
      {isExpanded && (
      <div className="border-t border-slate-700 p-3 sm:p-4">
      {/* Barra superior de Live Log */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between pb-4 mb-4 border-b border-slate-800 gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-amber-500/10 text-amber-400 rounded-xl">
              <Radio className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-wide">
                {activeLog === 'ham' ? 'Radioafición' : '11m'} ({categoryQSOs.length} QSO)
              </h2>
              <p className="text-xs text-slate-400">
</p>
            </div>
          </div>
        </div>

        <div className="flex gap-2 mb-3" role="tablist" aria-label="Listas de contactos">
          <button type="button" role="tab" aria-selected={activeLog === 'ham'} onClick={() => { setActiveLog('ham'); setFilterBand('ALL'); setSelectedContestLogId(''); setSelectedLLOTAId(''); }} className={`flex-1 rounded-xl border px-3 py-3 text-sm font-bold transition-colors ${activeLog === 'ham' ? 'border-amber-400 bg-amber-500 text-slate-950' : 'border-slate-700 bg-slate-950 text-slate-300'}`}>
            Radioafición <span className="ml-1 rounded-md bg-black/15 px-2 py-0.5">{hamQSOs.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={activeLog === 'cb'} onClick={() => { setActiveLog('cb'); setFilterBand('ALL'); setSelectedContestLogId(''); setSelectedLLOTAId(''); }} className={`flex-1 rounded-xl border px-3 py-3 text-sm font-bold transition-colors ${activeLog === 'cb' ? 'border-emerald-400 bg-emerald-400 text-slate-950' : 'border-slate-700 bg-slate-950 text-slate-300'}`}>
            11m <span className="ml-1 rounded-md bg-black/15 px-2 py-0.5">{cbQSOs.length}</span>
          </button>
        </div>

        {/* Búsqueda, Filtros y Acciones ADIF */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Campo de búsqueda */}
          <div className="relative min-w-[200px] flex-1 sm:flex-initial">
            <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
              <Search className="w-3.5 h-3.5" />
            </span>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Señal distintiva del corresponsal"
              className="w-full pl-8 pr-3 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-hidden focus:border-amber-400"
            />
          </div>

          {/* Filtro Banda */}
          <select
            value={filterBand}
            onChange={(e) => setFilterBand(e.target.value)}
            className="px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-slate-300 focus:border-amber-400 focus:outline-hidden"
          >
            <option value="ALL">Todas las bandas</option>
            {['160m', '80m', '40m', '30m', '20m', '17m', '15m', '12m', '10m', '11 metros', '6m', '2m', '70cm'].map((b) => (
              <option key={b} value={b}>{b === '11 metros' ? '11m' : b}</option>
            ))}
          </select>

          {/* Filtro Modo */}
          <select
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value)}
            className="px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-slate-300 focus:border-amber-400 focus:outline-hidden"
          >
            <option value="ALL">Todos los modos</option>
            {['SSB', 'CW', 'FT8', 'FT4', 'AM', 'FM', 'RTTY', 'DIGITALVOICE'].map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>

          <div className="flex flex-col gap-1 min-w-[220px]"><label className="text-[11px] text-teal-300">Archivo independiente LLOTA</label><select value={selectedLLOTAId} onChange={e => { setSelectedLLOTAId(e.target.value); setSelectedContestLogId(''); }} className="rounded-lg border border-teal-500/50 bg-slate-950 px-2.5 py-1.5 text-xs text-teal-100"><option value="">Seleccionar log LLOTA…</option>{llotaLogs.map(log => <option key={log.id} value={log.id}>{log.name} · {log.reference} · {log.finishedAt.slice(0,10)}</option>)}</select></div>
          <div className="flex min-w-[220px] flex-col gap-1">
            <label className="text-[11px] text-amber-300">Logs de concurso · {activeLog === 'ham' ? 'Radioafición' : '11 metros'}</label>
            <select value={selectedContestLogId} onChange={(e) => { setSelectedContestLogId(e.target.value); setSelectedLLOTAId(''); }} className="max-w-full rounded-lg border border-amber-500/50 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200">
              <option value="">Seleccionar log de concurso…</option>
              {contestLogsForActive.map((log) => <option key={log.id} value={log.id}>{log.name} · {log.finishedAt.slice(0, 10)} · {log.qsos?.length || 0} QSO</option>)}
            </select>
          </div>
          {selectedLLOTALog && <span className="text-xs text-teal-300">Actividad LLOTA «{selectedLLOTALog.name} · {selectedLLOTALog.reference}» ({exportQSOs.length} QSO).</span>}
          {selectedContestLog && !selectedLLOTALog && <span className="text-xs text-amber-300">Exportando el registro guardado «{selectedContestLog.name}» ({exportQSOs.length} QSO). Verifica las reglas oficiales del concurso antes de enviar el Cabrillo.</span>}
          {!selectedContestLog && !selectedLLOTALog && <span className="text-xs text-slate-400">Exportación: registro completo por categoría.</span>}
          {(selectedContestLog || selectedLLOTALog) && onDeleteArchivedLog && <button type="button" onClick={handleDeleteCurrentArchive} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-500/10 px-3 py-1.5 text-xs font-bold text-rose-300 hover:bg-rose-500/20"><Trash2 className="h-3.5 w-3.5" /> Borrar log completo</button>}

          <button type="button" onClick={handleExportExcel} disabled={!exportQSOs.length} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700">Descargar Excel (.xls)</button>
          <button type="button" onClick={handleExportCSV} disabled={!exportQSOs.length} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700">Descargar CSV</button>

          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> Importar Cabrillo
            <input key={importCabrilloInputKey} type="file" accept=".log,.cbr,.txt" onChange={handleCabrilloImport} className="hidden" />
          </label>

          {/* Importar ADIF */}
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition-colors cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            Importar ADIF
            <input
              type="file"
              accept=".adi,.adif,.txt"
              onChange={handleFileImport}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={handleExportCabrillo}
            disabled={exportQSOs.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition-colors cursor-pointer"
            title="Exportar Cabrillo base; los intercambios y categorías específicos dependen del concurso"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar Cabrillo
          </button>

          {/* Exportar ADIF */}
          <button
            type="button"
            onClick={handleExportADIF}
            disabled={exportQSOs.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition-colors cursor-pointer"
            title="Exportar a formato ADIF estándar (.adi)"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar ADIF
          </button>
        </div>
      </div>

      {/* Tabla Live Log */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 rounded-xl border border-slate-800 bg-slate-950 p-3">
        <label className="flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
          <input type="checkbox" checked={visibleQSOs.length > 0 && visibleQSOs.every((q) => selectedQsoIds.includes(q.id))} onChange={toggleSelectAllVisible} disabled={!visibleQSOs.length} className="h-4 w-4 accent-sky-500" />
          Seleccionar todos ({visibleQSOs.length})
        </label>
        <button type="button" onClick={handleDeleteSelected} disabled={!logQSOs.some((q) => selectedQsoIds.includes(q.id))} className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-40 disabled:cursor-not-allowed">
          <Trash2 className="h-4 w-4" /> Eliminar seleccionados ({logQSOs.filter((q) => selectedQsoIds.includes(q.id)).length})
        </button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-slate-950 text-slate-400 uppercase font-mono tracking-wider border-b border-slate-800">
              <th className="py-3 px-3">Fecha / Hora</th>
              <th className="py-3 px-3">Corresponsal</th>
              <th className="py-3 px-2">Banda / MHz</th>
              <th className="py-3 px-2">Modo</th>
              <th className="py-3 px-2">RST E/R</th>
              <th className="py-3 px-3">País / Grid</th>
              <th className="py-3 px-2 text-center">eQSL</th>
              <th className="py-3 px-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 font-sans">
            {filteredQSOs.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-500">
                  {searchTerm ? 'No se encontraron contactos con los filtros actuales.' : `Todavía no hay QSO en la lista de ${activeLog === 'ham' ? 'radioafición' : '11 metros'}.`}
                </td>
              </tr>
            ) : (
              filteredQSOs.map((q) => {
                const isEditingEmail = editingEmailId === q.id;

                  return (
                  <tr
                    key={q.id}
                    className="hover:bg-slate-800/40 transition-colors group"
                  >
                    {/* Fecha / Hora UTC */}
                    <td className="py-2 px-2 text-center">
                    <input aria-label={`Seleccionar QSO de ${q.callsign}`} type="checkbox" checked={selectedQsoIds.includes(q.id)} onChange={(e) => setSelectedQsoIds((current) => e.target.checked ? [...new Set([...current, q.id])] : current.filter((id) => id !== q.id))} className="h-4 w-4 accent-sky-500" />
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-300 whitespace-nowrap">
                      <div>{q.date}</div>
                      <div className="text-[11px] text-amber-400/90">{q.time} UTC</div>
                    </td>

                    {/* Indicativo */}
                    <td className="py-2.5 px-3">
                      <div className="font-mono font-bold text-amber-300 text-sm tracking-wide">
                        {flagForCallsign(q.callsign, q.country, isCitizenBand(q))} {q.callsign}
                      </div>
                      {getQsoContactName(q, selectedContestLog) && (
                        <div className="text-[11px] text-slate-400 truncate max-w-[120px]">
                          {getQsoContactName(q, selectedContestLog)}
                        </div>
                      )}
                    </td>

                    {/* Banda y Frecuencia */}
                    <td className="py-2.5 px-2 font-mono whitespace-nowrap">
                      <span className="font-semibold text-slate-200">{q.band}</span>
                      <div className="text-[11px] text-slate-400">{q.frequency} MHz</div>
                    </td>

                    {/* Modo */}
                    <td className="py-2.5 px-2 font-mono">
                      <span className="px-1.5 py-0.5 rounded-sm bg-slate-800 text-slate-200 text-[11px] font-semibold border border-slate-700">
                        {displayMode(q.mode)}
                      </span>
                      {q.llotaReference && <div className="mt-1 text-[10px] font-mono font-semibold text-teal-300">LLOTA · {q.llotaReference}</div>}
                    </td>

                    {/* RST Enviada / Recibida */}
                    <td className="py-2.5 px-2 font-mono text-slate-300 whitespace-nowrap">
                      <span className="text-emerald-400 font-bold">{q.rstSent || '59'}</span>
                      <span className="text-slate-600 mx-1">/</span>
                      <span className="text-sky-400 font-bold">{q.rstRcvd || '59'}</span>
                    </td>

                    {/* País y Grid */}
                    <td className="py-2.5 px-3 text-slate-300">
                      <div>{q.country || '—'}</div>
                      {q.grid && (
                        <span className="text-[10px] font-mono text-slate-400 uppercase bg-slate-800/70 px-1 py-0.5 rounded-sm">
                          {q.grid}
                        </span>
                      )}
                    </td>

                    {/* Estado eQSL */}
                    <td className="py-2.5 px-2 text-center">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors ${
                          q.qslSent
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
                            : 'bg-amber-500/10 text-amber-300 border-amber-500/30 hover:bg-amber-500/20'
                        }`}
                        title={q.qslSent ? 'Tarjeta compartida' : 'Estado de envío de la eQSL'}
                      >
                        {q.qslSent ? '✓ Enviada' : 'Pendiente'}
                      </span>
                      <div className="mt-1 flex justify-center gap-1">
                        <button type="button" onClick={() => onUpdateQSO({ ...q, qslSent: !q.qslSent })} className={`rounded px-1.5 py-0.5 text-[9px] border ${q.qslSent ? 'border-emerald-500/50 text-emerald-300 bg-emerald-500/10' : 'border-slate-700 text-slate-400'}`} title="Marcar si la eQSL fue enviada">
                          E: {q.qslSent ? 'Sí' : 'No'}
                        </button>
                        <button type="button" onClick={() => onUpdateQSO({ ...q, qslRcvd: !q.qslRcvd })} className={`rounded px-1.5 py-0.5 text-[9px] border ${q.qslRcvd ? 'border-sky-500/50 text-sky-300 bg-sky-500/10' : 'border-slate-700 text-slate-400'}`} title="Marcar si la eQSL fue recibida">
                          R: {q.qslRcvd ? 'Sí' : 'No'}
                        </button>
                      </div>
                    </td>

                    {/* Acciones */}
                    <td className="py-2.5 px-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button type="button" onClick={() => setEditingQso({ ...q })} className="rounded-lg p-1.5 text-sky-300 hover:bg-slate-800" title="Editar todos los datos de este QSO" aria-label={`Editar QSO ${q.callsign}`}><Edit2 className="h-4 w-4" /></button>
                        <button type="button" onClick={() => openDeliveryPicker(q)} className="inline-flex items-center gap-1 rounded-lg bg-sky-700 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-sky-600" title="Elegir la vía para compartir esta eQSL">
                          <Share2 className="h-3.5 w-3.5" /> SELECCIONAR MEDIO
                        </button>
                        <button type="button" onClick={() => setExportPickerQso(q)} className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-2.5 py-1.5 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/20" title="Exportar únicamente este QSO en ADIF y elegir plataforma"><Download className="h-3.5 w-3.5" /> EXPORTAR ADIF</button>
                        <button type="button" onClick={() => onOpenEQSL(q, q.eqslDeliveryMethod)} className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-[10px] font-extrabold text-slate-950 hover:bg-amber-400" title="Elegir el diseño de eQSL y enviarlo por la vía seleccionada">
                          <FileText className="h-3.5 w-3.5" /> EMITIR eQSL
                        </button>
                      {/* Eliminar QSO */}
                        <button
                          type="button"
                          onClick={() => onDeleteQSO(q.id)}
                          className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                          title="Eliminar este contacto del log"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2 border-t border-slate-800 pt-4" aria-label={`Contadores de ${activeLog === 'ham' ? 'radioafición' : '11 metros'}`}>
        <div className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-3">
          <div className="text-xs text-slate-400">QSO cargados</div>
          <div className="text-xl font-bold text-white">{categoryQSOs.length}</div>
        </div>
        <div className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-3">
          <div className="text-xs text-slate-400">eQSL enviadas</div>
          <div className="text-xl font-bold text-emerald-400">{categoryQSOs.filter((q) => q.qslSent).length}</div>
        </div>
        <div className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-3">
          <div className="text-xs text-slate-400">eQSL recibidas</div>
          <div className="text-xl font-bold text-sky-400">{categoryQSOs.filter((q) => q.qslRcvd).length}</div>
        </div>
      </div>
      <div className="lb-panel-close-row mt-4 flex items-center justify-end gap-2">
        <LogBookAssistant section="Archivo del Libro" />
        <button type="button" onClick={() => setIsExpanded(false)} className="lb-panel-close">CERRAR</button>
      </div>
      </div>
      )}
      {editingQso && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/85 p-3" role="dialog" aria-modal="true" aria-label="Editar datos del QSO">
          <form onSubmit={(event) => { event.preventDefault(); onUpdateQSO(editingQso); setEditingQso(null); }} className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-700 p-4"><div><h3 className="font-extrabold text-white">Editar QSO · {editingQso.callsign}</h3><p className="text-xs text-slate-400">Podés modificar los datos del contacto. El identificador del QSO se conserva.</p></div><button type="button" onClick={() => setEditingQso(null)} className="rounded-lg px-3 py-2 text-slate-300 hover:bg-slate-800">✕</button></div>
            <div className="grid grid-cols-1 gap-3 overflow-y-auto p-4 sm:grid-cols-2">
              {contestEditFields.map(([key,label]) => <label key={key} className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-300">{label}<input value={String((editingQso as any)[key] ?? '')} onChange={(e) => setEditingQso(current => current ? ({ ...current, [key]: ['callsign','name','notes'].includes(String(key)) ? e.target.value.toUpperCase() : e.target.value }) : current)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white" /></label>)}
              {selectedContestLog && ((selectedContestLog.config as any)?.customFields || []).filter((field: any, index: number, all: any[]) => all.findIndex((item: any) => item.id === field.id || String(item.label || '').trim().toLowerCase() === String(field.label || '').trim().toLowerCase()) === index).map((field: any) => <label key={field.id} className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-300">{field.label}<input value={String(/nombre/i.test(field.label) ? (editingQso.contestData?.[field.id] || editingQso.name || '') : (editingQso.contestData?.[field.id] || ''))} onChange={(e) => setEditingQso(current => current ? ({...current, ...( /nombre/i.test(field.label) ? {name:e.target.value.toUpperCase()} : {}), contestData:{...(current.contestData || {}),[field.id]:(/nombre/i.test(field.label) ? e.target.value.toUpperCase() : e.target.value)}}) : current)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white" /></label>)}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-700 p-3"><button type="button" onClick={() => setEditingQso(null)} className="rounded-lg border border-slate-600 px-4 py-2 text-sm font-bold text-slate-200">Cancelar</button><button type="submit" className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-extrabold text-white hover:bg-emerald-500">Guardar cambios</button></div>
          </form>
        </div>
      )}
      {exportPickerQso && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/85 p-4" role="dialog" aria-modal="true" aria-label="Exportar QSO a plataforma ADIF">
          <div className="w-full max-w-md rounded-2xl border border-emerald-500/40 bg-slate-900 p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div><h3 className="text-base font-extrabold text-white">EXPORTAR ADIF · {exportPickerQso.callsign}</h3><p className="mt-1 text-xs text-slate-400">{exportPickerQso.date} · {exportPickerQso.time} UTC · {exportPickerQso.band} · {displayMode(exportPickerQso.mode)}</p></div>
              <button type="button" onClick={() => setExportPickerQso(null)} className="rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-800" aria-label="Cerrar">✕</button>
            </div>
            <div className="grid grid-cols-1 gap-2">
              <button type="button" onClick={() => chooseAdifPlatform('qrz')} className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-3 text-left text-sm font-bold text-white hover:bg-slate-700">QRZ.com</button>
              <button type="button" onClick={() => chooseAdifPlatform('eqsl')} className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-3 text-left text-sm font-bold text-white hover:bg-slate-700">eQSL.cc</button>
              <button type="button" onClick={() => chooseAdifPlatform('clublog')} className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-3 text-left text-sm font-bold text-white hover:bg-slate-700">Club Log</button>
              <button type="button" onClick={() => chooseAdifPlatform('hamqth')} className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-3 text-left text-sm font-bold text-white hover:bg-slate-700">HamQTH</button>
              <button type="button" onClick={() => chooseAdifPlatform('hrdlog')} className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-3 text-left text-sm font-bold text-white hover:bg-slate-700">HRDLOG.net</button>
            </div>
            <button type="button" onClick={() => setExportPickerQso(null)} className="mt-3 w-full rounded-lg border border-slate-700 px-3 py-2 text-sm font-semibold text-slate-300">Cancelar</button>
          </div>
        </div>
      )}
      {deliveryPickerQso && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-white">Elegir vía de envío · {deliveryPickerQso.callsign}</h3>
              <button type="button" onClick={() => setDeliveryPickerQso(null)} className="rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-800">✕</button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button type="button" onClick={() => chooseDeliveryMethod('whatsapp')} className="rounded-lg bg-emerald-700 px-2 py-3 text-sm font-bold text-white hover:bg-emerald-600">WhatsApp</button>
              <button type="button" onClick={() => chooseDeliveryMethod('telegram')} className="rounded-lg bg-sky-700 px-2 py-3 text-sm font-bold text-white hover:bg-sky-600">Telegram</button>
              <button type="button" onClick={() => chooseDeliveryMethod('tiktok')} className="rounded-lg bg-slate-700 px-2 py-3 text-sm font-bold text-white hover:bg-slate-600">TikTok</button>
               <button type="button" onClick={() => chooseDeliveryMethod('eqsl_post')} className="rounded-lg bg-amber-500 px-2 py-3 text-sm font-extrabold text-slate-950 hover:bg-amber-400">eQSL POST</button>
              <button type="button" onClick={() => setShowMailFields(true)} className="rounded-lg bg-indigo-700 px-2 py-3 text-sm font-bold text-white hover:bg-indigo-600">MAIL</button>
            </div>
            {showMailFields && <div className="mt-3 rounded-lg border border-slate-700 bg-slate-950 p-3">
              <label className="mb-1 block text-xs font-semibold text-slate-300">Correo del corresponsal</label>
              <input type="email" value={deliveryEmail} onChange={(e) => setDeliveryEmail(e.target.value)} placeholder="correo@ejemplo.com" className="w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white" />
              {activeLog === 'ham' && deliveryPickerQso.callsign && <a href={`https://www.qrz.com/db/${encodeURIComponent(deliveryPickerQso.callsign.trim().toUpperCase())}`} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-amber-300 hover:text-amber-200"><ExternalLink className="h-3.5 w-3.5" /> Abrir perfil en QRZ</a>}
              <button type="button" onClick={() => chooseDeliveryMethod('email')} disabled={!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(deliveryEmail.trim())} className="mt-3 w-full rounded-lg bg-emerald-600 px-3 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40">SELECCIONAR MAIL</button>
            </div>}
          </div>
        </div>
      )}
      {showTqslGuide && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/90 p-4" role="dialog" aria-modal="true" aria-label="Asistente para solicitar certificado LoTW">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-cyan-400/50 bg-slate-950 p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div><p className="text-xs font-bold uppercase tracking-wider text-cyan-300">LogBook eQSL EXPRESS · LoTW</p><h3 className="mt-1 text-lg font-extrabold text-white">Asistente para tu certificado personal TQSL</h3><p className="mt-1 text-xs text-slate-400">Paso {tqslGuideStep + 1} de 4</p></div>
              <button type="button" onClick={() => setShowTqslGuide(false)} className="rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-800" aria-label="Cerrar asistente">✕</button>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-cyan-400 transition-all" style={{width: ((tqslGuideStep + 1) * 25) + '%'}} /></div>
            {tqslGuideStep === 0 && <section className="mt-4 space-y-3 text-sm leading-6 text-slate-200">
              <h4 className="text-base font-bold text-white">1. Descargá el programa oficial TQSL</h4>
              <p>La solicitud del certificado se inicia desde el programa gratuito TrustedQSL (TQSL), instalado en una computadora Windows, macOS o Linux. Este proceso no se puede completar únicamente desde el navegador del teléfono.</p>
              <a href="https://www.arrl.org/tqsl-download" target="_blank" rel="noopener noreferrer" className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-700 px-4 py-3 font-bold text-white hover:bg-cyan-600">DESCARGAR TQSL DESDE ARRL <ExternalLink className="h-4 w-4" /></a>
            </section>}
            {tqslGuideStep === 1 && <section className="mt-4 space-y-3 text-sm leading-6 text-slate-200">
              <h4 className="text-base font-bold text-white">2. Crear la solicitud de certificado</h4>
              <ol className="list-decimal space-y-2 pl-5"><li>Abrí TQSL Certificates o el menú de certificados de TQSL.</li><li>Elegí <strong>Request New Callsign Certificate</strong> (solicitar nuevo certificado).</li><li>Ingresá tu indicativo, entidad DXCC, nombre legal, domicilio y correo electrónico.</li><li>Generá el archivo de solicitud TQ5 siguiendo las instrucciones del programa.</li></ol>
              <p className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-amber-100">Importante: conservá el archivo y la instalación original. ARRL indica que la solicitud y su respuesta deben corresponderse; no generes solicitudes repetidas ni borres archivos mientras esperás.</p>
              <a href="https://lotw.arrl.org/lotw-help/addcertreq/?lang=en" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-semibold text-cyan-300 underline">Ver instrucciones oficiales de solicitud <ExternalLink className="h-3.5 w-3.5" /></a>
            </section>}
            {tqslGuideStep === 2 && <section className="mt-4 space-y-3 text-sm leading-6 text-slate-200">
              <h4 className="text-base font-bold text-white">3. Verificar tu identidad ante ARRL</h4>
              <p>Para el primer certificado de indicativos emitidos fuera de Estados Unidos, ARRL solicita:</p>
              <ul className="list-disc space-y-1 pl-5"><li>Copia de tu autorización o licencia de radioaficionado.</li><li>Copia de otro documento oficial que muestre tu nombre y domicilio.</li></ul>
              <p>Podés enviar esos documentos directamente a <a className="font-bold text-cyan-300 underline" href="mailto:LoTW-help@arrl.org">LoTW-help@arrl.org</a>, presentarlos ante un DXCC Card Checker participante o enviarlos por correo postal a ARRL. Podés ocultar números sensibles que no sean necesarios.</p>
              <p className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-3 text-emerald-100"><strong>Privacidad:</strong> LogBook no solicita, recibe ni almacena estos documentos. Los datos personales y la documentación de identidad se entregan directamente a ARRL; nunca pasan por los servidores de LogBook.</p>
              <a href="https://lotw.arrl.org/lotw-help/authentication/?lang=en" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-semibold text-cyan-300 underline">Consultar requisitos oficiales de identidad <ExternalLink className="h-3.5 w-3.5" /></a>
            </section>}
            {tqslGuideStep === 3 && <section className="mt-4 space-y-3 text-sm leading-6 text-slate-200">
              <h4 className="text-base font-bold text-white">4. Instalar y proteger tu certificado</h4>
              <p>Una vez aprobada la solicitud, ARRL te enviará por correo las instrucciones y el archivo de respuesta TQ6. Cargalo en TQSL desde el mismo equipo en el que generaste la solicitud.</p>
              <p>Después configurá tu Station Location (ubicación de estación) y realizá una copia de seguridad protegida del certificado. La clave privada debe permanecer bajo tu control y no debe compartirse con LogBook ni con terceros.</p>
              <p className="rounded-lg border border-cyan-500/40 bg-cyan-950/30 p-3 text-cyan-100">La emisión y aprobación del certificado dependen exclusivamente de ARRL. Este asistente te guía en la solicitud; no emite certificados ni firma archivos por sí mismo. La integración técnica de firma desde LogBook se solicitará por separado a ARRL.</p>
              <a href="https://lotw.arrl.org/lotw-help/getting-started/?lang=en" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-semibold text-cyan-300 underline">Abrir guía oficial LoTW <ExternalLink className="h-3.5 w-3.5" /></a>
            </section>}
            <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-800 pt-4">
              <button type="button" onClick={() => setTqslGuideStep((step) => Math.max(0, step - 1))} disabled={tqslGuideStep === 0} className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-bold text-slate-200 disabled:opacity-30">Anterior</button>
              {tqslGuideStep < 3 ? <button type="button" onClick={() => setTqslGuideStep((step) => Math.min(3, step + 1))} className="rounded-lg bg-cyan-600 px-5 py-2 text-sm font-extrabold text-white hover:bg-cyan-500">Siguiente paso</button> : <button type="button" onClick={() => setShowTqslGuide(false)} className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-extrabold text-white hover:bg-emerald-500">Finalizar</button>}
            </div>
            <p className="mt-3 text-center text-[11px] text-slate-500">Ayuda de terceros: ARRL / Logbook of The World. LogBook eQSL EXPRESS no interviene en la verificación.</p>
          </div>
        </div>
      )}
    </div>
  );
};
