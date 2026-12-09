import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Award, Download, Share2, X } from 'lucide-react';
import { countryForCallsign, is11MeterStationIdentifier } from '../services/callsignCountry';
import { getInitialAppLanguage, type AppLanguage } from '../services/appLanguage';
import { ShareLanguageSelector } from './ShareLanguageSelector';
import { InfoHelpButton } from './InfoHelpButton';

const countries = [
 ['AR','🇦🇷 Argentina'],['BR','🇧🇷 Brasil'],['PT','🇵🇹 Portugal'],['ES','🇪🇸 España'],['US','🇺🇸 Estados Unidos'],['GB','🇬🇧 Reino Unido'],['FR','🇫🇷 Francia'],['DE','🇩🇪 Alemania'],['IT','🇮🇹 Italia'],['NL','🇳🇱 Países Bajos'],['PL','🇵🇱 Polonia'],['RU','🇷🇺 Rusia'],['UA','🇺🇦 Ucrania'],['CN','🇨🇳 China'],['JP','🇯🇵 Japón'],['KR','🇰🇷 Corea del Sur'],['IN','🇮🇳 India'],['TR','🇹🇷 Turquía'],['SE','🇸🇪 Suecia'],['NO','🇳🇴 Noruega'],['DK','🇩🇰 Dinamarca'],['FI','🇫🇮 Finlandia'],['CZ','🇨🇿 Chequia'],['GR','🇬🇷 Grecia'],['RO','🇷🇴 Rumania'],['HU','🇭🇺 Hungría'],['CA','🇨🇦 Canadá'],['AU','🇦🇺 Australia'],['NZ','🇳🇿 Nueva Zelanda'],['CL','🇨🇱 Chile'],['UY','🇺🇾 Uruguay'],['PE','🇵🇪 Perú'],['BO','🇧🇴 Bolivia'],['PY','🇵🇾 Paraguay'],['CO','🇨🇴 Colombia'],['VE','🇻🇪 Venezuela'],['EC','🇪🇨 Ecuador'],['GT','🇬🇹 Guatemala'],['CR','🇨🇷 Costa Rica'],['HN','🇭🇳 Honduras'],['SV','🇸🇻 El Salvador'],['NI','🇳🇮 Nicaragua'],['MX','🇲🇽 México'],['ZA','🇿🇦 Sudáfrica'],['IS','🇮🇸 Islandia'],['IE','🇮🇪 Irlanda'],['CH','🇨🇭 Suiza'],['AT','🇦🇹 Austria'],['BE','🇧🇪 Bélgica'],['BG','🇧🇬 Bulgaria'],['HR','🇭🇷 Croacia'],['SI','🇸🇮 Eslovenia'],['SK','🇸🇰 Eslovaquia'],['LT','🇱🇹 Lituania'],['LV','🇱🇻 Letonia'],['EE','🇪🇪 Estonia'],['BY','🇧🇾 Bielorrusia'],['IL','🇮🇱 Israel'],['TH','🇹🇭 Tailandia'],['ID','🇮🇩 Indonesia'],['PH','🇵🇭 Filipinas'],['SG','🇸🇬 Singapur'],['MY','🇲🇾 Malasia'],['HK','🇭🇰 Hong Kong'],['TW','🇹🇼 Taiwán'],['PK','🇵🇰 Pakistán'],['BD','🇧🇩 Bangladés'],['LK','🇱🇰 Sri Lanka'],['EG','🇪🇬 Egipto'],['MA','🇲🇦 Marruecos'],['TN','🇹🇳 Túnez'],['KE','🇰🇪 Kenia'],['NG','🇳🇬 Nigeria'],['GH','🇬🇭 Ghana']
] as const;
// Prefijos internacionales de radioaficionado. Se evalúan primero los más largos
// para evitar que un prefijo general oculte una asignación más específica.
const callsignCountryPrefixes: Record<string, string> = {
  AR:'LU LW AY AZ', BR:'PY PP PR PT PU', PT:'CT CR CS', ES:'EA EB EC ED EE EF EG EH',
  US:'K N W AA AB AC AD AE AF AG AI AJ AK AL', GB:'G M 2E', FR:'F TM',
  DE:'DA DB DC DD DE DF DG DH DJ DK DL DM DN DO DP DQ DR', IT:'I', NL:'PA PB PC PD PE PF PG PH PI',
  PL:'3Z HF SN SO SP SQ SR', RU:'R UA UB UC UD UE UF UG UH UI', UA:'UR US UT UU UV UW UX UY UZ',
  CN:'B', JP:'JA JE JF JG JH ji JJ JK JL JM JN JO JP JQ JR JS', KR:'HL DS 6K 6L 6M 6N',
  IN:'VU', TR:'TA TB TC YM', SE:'SA SB SC SD SE SF SG SH SI SJ SK SL SM', NO:'LA LB LC LD LE LF LG LH LI LJ',
  DK:'5P 5Q OU OV OW OZ', FI:'OF OG OH OI', CZ:'OK', GR:'SV SZ', RO:'YO', HU:'HA',
  CA:'VA VE VO VY', AU:'VK', NZ:'ZL', CL:'CA CB CE XQ XR', UY:'CX', PE:'OA OB OC',
  BO:'CP', PY:'ZP', CO:'HK HJ', VE:'YV', EC:'HC HD', GT:'TG', CR:'TI', PA:'HP',
  HN:'HR', SV:'YS', NI:'YN', MX:'XE XF XG', ZA:'ZS ZR', IS:'TF', IE:'EI EJ',
  CH:'HB', AT:'OE', BE:'ON OO OP OQ OR OS OT', BG:'LZ', HR:'9A', SI:'S5',
  SK:'OM', LT:'LY', LV:'YL', EE:'ES', BY:'EU EV EW', IL:'4X 4Z',
  TH:'HS', ID:'YB YC YD YE YF YG YH', PH:'DU DV DW DX DY DZ', SG:'9V',
  MY:'9M', HK:'VR', TW:'BV', PK:'AP', BD:'S2', LK:'4P 4Q 4R',
  EG:'SU', MA:'CN', TN:'3V', KE:'5Z', NG:'5N', GH:'9G'
};
const detectCountryFromCallsign = (raw: string): string | null => {
  const call = raw.trim().toUpperCase();
  if (!call) return null;
  const detectedCountry = countryForCallsign(call, undefined, is11MeterStationIdentifier(call));
  if (!detectedCountry) return null;
  const match = countries.find((item) => item[1].replace(/^\S+\s+/, '') === detectedCountry);
  return match?.[0] || null;
};

