import type { QSO } from '../types';

export const ADIF_VERSION = '3.1.8';

export const ADIF_BAND_RANGES: Array<{ name: string; min: number; max: number }> = [
  { name: '2190m', min: 0.1357, max: 0.1378 }, { name: '630m', min: 0.472, max: 0.479 },
  { name: '560m', min: 0.501, max: 0.504 }, { name: '160m', min: 1.8, max: 2.0 },
  { name: '80m', min: 3.5, max: 4.0 }, { name: '60m', min: 5.06, max: 5.45 },
  { name: '40m', min: 7.0, max: 7.3 }, { name: '30m', min: 10.1, max: 10.15 },
  { name: '20m', min: 14.0, max: 14.35 }, { name: '17m', min: 18.068, max: 18.168 },
  { name: '15m', min: 21.0, max: 21.45 }, { name: '12m', min: 24.89, max: 24.99 },
  { name: '10m', min: 28.0, max: 29.7 }, { name: '8m', min: 40, max: 45 },
  { name: '6m', min: 50, max: 54 }, { name: '5m', min: 54.000001, max: 69.9 },
  { name: '4m', min: 70, max: 71 }, { name: '2m', min: 144, max: 148 },
  { name: '1.25m', min: 222, max: 225 }, { name: '70cm', min: 420, max: 450 },
  { name: '33cm', min: 902, max: 928 }, { name: '23cm', min: 1240, max: 1300 },
  { name: '13cm', min: 2300, max: 2450 }, { name: '9cm', min: 3300, max: 3500 },
  { name: '6cm', min: 5650, max: 5925 }, { name: '3cm', min: 10000, max: 10500 },
  { name: '1.25cm', min: 24000, max: 24250 }, { name: '6mm', min: 47000, max: 47200 },
  { name: '4mm', min: 75500, max: 81000 }, { name: '2.5mm', min: 119980, max: 123000 },
  { name: '2mm', min: 134000, max: 149000 }, { name: '1mm', min: 241000, max: 250000 },
  { name: 'submm', min: 300000, max: 7500000 },
];

