import type { QSO } from '../types';
import { countryForCallsign } from './callsignCountry';

const stationType = (value: string): 'ham' | '11m' | '' => {
  const call = String(value || '').trim().toUpperCase();
  if (/^(?:DOGON1K|[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4})$/.test(call)) return '11m';
  if (/^[A-Z0-9]{1,3}[0-9][A-Z0-9]{1,7}(?:\/[A-Z0-9]{1,5})?$/.test(call)) return 'ham';
  return '';
};

const is11mQso = (qso: QSO) => {
  const band = String(qso.band || '');
  if (/11\s*metros?|11\s*m\b|27\s*mhz|banda ciudadana|\bcb\b/i.test(band)) return true;
  const frequency = Number(String(qso.frequency || '').replace(',', '.'));
  return Number.isFinite(frequency) && frequency >= 26.965 && frequency <= 27.999;
};

export async function persistProfileContacts(qsos: QSO[], activeCallsignValue?: string) {
  const token = localStorage.getItem('community_chat_identity_token') || '';
  const activeCall = String(
    activeCallsignValue ||
    localStorage.getItem('community_chat_active_callsign') ||
    localStorage.getItem('community_chat_sd') || ''
  ).trim().toUpperCase();
  const activeType = stationType(activeCall);
  if (!token || !activeCall || !activeType || !Array.isArray(qsos)) return;

  const records = qsos.flatMap(qso => {
    if (!qso || !qso.id) return [];
    const explicitOwner = String(qso.stationCallsign || '').trim().toUpperCase();
    if (explicitOwner && explicitOwner !== activeCall) return [];
    if (is11mQso(qso) !== (activeType === '11m')) return [];
    const remote = String(qso.callsign || '').trim().toUpperCase();
    if (!remote || stationType(remote) !== activeType || remote === activeCall) return [];
    const date = String(qso.date || '').trim().slice(0, 10);
    const time = String(qso.time || qso.adifTimeOn || '').trim().replace(/^(\d{2})(\d{2})(\d{2})?$/, '$1:$2').slice(0, 5);
    const band = String(qso.band || '').trim();
    const frequency = Number(String(qso.frequency || '').trim().replace(',', '.'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) || !band || !Number.isFinite(frequency) || frequency <= 0) return [];
    const normalizedFrequency = frequency.toFixed(3);
    const mode = String(qso.mode || '').trim().toUpperCase();
    const calls = [activeCall, remote].sort((a, b) => a.localeCompare(b));
    return [{
      stationCallsign: activeCall,
      remoteCallsign: remote,
      date,
      time,
      band,
      frequency: normalizedFrequency,
      mode,
      country: countryForCallsign(remote, qso.country, activeType === '11m'),
      division: activeType === '11m' ? (remote.match(/^([0-9]{1,3})[A-Z]/)?.[1] || '') : '',
      stationType: activeType,
      qsoKey: [calls[0], calls[1], date, time, band.toLowerCase(), normalizedFrequency, mode].join('|'),
    }];
  });

  // No se elimina ni se reemplaza el historial local. La nube recibe únicamente
  // los contactos de la identidad seleccionada y autorizada.
  for (let offset = 0; offset < records.length; offset += 100) {
    const response = await fetch('/api/directory?action=profile-contacts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'profile-contacts',
        token,
        callsign: activeCall,
        records: records.slice(offset, offset + 100),
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result?.ok !== true || Number(result?.rejected || 0) > 0 || Number(result?.saved || 0) !== records.slice(offset, offset + 100).length) {
      throw new Error(result?.error || 'No se pudo sincronizar el historial de contactos.');
    }
  }
}