const patentShareMessages: Record<AppLanguage, string> = {
 es:'Te comparto esta patente de radio. Pulsa el enlace para verla y descargarla:\n',
 en:'I am sharing this radio station plate with you. Open the link to view and download it:\n',
 'en-us':'I am sharing this radio station plate with you. Open the link to view and download it:\n',
 pt:'Partilho consigo esta patente de rádio. Abra o link para ver e descarregar:\n',
 'pt-br':'Estou compartilhando esta patente de rádio com você. Abra o link para visualizar e baixar:\n',
 fr:'Je vous partage cette plaque de radio. Ouvrez le lien pour la voir et la télécharger :\n',
 de:'Ich teile dieses Funkstationskennzeichen mit Ihnen. Öffnen Sie den Link, um es anzusehen und herunterzuladen:\n',
 it:'Ti condivido questa targa radio. Apri il link per visualizzarla e scaricarla:\n',
 nl:'Ik deel deze radioplaat met je. Open de link om deze te bekijken en te downloaden:\n',
 pl:'Udostępniam Ci tę tablicę radiową. Otwórz link, aby ją wyświetlić i pobrać:\n',
 ru:'Делюсь с вами этой радиостанционной табличкой. Откройте ссылку, чтобы посмотреть и скачать её:\n',
 uk:'Ділюся з вами цією радіотабличкою. Відкрийте посилання, щоб переглянути та завантажити її:\n',
 zh:'与您分享这张无线电台标牌。打开链接即可查看和下载：\n',
 ja:'この無線局プレートを共有します。リンクを開いて表示・ダウンロードしてください：\n',
 ko:'이 무선국 명판을 공유합니다. 링크를 열어 확인하고 다운로드하세요:\n',
 ar:'أشاركك لوحة محطة الراديو هذه. افتح الرابط لعرضها وتنزيلها:\n',
 hi:'मैं आपके साथ यह रेडियो स्टेशन प्लेट साझा कर रहा हूँ। इसे देखने और डाउनलोड करने के लिए लिंक खोलें:\n',
 tr:'Bu telsiz istasyonu plakasını sizinle paylaşıyorum. Görüntülemek ve indirmek için bağlantıyı açın:\n',
 sv:'Jag delar denna radioskylt med dig. Öppna länken för att visa och ladda ner den:\n',
 no:'Jeg deler dette radioskiltet med deg. Åpne lenken for å se og laste det ned:\n',
 da:'Jeg deler denne radioplade med dig. Åbn linket for at se og downloade den:\n',
 fi:'Jaan tämän radioaseman kilven kanssasi. Avaa linkki nähdäksesi ja ladataksesi sen:\n',
 cs:'Sdílím s vámi tuto tabulku radiostanice. Otevřete odkaz pro zobrazení a stažení:\n',
 el:'Μοιράζομαι μαζί σας αυτή την πινακίδα ραδιοσταθμού. Ανοίξτε τον σύνδεσμο για προβολή και λήψη:\n',
 ro:'Îți trimit această plăcuță de radio. Deschide linkul pentru a o vedea și descărca:\n',
 hu:'Megosztom Önnel ezt a rádiós táblát. Nyissa meg a linket a megtekintéshez és letöltéshez:\n',
 id:'Saya membagikan pelat stasiun radio ini kepada Anda. Buka tautan untuk melihat dan mengunduhnya:\n',
 th:'ฉันแชร์ป้ายสถานีวิทยุนี้ให้คุณ เปิดลิงก์เพื่อดูและดาวน์โหลด:\n',
};
const patentLanguageNames: Record<AppLanguage,string> = {
 es:'Español',en:'English (United Kingdom)','en-us':'English (U.S.A.)',pt:'Português', 'pt-br':'Português (Brasil)',fr:'Français',de:'Deutsch',it:'Italiano',nl:'Nederlands',pl:'Polski',ru:'Русский',uk:'Українська',zh:'中文',ja:'日本語',ko:'한국어',ar:'العربية',hi:'हिन्दी',tr:'Türkçe',sv:'Svenska',no:'Norsk',da:'Dansk',fi:'Suomi',cs:'Čeština',el:'Ελληνικά',ro:'Română',hu:'Magyar',id:'Bahasa Indonesia',th:'ไทย'
};
const buildPatentShareText=(language:AppLanguage,patentUrl:string)=>{
 const after={
  es:'\n\nDespués de descargarla, podés instalar LogBook eQSL EXPRESS y validar tu SD para acceder a todas las funciones.',
  en:'\n\nAfter downloading it, you can install LogBook eQSL EXPRESS and verify your callsign to access all features.',
  'en-us':'\n\nAfter downloading it, you can install LogBook eQSL EXPRESS and verify your callsign to access all features.',
  pt:'\n\nDepois de a descarregar, pode instalar o LogBook eQSL EXPRESS e validar o seu indicativo para aceder a todas as funcionalidades.',
  'pt-br':'\n\nDepois de baixar, você pode instalar o LogBook eQSL EXPRESS e validar sua SD para acessar todos os recursos.',
  fr:'\n\nAprès le téléchargement, vous pouvez installer LogBook eQSL EXPRESS et valider votre indicatif pour accéder à toutes les fonctionnalités.',
  de:'\n\nNach dem Download können Sie LogBook eQSL EXPRESS installieren und Ihr Rufzeichen verifizieren, um alle Funktionen zu nutzen.',
  it:'\n\nDopo averla scaricata, puoi installare LogBook eQSL EXPRESS e verificare il tuo nominativo per accedere a tutte le funzioni.',
  nl:'\n\nNa het downloaden kun je LogBook eQSL EXPRESS installeren en je roepnaam verifiëren om alle functies te gebruiken.',
  pl:'\n\nPo pobraniu możesz zainstalować LogBook eQSL EXPRESS i zweryfikować swój znak wywoławczy, aby uzyskać dostęp do wszystkich funkcji.',
  ru:'\n\nПосле загрузки вы можете установить LogBook eQSL EXPRESS и подтвердить свой позывной, чтобы получить доступ ко всем функциям.',
  uk:'\n\nПісля завантаження ви можете встановити LogBook eQSL EXPRESS і підтвердити свій позивний, щоб отримати доступ до всіх функцій.',
  zh:'\n\n下载后，您可以安装 LogBook eQSL EXPRESS 并验证您的呼号，以使用所有功能。',
  ja:'\n\nダウンロード後、LogBook eQSL EXPRESSをインストールし、コールサインを認証するとすべての機能を利用できます。',
  ko:'\n\n다운로드 후 LogBook eQSL EXPRESS를 설치하고 호출부호를 인증하면 모든 기능을 사용할 수 있습니다.',
  ar:'\n\nبعد التنزيل، يمكنك تثبيت LogBook eQSL EXPRESS والتحقق من نداء المحطة للوصول إلى جميع الميزات.',
  hi:'\n\nडाउनलोड करने के बाद, सभी सुविधाओं का उपयोग करने के लिए LogBook eQSL EXPRESS इंस्टॉल करें और अपना कॉलसाइन सत्यापित करें।',
  tr:'\n\nİndirdikten sonra LogBook eQSL EXPRESS uygulamasını yükleyebilir ve tüm özelliklere erişmek için çağrı işaretinizi doğrulayabilirsiniz.',
  sv:'\n\nEfter nedladdningen kan du installera LogBook eQSL EXPRESS och verifiera din anropssignal för att få tillgång till alla funktioner.',
  no:'\n\nEtter nedlasting kan du installere LogBook eQSL EXPRESS og bekrefte kallesignalet ditt for å få tilgang til alle funksjoner.',
  da:'\n\nEfter download kan du installere LogBook eQSL EXPRESS og bekræfte dit kaldesignal for at få adgang til alle funktioner.',
  fi:'\n\nLataamisen jälkeen voit asentaa LogBook eQSL EXPRESSin ja vahvistaa kutsumerkkisi käyttääksesi kaikkia toimintoja.',
  cs:'\n\nPo stažení můžete nainstalovat LogBook eQSL EXPRESS a ověřit svou volací značku, abyste získali přístup ke všem funkcím.',
  el:'\n\nΜετά τη λήψη, μπορείτε να εγκαταστήσετε το LogBook eQSL EXPRESS και να επαληθεύσετε το διακριτικό κλήσης σας για πρόσβαση σε όλες τις λειτουργίες.',
  ro:'\n\nDupă descărcare, poți instala LogBook eQSL EXPRESS și îți poți valida indicativul pentru a accesa toate funcțiile.',
  hu:'\n\nA letöltés után telepítheti a LogBook eQSL EXPRESS alkalmazást, és ellenőrizheti hívójelét az összes funkció eléréséhez.',
  id:'\n\nSetelah mengunduh, Anda dapat memasang LogBook eQSL EXPRESS dan memverifikasi tanda panggil untuk mengakses semua fitur.',
  th:'\n\nหลังจากดาวน์โหลดแล้ว คุณสามารถติดตั้ง LogBook eQSL EXPRESS และยืนยันเครื่องหมายเรียกขานเพื่อใช้งานฟีเจอร์ทั้งหมดได้',
 };
 return patentShareMessages[language]+patentUrl+(after[language]||after.en);
};

