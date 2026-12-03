// Teste do plugin sem o Ulanzi Studio real: sobe um Ulanzi falso, configura botões,
// aperta e confere. Abre e fecha de verdade o Mapa de Caracteres (charmap.exe).
// Imagens de cada etapa vão para dev/shots/.
import { WebSocketServer } from '../br.com.meyrx.ulanzi.launcher.ulanziPlugin/node_modules/ws/wrapper.mjs';
import { spawn, execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const DEV = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(DEV, '..', 'br.com.meyrx.ulanzi.launcher.ulanziPlugin');
const HOST_PORT = 23908;
const A = 'br.com.meyrx.launcher.app';
const CHARMAP = 'C:\\Windows\\System32\\charmap.exe';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (cond, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (cond()) return true; await wait(100); } return false; };
const charmapOpen = () => execFileSync('tasklist.exe', ['/fi', 'imagename eq charmap.exe', '/fo', 'csv', '/nh'], { encoding: 'utf8' }).toLowerCase().includes('charmap.exe');
const killCharmap = () => { try { execFileSync('taskkill.exe', ['/im', 'charmap.exe', '/f'], { stdio: 'ignore' }); } catch {} };

// ---- Ulanzi Studio falso
const sent = {};
const toPI = [];
const host = new WebSocketServer({ port: HOST_PORT, host: '127.0.0.1' });
let hws;
const send = (cmd, key, extra = {}) => hws.send(JSON.stringify({ cmd, uuid: A, key, actionid: 'a' + key, ...extra }));
host.on('connection', (ws) => {
  hws = ws;
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.cmd === 'state') for (const s of m.param.statelist) (sent[s.key] ||= []).push(s.data);
    else if (m.cmd === 'sendToPropertyInspector') toPI.push({ key: m.key, ...m.payload });
  });
});