const PRIMARY_MODES = new Set([
  'AM','ARDOP','ATV','CHIP','CLO','CONTESTI','CW','DIGITALVOICE','DOMINO','DYNAMIC','FAX','FM',
  'FSK441','FSK','FT8','HELL','ISCAT','JT4','JT6M','JT9','JT44','JT65','MFSK','MSK144','MTONE',
  'MT63','OFDM','OLIVIA','OPERA','PAC','PAX','PKT','PSK','PSK2K','Q15','QRA64','ROS','RTTY',
  'RTTYM','SSB','SSTV','T10','THOR','THRB','TOR','V4','VOI','WINMOR','WSPR',
]);
const SUBMODE_PARENT: Record<string,string> = {
  LSB:'SSB', USB:'SSB', PCW:'CW',
  C4FM:'DIGITALVOICE', DMR:'DIGITALVOICE', DSTAR:'DIGITALVOICE', 'D-STAR':'DIGITALVOICE',
  M17:'DIGITALVOICE', FREEDV:'DIGITALVOICE', 'FREE DV':'DIGITALVOICE',
  FREEDATA:'DYNAMIC', 'VARA HF':'DYNAMIC', 'VARA SATELLITE':'DYNAMIC', 'VARA FM 1200':'DYNAMIC', 'VARA FM 9600':'DYNAMIC',
  CHIP64:'CHIP', CHIP128:'CHIP', 'DOM-M':'DOMINO', DOM4:'DOMINO', DOM5:'DOMINO', DOM8:'DOMINO', DOM11:'DOMINO', DOM16:'DOMINO', DOM22:'DOMINO', DOM44:'DOMINO', DOM88:'DOMINO', DOMINOEX:'DOMINO', DOMINOF:'DOMINO',
  SCAMP_FAST:'FSK', SCAMP_SLOW:'FSK', SCAMP_VSLOW:'FSK', FMHELL:'HELL', FSKH105:'HELL', FSKH245:'HELL', FSKHELL:'HELL', HELL80:'HELL', HELLX5:'HELL', HELLX9:'HELL', HFSK:'HELL', PSKHELL:'HELL', SLOWHELL:'HELL',
  'ISCAT-A':'ISCAT', 'ISCAT-B':'ISCAT', FSQCALL:'MFSK', JTMS:'MFSK', MFSK4:'MFSK', MFSK8:'MFSK', MFSK11:'MFSK', MFSK16:'MFSK', MFSK22:'MFSK', MFSK31:'MFSK', MFSK32:'MFSK', MFSK64:'MFSK', MFSK64L:'MFSK', MFSK128:'MFSK', MFSK128L:'MFSK', JTTY:'MFSK',
  SCAMP_OO:'MTONE', SCAMP_OO_SLW:'MTONE', RIBBIT_PIX:'OFDM', RIBBIT_SMS:'OFDM',
  'OLIVIA 4/125':'OLIVIA', 'OLIVIA 4/250':'OLIVIA', 'OLIVIA 8/250':'OLIVIA', 'OLIVIA 8/500':'OLIVIA', 'OLIVIA 16/500':'OLIVIA', 'OLIVIA 16/1000':'OLIVIA', 'OLIVIA 32/1000':'OLIVIA',
  'OPERA-BEACON':'OPERA', 'OPERA-QSO':'OPERA', PAC2:'PAC', PAC3:'PAC', PAC4:'PAC', PAX2:'PAX',
  '8PSK125':'PSK', '8PSK125F':'PSK', '8PSK125FL':'PSK', '8PSK250':'PSK', '8PSK250F':'PSK', '8PSK250FL':'PSK', '8PSK500':'PSK', '8PSK500F':'PSK', '8PSK1000':'PSK', '8PSK1000F':'PSK', '8PSK1200F':'PSK',
  FSK31:'PSK', PSK10:'PSK', PSK63F:'PSK', PSK63RC4:'PSK', PSK63RC5:'PSK', PSK63RC10:'PSK', PSK63RC20:'PSK', PSK63RC32:'PSK', PSK125:'PSK', PSK125C12:'PSK', PSK125R:'PSK', PSK125RC10:'PSK', PSK125RC12:'PSK', PSK125RC16:'PSK', PSK125RC4:'PSK', PSK125RC5:'PSK', PSK250:'PSK', PSK250C6:'PSK', PSK250R:'PSK', PSK250RC2:'PSK', PSK250RC3:'PSK', PSK250RC5:'PSK', PSK250RC6:'PSK', PSK250RC7:'PSK', PSK500:'PSK', PSK500C2:'PSK', PSK500C4:'PSK', PSK500R:'PSK', PSK500RC2:'PSK', PSK500RC3:'PSK', PSK500RC4:'PSK', PSK800C2:'PSK', PSK800RC2:'PSK', PSK1000:'PSK', PSK1000C2:'PSK', PSK1000R:'PSK', PSK1000RC2:'PSK', PSKAM10:'PSK', PSKAM31:'PSK', PSKAM50:'PSK', PSKFEC31:'PSK', QPSK31:'PSK', QPSK63:'PSK', QPSK125:'PSK', QPSK250:'PSK', QPSK500:'PSK', SIM31:'PSK',
  QRA64A:'QRA64', QRA64B:'QRA64', QRA64C:'QRA64', QRA64D:'QRA64', QRA64E:'QRA64', 'ROS-EME':'ROS', 'ROS-HF':'ROS', 'ROS-MF':'ROS', ASCI:'RTTY',
  'THOR-M':'THOR', THOR4:'THOR', THOR5:'THOR', THOR8:'THOR', THOR11:'THOR', THOR16:'THOR', THOR22:'THOR', THOR25X4:'THOR', THOR50X1:'THOR', THOR50X2:'THOR', THOR100:'THOR',
  THRBX:'THRB', THRBX1:'THRB', THRBX2:'THRB', THRBX4:'THRB', THROB1:'THRB', THROB2:'THRB', THROB4:'THRB', AMTORFEC:'TOR', GTOR:'TOR', NAVTEX:'TOR', SITORB:'TOR',
  JT4A:'JT4', JT4B:'JT4', JT4C:'JT4', JT4D:'JT4', JT4E:'JT4', JT4F:'JT4', JT4G:'JT4',
  'JT9-5':'JT9', 'JT9-10':'JT9', 'JT9-30':'JT9', JT9A:'JT9', JT9B:'JT9', JT9C:'JT9', JT9D:'JT9', JT9E:'JT9', 'JT9E FAST':'JT9', JT9F:'JT9', 'JT9F FAST':'JT9', JT9G:'JT9', 'JT9G FAST':'JT9', JT9H:'JT9', 'JT9H FAST':'JT9',
  JT65B2:'JT65', JT65C2:'JT65',
  FT4:'MFSK', JS8:'MFSK', FST4:'MFSK', FST4W:'MFSK', FT2:'MFSK', Q65:'MFSK',
  PSK31:'PSK', PSK63:'PSK', JT65A:'JT65', JT65B:'JT65', JT65C:'JT65',
  'JT9-1':'JT9', 'JT9-2':'JT9',
};
const CANONICAL_SUBMODE: Record<string,string> = { 'D-STAR':'DSTAR', 'FREE DV':'FREEDV' };