const W=1800, H=1200;
const APP_URL='https://logbook-eqsl-express-lu-1-tsb.vercel.app/';
const GENERATOR_URL=APP_URL+'?generador=patentes';

// Marca de agua fija, discreta y no editable; se aplica a todos los formatos.
const drawPatentWatermark=(ctx:CanvasRenderingContext2D,width:number,height:number,lightBackground=false)=>{
 ctx.save();
 ctx.textAlign='right';
 ctx.textBaseline='bottom';
 ctx.font='600 27px system-ui,sans-serif';
 ctx.fillStyle=lightBackground?'rgba(20,45,75,.48)':'rgba(255,255,255,.62)';
 ctx.shadowColor=lightBackground?'rgba(255,255,255,.45)':'rgba(0,0,0,.35)';
 ctx.shadowBlur=3;
 ctx.fillText('LogBook eQSL EXPRESS',width-72,height-58);
 ctx.restore();
};

const localizedCountryName = (countryCode: string, fallback: string): string => {
 const language = (localStorage.getItem('app_language') || navigator.language || 'es').replace('_','-');
 try {
   if (countryCode === 'IC' || countryCode === 'IC-ESCUDO') return new Intl.DisplayNames([language], { type: 'region' }).of('IC') || fallback;
   return new Intl.DisplayNames([language], { type: 'region' }).of(countryCode) || fallback;
 } catch {
   return fallback;
 }
};
const countryLabel = (item: typeof countries[number]) => item[1].split(' ')[0] + ' ' + localizedCountryName(item[0], item[1].replace(/^\S+\s+/, ''));


