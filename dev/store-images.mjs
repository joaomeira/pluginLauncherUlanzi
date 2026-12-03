// Gera as imagens da loja (resources/*.png) com botões de verdade, montados pelo próprio plugin,
// usando só apps que vêm com o Windows. Precisa do Chrome ou Edge (ou CHROME=<caminho>).
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const DEV = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(DEV, '..');
const PLUGIN = path.join(ROOT, 'br.com.meyrx.ulanzi.launcher.ulanziPlugin');
const OUT = path.join(ROOT, 'resources');
const win = await import(pathToFileURL(path.join(PLUGIN, 'plugin', 'win.js')).href);

const CHROME = process.env.CHROME || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!CHROME) throw new Error('Chrome/Edge não encontrado. Defina CHROME=<caminho>.');

// ---- botões reais (apps do Windows)
const list = await win.catalog();
const find = (re) => list.find((i) => i.kind === 'app' && re.test(i.name));
const wanted = [/^Calculadora$/, /^Paint$/, /^Terminal$/, /^Explorador de Arquivos$/, /^Configurações$/, /^Ferramenta de Captura$/, /^Bloco de notas$/, /^Relógio$/];
const btn = {};
for (const re of wanted) {
  const it = find(re);
  if (!it) continue;
  const img = await win.buttonImage({ source: `shell:AppsFolder\\${it.id}`, mode: 'icon', title: it.name.replace('Explorador de Arquivos', 'Explorador').replace('Ferramenta de Captura', 'Captura') });
  btn[it.name] = { normal: `data:${img.mime};base64,${img.normal}`, running: `data:${img.mime};base64,${img.running}` };
}
const B = (name, running = false) => (btn[name] ? btn[name][running ? 'running' : 'normal'] : '');

const W = 1280, H = 720;
const page = (body) => `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; }
  body { background: radial-gradient(circle at 75% 30%, #14304a 0%, #10141a 55%, #0a0b0f 100%);
         color: #f2f2f5; font-family: 'Segoe UI', Arial, sans-serif; display: flex; align-items: center; padding: 0 80px; gap: 64px; }
  h1 { font-size: 76px; font-weight: 800; letter-spacing: -2px; line-height: 1; }
  h2 { font-size: 30px; font-weight: 400; color: #a9c4cf; margin-top: 12px; }
  h3 { font-size: 46px; font-weight: 800; letter-spacing: -1px; line-height: 1.1; }
  p  { font-size: 22px; color: #93a3ab; margin-top: 26px; line-height: 1.45; max-width: 470px; }
  ul { margin-top: 26px; padding-left: 0; list-style: none; }
  li { font-size: 22px; color: #c3d0d6; margin: 12px 0; }
  li b { color: #4cc9f0; }
  .text { flex: 1; }
  .grid { display: grid; grid-template-columns: repeat(3, 170px); gap: 22px; padding: 26px; border-radius: 28px;
          background: #050507; box-shadow: 0 30px 80px rgba(0,0,0,.6), inset 0 0 0 2px #22262d; }
  .grid img { width: 170px; height: 170px; border-radius: 22px; display: block; }
  .pair { display: flex; gap: 40px; padding: 34px; border-radius: 28px; background: #050507; box-shadow: 0 30px 80px rgba(0,0,0,.6), inset 0 0 0 2px #22262d; }
  figure { display: flex; flex-direction: column; align-items: center; gap: 16px; }
  .pair img { width: 200px; height: 200px; border-radius: 24px; display: block; }
  figcaption { font-size: 21px; color: #a9c4cf; }
  .shot { width: 470px; border-radius: 18px; box-shadow: 0 30px 80px rgba(0,0,0,.6), 0 0 0 2px #22262d; display: block; }
</style></head><body>${body}</body></html>`;

