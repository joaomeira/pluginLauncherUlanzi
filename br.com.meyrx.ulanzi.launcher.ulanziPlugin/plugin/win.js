// Tudo que fala com o Windows: lista de programas, ícones, abrir, ver se está aberto,
// trazer para frente e fechar. Os helpers .ps1 ficam em ./helpers.
import { execFile, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HELPERS = path.join(__dirname, 'helpers');
const SYS = process.env.SystemRoot || 'C:\\Windows';
const POWERSHELL = path.join(SYS, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const EXPLORER = path.join(SYS, 'explorer.exe');

function run(file, args, { timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err) { err.stderr = String(stderr || '').trim(); reject(err); return; }
      resolve(String(stdout || ''));
    });
  });
}

// Roda um helper .ps1 com parâmetros nomeados (vazios não são passados; true vira switch)
function ps(script, params = {}, opts) {
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(HELPERS, script)];
  for (const [k, v] of Object.entries(params)) {
    if (v === true) args.push(`-${k}`); // switch
    else if (v !== undefined && v !== null && v !== '' && v !== false) args.push(`-${k}`, String(v));
  }
  return run(POWERSHELL, args, opts);
}

// ---- lista de programas -----------------------------------------------------
// [{ kind: 'app'|'steam', id, name, exe, args, store, steamId, installDir }]
export async function catalog() {
  const out = await ps('catalog.ps1', {}, { timeout: 60000 });
  const list = JSON.parse(out.replace(/^\uFEFF/, '') || '[]');
  return Array.isArray(list) ? list : [list];
}

// ---- Steam ------------------------------------------------------------------
async function regValue(key, name) {
  try {
    const out = await run('reg.exe', ['query', key, '/v', name], { timeout: 5000 });
    const m = out.match(new RegExp(`${name}\\s+REG_\\w+\\s+(.*)`));
    return m ? m[1].trim() : '';
  } catch { return ''; }
}

let steamPathCache;
export async function steamPath() {
  if (steamPathCache === undefined) steamPathCache = (await regValue('HKCU\\Software\\Valve\\Steam', 'SteamPath')).replace(/\//g, '\\');
  return steamPathCache;
}

// Id do jogo da Steam rodando agora ('' se nenhum)
export async function steamRunningId() {
  const v = await regValue('HKCU\\Software\\Valve\\Steam', 'RunningAppID');
  const n = parseInt(v, v.startsWith('0x') ? 16 : 10);
  return n > 0 ? String(n) : '';
}

// Capa do jogo no cache da Steam (a vertical fica melhor no botão)
export async function steamArt(steamId) {
  const base = await steamPath();
  if (!base || !/^\d+$/.test(String(steamId))) return '';
  const dir = path.join(base, 'appcache', 'librarycache', String(steamId));
  const wanted = ['library_600x900.jpg', 'library_capsule.jpg', 'header.jpg'];
  const look = (d) => { for (const w of wanted) { const f = path.join(d, w); if (fs.existsSync(f)) return f; } return ''; };
  let found = look(dir);
  if (!found) {
    try { for (const sub of fs.readdirSync(dir)) { const d = path.join(dir, sub); if (fs.statSync(d).isDirectory() && (found = look(d))) break; } } catch {}
  }
  return found;
}

// ---- imagem do botão -----------------------------------------------------------
// { mime, normal, running } (base64)
export async function buttonImage({ source, mode = 'icon', title = '' }) {
  const out = await ps('button.ps1', { Source: source, Mode: mode, Title: title }, { timeout: 30000 });
  return JSON.parse(out.replace(/^\uFEFF/, ''));
}

// ---- processos abertos ---------------------------------------------------------
// Apps da Store mudam a versão no nome da pasta (WindowsApps\Pacote_1.2.3_x64__id): ignora a versão.
export function normPath(p) {
  return String(p || '').replace(/\\windowsapps\\([^\\_]+)_[^\\]*?__([^\\]+)/i, '\\windowsapps\\$1__$2').toLowerCase();
}

// Lista viva de processos [{ name, path }] (minúsculos), mantida por helpers/procwatch.ps1,
// que fica rodando e só escreve quando algo muda.
let procs = [];
let watcher = null;
let onChange = () => {};
export function watchProcesses(cb) {
  onChange = cb;
  if (watcher) return;
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(HELPERS, 'procwatch.ps1'), '-ParentPid', String(process.pid)];
  watcher = spawn(POWERSHELL, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let buf = '';
  watcher.stdout.setEncoding('utf8');
  watcher.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim().replace(/^﻿/, '');
      buf = buf.slice(i + 1);
      if (!line.startsWith('[')) continue;
      try { procs = JSON.parse(line).map(([n, p]) => ({ name: n.toLowerCase(), path: normPath(p) })); onChange(); } catch {}
    }
  });
  watcher.once('exit', () => { watcher = null; setTimeout(() => watchProcesses(onChange), 3000); });
}
process.once('exit', () => { try { watcher && watcher.kill(); } catch {} });