async function plate(call:string, code:string) {
 const c=document.createElement('canvas'); c.width=W; c.height=H;
 const x=c.getContext('2d'); if(!x) throw new Error('No se pudo crear la imagen.');
 const g=x.createLinearGradient(0,0,W,H); g.addColorStop(0,'#071a35'); g.addColorStop(.55,'#16466d'); g.addColorStop(1,'#071326'); x.fillStyle=g; x.fillRect(0,0,W,H);
 x.strokeStyle='#d5b46b'; x.lineWidth=18; x.beginPath(); x.roundRect(38,38,W-76,H-76,48); x.stroke();
 x.strokeStyle='rgba(255,255,255,.3)'; x.lineWidth=4; x.beginPath(); x.roundRect(66,66,W-132,H-132,34); x.stroke();
 x.textAlign='center'; x.fillStyle='#f4d58d'; x.font='700 62px system-ui'; x.fillText('RADIO COMMUNICATIONS',W/2,170);
 x.fillStyle='#fff'; x.font='800 104px system-ui'; x.fillText('RADIO STATION',W/2,285);
 if(code==='IC' || code==='IC-ESCUDO') {
   x.fillStyle='#fff'; x.fillRect(715,350,123,220); x.fillStyle='#55bce8'; x.fillRect(838,350,123,220); x.fillStyle='#f6d331'; x.fillRect(961,350,124,220);
   if(code==='IC') { x.fillStyle='#087b43'; for(let i=0;i<7;i++){const a=-Math.PI/2+i*Math.PI*2/7;x.beginPath();x.arc(900+Math.cos(a)*52,460+Math.sin(a)*52,9,0,Math.PI*2);x.fill();} } else { x.fillStyle='#fff'; x.fillRect(715,350,123,220); x.fillStyle='#0066a1'; x.fillRect(838,350,123,220); x.fillStyle='#f6d331'; x.fillRect(961,350,124,220); try{const crest=await loadCanvasImage('https://www.gobiernodecanarias.org/cmsgob2/export/sites/administracionespublicas/modernizacion/img/escudo_canarias.jpg');x.drawImage(crest,820,365,160,190);}catch{ /* La patente sigue siendo exportable aunque el servidor del escudo no permita cargarlo. */ } }
 } else {
   x.font='220px system-ui, Apple Color Emoji, Segoe UI Emoji'; x.textBaseline='middle'; x.fillText(countries.find(v=>v[0]===code)?.[1].split(' ')[0]||'🌐',W/2,460);
 }
 x.textBaseline='alphabetic'; x.fillStyle='#d5b46b'; x.font='700 48px system-ui'; x.fillText(code.startsWith('IC')?'CANARIAS':(countries.find(v=>v[0]===code)?.[1].replace(/^\S+ /,'').toUpperCase()||''),W/2,650);
 x.fillStyle='#fff'; x.font='900 190px system-ui'; x.fillText(call,W/2,875);
 x.fillStyle='#b9d7f2'; x.font='600 42px system-ui'; x.fillText('LOGBOOK eQSL EXPRESS',W/2,1015);
 x.fillStyle='#f4d58d'; x.font='500 28px system-ui'; x.fillText('AMATEUR RADIO • DX • FRIENDSHIP',W/2,1080);
 drawPatentWatermark(x,W,H,false);
 return c;
}

