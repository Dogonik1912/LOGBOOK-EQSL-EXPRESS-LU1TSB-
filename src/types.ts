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
  adifTimeOn?: string;   // Original ADIF TIME_ON (HHMM or HHMMSS), preserving seconds on import/export
  adifComment?: string;
  adifNotes?: string;
  adifQslSent?: string;
  adifQslRcvd?: string;
  adifExtraFields?: Record<string, string>; // ADIF fields preserved losslessly when not mapped to app fields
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
  satelliteName?: string; // Satélite utilizado en el QSO
  satelliteNorad?: number; // Identificador NORAD del satélite
  satelliteUplinkMHz?: number; // Frecuencia de subida registrada
  satelliteDownlinkMHz?: number; // Frecuencia de bajada registrada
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
  { name: '6m', defaultFreq: '50.150', type: 'VHF' },
  { name: '5m', defaultFreq: '54.100', type: 'VHF' },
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
  // Enumeración de modos ADIF 3.1.8. Las opciones de submodo se convierten
  // automáticamente en MODE + SUBMODE al guardar y exportar.
  'AM', 'ARDOP', 'ATV', 'CHIP', 'CLO', 'CONTESTI', 'CW', 'DIGITALVOICE',
  'DOMINO', 'DYNAMIC', 'FAX', 'FM', 'FSK441', 'FSK', 'FT8', 'HELL',
  'ISCAT', 'JT4', 'JT6M', 'JT9', 'JT44', 'JT65', 'MFSK', 'MSK144',
  'MTONE', 'MT63', 'OFDM', 'OLIVIA', 'OPERA', 'PAC', 'PAX', 'PKT',
  'PSK', 'PSK2K', 'Q15', 'QRA64', 'ROS', 'RTTY', 'RTTYM', 'SSB',
  'SSTV', 'T10', 'THOR', 'THRB', 'TOR', 'V4', 'WINMOR', 'WSPR',
  // Submodos oficiales ADIF 3.1.8
  '8PSK125', '8PSK125F', '8PSK125FL', '8PSK250', '8PSK250F', '8PSK250FL',
  '8PSK500', '8PSK1000', '8PSK1000F', '8PSK1200F',
  'AMTORFEC', 'ASCI', 'C4FM', 'CHIP64', 'CHIP128', 'DMR',
  'DOM-M', 'DOM4', 'DOM5', 'DOM8', 'DOM11', 'DOM16', 'DOM22', 'DOM44', 'DOM88', 'DOMINOEX', 'DOMINOF',
  'DSTAR', 'FMHELL', 'FREEDATA', 'FREEDV', 'FSK31', 'FSKH105', 'FSKH245', 'FSKHELL',
  'FSQCALL', 'FST4', 'FST4W', 'FT2', 'FT4', 'GTOR',
  'HELL80', 'HELLX5', 'HELLX9', 'HFSK', 'ISCAT-A', 'ISCAT-B', 'JS8',
  'JT4A', 'JT4B', 'JT4C', 'JT4D', 'JT4E', 'JT4F', 'JT4G',
  'JT9-1', 'JT9-2', 'JT9-5', 'JT9-10', 'JT9-30', 'JT9A', 'JT9B', 'JT9C', 'JT9D',
  'JT9E', 'JT9E FAST', 'JT9F', 'JT9F FAST', 'JT9G', 'JT9G FAST', 'JT9H', 'JT9H FAST',
  'JT65A', 'JT65B', 'JT65B2', 'JT65C', 'JT65C2', 'JTMS', 'JTTY',
  'LSB', 'M17', 'MFSK4', 'MFSK8', 'MFSK11', 'MFSK16', 'MFSK22', 'MFSK31',
  'MFSK32', 'MFSK64', 'MFSK64L', 'MFSK128', 'MFSK128L', 'NAVTEX',
  'OLIVIA 4/125', 'OLIVIA 4/250', 'OLIVIA 8/250', 'OLIVIA 8/500', 'OLIVIA 16/500', 'OLIVIA 16/1000', 'OLIVIA 32/1000',
  'OPERA-BEACON', 'OPERA-QSO', 'PAC2', 'PAC3', 'PAC4', 'PAX2', 'PCW',
  'PSK10', 'PSK31', 'PSK63', 'PSK63F', 'PSK63RC10', 'PSK63RC20', 'PSK63RC32', 'PSK63RC4', 'PSK63RC5',
  'PSK125', 'PSK125C12', 'PSK125R', 'PSK125RC10', 'PSK125RC12', 'PSK125RC16', 'PSK125RC4', 'PSK125RC5',
  'PSK250', 'PSK250C6', 'PSK250R', 'PSK250RC2', 'PSK250RC3', 'PSK250RC5', 'PSK250RC6', 'PSK250RC7',
  'PSK500', 'PSK500C2', 'PSK500C4', 'PSK500R', 'PSK500RC2', 'PSK500RC3', 'PSK500RC4', 'PSK800C2', 'PSK800RC2', 'PSK1000', 'PSK1000C2', 'PSK1000R', 'PSK1000RC2',
  'PSKAM10', 'PSKAM31', 'PSKAM50', 'PSKFEC31', 'PSKHELL',
  'QPSK31', 'QPSK63', 'QPSK125', 'QPSK250', 'QPSK500', 'Q65',
  'QRA64A', 'QRA64B', 'QRA64C', 'QRA64D', 'QRA64E',
  'RIBBIT_PIX', 'RIBBIT_SMS', 'ROS-EME', 'ROS-HF', 'ROS-MF',
  'SCAMP_FAST', 'SCAMP_OO', 'SCAMP_OO_SLW', 'SCAMP_SLOW', 'SCAMP_VSLOW', 'SIM31',
  'SITORB', 'SLOWHELL', 'THOR-M', 'THOR4', 'THOR5', 'THOR8', 'THOR11', 'THOR16',
  'THOR22', 'THOR25X4', 'THOR50X1', 'THOR50X2', 'THOR100',
  'THRBX', 'THRBX1', 'THRBX2', 'THRBX4', 'THROB1', 'THROB2', 'THROB4',
  'USB', 'VARA HF', 'VARA SATELLITE', 'VARA FM 1200', 'VARA FM 9600',
];