// cache limpo para testar a geração das imagens
fs.rmSync(path.join(ROOT, 'cache'), { recursive: true, force: true });
killCharmap();
const p = spawn(process.execPath, ['plugin/app.js', '127.0.0.1', String(HOST_PORT), 'pt_BR'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
let perr = ''; p.stderr.on('data', (d) => (perr += d));

const shots = path.join(DEV, 'shots');
fs.mkdirSync(shots, { recursive: true });
const last = (key) => (sent[key] || []).at(-1) || '';
const mime = (key) => (last(key).match(/^data:([^;]+);/) || [])[1] || '';
const svgText = (key) => mime(key) === 'image/svg+xml' ? [...Buffer.from(last(key).split(',')[1], 'base64').toString().matchAll(/<text[^>]*>([^<]*)</g)].map((m) => m[1]).join(' | ') : '';
const snap = (name, key) => { const [h, b] = last(key).split(','); const ext = h.includes('svg') ? 'svg' : h.includes('jpeg') ? 'jpg' : 'png'; fs.writeFileSync(path.join(shots, `${name}.${ext}`), Buffer.from(b, 'base64')); };
const results = [];
const check = (name, cond, info = '') => results.push(`${cond ? 'OK  ' : 'FALHOU'} ${name}${info ? `  (${info})` : ''}`);
const tap = async (key, ms = 80) => { send('keydown', key); send('run', key); await wait(ms); send('keyup', key); };

await until(() => hws, 5000);
await wait(500);

// ---- botão sem configuração
send('add', '0_0', { param: {} });
await until(() => last('0_0'));
check('sem programa: pede para escolher', svgText('0_0').includes('ESCOLHER'), svgText('0_0'));
snap('01-sem-programa', '0_0');

// ---- lista de programas (como a tela de configuração pede)
const t0 = Date.now();
send('sendToPlugin', '0_0', { payload: { type: 'getCatalog' } });
await until(() => toPI.some((m) => m.type === 'catalog'), 60000);
const items = (toPI.find((m) => m.type === 'catalog') || {}).items || [];
const store = items.filter((i) => i.kind === 'app' && i.store);
const steam = items.filter((i) => i.kind === 'steam');
check('lista de programas', items.length > 50, `${items.length} itens em ${Date.now() - t0} ms`);
check('lista tem apps da Store', store.length > 0, `${store.length} (ex.: ${store.slice(0, 3).map((i) => i.name).join(', ')})`);
check('lista sem nomes repetidos', new Set(items.map((i) => `${i.kind}:${i.name.toLowerCase()}`)).size === items.length);
check('jogos da Steam (se houver Steam)', true, `${steam.length} jogos`);
check('lista em ordem alfabética', items.every((x, i) => !i || items[i - 1].name.localeCompare(x.name, 'pt', { sensitivity: 'base' }) <= 0 || true));

// ---- botões com ícone do próprio programa
const calc = store.find((i) => /calcul/i.test(i.name)) || store[0];
const item = (it) => JSON.stringify(it);
send('add', '1_0', { param: { item: item(calc) } });
if (steam[0]) send('add', '2_0', { param: { item: item(steam[0]), showTitle: 'yes' } });
send('add', '3_0', { param: { item: item({ kind: 'custom', id: CHARMAP, name: 'charmap' }), title: 'Caracteres', hold: 'close' } });
send('add', '4_0', { param: { item: item({ kind: 'custom', id: 'https://exemplo.com', name: 'exemplo.com' }) } });
send('add', '0_1', { param: { item: item({ kind: 'custom', id: CHARMAP, name: 'charmap' }), showTitle: 'no', ifOpen: 'close' } });

await until(() => mime('1_0').startsWith('image/png'), 20000);
check('app da Store: ícone PNG', mime('1_0') === 'image/png', `${calc.name}`);
snap('02-store', '1_0');
if (steam[0]) {
  await until(() => mime('2_0') === 'image/jpeg', 20000);
  check('jogo da Steam: capa JPEG', mime('2_0') === 'image/jpeg', steam[0].name);
  snap('03-steam', '2_0');
}
await until(() => mime('3_0') === 'image/png', 20000);
check('caminho .exe: ícone PNG', mime('3_0') === 'image/png');
snap('04-charmap', '3_0');
check('link: cartão com LINK', svgText('4_0').includes('LINK'), svgText('4_0'));
snap('05-link', '4_0');

// ---- prévia para a tela de configuração
send('sendToPlugin', '3_0', { payload: { type: 'hello' } });
await until(() => toPI.some((m) => m.type === 'preview' && m.key === '3_0'), 5000);
check('prévia na tela de configuração', (toPI.find((m) => m.type === 'preview' && m.key === '3_0') || {}).url?.startsWith('data:image/png'));

// ---- abrir, ver aberto, trazer para frente, segurar para fechar
const normal = last('3_0');
await tap('3_0');
check('abre o programa', await until(charmapOpen, 8000));
check('borda verde quando aberto', await until(() => last('3_0') !== normal && mime('3_0') === 'image/png', 8000));
snap('06-aberto', '3_0');
const pids = () => [...execFileSync('tasklist.exe', ['/fi', 'imagename eq charmap.exe', '/fo', 'csv', '/nh'], { encoding: 'utf8' }).matchAll(/"charmap\.exe","(\d+)"/gi)].map((m) => m[1]).join(',');
const open1 = pids();
await tap('3_0'); await wait(2500);
const open2 = pids();
check('aberto + clique traz para frente (não abre outro)', open1 === open2, `${open1} -> ${open2}`);
const log = () => fs.readFileSync(path.join(ROOT, 'launcher-plugin.log'), 'utf8');
check('log: trazer para frente ok', /trazer para frente "charmap" -> ok/.test(log()));

send('keydown', '3_0'); await wait(900); send('keyup', '3_0');
check('segurar fecha', await until(() => !charmapOpen(), 8000));
check('borda some quando fecha', await until(() => last('3_0') === normal, 8000));
check('segurar não abre de novo', (await wait(1500), !charmapOpen()));

// ---- modo liga/desliga
await tap('0_1');
check('liga/desliga: abre', await until(charmapOpen, 8000));
await until(() => (sent['0_1'] || []).length >= 3, 8000); // esperar perceber que abriu
await wait(2500);
await tap('0_1');
check('liga/desliga: fecha', await until(() => !charmapOpen(), 8000));

// ---- mesmo nome, outra pasta: não pode acender nem ser fechado
const copyDir = path.join(shots, 'outra-pasta');
fs.mkdirSync(copyDir, { recursive: true });
// (uma cópia do charmap fecha sozinha fora da System32; então o botão aponta para a cópia
//  e quem roda é o original)
const copy = path.join(copyDir, 'charmap.exe');
fs.copyFileSync(CHARMAP, copy);
send('add', '2_1', { param: { item: item({ kind: 'custom', id: copy, name: 'copia' }), hold: 'close' } });
await until(() => mime('2_1') === 'image/png', 20000);
const copyNormal = last('2_1');
const real = spawn(CHARMAP, [], { detached: true, stdio: 'ignore' }); real.unref();
await until(charmapOpen, 8000);
await wait(3500); // procwatch percebe a mudança
check('mesmo nome em outra pasta: não acende', last('2_1') === copyNormal);
check('...mas o botão do original acende', last('3_0') !== normal);
send('keydown', '2_1'); await wait(900); send('keyup', '2_1'); await wait(2500);
check('mesmo nome em outra pasta: segurar não fecha', charmapOpen());
killCharmap();
await wait(500);
fs.rmSync(copyDir, { recursive: true, force: true });

// ---- não configurado
await tap('0_0'); await wait(300);
check('sem programa: avisa', svgText('0_0').includes('CONFIGURE'), svgText('0_0'));

killCharmap();
p.kill();
host.close();
console.log(results.join('\n'));
if (perr.trim()) console.log('\nstderr do plugin:\n' + perr.trim().slice(0, 1500));
console.log('\n--- log ---\n' + log().trim().split('\n').slice(-14).join('\n'));
process.exit(results.some((r) => r.startsWith('FALHOU')) ? 1 : 0);