// ---- print da tela de configuração (com um $UD falso e uma lista de exemplo)
function inspectorShot(tmp) {
  const dir = path.join(PLUGIN, 'property-inspector', 'app').replace(/\\/g, '/') + '/';
  const sample = ['Calculadora', 'Câmera', 'Configurações', 'Discord', 'Explorador de Arquivos', 'Ferramenta de Captura', 'Fotos', 'Google Chrome', 'Meu jogo', 'OBS Studio', 'Paint', 'Spotify', 'Terminal', 'WhatsApp']
    .map((name, i) => ({ kind: name === 'Meu jogo' ? 'steam' : 'app', id: String(i), name, store: /Calculadora|Câmera|Fotos|Spotify|Terminal|WhatsApp|Paint|Captura/.test(name), steamId: '1' }));
  const calc = list.find((i) => i.name === 'Calculadora');
  const sel = { kind: 'app', id: '0', name: 'Calculadora', store: true };
  let html = fs.readFileSync(dir + 'inspector.html', 'utf8');
  const stub = `<script>
window.Utils={debounce:(f,ms)=>{let t;return (...a)=>{clearTimeout(t);t=setTimeout(()=>f(...a),ms||150)}}};
const H={};window.$UD={connect(){},onConnected(f){H.c=f},onAdd(f){H.add=f},onParamFromApp(){},onSendToPropertyInspector(f){H.pi=f},sendParamFromPlugin(){},
sendToPlugin(p){if(p.type==='getCatalog')Promise.resolve().then(()=>H.pi({payload:{type:'catalog',items:${JSON.stringify(sample)}}}));
if(p.type==='hello')Promise.resolve().then(()=>H.pi({payload:{type:'preview',url:'${calc ? B('Calculadora') : ''}'}}))}};
</script><script src="inspector.js"></script><script>H.add({param:{item:${JSON.stringify(JSON.stringify(sel))},hold:'close'}});H.c();
setTimeout(()=>{document.getElementById('search').blur()},50);</script>`;
  html = html.replace(/<script src="[^"]*libs[^"]*"><\/script>\s*/g, '').replace('<script src="inspector.js"></script>', stub)
    .replace('<head>', `<head><base href="file:///${dir}">`)
    .replace('<link rel="stylesheet" href="inspector.css">', '<link rel="stylesheet" href="inspector.css"><style>body{background:#232329;color:#ddd} .uspi-item.hint{display:none!important}</style>');
  const f = path.join(tmp, 'pi.html');
  fs.writeFileSync(f, html);
  const png = path.join(tmp, 'pi.png');
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--window-size=480,660', '--virtual-time-budget=2000', `--screenshot=${png}`, pathToFileURL(f).href], { stdio: 'ignore' });
  return `data:image/png;base64,${fs.readFileSync(png).toString('base64')}`;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-store-'));
const pi = inspectorShot(tmp);

const deck = ['Calculadora', 'Paint', 'Terminal', 'Explorador de Arquivos', 'Configurações', 'Ferramenta de Captura']
  .map((n, i) => `<img src="${B(n, i === 2)}">`).join('');

const images = {
  'cover.png': page(`
    <div class="text"><h1>Launcher</h1><h2>para Ulanzi Studio</h2>
      <p>Abra programas, apps da Microsoft Store e jogos da Steam pelo Ulanzi Deck. Escolha numa lista com busca, sem procurar o <b>.exe</b>.</p></div>
    <div class="grid">${deck}</div>`),
  'screenshot-lista.png': page(`
    <img class="shot" src="${pi}">
    <div class="text"><h3>Pesquise e clique</h3>
      <p>O plugin lista tudo o que está instalado: programas do menu Iniciar, apps da Microsoft Store (que não têm .exe) e jogos da Steam.</p>
      <p>Também aceita qualquer arquivo, pasta, .exe ou site.</p></div>`),
  'screenshot-aberto.png': page(`
    <div class="pair">
      <figure><img src="${B('Paint')}"><figcaption>fechado</figcaption></figure>
      <figure><img src="${B('Paint', true)}"><figcaption>aberto</figcaption></figure>
    </div>
    <div class="text"><h3>O botão sabe se o programa está aberto</h3>
      <ul>
        <li><b>Ícone do próprio programa</b> (ou a capa do jogo)</li>
        <li><b>Borda verde</b> enquanto estiver aberto</li>
        <li>Se já estiver aberto: <b>trazer para a frente</b>, abrir outra vez ou <b>fechar</b></li>
        <li><b>Segurar</b> o botão: fechar ou forçar o fechamento</li>
        <li>Argumentos e <b>modo administrador</b></li>
      </ul></div>`),
};

fs.mkdirSync(OUT, { recursive: true });
for (const [name, html] of Object.entries(images)) {
  const f = path.join(tmp, name.replace('.png', '.html'));
  fs.writeFileSync(f, html);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${W},${H}`, '--virtual-time-budget=1000', `--screenshot=${path.join(OUT, name)}`, pathToFileURL(f).href], { stdio: 'ignore' });
  console.log('ok', name);
}
fs.rmSync(tmp, { recursive: true, force: true });
