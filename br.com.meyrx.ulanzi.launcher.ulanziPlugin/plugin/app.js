import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import UlanziApi from './ulanzi-api/index.js';
import * as win from './win.js';

const PLUGIN_UUID = 'br.com.meyrx.launcher';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

// ---- log em arquivo (pasta do plugin) ------------------------------------------
const LOG_FILE = path.join(ROOT, 'launcher-plugin.log');
try { if (fs.statSync(LOG_FILE).size > 256 * 1024) fs.writeFileSync(LOG_FILE, ''); } catch {}
function log(msg) {
  try { fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`); } catch {}
}
process.on('uncaughtException', (e) => log(`uncaughtException: ${e.stack || e}`));
process.on('unhandledRejection', (e) => log(`unhandledRejection: ${e?.stack || e}`));

const _warn = console.warn;
console.warn = (...a) => { if (typeof a[0] === 'string' && (a[0].startsWith('[ULANZIDECK] send') || a[0].startsWith('===---setSettings'))) return; _warn(...a); };

// ---- imagens simples (SVG) para os estados sem ícone ---------------------------------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function svgText(t, y, size, color, weight = 'bold') {
  const max = Math.floor(176 / (size * 0.6));
  const s = t.length > max ? `${t.slice(0, max - 1)}…` : t;
  return `<text x="98" y="${y}" text-anchor="middle" font-family="Arial" font-size="${size}" font-weight="${weight}" fill="${color}">${esc(s)}</text>`;
}
function card(lines, { color = '#4cc9f0', glyph = true } = {}) {
  const body = [];
  if (glyph) {
    // quadradinhos de "grade de apps"
    for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) body.push(`<rect x="${66 + c * 34}" y="${30 + r * 34}" width="26" height="26" rx="6" fill="${color}"/>`);
  }
  lines.forEach(([t, size, col], i) => body.push(svgText(t, (glyph ? 132 : 92) + i * 30, size, col || '#ffffff')));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="196" height="196" viewBox="0 0 196 196"><rect width="196" height="196" fill="#15171d"/>${body.join('')}</svg>`;
}
const svgUrl = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

// ---- estado -----------------------------------------------------------------
const $UD = new UlanziApi();
const actions = new Map(); // context -> botão

function ensure(jsn) {
  const ctx = jsn.context;
  let a = actions.get(ctx);
  if (!a) {
    a = { settings: {}, active: true, img: null, imgKey: '', building: '', running: false, flash: null, flashTimer: null, lastSent: '', busy: false,
      keyEvents: false, down: false, consumed: false, holdTimer: null };
    actions.set(ctx, a);
  }
  if (jsn.param && typeof jsn.param === 'object') a.settings = { ...a.settings, ...jsn.param };
  return a;
}

const str = (v) => String(v ?? '').trim();
function itemOf(a) {
  try {
    const it = JSON.parse(a.settings.item || 'null');
    return it && it.kind && it.id ? it : null;
  } catch { return null; }
}
const titleOf = (a, it) => (a.settings.showTitle === 'no' ? '' : str(a.settings.title) || (it ? it.name : ''));

// Qual processo é deste botão: nome do executável + pasta onde ele está.
// Só o nome não basta: dois programas diferentes podem ter o mesmo nome de executável (ex.: um app
// da Store e uma ferramenta de linha de comando, ambos app.exe).
// O usuário pode trocar no campo Processo (nome sozinho, ou o caminho completo).
function matchOf(a, it) {
  const allowNoPath = a.settings.admin === 'yes';
  const custom = str(a.settings.process).replace(/^"(.*)"$/, '$1');
  const withExe = (n) => (/\.exe$/i.test(n) ? n : `${n}.exe`);
  if (custom) {
    if (/[\\/]/.test(custom)) return { exe: withExe(path.basename(custom)), dir: path.dirname(custom), allowNoPath };
    return { exe: withExe(custom), allowNoPath };
  }
  if (!it) return {};
  if (it.kind === 'steam') return { steam: true, dir: it.installDir || '' };
  const exe = it.kind === 'custom' ? (/\.exe$/i.test(it.id) ? it.id : '') : it.exe || '';
  return exe ? { exe: path.basename(exe), dir: path.dirname(exe), allowNoPath } : {};
}

// ---- imagem do botão: gerada uma vez e guardada em cache/ -------------------------
const CACHE_DIR = path.join(ROOT, 'cache');
const memo = new Map(); // chave -> { mime, normal, running }

async function imageSpec(it, title) {
  if (it.kind === 'steam') {
    const art = await win.steamArt(it.steamId);
    if (art) return { source: art, mode: 'cover', title };
    const sp = await win.steamPath();
    return sp ? { source: path.join(sp, 'steam.exe'), mode: 'icon', title } : null;
  }
  if (it.kind === 'custom') {
    if (/^[a-z][a-z0-9+.-]*:/i.test(it.id) && !/^[a-z]:[\\/]/i.test(it.id)) return null; // link: sem ícone do Windows
    return fs.existsSync(it.id) ? { source: it.id, mode: 'icon', title } : null;
  }
  return { source: `shell:AppsFolder\\${it.id}`, mode: 'icon', title, fallback: it.exe };
}

async function buildImage(spec) {
  const key = crypto.createHash('sha1').update(JSON.stringify([spec.source, spec.mode, spec.title, 2])).digest('hex');
  if (memo.has(key)) return memo.get(key);
  const file = path.join(CACHE_DIR, `${key}.json`);
  try { const c = JSON.parse(fs.readFileSync(file, 'utf8')); memo.set(key, c); return c; } catch {}
  let img;
  try {
    img = await win.buttonImage(spec);
  } catch (e) {
    // alguns apps não têm ícone em shell:AppsFolder; tenta o .exe
    if (!spec.fallback) throw e;
    img = await win.buttonImage({ source: spec.fallback, mode: 'icon', title: spec.title });
  }
  memo.set(key, img);
  try { fs.mkdirSync(CACHE_DIR, { recursive: true }); fs.writeFileSync(file, JSON.stringify(img)); } catch {}
  return img;
}

async function refreshImage(ctx) {
  const a = actions.get(ctx);
  if (!a) return;
  const it = itemOf(a);
  const title = titleOf(a, it);
  const want = it ? JSON.stringify([it.kind, it.id, title]) : '';
  if (want === a.imgKey || want === a.building) return;
  a.img = null;
  a.imgKey = '';
  render(ctx);
  if (!it) return;
  a.building = want;
  try {
    const spec = await imageSpec(it, title);
    const img = spec ? await buildImage(spec) : null;
    if (a.building !== want) return; // configuração mudou no meio
    a.img = img;
    a.imgKey = want;
  } catch (e) {
    log(`ícone de "${it.name}" falhou: ${e.stderr || e.message}`);
    if (a.building === want) a.imgKey = want;
  } finally {
    if (a.building === want) a.building = '';
  }
  render(ctx);
  pushPreview(ctx);
}

function viewFor(a) {
  if (a.flash) return svgUrl(a.flash);
  const it = itemOf(a);
  if (!it) return svgUrl(card([['ESCOLHER', 22], ['PROGRAMA', 22]], { color: '#5a5f6e' }));
  if (a.img) return `data:${a.img.mime};base64,${a.running ? a.img.running : a.img.normal}`;
  const title = titleOf(a, it) || it.name;
  const sub = it.kind === 'custom' && /^[a-z][a-z0-9+.-]*:/i.test(it.id) ? 'LINK' : a.building ? '…' : '';
  return svgUrl(card([[title, 22], ...(sub ? [[sub, 16, '#9aa0ad']] : [])], { color: a.running ? '#3ddc84' : '#4cc9f0' }));
}

function render(ctx) {
  const a = actions.get(ctx);
  if (!a || !a.active) return;
  const url = viewFor(a);
  if (url === a.lastSent) return;
  a.lastSent = url;
  $UD.setBaseDataIcon(ctx, url);
}

function flash(ctx, svg, msDur) {
  const a = actions.get(ctx);
  if (!a) return;
  clearTimeout(a.flashTimer);
  a.flash = svg;
  render(ctx);
  a.flashTimer = setTimeout(() => { a.flash = null; render(ctx); }, msDur);
}
const fail = (ctx, label) => { $UD.showAlert(ctx); flash(ctx, card([[label, 22, '#ff6b6b']], { color: '#ff6b6b' }), 2500); };

// ---- está aberto? ----------------------------------------------------------------
// Processos: lista viva do procwatch.ps1 (avisa quando muda). Steam: registro, a cada 2 s.
let steamNow = '';
let polling = false;
function updateRunning() {
  for (const [ctx, a] of actions) {
    const it = itemOf(a);
    if (!a.active || !it) continue;
    const m = matchOf(a, it);
    const running = m.steam ? steamNow === String(it.steamId) : win.isRunning(m);
    if (running !== a.running) { a.running = running; render(ctx); }
  }
}
async function poll() {
  if (polling) return;
  polling = true;
  try {
    const needSteam = [...actions.values()].some((a) => a.active && itemOf(a)?.kind === 'steam' && !str(a.settings.process));
    if (needSteam) steamNow = await win.steamRunningId();
    updateRunning();
  } catch (e) {
    log(`consulta de processos falhou: ${e.message}`);
  } finally {
    polling = false;
  }
}
setInterval(poll, 2000);

// ---- ações -------------------------------------------------------------------
const target = (a, it) => { const m = matchOf(a, it); return { exe: m.exe || '', dir: m.dir || '', allowNoPath: !!m.allowNoPath }; };

async function open(ctx, it, a) {
  const how = await win.launch(it, { args: a.settings.args, admin: a.settings.admin === 'yes' });
  log(`abrir "${it.name}" (${it.kind}) via ${how}`);
}

async function press(ctx) {
  const a = actions.get(ctx);
  if (!a || a.busy) return;
  const it = itemOf(a);
  if (!it) { fail(ctx, 'CONFIGURE'); return; }
  a.busy = true;
  try {
    const mode = a.settings.ifOpen || 'focus';
    const t = target(a, it);
    const canTell = !!(t.exe || t.dir);
    if (mode === 'new' || !canTell || !a.running) {
      await open(ctx, it, a);
    } else if (mode === 'close') {
      const r = await win.windowAction('close', t);
      log(`fechar "${it.name}" -> ${r}`);
      if (r === 'none') await open(ctx, it, a);
    } else {
      const r = await win.windowAction('focus', t);
      log(`trazer para frente "${it.name}" -> ${r}`);
      // aberto mas sem janela (ex.: só na bandeja): abrir de novo costuma mostrar a janela
      if (r === 'none') await open(ctx, it, a);
    }
  } catch (e) {
    log(`erro em "${it.name}": ${e.stderr || e.message}`);
    fail(ctx, e.code === 'ENOENT' ? 'NÃO ACHEI' : 'ERRO');
  } finally {
    a.busy = false;
    setTimeout(poll, 1500);
  }
}

async function hold(ctx) {
  const a = actions.get(ctx);
  const it = a && itemOf(a);
  if (!it) return;
  const act = a.settings.hold; // close | kill
  const t = target(a, it);
  if (!t.exe && !t.dir) { fail(ctx, 'SEM PROCESSO'); return; }
  try {
    const r = await win.windowAction(act === 'kill' ? 'kill' : 'close', t);
    log(`segurar (${act}) "${it.name}" -> ${r}`);
    if (r === 'none') flash(ctx, card([['NÃO ESTÁ', 20, '#9aa0ad'], ['ABERTO', 20, '#9aa0ad']], { color: '#5a5f6e' }), 1500);
  } catch (e) {
    log(`erro ao fechar "${it.name}": ${e.stderr || e.message}`);
    fail(ctx, 'ERRO');
  }
  setTimeout(poll, 1500);
}

// ---- gestos: clique abre; segurar fecha (se configurado) ------------------------------
const HOLD_MS = 600;
const hasHold = (a) => a.settings.hold === 'close' || a.settings.hold === 'kill';

function keyDown(ctx) {
  const a = actions.get(ctx);
  if (!a) return;
  a.keyEvents = true;
  a.down = true;
  a.consumed = false;
  clearTimeout(a.holdTimer);
  if (hasHold(a)) a.holdTimer = setTimeout(() => { if (a.down) { a.consumed = true; hold(ctx); } }, HOLD_MS);
}

function keyUp(ctx) {
  const a = actions.get(ctx);
  if (!a) return;
  a.down = false;
  clearTimeout(a.holdTimer);
  if (a.consumed) { a.consumed = false; return; }
  press(ctx);
}

// "run": só vale se o Ulanzi não mandar keydown/keyup
function onRunEvent(ctx) {
  const a = actions.get(ctx);
  if (!a || a.keyEvents) return;
  setTimeout(() => { if (!a.keyEvents) press(ctx); }, 250);
}

function clearAction(ctx) {
  const a = actions.get(ctx);
  if (!a) return;
  clearTimeout(a.flashTimer);
  clearTimeout(a.holdTimer);
  actions.delete(ctx);
}

// ---- lista de programas para a tela de configuração ---------------------------------
let catalogPromise = null;
function getCatalog(fresh) {
  if (!catalogPromise || fresh) {
    const started = Date.now();
    catalogPromise = win.catalog()
      .then((list) => { log(`lista de programas: ${list.length} itens em ${Date.now() - started} ms`); return list; })
      .catch((e) => { log(`lista de programas falhou: ${e.stderr || e.message}`); catalogPromise = null; return []; });
  }
  return catalogPromise;
}

function pushPreview(ctx) {
  const a = actions.get(ctx);
  if (!a || !a.piOpen) return;
  $UD.sendToPropertyInspector({ type: 'preview', url: viewFor({ ...a, flash: null, running: false }) }, ctx);
}

// ---- eventos do Ulanzi Studio -------------------------------------------------
const safe = (fn) => (jsn) => { try { Promise.resolve(fn(jsn)).catch((e) => log(`erro: ${e.stack || e}`)); } catch (e) { log(`erro: ${e.stack || e}`); } };
const refresh = (jsn) => { const a = ensure(jsn); a.lastSent = ''; render(jsn.context); refreshImage(jsn.context); setTimeout(poll, 100); };

$UD.connect(PLUGIN_UUID);

$UD.onConnected(safe(() => { log('Conectado ao Ulanzi Studio'); getCatalog(); win.watchProcesses(updateRunning); }));
$UD.onClose(safe(() => { log('Ulanzi Studio fechou a conexão; encerrando'); setTimeout(() => process.exit(0), 200); }));

$UD.onAdd(safe(refresh));
$UD.onParamFromApp(safe(refresh));
$UD.onParamFromPlugin(safe(refresh));
$UD.onSetActive(safe((jsn) => {
  const a = ensure(jsn);
  a.active = jsn.active === true || String(jsn.active) === 'true';
  if (a.active) { a.lastSent = ''; render(jsn.context); poll(); }
}));
$UD.onRun(safe((jsn) => { ensure(jsn); onRunEvent(jsn.context); }));
$UD.onKeyDown(safe((jsn) => { ensure(jsn); keyDown(jsn.context); }));
$UD.onKeyUp(safe((jsn) => { ensure(jsn); keyUp(jsn.context); }));
$UD.onClear(safe((jsn) => { for (const item of jsn.param || []) clearAction(item.context); }));

$UD.onSendToPlugin(safe(async (jsn) => {
  const p = jsn.payload || {};
  const ctx = jsn.context;
  if (p.type === 'getCatalog') {
    const items = await getCatalog(!!p.refresh);
    $UD.sendToPropertyInspector({ type: 'catalog', items }, ctx);
  } else if (p.type === 'hello') {
    const a = actions.get(ctx);
    if (a) { a.piOpen = true; pushPreview(ctx); }
  }
}));

log(`Plugin iniciado (node ${process.version})`);
