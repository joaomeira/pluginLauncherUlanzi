// Tela de configuração do botão "Abrir programa".
// O plugin manda a lista de programas instalados (menu Iniciar, Microsoft Store e Steam);
// aqui só pesquisa, escolhe e salva. O ícone do botão é gerado pelo plugin.
(function () {
  const FIELDS = ['title', 'showTitle', 'ifOpen', 'hold', 'args', 'admin', 'process'];
  const DEFAULTS = { showTitle: 'yes', ifOpen: 'focus' };
  const MAX_ROWS = 250;

  const $ = (id) => document.getElementById(id);
  let SETTINGS = {};
  let ITEMS = [];
  let filter = 'all';
  let ready = false;

  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function current() {
    try { return JSON.parse(SETTINGS.item || 'null'); } catch { return null; }
  }
  const tagOf = (it) => (it.kind === 'steam' ? ['steam', 'Steam'] : it.kind === 'custom' ? ['', 'Caminho'] : it.store ? ['store', 'Store'] : ['', 'Programa']);

  // ---- lista ----------------------------------------------------------------
  function renderList() {
    const box = $('list');
    if (!ITEMS.length) return;
    const q = norm($('search').value).split(/\s+/).filter(Boolean);
    const sel = current();
    const rows = ITEMS.filter((it) => {
      if (filter === 'steam' && it.kind !== 'steam') return false;
      if (filter === 'store' && !(it.kind === 'app' && it.store)) return false;
      if (filter === 'app' && !(it.kind === 'app' && !it.store)) return false;
      const n = norm(it.name);
      return q.every((w) => n.includes(w));
    });
    if (!rows.length) { box.innerHTML = '<div class="empty">Nada encontrado. Dá para colar um caminho ou site no campo abaixo.</div>'; return; }
    box.innerHTML = rows.slice(0, MAX_ROWS).map((it, i) => {
      const [cls, label] = tagOf(it);
      const on = sel && sel.kind === it.kind && sel.id === it.id ? ' sel' : '';
      return `<div class="it${on}" data-i="${ITEMS.indexOf(it)}"><span class="nm">${esc(it.name)}</span><span class="tag ${cls}">${label}</span></div>`;
    }).join('') + (rows.length > MAX_ROWS ? `<div class="empty">+${rows.length - MAX_ROWS}… pesquise para filtrar</div>` : '');
  }

  function choose(it) {
    // guarda só o necessário para abrir de novo
    const keep = { kind: it.kind, id: it.id, name: it.name };
    for (const k of ['exe', 'args', 'store', 'steamId', 'installDir']) if (it[k]) keep[k] = it[k];
    SETTINGS.item = JSON.stringify(keep);
    save();
    renderList();
  }

  function showChosen() {
    const it = current();
    $('chosen-name').textContent = it ? (SETTINGS.title || it.name) : 'Nenhum programa escolhido';
    const where = !it ? '' : it.kind === 'steam' ? `Steam · jogo ${it.steamId}` : it.kind === 'custom' ? it.id : it.store ? 'Microsoft Store' : it.exe || 'Programa';
    $('chosen-sub').textContent = it ? where : 'Pesquise abaixo e clique no programa.';
    // Store e Steam abrem pelo Windows/Steam: sem argumentos nem administrador
    const plain = it && (it.kind === 'steam' || (it.kind === 'app' && (it.store || !it.exe)) || (it.kind === 'custom' && !/\.(exe|com)$/i.test(it.id)));
    $('args-row').classList.toggle('hidden-row', !!plain);
    $('admin-row').classList.toggle('hidden-row', !!plain);
    $('preview').style.visibility = it ? 'visible' : 'hidden';
  }

  // ---- configurações -----------------------------------------------------------
  function fill() {
    for (const k of FIELDS) {
      const el = $(k);
      if (el) el.value = SETTINGS[k] != null && SETTINGS[k] !== '' ? SETTINGS[k] : (DEFAULTS[k] || '');
    }
    const it = current();
    if (it && it.kind === 'custom') $('custom').value = it.id;
    showChosen();
    renderList();
  }

  function save() {
    for (const k of FIELDS) { const el = $(k); if (el) SETTINGS[k] = el.value; }
    showChosen();
    $UD.sendParamFromPlugin(SETTINGS);
  }

  function useCustom() {
    const v = $('custom').value.trim().replace(/^"(.*)"$/, '$1');
    if (!v) return;
    let name = v;
    try {
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) name = new URL(v).hostname.replace(/^www\./, '');
      else name = v.replace(/[\\/]+$/, '').split(/[\\/]/).pop().replace(/\.(exe|lnk|bat|cmd)$/i, '') || v;
    } catch {}
    choose({ kind: 'custom', id: v, name });
  }

  // ---- início ---------------------------------------------------------------
  $UD.connect();
  $UD.onConnected(() => {
    ready = true;
    document.querySelector('.uspi-wrapper').classList.remove('hidden');
    fill();
    const form = $('property-inspector');
    form.addEventListener('input', Utils.debounce(save));
    form.addEventListener('change', save);
    $('search').addEventListener('input', Utils.debounce(renderList, 120));
    $('list').addEventListener('click', (e) => {
      const row = e.target.closest('.it');
      if (row) choose(ITEMS[Number(row.dataset.i)]);
    });
    $('filters').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      filter = b.dataset.f;
      document.querySelectorAll('#filters button').forEach((x) => x.classList.toggle('on', x === b));
      renderList();
    });
    $('use-custom').addEventListener('click', useCustom);
    $('custom').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); useCustom(); } });
    $('reload').addEventListener('click', () => {
      $('list').innerHTML = '<div class="empty">Atualizando a lista…</div>';
      ITEMS = [];
      $UD.sendToPlugin({ type: 'getCatalog', refresh: true });
    });
    $UD.sendToPlugin({ type: 'hello' });
    $UD.sendToPlugin({ type: 'getCatalog' });
    setTimeout(() => $('search').focus(), 100);
  });

  const load = (j) => { if (j && j.param) { SETTINGS = { ...j.param }; if (ready) fill(); } };
  $UD.onAdd(load);
  $UD.onParamFromApp(load);
  $UD.onSendToPropertyInspector((j) => {
    const p = j.payload || j.param || {};
    if (p.type === 'catalog') {
      ITEMS = Array.isArray(p.items) ? p.items : [];
      if (!ITEMS.length) $('list').innerHTML = '<div class="empty">Não consegui listar os programas. Veja o launcher-plugin.log.</div>';
      renderList();
    } else if (p.type === 'preview' && p.url) {
      $('preview').src = p.url;
    }
  });
})();