async function loadCanvasImage(url:string):Promise<ImageBitmap>{
 // Convertir toda imagen remota a ImageBitmap desde un Blob obtenido con CORS.
 // Nunca se dibuja un elemento IMG remoto en el canvas: así evitamos canvas tainted.
 const response=await fetch(url,{mode:'cors',credentials:'omit',cache:'force-cache'});
 if(!response.ok) throw new Error('No se pudo descargar un recurso gráfico de la patente (HTTP '+response.status+').');
 const blob=await response.blob();
 if(!blob.type.startsWith('image/')) throw new Error('El recurso gráfico recibido no es una imagen válida.');
 const bitmap=await createImageBitmap(blob);
 if(!bitmap.width||!bitmap.height){bitmap.close();throw new Error('La imagen oficial recibida está vacía o no es válida.');}
 return bitmap;
}
const commonsCountryNames:Record<string,string>={
 AR:'Argentina',BR:'Brazil',PT:'Portugal',ES:'Spain',US:'United States',GB:'United Kingdom',FR:'France',DE:'Germany',IT:'Italy',NL:'Netherlands',PL:'Poland',RU:'Russia',UA:'Ukraine',CN:'China',JP:'Japan',KR:'South Korea',IN:'India',TR:'Turkey',SE:'Sweden',NO:'Norway',DK:'Denmark',FI:'Finland',CZ:'Czech Republic',GR:'Greece',RO:'Romania',HU:'Hungary',CA:'Canada',AU:'Australia',NZ:'New Zealand',CL:'Chile',UY:'Uruguay',PE:'Peru',BO:'Bolivia',PY:'Paraguay',CO:'Colombia',VE:'Venezuela',EC:'Ecuador',GT:'Guatemala',CR:'Costa Rica',HN:'Honduras',SV:'El Salvador',NI:'Nicaragua',MX:'Mexico',ZA:'South Africa',IS:'Iceland',IE:'Ireland',CH:'Switzerland',AT:'Austria',BE:'Belgium',BG:'Bulgaria',HR:'Croatia',SI:'Slovenia',SK:'Slovakia',LT:'Lithuania',LV:'Latvia',EE:'Estonia',BY:'Belarus',IL:'Israel',TH:'Thailand',ID:'Indonesia',PH:'Philippines',SG:'Singapore',MY:'Malaysia',HK:'Hong Kong',TW:'Taiwan',PK:'Pakistan',BD:'Bangladesh',LK:'Sri Lanka',EG:'Egypt',MA:'Morocco',TN:'Tunisia',KE:'Kenya',NG:'Nigeria',GH:'Ghana'
};
async function officialNationalEmblem(code:string):Promise<ImageBitmap|null>{
 const country=commonsCountryNames[code];
 if(!country)return null;
 // Priorizar originales vectoriales de Commons y títulos que identifiquen inequívocamente
 // el escudo/emblema del país. Nunca usar banderas, mapas ni insignias genéricas.
 const terms=['"coat of arms" "'+country+'"','"national emblem" "'+country+'"','"arms of" "'+country+'"'];
 const normalized=country.toLowerCase().replace(/[^a-z]/g,'');
 const scoreTitle=(title:string,mime:string)=>{
  const t=title.toLowerCase(),compact=t.replace(/[^a-z]/g,'');
  if(!compact.includes(normalized))return -1;
  if(!/(coat.?of.?arms|national.?emblem|arms.?of)/i.test(t))return -1;
  if(/(flag|map|logo|roundel|seal of the army|president)/i.test(t))return -1;
  return (mime==='image/svg+xml'?100:0)+(/coat.?of.?arms/i.test(t)?40:0)+(/national.?emblem/i.test(t)?35:0)+(/arms.?of/i.test(t)?20:0);
 };
 for(const term of terms){
  try{
   const api='https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=30&gsrsearch='+encodeURIComponent(term)+'&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=1600&format=json&origin=*';
   const response=await fetch(api,{headers:{Accept:'application/json'}});
   if(!response.ok)continue;
   const data=await response.json();
   const pages=Object.values(data?.query?.pages||{}) as Array<{title?:string,imageinfo?:Array<{url?:string,thumburl?:string,mime?:string,width?:number,height?:number}>}>;
   const candidates=pages.map(page=>({page,info:page.imageinfo?.[0],score:scoreTitle(page.title||'',page.imageinfo?.[0]?.mime||'')}))
    .filter(v=>v.score>=20&&!!(v.info?.url||v.info?.thumburl))
    .sort((a,b)=>b.score-a.score);
   const selected=candidates[0];
   const imageUrl=selected?.info?.mime==='image/svg+xml'?(selected.info.url||selected.info.thumburl):(selected?.info?.thumburl||selected?.info?.url);
   if(imageUrl)return await loadCanvasImage(imageUrl);
  }catch{/* Continuar con la siguiente búsqueda; no crear un escudo sustituto. */}
 }
 return null;
}
async function narrowPlate(call:string,code:string,customText:string){
 const W=2400,H=900,c=document.createElement('canvas');c.width=W;c.height=H;
 const x=c.getContext('2d');if(!x)throw new Error('No se pudo crear la imagen.');
 const country=(code==='IC'||code==='IC-ESCUDO')?'CANARIAS':(countries.find(v=>v[0]===code)?.[1].replace(/^\\S+\\s+/,'').toUpperCase()||code);
 const flagCode=code.toLowerCase();
 let flag:ImageBitmap|null=null;
 if(!code.startsWith('IC')){
  try{flag=await loadCanvasImage('https://flagcdn.com/w1600/'+flagCode+'.png');}
  catch{flag=null;}
 }
 let emblem:ImageBitmap|null=null;
 try{
  emblem=(code==='IC'||code==='IC-ESCUDO')
   ? await loadCanvasImage('https://www.gobiernodecanarias.org/cmsgob2/export/sites/administracionespublicas/modernizacion/img/escudo_canarias.jpg')
   : await officialNationalEmblem(code);
 }catch{
  // Un escudo externo inaccesible no debe impedir generar ni exportar la patente.
  emblem=null;
 }
 const t=(customText.trim().slice(0,42)||'LOGBOOK eQSL EXPRESS').toUpperCase();
 const text=(value:string,px:number,py:number,size:number,color:string,weight=900,align:CanvasTextAlign='center')=>{
  x.textAlign=align;x.textBaseline='middle';x.font=weight+' '+size+'px system-ui,sans-serif';x.fillStyle=color;x.fillText(value,px,py);
 };
 const fit=(img:ImageBitmap,maxW:number,maxH:number)=>{const s=Math.min(maxW/img.width,maxH/img.height);return {w:img.width*s,h:img.height*s};};
 x.clearRect(0,0,W,H);
 x.save();x.beginPath();x.roundRect(24,24,W-48,H-48,48);x.clip();
 // La bandera auténtica del país ocupa TODO el fondo horizontal: no se usan
 // colores ni diseños de matrículas automovilísticas.
 if(flag){
  const scale=Math.max((W-48)/flag.width,(H-48)/flag.height);
  const fw=flag.width*scale,fh=flag.height*scale;
  x.drawImage(flag,(W-fw)/2,(H-fh)/2,fw,fh);
 }else if(code.startsWith('IC')){
  // Bandera de Canarias para la opción territorial: blanco, azul y amarillo.
  x.fillStyle='#ffffff';x.fillRect(24,24,(W-48)/3,H-48);
  x.fillStyle='#0071bc';x.fillRect(24+(W-48)/3,24,(W-48)/3,H-48);
  x.fillStyle='#f6d331';x.fillRect(24+2*(W-48)/3,24,(W-48)/3,H-48);
  if(code==='IC'){
   x.fillStyle='#087b43';
   for(let i=0;i<7;i++){const a=-Math.PI/2+i*Math.PI*2/7;x.beginPath();x.arc(W/2+Math.cos(a)*155,H/2+Math.sin(a)*155,18,0,Math.PI*2);x.fill();}
  }
 }else{
  // Respaldo local si el CDN de banderas no responde: no interrumpe la generación.
  x.fillStyle='#18334f';x.fillRect(24,24,W-48,H-48);
  const emoji=countries.find(v=>v[0]===code)?.[1].split(' ')[0]||'🌐';
  text(emoji,W/2,H/2,360,'#ffffff',900);
 }
 // Velo discreto superior para identificar el país sin tapar la bandera.
 const top=x.createLinearGradient(0,24,0,230);top.addColorStop(0,'rgba(0,0,0,.58)');top.addColorStop(1,'rgba(0,0,0,0)');
 x.fillStyle=top;x.fillRect(24,24,W-48,230);
 text(country,105,125,76,'#ffffff',900,'left');
 // Escudo nacional original, si existe y se pudo cargar, arriba a la derecha.
 if(emblem){
  const mx=2145,my=170,mr=118;
  x.save();x.shadowColor='rgba(0,0,0,.62)';x.shadowBlur=26;
  const med=x.createRadialGradient(mx-35,my-45,8,mx,my,mr);
  med.addColorStop(0,'#fffdf2');med.addColorStop(.72,'#f5e5b8');med.addColorStop(1,'#c69b43');
  x.fillStyle=med;x.beginPath();x.arc(mx,my,mr,0,Math.PI*2);x.fill();x.restore();
  x.strokeStyle='#fff3ca';x.lineWidth=9;x.beginPath();x.arc(mx,my,mr-5,0,Math.PI*2);x.stroke();
  const es=fit(emblem,155,175);x.drawImage(emblem,mx-es.w/2,my-es.h/2,es.w,es.h);
 }
 // SD grande, centrada y legible sobre la bandera con contorno de alto contraste.
 let fontSize=300;x.font='900 '+fontSize+'px system-ui,sans-serif';
 while(x.measureText(call).width>2050&&fontSize>125){fontSize-=6;x.font='900 '+fontSize+'px system-ui,sans-serif';}
 x.textAlign='center';x.textBaseline='middle';x.lineJoin='round';x.lineWidth=34;
 x.strokeStyle='rgba(0,0,0,.94)';x.shadowColor='rgba(0,0,0,.72)';x.shadowBlur=25;
 x.strokeText(call,W/2,535);x.shadowBlur=0;
 const letters=x.createLinearGradient(0,535-fontSize/2,0,535+fontSize/2);
 letters.addColorStop(0,'#ffffff');letters.addColorStop(.55,'#fffdf5');letters.addColorStop(1,'#dce7f2');
 x.fillStyle=letters;x.fillText(call,W/2,535);
 // Texto opcional en una banda translúcida: la bandera sigue siendo el fondo visible.
 if(customText.trim()){
  x.fillStyle='rgba(0,0,0,.48)';x.fillRect(70,755,W-140,86);
  text(t,W/2,798,48,'#ffffff',800);
 }
 // Marco premium sin alterar los colores de la bandera.
 x.strokeStyle='rgba(12,20,30,.96)';x.lineWidth=25;x.beginPath();x.roundRect(24,24,W-48,H-48,48);x.stroke();
 x.strokeStyle='rgba(255,255,255,.92)';x.lineWidth=8;x.beginPath();x.roundRect(45,45,W-90,H-90,38);x.stroke();
 for(const px of [105,W-105]){x.fillStyle='#f4f6f8';x.beginPath();x.arc(px,450,18,0,Math.PI*2);x.fill();x.strokeStyle='#536170';x.lineWidth=4;x.stroke();}
 drawPatentWatermark(x,W,H,false);
 x.restore();
 return c;
}

