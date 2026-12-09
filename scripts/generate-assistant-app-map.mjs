import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const readTree = async (dir) => {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const files = [];
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'generated' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await readTree(full));
    else if (/\.(tsx?|jsx?)$/.test(entry.name)) files.push(full);
  }
  return files;
};
const rel = (file) => path.relative(root, file).replace(/\\/g, '/');
const compact = (value, max = 110) => value.replace(/<[^>]*>/g, ' ').replace(/\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const app = await readFile(path.join(root, 'src/App.tsx'), 'utf8');
const lazy = new Map();
for (const m of app.matchAll(/const\s+(\w+)\s*=\s*lazyNamedComponent\(\(\)\s*=>\s*import\(['"]\.\/components\/([^'"]+)['"]/g)) lazy.set(m[2] + '.tsx', m[1]);
const renderStart = app.indexOf('return (', app.indexOf('function MainApp'));
const renderEnd = app.indexOf('</main>', renderStart);
const render = app.slice(renderStart, renderEnd > renderStart ? renderEnd : undefined);
const renderOrder = [...render.matchAll(/<([A-Z][A-Za-z0-9]+)(?:\s|\n|>)/g)].map(m => m[1]);
const sourceFiles = [
  // Recorrer TODO src (componentes, páginas, hooks, contextos, tipos, utilidades y servicios),
  // además de endpoints y lógica de servidor. Así el asistente no conoce solo la pantalla abierta.
  ...(await readTree(path.join(root, 'src'))),
  ...(await readTree(path.join(root, 'api'))),
  ...(await readTree(path.join(root, 'lib'))),
];
const records = [];
const entryPoints = [];
for (const file of sourceFiles) {
  const source = await readFile(file, 'utf8');
  const name = path.basename(file).replace(/\.[^.]+$/, '');
  const isComponent = rel(file).startsWith('src/components/');
  const headings = [...source.matchAll(/<(?:h1|h2|h3|legend)\b[^>]*>([\s\S]{0,240}?)<\/(?:h1|h2|h3|legend)>/g)].map(m => compact(m[1], 70)).filter(Boolean);
  const labels = new Set();
  for (const m of source.matchAll(/<(?:button|summary|a|label|option)\b([^>]*)>/g)) {
    for (const a of (m[1] || '').matchAll(/(?:aria-label|title|placeholder|data-assistant-target)\s*=\s*["']([^"']+)["']/g)) labels.add(compact(a[1], 65));
  }
  for (const m of source.matchAll(/<(?:button|summary|a|label|option)\b[^>]*>([\s\S]{0,220}?)<\/(?:button|summary|a|label|option)>/g)) {
    const label = compact(m[1], 65);
    if (label && !label.includes('=>') && !label.includes('return ')) labels.add(label);
  }
  const states = [...source.matchAll(/const\s+\[(\w+)\s*,\s*(set\w+)\]\s*=\s*useState(?:<[^>]+>)?\(([^;\n]{0,100})\)/g)]
    .slice(0, 8).map(m => m[1] + ' ↔ ' + m[2] + (m[3].trim() ? ' (' + compact(m[3], 35) + ')' : ''));
  const handlerNames = [...new Set([...source.matchAll(/(?:const|function)\s+((?:handle|on|submit|save|load|delete|remove|export|import|open|close|toggle|select|start|stop|send|receive|sync|search|filter|create|update|validate|confirm)\w*)\s*(?:=|\()/gi)].map(m => m[1]))].slice(0, 12);
  const inlineActions = [...new Set([...source.matchAll(/\b(onClick|onChange|onSubmit)\s*=\s*\{([^}]{1,150})\}/g)].map(m => m[1] + ': ' + compact(m[2], 65)))].slice(0, 6);
  const eventBindings = [...new Set([...source.matchAll(/\b(onClick|onChange|onSubmit)\s*=\s*\{\s*([A-Za-z_$][\w$]*)\s*\}/g)].map(m => m[1] + ' → ' + m[2]))].slice(0, 10);
  const summarizeHandlerFlow = (handlerName) => {
    const patterns = [
      new RegExp('(?:const|let|var)\\s+' + handlerName + '\\s*=\\s*(?:async\\s*)?(?:\\([^)]*\\)|[\\w$]+)\\s*=>\\s*\\{'),
      new RegExp('function\\s+' + handlerName + '\\s*\\([^)]*\\)\\s*\\{')
    ];
    const declaration = patterns.map(pattern => pattern.exec(source)).find(Boolean);
    if (!declaration) return '';
    const open = source.indexOf('{', declaration.index + declaration[0].length - 1);
    let depth = 0;
    let close = open;
    for (; close < source.length; close++) {
      if (source[close] === '{') depth++;
      else if (source[close] === '}' && --depth === 0) break;
    }
    const body = source.slice(open + 1, close);
    const calls = [...body.matchAll(/\b(?:await\s+)?([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\(/g)]
      .map(match => match[1])
      .filter(call => /^(set[A-Z]|handle|save|load|delete|remove|export|import|open|close|toggle|select|start|stop|send|receive|sync|search|filter|create|update|validate|confirm|fetch|navigate|publish|persist|supabase)/i.test(call));
    const uniqueCalls = [...new Set(calls)].slice(0, 8);
    return uniqueCalls.length ? handlerName + ' → ' + uniqueCalls.join(' → ') : '';
  };
  const handlerFlows = [...new Set(eventBindings.map(binding => binding.split(' → ')[1]))]
    .map(summarizeHandlerFlow).filter(Boolean).slice(0, 8);

  const services = [...new Set([...source.matchAll(/from\s+['"][^'"]*\/(services\/[^'"]+|lib\/[^'"]+)['"]/g)].map(m => m[1]))].slice(0, 8);
  const apiCalls = [...new Set([...source.matchAll(/fetch\(\s*['"]([^'"]*\/api\/[^'"]*)/g)].map(m => m[1]))].slice(0, 6);
  const rpc = [...new Set([...source.matchAll(/\.rpc\(\s*['"]([^'"]+)['"]/g)].map(m => m[1]))].slice(0, 8);
  const storage = [...new Set([...source.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\(\s*['"]([^'"]+)['"]/g)].map(m => m[1]))].slice(0, 8);
  const routes = [...new Set([...source.matchAll(/(?:set[A-Z]\w*(?:Section|Page|View|Tab|Modal|Open)\w*|navigate|openSection)\s*\(\s*['"]([^'"]+)['"]/g)].map(m => m[1]))].slice(0, 8);
  const props = [...new Set([...source.matchAll(/<([A-Z][A-Za-z0-9]+)\b/g)].map(m => m[1]).filter(n => n !== name && !['React','Suspense','Fragment'].includes(n)))].slice(0, 8);
  const section = isComponent ? (lazy.get(name + '.tsx') || (renderOrder.includes(name) ? 'montaje directo' : 'componente auxiliar/modal')) : rel(file);
  const detail = [
    name + ' [' + section + ']',
    headings.length ? 'Pantallas: ' + [...new Set(headings)].slice(0, 3).join(' / ') : '',
    labels.size ? 'Controles: ' + [...labels].slice(0, 9).join(' · ') : '',
    handlerNames.length ? 'Manejadores: ' + handlerNames.join(', ') : '',
    states.length ? 'Estado: ' + states.join(', ') : '',
    inlineActions.length ? 'Eventos: ' + inlineActions.join(' ; ') : '',
    eventBindings.length ? 'Controles → acciones: ' + eventBindings.join(' ; ') : '',
    handlerFlows.length ? 'Secuencia interna de acciones: ' + handlerFlows.join(' ; ') : '',
    services.length ? 'Servicios: ' + services.join(', ') : '',
    apiCalls.length ? 'API: ' + apiCalls.join(', ') : '',
    rpc.length ? 'RPC: ' + rpc.join(', ') : '',
    storage.length ? 'Persistencia local: ' + storage.join(', ') : '',
    routes.length ? 'Navegación/estados: ' + routes.join(', ') : '',
    props.length ? 'Componentes integrados: ' + props.join(', ') : ''
  ].filter(Boolean).join(' | ');
  const isCoreSource = rel(file) === 'src/App.tsx' || /src\/(types|hooks|contexts|utils|constants|config)\//.test(rel(file));
  if (isComponent || isCoreSource || apiCalls.length || rpc.length || services.length || handlerNames.length || rel(file).startsWith('src/') || rel(file).startsWith('api/') || rel(file).startsWith('lib/')) records.push({ order: renderOrder.indexOf(name), path: rel(file), text: detail.slice(0, 1500) });
  const matches = [...source.matchAll(/(?:import\s*\{[^}]*\bLogBookAssistant\b[^}]*\}\s*from|<LogBookAssistant\b)/g)];
  if (matches.length) entryPoints.push(rel(file) + ': ' + matches.length + ' referencia(s)');
}
records.sort((a,b) => (a.order < 0 ? 999 : a.order) - (b.order < 0 ? 999 : b.order) || a.path.localeCompare(b.path));
const componentCount = sourceFiles.filter(f => rel(f).startsWith('src/components/')).length;
const apiCount = sourceFiles.filter(f => rel(f).startsWith('api/')).length;
const serviceCount = sourceFiles.filter(f => rel(f).startsWith('src/services/')).length;
const libCount = sourceFiles.filter(f => rel(f).startsWith('lib/')).length;
const entryAudit = 'Accesos a la asistencia virtual (auditoría de código): ' + (entryPoints.join(' ; ') || 'ninguno detectado');
const headerAudit = 'Regla: LogBookAssistant debe estar montado una sola vez desde src/components/Header.tsx. InfoHelpButton son fichas informativas locales y no abren Mónica.';
let output = 'MAPA FUNCIONAL PROFUNDO DE LOGBOOK — generado automáticamente en cada build. Incluye componentes y montaje, títulos y controles, relación control→callback, secuencias de llamadas dentro de los manejadores, estados React, servicios, endpoints API, RPC de Supabase, claves de persistencia y destinos de navegación detectables. Es evidencia estructural; no demuestra que una acción se haya ejecutado ni autoriza a ejecutarla.\n'
  + records.map(r => r.text).join('\n') + '\n'
  + 'Inventario: ' + componentCount + ' componentes; ' + apiCount + ' archivos API; ' + serviceCount + ' servicios; ' + libCount + ' manejadores/lib.\n'
  + entryAudit + '\n' + headerAudit;
if (output.length > 300000) output = output.slice(0, 300000) + '\n[Índice técnico abreviado; la recuperación por consulta prioriza los módulos pertinentes.]';
const outDir = path.join(root, 'src/generated');
await mkdir(outDir, { recursive: true });
await writeFile(path.join(outDir, 'assistant-app-map.ts'), 'export const assistantAppMap = ' + JSON.stringify(output) + ';\n', 'utf8');
console.log('Mapa funcional profundo generado: ' + componentCount + ' componentes escaneados, ' + records.length + ' nodos de flujo, ' + output.length + ' caracteres. Accesos virtuales: ' + entryPoints.join(', '));