export function normalizeAdifModeSelection(selection: string, suppliedSubmode = ''): { mode: string; submode: string; valid: boolean } {
  const raw = String(selection || '').trim().toUpperCase();
  const supplied = String(suppliedSubmode || '').trim().toUpperCase();
  if (!raw) return { mode: '', submode: '', valid: false };
  if (raw === 'VOI') return { mode: 'DIGITALVOICE', submode: supplied, valid: true };
  const canonical = CANONICAL_SUBMODE[raw] || raw;
  if (supplied) {
    const parent = SUBMODE_PARENT[supplied] || (PRIMARY_MODES.has(raw) ? raw : '');
    return parent ? { mode: parent, submode: CANONICAL_SUBMODE[supplied] || supplied, valid: true } : { mode: '', submode: '', valid: false };
  }
  if (SUBMODE_PARENT[canonical]) return { mode: SUBMODE_PARENT[canonical], submode: canonical, valid: true };
  if (PRIMARY_MODES.has(canonical)) return { mode: canonical, submode: '', valid: true };
  return { mode: '', submode: '', valid: false };
}

export function adifModeOptionLabel(selection: string): string {
  const info = normalizeAdifModeSelection(selection);
  return info.submode ? `${selection} — ${info.mode}` : selection;
}

export function displayAdifMode(mode: string, submode = ''): string {
  const value = String(mode || '').trim().toUpperCase();
  const sub = String(submode || '').trim().toUpperCase();
  if (!sub) return value === 'VOI' ? 'DIGITALVOICE' : value;
  const shownSubmode = sub === 'DSTAR' ? 'D-STAR' : sub === 'FREEDV' ? 'FreeDV' : sub;
  return `${value === 'VOI' ? 'DIGITALVOICE' : value} (${shownSubmode})`;
}

export function bandForFrequency(frequencyMHz: number): string {
  return ADIF_BAND_RANGES.find((band) => frequencyMHz >= band.min && frequencyMHz <= band.max)?.name || '';
}

export function isAdifBand(band: string): boolean {
  return ADIF_BAND_RANGES.some((item) => item.name.toUpperCase() === String(band || '').trim().toUpperCase());
}

export function adifField(name: string, value: unknown): string {
  const clean = String(value ?? '').trim();
  return clean ? `<${name}:${clean.length}>${clean}` : '';
}

