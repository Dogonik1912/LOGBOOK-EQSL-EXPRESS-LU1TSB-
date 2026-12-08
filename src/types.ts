/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface QSO {
  id: string;
  callsign: string;      // Corresponsal
  stationCallsign?: string; // Indicativo o SD propia con la que se realizó el QSO
  date: string;          // YYYY-MM-DD (UTC)
  time: string;          // HH:MM (UTC)
  band: string;          // e.g. "40m", "20m", etc.
  frequency: string;     // e.g. "7.125" MHz
  mode: string;          // ADIF MODE value (canonical)
  submode?: string;      // ADIF SUBMODE value, when applicable
  rstSent: string;       // e.g. "59", "599", "-05"
  rstRcvd: string;       // e.g. "59", "599", "+02"
  email: string;         // Email del corresponsal (se completa al elegir MAIL)
  eqslDeliveryMethod?: 'email' | 'whatsapp' | 'telegram' | 'tiktok' | 'eqsl_post'; // Vía elegida para la eQSL de este QSO
  whatsapp?: string;     // WhatsApp / Teléfono (dígitos limpios para wa.me)
  whatsappRaw?: string;  // Formato original (ej. 0054 9 388...)
  whatsappUsername?: string; // Alias de WhatsApp cuando esté disponible
  telegram?: string;     // Usuario Telegram sin @
  name?: string;         // Nombre del operador corresponsal
  country?: string;      // País / Entidad DXCC
  grid?: string;         // Grid Locator (ej. GF05te)
  notes?: string;        // Comentarios adicionales
  qslSent?: boolean;     // eQSL enviada
  qslRcvd?: boolean;     // eQSL recibida
  exchangeSent?: string;   // Progresivo/intercambio enviado en concursos
  exchangeReceived?: string; // Progresivo/intercambio recibido en concursos
  contestData?: Record<string, string>; // Campos personalizados del corresponsal en el concurso
  contestStationData?: Record<string, string>; // Datos propios de estación usados en el concurso
  contestLogId?: string; // Identificador del log de concurso
  contestLogName?: string; // Nombre del log de concurso
  contestType?: string; // Tipo/código del concurso para exportación Cabrillo
  mapActivityAt?: number; // Marca temporal local para mostrar actividad en el mapamundi durante 30 minutos
  llotaReference?: string; // Referencia LLOTA oficial asociada únicamente a este QSO
  llotaReferenceName?: string; // Nombre del lugar según el catálogo oficial LLOTA
  llotaActivityId?: string;
  llotaActivityType?: string;
  sotaReference?: string; // Referencia SOTA asociada únicamente a este QSO
  sotaReferenceName?: string; // Nombre de la cima SOTA
  iotaReference?: string; // Referencia IOTA asociada únicamente a este QSO
  iotaReferenceName?: string; // Nombre del grupo/isla IOTA
}

export interface UserSettings {
  callsign: string;
  operatorName: string;
  email: string;
  qth: string;
  grid: string;
  qrzUser: string;
  qrzPass: string;
  eqslUser?: string;
  eqslPass?: string;
}

// Hosts precargados fijos en el código (REGLA PRIORIDAD 6)
export const QRZ_API_URL = 'https://xmldata.qrz.com/xml/current/';
export const QRZ_LOGIN_URL = 'https://www.qrz.com/login';
export const EQSL_URL = 'https://www.eqsl.cc/qslcard/';

// Fallback por defecto según requerimiento
export const DEFAULT_CALLSIGN = 'LU1TSB';

export const HAM_BANDS = [
  { name: '2190m', defaultFreq: '0.136', type: 'LF' },
  { name: '630m', defaultFreq: '0.475', type: 'MF' },
  { name: '560m', defaultFreq: '0.502', type: 'MF' },
  { name: '160m', defaultFreq: '1.840', type: 'HF' },
  { name: '80m', defaultFreq: '3.650', type: 'HF' },
  { name: '60m', defaultFreq: '5.357', type: 'HF' },
  { name: '40m', defaultFreq: '7.120', type: 'HF' },
  { name: '30m', defaultFreq: '10.136', type: 'HF' },
  { name: '20m', defaultFreq: '14.200', type: 'HF' },
  { name: '17m', defaultFreq: '18.100', type: 'HF' },
  { name: '15m', defaultFreq: '21.250', type: 'HF' },
  { name: '12m', defaultFreq: '24.930', type: 'HF' },
  { name: '10m', defaultFreq: '28.400', type: 'HF' },
  { name: '8m', defaultFreq: '40.680', type: 'VHF' },
  { name: '5m', defaultFreq: '54.000', type: 'VHF' },
  { name: '4m', defaultFreq: '70.200', type: 'VHF' },
  { name: '2m', defaultFreq: '144.300', type: 'VHF' },
  { name: '1.25m', defaultFreq: '223.500', type: 'VHF' },
  { name: '70cm', defaultFreq: '432.200', type: 'UHF' },
  { name: '33cm', defaultFreq: '915.000', type: 'UHF' },
  { name: '23cm', defaultFreq: '1296.000', type: 'SHF' },
  { name: '13cm', defaultFreq: '2320.000', type: 'SHF' },
  { name: '9cm', defaultFreq: '3400.000', type: 'SHF' },
  { name: '6cm', defaultFreq: '5760.000', type: 'SHF' },
  { name: '3cm', defaultFreq: '10368.000', type: 'SHF' },
  { name: '1.25cm', defaultFreq: '24192.000', type: 'EHF' },
  { name: '6mm', defaultFreq: '47088.000', type: 'EHF' },
  { name: '4mm', defaultFreq: '76032.000', type: 'EHF' },
  { name: '2.5mm', defaultFreq: '122250.000', type: 'EHF' },
  { name: '2mm', defaultFreq: '134000.000', type: 'EHF' },
  { name: '1mm', defaultFreq: '241000.000', type: 'EHF' },
  { name: 'submm', defaultFreq: '300000.000', type: 'EHF' },
  // Banda ciudadana separada: no pertenece a la enumeración BAND de ADIF.
  { name: '11 metros', defaultFreq: '27.125', type: 'CB' },
];

export const HAM_MODES = [
  // Modos principales de la enumeración ADIF 3.1.8 y sus submodos de uso habitual.
  'AM', 'ARDOP', 'ATV', 'CHIP', 'CLO', 'CONTESTI', 'CW', 'DIGITALVOICE',
  'DOMINO', 'DYNAMIC', 'FAX', 'FM', 'FSK441', 'FSK', 'FT8', 'HELL',
  'ISCAT', 'JT4', 'JT6M', 'JT9', 'JT44', 'JT65', 'MFSK', 'MSK144',
  'MTONE', 'MT63', 'OFDM', 'OLIVIA', 'OPERA', 'PAC', 'PAX', 'PKT',
  'PSK', 'PSK2K', 'Q15', 'QRA64', 'ROS', 'RTTY', 'RTTYM', 'SSB',
  'SSTV', 'T10', 'THOR', 'THRB', 'TOR', 'V4', 'VOI', 'WINMOR', 'WSPR',
  // Selecciones de submodo: se guardan como MODE + SUBMODE, nunca como modos inventados.
  'LSB', 'USB', 'PCW', 'C4FM', 'DMR', 'D-STAR', 'M17', 'FreeDV',
  'FT4', 'JS8', 'FST4', 'FST4W', 'FT2', 'Q65', 'PSK31', 'PSK63',
  'JT65A', 'JT65B', 'JT65C', 'JT9-1', 'JT9-2', 'MSK144',
];