export const PatentGenerator:React.FC=()=>{
 const [open,setOpen]=useState(false),[code,setCode]=useState('AR'),[call,setCall]=useState(''),[preview,setPreview]=useState<string|null>(null),[countryManuallySelected,setCountryManuallySelected]=useState(false),[format,setFormat]=useState('classic'),[customText,setCustomText]=useState(''),[shareLanguage,setShareLanguage]=useState<'auto'|AppLanguage>('auto');
 const handleCallChange=(value:string)=>{
   const normalized=value.toUpperCase();
   setCall(normalized);
   if (!countryManuallySelected) {
     const detected=detectCountryFromCallsign(normalized);
     if(detected) setCode(detected);
   }
 };
 const canvas=useRef<HTMLCanvasElement|null>(null);
 const chosen=useMemo(()=>countries.find(v=>v[0]===code),[code]);
 useEffect(()=>{const params=new URLSearchParams(window.location.search);if(params.get('generador')==='patentes')setOpen(true);},[]);
 const generate=async()=>{const v=call.trim().toUpperCase().replace(/[^A-Z0-9/.-]/g,'').slice(0,18);if(!v){alert('Introducí tu indicativo o SD.');return;}setCall(v);try{canvas.current=format==='narrow'?await narrowPlate(v,code,customText):await plate(v,code);setPreview(canvas.current.toDataURL('image/png'));}catch(e){alert(e instanceof Error?e.message:'No se pudo generar la patente.');}};
 const returnHome=()=>{setOpen(false);setPreview(null);window.location.assign(APP_URL);};
 const download=()=>{if(!canvas.current)return;const a=document.createElement('a');a.download='patente-radio-'+call.toLowerCase()+'.png';a.href=canvas.current.toDataURL('image/png');a.click();window.setTimeout(returnHome,900);};
 const share=async()=>{if(!canvas.current){alert('Primero generá la patente.');return;}try{const language=shareLanguage==='auto'?getInitialAppLanguage():shareLanguage;const imageDataUrl=canvas.current.toDataURL('image/png');const response=await fetch('/api/patent-share',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({imageDataUrl})});const raw=await response.text();let result:any;try{result=JSON.parse(raw);}catch{throw new Error(`El servidor de patentes respondió de forma inesperada (HTTP ${response.status}). Probá nuevamente en unos minutos.`);}if(!response.ok||!result.id)throw new Error(result.error||'No se pudo preparar el enlace de la patente.');const patentUrl=APP_URL+'?patent='+encodeURIComponent(result.id);const shareText=buildPatentShareText(language,patentUrl);window.location.assign('https://wa.me/?text='+encodeURIComponent(shareText));}catch(e){if(e instanceof DOMException&&e.name==='AbortError')return;alert(e instanceof Error?e.message:'No se pudo compartir la patente. Volvé a intentarlo.');}};
 return <section className="lb-main-section-shell w-full pb-5">
  <div className="lb-main-section-row">
   <InfoHelpButton
    title="Generador de patentes"
    summary="Creá una patente gráfica de radio con tu indicativo o SD, el país o territorio y un texto opcional. Después podés descargarla como imagen o compartirla por WhatsApp."
    steps={[
     "Abrí el generador y elegí el formato de patente.",
     "Seleccioná el país o territorio que debe aparecer en el diseño.",
     "Escribí tu indicativo o SD y, si querés, agregá una frecuencia, localidad o saludo.",
     "Pulsá Generar patente para ver la vista previa.",
     "Descargá la imagen PNG o elegí el idioma del mensaje y compartila por WhatsApp."
    ]}
    purpose="Preparar una patente personalizada para identificar tu estación y compartirla con otros operadores."
   />
   <button type="button" onClick={()=>{setShareLanguage('auto');setOpen(true);}} aria-expanded={open} className="lb-main-section-toggle min-w-0 flex-1 text-center font-extrabold tracking-wide"><span className="lb-main-section-icon"><Award /></span><span className="lb-main-section-title">GENERADOR DE PATENTES</span></button>
  </div>
  {open&&<div className="mt-3 rounded-2xl border border-slate-700 bg-slate-950 p-4 text-white shadow-lg">
   <div className="mb-4"><h2 className="text-lg font-extrabold text-white">Generador de patentes de radio</h2></div>
   <label htmlFor="patent-format" className="mb-1 block text-sm font-bold text-slate-200">Formato</label><select id="patent-format" data-assistant-target="patent-format" data-assistant-guided-order="1" value={format} onChange={e=>setFormat(e.target.value)} className="mb-3 w-full rounded-lg border border-slate-300 bg-white p-3 text-slate-900"><option value="classic">Formato actual</option><option value="narrow">Patente angosta horizontal (nueva)</option></select>\n   <label htmlFor="patent-country" className="mb-1 block text-sm font-bold text-slate-200">País o territorio</label>
   <select id="patent-country" data-assistant-target="patent-country" data-assistant-guided-order="2" value={code} onChange={e=>{setCode(e.target.value);setCountryManuallySelected(true);setShareLanguage('auto');}} className="mb-3 w-full rounded-lg border border-slate-300 bg-white p-3 text-slate-900">{countries.map(v=><option key={v[0]} value={v[0]}>{countryLabel(v)}</option>)}<option value="IC">🏝️ Canarias — tricolor de siete estrellas</option><option value="IC-ESCUDO">🏛️ Canarias — bandera institucional con escudo de los dos perros</option></select>
   {code.startsWith('IC')&&<p className="mb-3 rounded-lg bg-sky-50 p-3 text-sm text-sky-900">{code==='IC'?'Bandera tricolor blanca, celeste y amarilla con siete estrellas verdes.':'Bandera institucional oficial blanca, azul y amarilla con el escudo original del Gobierno de Canarias (dos perros).'}</p>}
   <label htmlFor="patent-callsign" className="mb-1 block text-sm font-bold text-slate-200">Indicativo / SD</label>
   <input id="patent-callsign" data-assistant-target="patent-callsign" data-assistant-guided-order="3" value={call} onChange={e=>handleCallChange(e.target.value)} maxLength={18} placeholder="Ej.: LU1TSB o 4RC978" className="mb-3 w-full rounded-lg border border-slate-300 p-3 text-lg font-bold uppercase tracking-wider text-slate-900"/>
   <label htmlFor="patent-custom-text" className="mb-1 block text-sm font-bold text-slate-200">Texto opcional (QAP, frecuencia, localidad, saludos)</label><input id="patent-custom-text" data-assistant-target="patent-custom-text" data-assistant-guided-order="4" value={customText} onChange={e=>setCustomText(e.target.value)} maxLength={42} placeholder="Ej.: QAP 7.120 · TUCUMAN · 73 SALUDOS" className="mb-3 w-full rounded-lg border border-slate-300 p-4 text-lg font-semibold text-slate-900 placeholder:text-base"/><button data-assistant-target="patent-generate" data-assistant-guided-order="5" onClick={generate} className="w-full rounded-lg bg-sky-700 px-4 py-3 font-bold text-white">GENERAR PATENTE</button>
   {preview&&<div className="mt-4"><img src={preview} alt="Vista previa de la patente de radio" className="w-full rounded-xl border border-slate-200"/><ShareLanguageSelector value={shareLanguage} onChange={setShareLanguage} label="Idioma del mensaje para WhatsApp" dark={false} /><div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2"><button data-assistant-target="patent-download" data-assistant-guided-order="6" onClick={download} className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-800 px-4 py-3 font-bold text-white"><Download size={18}/> DESCARGAR PNG</button><button data-assistant-target="patent-share" data-assistant-guided-order="7" onClick={share} className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 font-bold text-white hover:bg-emerald-500"><Share2 size={18}/> COMPARTIR POR WHATSAPP</button></div><p className="mt-2 text-xs text-slate-500">PNG de 1800 × 1200 píxeles. Al compartir por WhatsApp se crea un enlace directo a esta patente, con opción de verla y descargarla.</p></div>}
   <div className="lb-panel-close-row"><button onClick={()=>{setOpen(false);setPreview(null);}} className="lb-panel-close"><X size={16}/> CERRAR</button></div>
  </div>}
 </section>;
};