export function parseAdifRecords(source: string): QSO[] {
  const input = String(source || '');
  const tag = /<([A-Z0-9_]+)(?::(\d+)(?::[^>]*)?)?>/ig;
  const parsed: QSO[] = [];
  let inBody = false;
  let fields: Record<string,string> = {};
  const commitRecord = () => {
    const call = String(fields.CALL || '').trim().toUpperCase();
    const rawDate = String(fields.QSO_DATE || '').trim();
    const rawTime = String(fields.TIME_ON || '').trim();
    if (!call || !/^\d{8}$/.test(rawDate) || !/^\d{4}(?:\d{2})?$/.test(rawTime)) return;
    const date = `${rawDate.slice(0,4)}-${rawDate.slice(4,6)}-${rawDate.slice(6,8)}`;
    const parsedDate = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0,10) !== date) return;
    const time = `${rawTime.slice(0,2)}:${rawTime.slice(2,4)}`;
    const frequency = String(fields.FREQ || '').replace(',', '.');
    const numericFrequency = Number(frequency);
    const band = String(fields.BAND || (Number.isFinite(numericFrequency) ? bandForFrequency(numericFrequency) : '')).toLowerCase();
    const modeInfo = normalizeAdifModeSelection(fields.MODE || '', fields.SUBMODE || '');
    if (!band || !modeInfo.valid) return;
    const knownFields = new Set(['CALL','QSO_DATE','TIME_ON','BAND','FREQ','MODE','SUBMODE','RST_SENT','RST_RCVD','EMAIL','NAME','COUNTRY','GRIDSQUARE','COMMENT','NOTES','STX_STRING','SRX_STRING','STATION_CALLSIGN','MY_CALLSIGN','OPERATOR','MY_CITY','MY_GRIDSQUARE','MY_CQ_ZONE','MY_ITU_ZONE','TX_PWR','APP_LOGBOOK_OPERATOR_NAME','QSL_SENT','QSL_RCVD','MY_SIG','MY_SIG_INFO']);
    parsed.push({
      id: `adif-${Date.now()}-${Math.random().toString(36).slice(2,8)}`,
      callsign: call, date, time, adifTimeOn: rawTime, band, frequency: frequency || '',
      mode: modeInfo.mode, ...(modeInfo.submode ? { submode: modeInfo.submode } : {}),
      rstSent: fields.RST_SENT || '59', rstRcvd: fields.RST_RCVD || '59',
      email: fields.EMAIL || '', name: fields.NAME || '', country: fields.COUNTRY || '',
      grid: fields.GRIDSQUARE || '', notes: fields.COMMENT || fields.NOTES || '',
      ...(fields.COMMENT !== undefined ? { adifComment: fields.COMMENT } : {}),
      ...(fields.NOTES !== undefined ? { adifNotes: fields.NOTES } : {}),
      ...(fields.QSL_SENT !== undefined ? { adifQslSent: fields.QSL_SENT } : {}),
      ...(fields.QSL_RCVD !== undefined ? { adifQslRcvd: fields.QSL_RCVD } : {}),
      exchangeSent: fields.STX_STRING || '', exchangeReceived: fields.SRX_STRING || '',
      stationCallsign: fields.STATION_CALLSIGN || fields.MY_CALLSIGN || '',
      ...(fields.OPERATOR || fields.APP_LOGBOOK_OPERATOR_NAME ? { contestData: { ...(fields.OPERATOR ? { __operatorCallsign: fields.OPERATOR } : {}), ...(fields.APP_LOGBOOK_OPERATOR_NAME ? { __operatorName: fields.APP_LOGBOOK_OPERATOR_NAME } : {}) } } : {}),
      ...(fields.MY_CITY || fields.MY_GRIDSQUARE || fields.MY_CQ_ZONE || fields.MY_ITU_ZONE || fields.TX_PWR ? { contestStationData: { location: fields.MY_CITY || '', grid: fields.MY_GRIDSQUARE || '', cqZone: fields.MY_CQ_ZONE || '', ituZone: fields.MY_ITU_ZONE || '', power: fields.TX_PWR || '' } } : {}),
      qslSent: /^Y$/i.test(fields.QSL_SENT || ''), qslRcvd: /^Y$/i.test(fields.QSL_RCVD || ''),
      adifExtraFields: {
        ...Object.fromEntries(Object.entries(fields).filter(([key]) => !knownFields.has(key))),
        ...(fields.MY_SIG && fields.MY_SIG.toUpperCase() !== 'LLOTA' ? { MY_SIG: fields.MY_SIG } : {}),
        ...(fields.MY_SIG_INFO && fields.MY_SIG?.toUpperCase() !== 'LLOTA' ? { MY_SIG_INFO: fields.MY_SIG_INFO } : {}),
      },
      ...(fields.MY_SIG?.toUpperCase() === 'LLOTA' && fields.MY_SIG_INFO ? { llotaReference: fields.MY_SIG_INFO } : {}),
    });
  };
  let match: RegExpExecArray | null;
  while ((match = tag.exec(input))) {
    const name = match[1].toUpperCase();
    if (name === 'EOH') { inBody = true; fields = {}; continue; }
    if (!inBody) continue;
    if (name === 'EOR') { commitRecord(); fields = {}; continue; }
    if (match[2] === undefined) continue;
    const length = Number(match[2]);
    if (!Number.isSafeInteger(length) || length < 0) continue;
    const valueStart = tag.lastIndex;
    fields[name] = input.slice(valueStart, valueStart + length).trim();
    tag.lastIndex = valueStart + length;
  }
  return parsed;
}