// Está aberto? exe = nome do processo; dir = pasta do programa (se houver, o processo precisa estar dentro dela);
// allowNoPath: processo sem caminho legível (rodando como administrador) também conta.
export function isRunning({ exe = '', dir = '', allowNoPath = false }) {
  const n = exe.toLowerCase();
  const d = dir ? normPath(dir).replace(/\\+$/, '') + '\\' : '';
  if (!n && !d) return false;
  return procs.some((p) => (!n || p.name === n) && (!d || (p.path ? p.path.startsWith(d) : allowNoPath && !!n)));
}

// focus | close | kill -> 'ok' | 'ok <n>' | 'none'
export async function windowAction(action, { exe = '', dir = '', allowNoPath = false }) {
  const params = { Action: action, Exe: exe ? path.basename(exe) : '', Dir: dir };
  params.AllowNoPath = !!allowNoPath;
  const out = await ps('window.ps1', params, { timeout: 15000 });
  return out.trim() || 'none';
}

// ---- abrir ------------------------------------------------------------------
const isUrl = (s) => /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[a-z]:[\\/]/i.test(s);

function detached(file, args, opts = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: false, ...opts });
    } catch (e) { reject(e); return; }
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

// Aspas simples do PowerShell: dobra as de dentro
const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;

async function startExe(exe, args, admin) {
  const cwd = path.dirname(exe);
  if (admin) {
    // Start-Process -Verb RunAs mostra o aviso do Windows (UAC)
    const cmd = `Start-Process -FilePath ${psq(exe)} -WorkingDirectory ${psq(cwd)} -Verb RunAs` + (args ? ` -ArgumentList ${psq(args)}` : '');
    await run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', cmd], { timeout: 120000 });
    return;
  }
  // Argumentos passam do jeito que foram digitados (como num atalho do Windows)
  await detached(exe, args ? [args] : [], { cwd: fs.existsSync(cwd) ? cwd : undefined, windowsVerbatimArguments: !!args });
}

// item: { kind, id, exe, args, steamId }   opts: { args, admin }
export async function launch(item, { args = '', admin = false } = {}) {
  const extra = String(args || '').trim();
  if (item.kind === 'steam') {
    await detached(EXPLORER, [`steam://rungameid/${item.steamId}`]);
    return 'steam';
  }
  if (item.kind === 'custom') {
    const t = String(item.id || '').trim();
    if (isUrl(t)) { await detached(EXPLORER, [t]); return 'url'; }
    if (/\.(exe|com)$/i.test(t)) { await startExe(t, extra, admin); return 'exe'; }
    await detached(EXPLORER, [t]); // arquivo, pasta, .bat: abre com o programa padrão
    return 'file';
  }
  // Programa do menu Iniciar / app da Store
  if ((extra || admin) && item.exe && !item.store) {
    await startExe(item.exe, [item.args, extra].filter(Boolean).join(' '), admin);
    return 'exe';
  }
  await detached(EXPLORER, [`shell:AppsFolder\\${item.id}`]);
  return 'shell';
}
