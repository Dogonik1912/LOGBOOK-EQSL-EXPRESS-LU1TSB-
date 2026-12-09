import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const appPath = path.join(root, 'src/App.tsx');
const componentsDir = path.join(root, 'src/components');
const servicesDir = path.join(root, 'src/services');
const app = await readFile(appPath, 'utf8');

const lazy = new Map();
for (const match of app.matchAll(/const\\s+(\\w+)\\s*=\\s*lazyNamedComponent\\(\\(\\)\\s*=>\\s*import\\(['"]\\.\\/components\\/([^'"]+)['"]/g)) {
  lazy.set(match[2] + '.tsx', match[1]);
}
const renderStart = app.indexOf('return (', app.indexOf('function MainApp'));
const renderEnd = app.indexOf('</main>', renderStart);
const render = app.slice(renderStart, renderEnd > renderStart ? renderEnd : undefined);
const renderOrder = [...render.matchAll(/<([A-Z][A-Za-z0-9]+)(?:\\s|\\n|>)/g)].map(m => m[1]);
const files = (await readdir(componentsDir)).filter(name => /\\.tsx?$/.test(name));
const compact = (value, max = 84) => value.replace(/<[^>]*>/g, ' ').replace(/\\{[^}]*\\}/g, ' ').replace(/\\s+/g, ' ').trim().slice(0, max);
const records = [];
for (const file of files) {
  const source = await readFile(path.join(componentsDir, file), 'utf8');
  const component = file.replace(/\\.tsx?$/, '');
  const headings = [...source.matchAll(/<(?:h1|h2|h3|legend)\\b[^>]*>([\\s\\S]{0,220}?)<\\/(?:h1|h2|h3|legend)>/g)]
    .map(m => compact(m[1], 72)).filter(Boolean);
  const labels = new Set();
  for (const m of source.matchAll(/<(?:button|summary|a|label|option)\\b([^>]*)>/g)) {
    const attrs = m[1] || '';
    for (const a of attrs.matchAll(/(?:aria-label|title|placeholder|data-assistant-target)\\s*=\\s*["']([^"']+)["']/g)) labels.add(compact(a[1], 72));
  }
  for (const m of source.matchAll(/<(?:button|summary|a|label|option)\\b[^>]*>([\\s\\S]{0,240}?)<\\/(?:button|summary|a|label|option)>/g)) {
    const label = compact(m[1], 72);
    if (label && !label.includes('=>') && !label.includes('return ')) labels.add(label);
  }
  const callbacks = [...new Set([...source.matchAll(/\\b(onClick|onChange|onSubmit)\\s*=\\s*\\{([^}]{1,180})\\}/g)].map(m => m[1] + ': ' + compact(m[2], 90)))].slice(0, 8);
  const targets = [...new Set([...source.matchAll(/data-assistant-target=["']([^"']+)["']/g)].map(m => m[1]))];
  const nested = [...new Set([...source.matchAll(/<([A-Z][A-Za-z0-9]+)(?:\\s|\\n|>)/g)].map(m => m[1]).filter(n => n !== component && !['React','Suspense','Fragment'].includes(n)))].slice(0, 8);
  const section = lazy.get(file) || (renderOrder.includes(component) ? 'montaje directo' : 'componente auxiliar/modal');
  const pieces = [
    component + ' [' + section + ']',
    headings.length ? 'Títulos: ' + [...new Set(headings)].slice(0, 5).join(' / ') : '',
    labels.size ? 'Controles: ' + [...labels].filter(Boolean).slice(0, 12).join(' · ') : '',
    callbacks.length ? 'Acciones/callbacks: ' + callbacks.join(' ; ') : '',
    targets.length ? 'Destinos guiados: ' + targets.join(', ') : '',
    nested.length ? 'Integra: ' + nested.join(', ') : ''
  ].filter(Boolean).join(' | ');
  records.push({component, order: renderOrder.indexOf(component), text: pieces.slice(0, 780)});
}
records.sort((a,b) => (a.order < 0 ? 999 : a.order) - (b.order < 0 ? 999 : b.order) || a.component.localeCompare(b.component));
const serviceFiles = (await readdir(servicesDir)).filter(name => /\\.tsx?$/.test(name));
const apiFiles = (await readdir(path.join(root,'api'))).filter(name => /\\.(ts|js)$/.test(name));
const libFiles = (await readdir(path.join(root,'lib'))).filter(name => /\\.(ts|js)$/.test(name) && !name.includes('assistant-handler'));
const sections = records.map(r => r.text);
const support = [
  'Servicios de dominio: ' + serviceFiles.map(x=>x.replace(/\\.tsx?$/,'')).join(', '),
  'API/endpoints de servidor: ' + apiFiles.join(', '),
  'Manejadores de dominio: ' + libFiles.join(', ')
];
let output = 'MAPA DE CÓDIGO LOGBOOK (generado en cada build desde src/App.tsx, src/components, src/services, api y lib). Es un índice estructural, no una autorización para ejecutar acciones.\\n' + sections.join('\\n') + '\\n' + support.join('\\n');
if (output.length > 10500) output = output.slice(0, 10500) + '\\n[Índice truncado por límite de contexto; consultar sección y controles visibles.]';
const outDir = path.join(root,'src/generated');
await mkdir(outDir,{recursive:true});
await writeFile(path.join(outDir,'assistant-app-map.ts'), 'export const assistantAppMap = ' + JSON.stringify(output) + ';\\n', 'utf8');
console.log('Mapa de Mónica generado: ' + records.length + ' componentes, ' + output.length + ' caracteres.');