export function qsoToAdifRecord(qso: QSO, operatorCallsign: string): string {
  const frequency = String(qso.frequency || '').trim().replace(',', '.');
  const numericFrequency = Number(frequency);
  let band = String(qso.band || '').trim().toLowerCase();
  if (!isAdifBand(band)) {
    const frequencyBand = Number.isFinite(numericFrequency) ? bandForFrequency(numericFrequency) : '';
    if (frequencyBand) band = frequencyBand;
    else throw new Error('La banda 11 metros/CB o una banda no reconocida no forma parte de la enumeración amateur ADIF.');
  }
  if (!/^\d{8}$/.test(String(qso.date || '').replace(/-/g,''))) throw new Error('Fecha QSO inválida.');
  const storedAdifTime = String(qso.adifTimeOn || '').trim();
  const time = /^\d{4}(?:\d{2})?$/.test(storedAdifTime) ? storedAdifTime : String(qso.time || '').replace(/:/g,'');
  if (!/^\d{4}(?:\d{2})?$/.test(time)) throw new Error('Hora UTC inválida.');
  if (!String(qso.callsign || '').trim()) throw new Error('Falta el indicativo corresponsal.');
  const modeInfo = normalizeAdifModeSelection(qso.mode, qso.submode || '');
  if (!modeInfo.valid) throw new Error(`Modo ADIF no reconocido: ${qso.mode}`);
  const derivedBand = Number.isFinite(numericFrequency) ? bandForFrequency(numericFrequency) : '';
  if (frequency && (!Number.isFinite(numericFrequency) || numericFrequency <= 0 || !derivedBand)) throw new Error(`La frecuencia ${frequency} MHz no pertenece a una banda ADIF reconocida.`);
  if (derivedBand && derivedBand !== band) throw new Error(`La frecuencia ${frequency} MHz no corresponde a la banda ${band} (corresponde a ${derivedBand}).`);
  const fields: string[] = [
    adifField('CALL', String(qso.callsign).toUpperCase()),
    adifField('QSO_DATE', String(qso.date).replace(/-/g,'')),
    adifField('TIME_ON', time.length === 4 ? time + '00' : time),
    adifField('BAND', band),
    adifField('FREQ', frequency),
    adifField('MODE', modeInfo.mode),
    adifField('SUBMODE', modeInfo.submode),
    adifField('STATION_CALLSIGN', qso.stationCallsign || operatorCallsign),
    adifField('OPERATOR', qso.contestData?.__operatorCallsign || qso.stationCallsign || operatorCallsign),
    adifField('APP_LOGBOOK_OPERATOR_NAME', qso.contestData?.__operatorName),
    adifField('RST_SENT', qso.rstSent || '59'), adifField('RST_RCVD', qso.rstRcvd || '59'),
    adifField('NAME', qso.name), adifField('COUNTRY', qso.country),
    adifField('GRIDSQUARE', qso.grid), adifField('COMMENT', qso.adifComment !== undefined || qso.adifNotes !== undefined ? qso.adifComment : qso.notes),
    adifField('NOTES', qso.adifNotes),
    adifField('EMAIL', qso.email), adifField('STX_STRING', qso.exchangeSent),
    adifField('SRX_STRING', qso.exchangeReceived),
    adifField('QSL_SENT', qso.qslSent ? 'Y' : (qso.adifQslSent || 'N')), adifField('QSL_RCVD', qso.qslRcvd ? 'Y' : (qso.adifQslRcvd || 'N')),
    adifField('MY_SIG', qso.llotaReference ? 'LLOTA' : qso.adifExtraFields?.MY_SIG),
    adifField('MY_SIG_INFO', qso.llotaReference || qso.adifExtraFields?.MY_SIG_INFO),
    adifField('MY_CITY', qso.contestStationData?.location),
    adifField('MY_GRIDSQUARE', qso.contestStationData?.grid),
    adifField('MY_CQ_ZONE', qso.contestStationData?.cqZone),
    adifField('MY_ITU_ZONE', qso.contestStationData?.ituZone),
    adifField('TX_PWR', qso.contestStationData?.power),
  ].filter(Boolean);
  for (const [key, value] of Object.entries(qso.contestData || {})) {
    if (key.startsWith('__')) continue;
    const tag = `APP_LOGBOOK_${key.replace(/[^A-Z0-9_]/gi, '_').toUpperCase()}`;
    if (/^[A-Z][A-Z0-9_]*$/.test(tag)) fields.push(adifField(tag, value));
  }
  const reserved = new Set(['CALL','QSO_DATE','TIME_ON','BAND','FREQ','MODE','SUBMODE','STATION_CALLSIGN','OPERATOR','APP_LOGBOOK_OPERATOR_NAME','MY_CITY','MY_GRIDSQUARE','MY_CQ_ZONE','MY_ITU_ZONE','TX_PWR','RST_SENT','RST_RCVD','NAME','COUNTRY','GRIDSQUARE','COMMENT','EMAIL','STX_STRING','SRX_STRING','QSL_SENT','QSL_RCVD','MY_SIG','MY_SIG_INFO']);
  for (const [rawName, rawValue] of Object.entries(qso.adifExtraFields || {})) {
    const name = rawName.toUpperCase();
    if (/^[A-Z][A-Z0-9_]*$/.test(name) && !reserved.has(name)) fields.push(adifField(name, rawValue));
  }
  return fields.join('') + '<EOR>';
}

export function exportAdifFile(qsos: QSO[], operatorCallsign: string): string {
  const nowIso = new Date().toISOString();
  const createdTimestamp = `${nowIso.slice(0,4)}${nowIso.slice(5,7)}${nowIso.slice(8,10)} ${nowIso.slice(11,13)}${nowIso.slice(14,16)}${nowIso.slice(17,19)}`;
  const header = [
    'LogBook eQSL Express ADIF export',
    adifField('ADIF_VER', ADIF_VERSION),
    adifField('PROGRAMID', 'LogBook eQSL Express'),
    adifField('PROGRAMVERSION', '1.0'),
    adifField('CREATED_TIMESTAMP', createdTimestamp),
    '<EOH>',
  ].join('\r\n');
  const records = qsos.filter((q) => !/11\s*metros|11m/i.test(String(q.band || '')))
    .map((q) => {
      try {
        return qsoToAdifRecord(q, operatorCallsign);
      } catch (error) {
        const callsign = String(q.callsign || 'SIN INDICATIVO').trim().toUpperCase();
        const band = String(q.band || 'sin banda').trim();
        const frequency = String(q.frequency || 'sin frecuencia').trim();
        const detail = error instanceof Error ? error.message : 'Dato incompatible con ADIF.';
        throw new Error(`${detail} QSO: ${callsign} · Banda: ${band} · Frecuencia: ${frequency} MHz.`);
      }
    });
  return header + '\r\n' + records.join('\r\n') + '\r\n';
}
