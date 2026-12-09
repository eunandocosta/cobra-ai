// Modo leitura do Tratado (opção A aprovada em 2026-12-06).
//
// O conteúdo continua sendo escrito em #readerModalContent pelas funções do
// app.js. Este arquivo só arruma a leitura em volta dele: coluna central de
// ~66 caracteres, sumário montado pelos títulos, barra de progresso, tamanho
// do texto e tema da leitura, e as marcações (marca-texto em 3 cores,
// sublinhado e nota), que ficam salvas na conta pelo servidor e podem virar
// flashcard.
(function attachReaderMode(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MedTutorReader = api;
  if (typeof document !== 'undefined') api.boot();
})(typeof globalThis !== 'undefined' ? globalThis : this, function createReaderMode() {
  'use strict';

  const PREFS_KEY = 'medtutor_reader_prefs_v1';
  const MARKS_KEY = 'medtutor_reader_marks_v1:';
  const QUOTE_CONTEXT = 32;
  const FONT_MIN = 14;
  const FONT_MAX = 26;
  const COLOR_LABEL = { y: 'Amarelo', g: 'Verde', b: 'Azul' };

  // ---------- Funções puras (também usadas nos testes) ----------

  function hashKey(value) {
    let h = 0x811c9dc5;
    const s = String(value || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(36);
  }

  function slug(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  }

  // Um Tratado é identificado pelo título e pela disciplina; o mesmo Tratado
  // aberto em outro aparelho cai no mesmo documento de marcações.
  function docKeyFor(title, subject) {
    const base = `${String(title || '').trim().toLowerCase()}|${String(subject || '').trim().toLowerCase()}`;
    return `${slug(title) || 'tratado'}-${hashKey(base)}`.slice(0, 80);
  }

  function buildQuote(fullText, start, end) {
    return {
      exact: fullText.slice(start, end),
      prefix: fullText.slice(Math.max(0, start - QUOTE_CONTEXT), start),
      suffix: fullText.slice(end, end + QUOTE_CONTEXT)
    };
  }

  function commonSuffixLength(a, b) {
    let n = 0;
    while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
    return n;
  }

  function commonPrefixLength(a, b) {
    let n = 0;
    while (n < a.length && n < b.length && a[n] === b[n]) n++;
    return n;
  }

  // Acha o trecho no texto. Se ele aparece mais de uma vez, fica com a
  // ocorrência cujas letras de antes e depois mais combinam.
  function locateQuote(fullText, quote) {
    const exact = quote && quote.exact;
    if (!exact) return null;
    let best = null;
    let bestScore = -1;
    let from = 0;
    for (let guard = 0; guard < 2000; guard++) {
      const at = fullText.indexOf(exact, from);
      if (at < 0) break;
      const before = fullText.slice(Math.max(0, at - QUOTE_CONTEXT), at);
      const after = fullText.slice(at + exact.length, at + exact.length + QUOTE_CONTEXT);
      const score = commonSuffixLength(before, quote.prefix || '') + commonPrefixLength(after, quote.suffix || '');
      if (score > bestScore) { best = { start: at, end: at + exact.length }; bestScore = score; }
      from = at + 1;
    }
    return best;
  }

  function finiteTime(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  // Mesma regra do servidor: por id, vale a versão editada por último; uma
  // remoção fica como lápide para não voltar de outro aparelho.
  function mergeMarks(a, b) {
    const byId = new Map();
    for (const mark of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
      if (!mark || !mark.id) continue;
      const current = byId.get(mark.id);
      const t = finiteTime(mark.updatedAt);
      const ct = current ? finiteTime(current.updatedAt) : -1;
      if (!current || t > ct || (t === ct && mark.deleted && !current.deleted)) byId.set(mark.id, mark);
    }
    return [...byId.values()].sort((x, y) => (finiteTime(x.createdAt) || finiteTime(x.updatedAt)) - (finiteTime(y.createdAt) || finiteTime(y.updatedAt)));
  }

  function liveMarks(list) {
    return (Array.isArray(list) ? list : []).filter(mark => mark && !mark.deleted);
  }

  function newMarkId() {
    return `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  }

  function clampFont(size) {
    const n = Math.round(Number(size) || 18);
    return Math.min(FONT_MAX, Math.max(FONT_MIN, n));
  }

  // ---------- Estado da tela ----------

  const state = {
    els: null,
    docKey: '',
    title: '',
    marks: [],
    markMode: false,
    prefs: { font: 0, theme: 'auto' },
    selection: null,
    editingId: '',
    applying: false,
    refreshTimer: 0,
    saveTimer: 0,
    syncedKey: '',
    pending: false
  };

  function readPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
      state.prefs.font = saved.font ? clampFont(saved.font) : 0;
      state.prefs.theme = ['light', 'dark', 'auto'].includes(saved.theme) ? saved.theme : 'auto';
    } catch (error) { /* preferências são só conforto */ }
  }

  function writePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(state.prefs)); } catch (error) { /* sem espaço */ }
  }

  function isPhone() {
    return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 760px)').matches;
  }

  function defaultFont() {
    return isPhone() ? 17 : 18;
  }

  function appTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }

  function applyPrefs() {
    const { modal } = state.els;
    const theme = state.prefs.theme === 'auto' ? appTheme() : state.prefs.theme;
    modal.setAttribute('data-rd-theme', theme);
    modal.style.setProperty('--rd-fs', `${state.prefs.font || defaultFont()}px`);
    const label = document.getElementById('rdFontValue');
    if (label) label.textContent = String(state.prefs.font || defaultFont());
    document.querySelectorAll('[data-rd-theme-choice]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-rd-theme-choice') === state.prefs.theme));
    });
    const themeIcon = document.querySelector('#btnToggleReaderTheme .material-symbol-font');
    if (themeIcon) themeIcon.textContent = theme === 'dark' ? 'light_mode' : 'dark_mode';
  }

  function changeFont(delta) {
    state.prefs.font = clampFont((state.prefs.font || defaultFont()) + delta);
    writePrefs();
    applyPrefs();
    updateWideBlocks();
  }

  function setTheme(choice) {
    state.prefs.theme = ['light', 'dark', 'auto'].includes(choice) ? choice : 'auto';
    writePrefs();
    applyPrefs();
  }

  function toggleTheme() {
    const current = state.els.modal.getAttribute('data-rd-theme') === 'dark' ? 'dark' : 'light';
    setTheme(current === 'dark' ? 'light' : 'dark');
  }

  // ---------- Texto do documento ----------

  function textNodes() {
    const out = [];
    const walker = document.createTreeWalker(state.els.content, NodeFilter.SHOW_TEXT);
    let pos = 0;
    let node;
    while ((node = walker.nextNode())) {
      const len = node.nodeValue.length;
      out.push({ node, start: pos, end: pos + len });
      pos += len;
    }
    return { nodes: out, text: out.map(item => item.node.nodeValue).join('') };
  }

  function offsetOf(container, offset) {
    const range = document.createRange();
    range.setStart(state.els.content, 0);
    try { range.setEnd(container, offset); } catch (error) { return -1; }
    return range.toString().length;
  }

  function clearHighlights() {
    const marks = state.els.content.querySelectorAll('mark.rd-hl');
    marks.forEach(el => {
      const parent = el.parentNode;
      while (el.firstChild) parent.insertBefore(el.firstChild, el);
      parent.removeChild(el);
      parent.normalize();
    });
  }

  function markClasses(mark) {
    const classes = ['rd-hl'];
    if (mark.color) classes.push(`rd-hl--${mark.color}`);
    if (mark.underline) classes.push('rd-hl--ul');
    if (mark.note) classes.push('rd-hl--note');
    return classes.join(' ');
  }

  function wrapRange(index, start, end, mark) {
    for (const item of index.nodes) {
      if (item.end <= start || item.start >= end) continue;
      if (!item.node.nodeValue.trim()) continue;
      const parentTag = item.node.parentNode && item.node.parentNode.nodeName;
      if (parentTag === 'STYLE' || parentTag === 'SCRIPT') continue;
      let node = item.node;
      const from = Math.max(start, item.start) - item.start;
      const to = Math.min(end, item.end) - item.start;
      if (to < node.nodeValue.length) node.splitText(to);
      if (from > 0) node = node.splitText(from);
      const el = document.createElement('mark');
      el.className = markClasses(mark);
      el.setAttribute('data-mark-id', mark.id);
      node.parentNode.insertBefore(el, node);
      el.appendChild(node);
    }
  }

  // As mudanças que este arquivo faz no texto (marcas, tabelas) não devem
  // disparar outra montagem; sem isso a tela se remontava sem parar.
  function ignoreOwnMutations() {
    if (state.contentObserver) state.contentObserver.takeRecords();
  }

  function applyHighlights() {
    state.applying = true;
    clearHighlights();
    const located = [];
    let index = textNodes();
    for (const mark of liveMarks(state.marks)) {
      const where = locateQuote(index.text, mark.quote);
      if (!where) continue;
      located.push({ mark, where });
    }
    // Do fim para o começo: assim os cortes não mudam as posições seguintes.
    located.sort((a, b) => b.where.start - a.where.start);
    for (const item of located) {
      wrapRange(index, item.where.start, item.where.end, item.mark);
      index = textNodes();
    }
    state.positions = new Map(located.map(item => [item.mark.id, item.where.start]));
    ignoreOwnMutations();
    state.applying = false;
  }

  // ---------- Sumário, tabelas e progresso ----------

  const HEADING_SELECTOR = 'h1, h2, h3, .doc-section-title, .report-cover-title';

  function headingText(el) {
    return String(el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function collectHeadings() {
    const list = [...state.els.content.querySelectorAll(HEADING_SELECTOR)]
      .filter(el => headingText(el).length > 1 && !el.closest('table'));
    return list.slice(0, 80);
  }

  function buildToc() {
    const { toc, modal } = state.els;
    const headings = collectHeadings();
    state.headings = headings;
    state.currentHeading = undefined;
    const levelOf = el => (/^H(\d)$/.exec(el.tagName) ? Number(/^H(\d)$/.exec(el.tagName)[1]) : 2);
    const minLevel = Math.min(...headings.map(levelOf), 3);
    toc.querySelector('.rd-toc__list').innerHTML = headings.map((el, i) => {
      el.setAttribute('data-rd-heading', String(i));
      const depth = Math.min(2, Math.max(0, levelOf(el) - minLevel));
      return `<button type="button" class="rd-toc__item" data-depth="${depth}" data-rd-go="${i}">${escapeHtml(headingText(el))}</button>`;
    }).join('');
    modal.classList.toggle('rd-no-toc', headings.length < 2);
  }

  function updateWideBlocks() {
    const { content, scroll } = state.els;
    const avail = Math.max(280, scroll.clientWidth - 48);
    content.style.setProperty('--rd-avail', `${avail}px`);
    content.querySelectorAll('table').forEach(table => {
      if (table.closest('.rd-wide')) return;
      const wrap = document.createElement('div');
      wrap.className = 'rd-wide';
      table.parentNode.insertBefore(wrap, table);
      wrap.appendChild(table);
    });
  }

  function onScroll() {
    updateProgress();
    hidePopover();
  }

  function updateProgress() {
    const { scroll, progress } = state.els;
    const max = scroll.scrollHeight - scroll.clientHeight;
    const ratio = max > 0 ? Math.min(1, Math.max(0, scroll.scrollTop / max)) : 0;
    progress.style.width = `${Math.round(ratio * 1000) / 10}%`;
    const top = scroll.getBoundingClientRect().top + 90;
    let current = -1;
    (state.headings || []).forEach((el, i) => { if (el.getBoundingClientRect().top <= top) current = i; });
    if (current !== state.currentHeading) {
      state.currentHeading = current;
      state.els.toc.querySelectorAll('.rd-toc__item').forEach((btn, i) => btn.classList.toggle('is-current', i === current));
    }
  }

  function goToHeading(i) {
    const el = state.headings && state.headings[i];
    if (!el) return;
    closeDrawers();
    const { scroll } = state.els;
    const y = el.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop - 16;
    scroll.scrollTo({ top: y, behavior: 'smooth' });
  }

  function sectionFor(position) {
    let found = '';
    for (const el of state.headings || []) {
      const at = offsetOf(el, 0);
      if (at >= 0 && at <= position) found = headingText(el);
    }
    return found.slice(0, 200);
  }

  // ---------- Marcações: guardar e sincronizar ----------

  // Documento que traz a própria chave (ex.: o PDF em Modo leitura, chave
  // "pdf-<id>"): as marcações ficam presas a ele, não ao título.
  function ownDocInfo() {
    const holder = state.els.content.querySelector('[data-rd-doc-key]');
    const key = holder && holder.getAttribute('data-rd-doc-key');
    if (!key || !/^[a-z0-9_-]{4,80}$/.test(key)) return null;
    return {
      key,
      title: (holder.getAttribute('data-rd-title') || key).slice(0, 200),
      source: (holder.getAttribute('data-rd-source') || '').slice(0, 20),
      sourceId: (holder.getAttribute('data-rd-source-id') || '').slice(0, 128)
    };
  }

  function pageFor(position) {
    let found = 0;
    for (const el of state.els.content.querySelectorAll('[data-rd-page]')) {
      const at = offsetOf(el, 0);
      if (at < 0 || at > position) break;
      found = Number(el.getAttribute('data-rd-page')) || 0;
    }
    return found;
  }

  function currentDocKey() {
    const own = ownDocInfo();
    if (own) { state.title = own.title; return own.key; }
    const title = document.getElementById('readerModalTitle')?.textContent || '';
    const subtitle = document.getElementById('readerModalSubtitle')?.textContent || '';
    const firstHeading = state.els.content.querySelector('h1, .report-cover-title, .reading-doc-header h3');
    const docTitle = /compilando/i.test(title) ? '' : title;
    const key = (firstHeading && headingText(firstHeading)) || docTitle;
    state.title = (key || docTitle || 'Tratado').slice(0, 200);
    return docKeyFor(key || docTitle, key ? '' : subtitle);
  }

  function loadLocal(key) {
    try { return JSON.parse(localStorage.getItem(MARKS_KEY + key) || '[]'); } catch (error) { return []; }
  }

  function saveLocal() {
    if (!state.docKey) return;
    try { localStorage.setItem(MARKS_KEY + state.docKey, JSON.stringify(state.marks)); } catch (error) { /* sem espaço */ }
  }

  function signedIn() {
    try { return !!(window.firebase && firebase.auth && firebase.auth().currentUser); } catch (error) { return false; }
  }

  async function pullCloud(key) {
    if (!signedIn()) return;
    try {
      const res = await fetch(`/api/leitura/marcacoes/${encodeURIComponent(key)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (key !== state.docKey) return;
      const before = JSON.stringify(state.marks);
      state.marks = mergeMarks(state.marks, data.marks);
      saveLocal();
      if (JSON.stringify(state.marks) !== before) { applyHighlights(); renderMarks(); }
      const local = loadLocal(key);
      const cloudIds = new Set((data.marks || []).map(m => `${m.id}:${m.updatedAt}`));
      if (local.some(m => !cloudIds.has(`${m.id}:${m.updatedAt}`))) scheduleSave(0);
    } catch (error) { /* sem conexão: fica o que está no aparelho */ }
  }

  function scheduleSave(delay = 900) {
    saveLocal();
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(pushCloud, delay);
  }

  async function pushCloud() {
    const key = state.docKey;
    if (!key || !signedIn()) return;
    try {
      const res = await fetch(`/api/leitura/marcacoes/${encodeURIComponent(key)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: state.title, marks: state.marks })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (key !== state.docKey) return;
      state.marks = mergeMarks(state.marks, data.marks);
      saveLocal();
    } catch (error) {
      console.warn('[Leitura] Marcações ficaram só no aparelho por enquanto:', error.message);
    }
  }

  function findMark(id) {
    return state.marks.find(mark => mark.id === id && !mark.deleted);
  }

  function updateMark(id, patch) {
    state.marks = state.marks.map(mark => (mark.id === id ? { ...mark, ...patch, updatedAt: Date.now() } : mark));
    applyHighlights();
    renderMarks();
    scheduleSave();
  }

  function removeMark(id) {
    state.marks = state.marks.map(mark => (mark.id === id ? { id, deleted: true, updatedAt: Date.now() } : mark));
    applyHighlights();
    renderMarks();
    scheduleSave();
  }

  function createMark(sel, patch) {
    const mark = {
      id: newMarkId(),
      color: 'y',
      underline: false,
      note: '',
      quote: sel.quote,
      section: sectionFor(sel.start),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      ...patch
    };
    const own = ownDocInfo();
    if (own && own.source) {
      mark.source = own.source;
      if (own.sourceId) mark.sourceId = own.sourceId;
      const page = pageFor(sel.start);
      if (page) mark.page = page;
    }
    if (!mark.color && !mark.underline) mark.color = 'y';
    state.marks = mergeMarks(state.marks, [mark]);
    try { window.getSelection().removeAllRanges(); } catch (error) { /* nada */ }
    applyHighlights();
    renderMarks();
    scheduleSave();
    return mark;
  }

  // ---------- Lista de marcações ----------

  function renderMarks() {
    const { marksList, modal } = state.els;
    const live = liveMarks(state.marks);
    const pos = state.positions || new Map();
    live.sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 1e12) - (pos.has(b.id) ? pos.get(b.id) : 1e12));
    document.querySelectorAll('[data-rd-marks-count]').forEach(el => { el.textContent = live.length ? String(live.length) : ''; });
    modal.classList.toggle('rd-has-marks', live.length > 0);
    if (!live.length) {
      marksList.innerHTML = `<p class="rd-empty">Selecione um trecho do texto para marcar, sublinhar ou anotar. As marcações ficam salvas na sua conta e aparecem em qualquer aparelho.</p>`;
      return;
    }
    marksList.innerHTML = live.map(mark => {
      const missing = !pos.has(mark.id);
      return `<article class="rd-note rd-note--${mark.color || 'u'}${missing ? ' is-missing' : ''}" data-mark-id="${escapeHtml(mark.id)}">
        <button type="button" class="rd-note__quote" data-rd-jump="${escapeHtml(mark.id)}">${escapeHtml(mark.quote.exact)}</button>
        ${mark.note ? `<p class="rd-note__text">${escapeHtml(mark.note)}</p>` : ''}
        <div class="rd-note__meta">${escapeHtml(missing ? 'Trecho não encontrado nesta versão' : markMeta(mark))}</div>
        <div class="rd-note__actions">
          ${mark.flashcardId
            ? `<button type="button" class="rd-chip is-done" data-rd-train="${escapeHtml(mark.flashcardId)}"><span class="material-symbol-font" aria-hidden="true">style</span>Virou flashcard</button>`
            : `<button type="button" class="rd-chip" data-rd-flash="${escapeHtml(mark.id)}"><span class="material-symbol-font" aria-hidden="true">style</span>Virar flashcard</button>`}
          <button type="button" class="rd-chip" data-rd-note="${escapeHtml(mark.id)}"><span class="material-symbol-font" aria-hidden="true">edit_note</span>Nota</button>
          <button type="button" class="rd-chip rd-chip--icon" data-rd-remove="${escapeHtml(mark.id)}" aria-label="Remover marcação"><span class="material-symbol-font" aria-hidden="true">delete</span></button>
        </div>
      </article>`;
    }).join('');
  }

  function markMeta(mark) {
    const label = mark.section || (mark.underline && !mark.color ? 'Sublinhado' : 'Marcação');
    if (!mark.page || /^p[áa]gina\s+\d+$/i.test(label)) return label;
    return `Página ${mark.page} · ${label}`;
  }

  function jumpToMark(id) {
    const el = state.els.content.querySelector(`mark.rd-hl[data-mark-id="${cssEscape(id)}"]`);
    if (!el) return;
    closeDrawers();
    const { scroll } = state.els;
    const y = el.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop - scroll.clientHeight / 3;
    scroll.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    state.els.content.querySelectorAll(`mark.rd-hl[data-mark-id="${cssEscape(id)}"]`).forEach(m => {
      m.classList.remove('rd-flash');
      void m.offsetWidth;
      m.classList.add('rd-flash');
    });
  }

  // ---------- Balão de seleção ----------

  function selectionInContent() {
    const sel = window.getSelection && window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (!state.els.content.contains(range.commonAncestorContainer)) return null;
    const start = offsetOf(range.startContainer, range.startOffset);
    const end = offsetOf(range.endContainer, range.endOffset);
    if (start < 0 || end <= start) return null;
    const { text } = textNodes();
    let s = start;
    let e = end;
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    if (e - s < 2) return null;
    if (e - s > 600) e = s + 600;
    return { start: s, end: e, quote: buildQuote(text, s, e), rect: range.getBoundingClientRect() };
  }

  function popoverHtml(mark) {
    const colors = ['y', 'g', 'b'].map(c => `<button type="button" class="rd-pop__color rd-pop__color--${c}${mark && mark.color === c ? ' is-on' : ''}" data-rd-color="${c}" aria-label="Marcar em ${COLOR_LABEL[c].toLowerCase()}" title="${COLOR_LABEL[c]}"></button>`).join('');
    return `${colors}
      <button type="button" class="rd-pop__btn${mark && mark.underline ? ' is-on' : ''}" data-rd-underline aria-label="Sublinhar" title="Sublinhar"><span class="material-symbol-font" aria-hidden="true">format_underlined</span></button>
      <button type="button" class="rd-pop__btn" data-rd-popnote title="Nota"><span class="material-symbol-font" aria-hidden="true">edit_note</span><span class="rd-pop__label">Nota</span></button>
      <button type="button" class="rd-pop__btn" data-rd-popflash title="Virar flashcard"><span class="material-symbol-font" aria-hidden="true">style</span><span class="rd-pop__label">Flashcard</span></button>
      ${mark ? '<button type="button" class="rd-pop__btn" data-rd-popremove aria-label="Remover marcação" title="Remover"><span class="material-symbol-font" aria-hidden="true">delete</span></button>' : ''}`;
  }

  function showPopover(rect, mark) {
    const { pop } = state.els;
    state.editingId = mark ? mark.id : '';
    pop.innerHTML = popoverHtml(mark);
    pop.hidden = false;
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    const left = Math.min(window.innerWidth - w - 8, Math.max(8, rect.left + rect.width / 2 - w / 2));
    let top = coarse ? rect.bottom + 12 : rect.top - h - 12;
    let below = coarse;
    if (top < 64) { top = rect.bottom + 12; below = true; }
    if (top + h > window.innerHeight - 8) { top = Math.max(64, rect.top - h - 12); below = false; }
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
    pop.classList.toggle('is-below', below);
    pop.style.setProperty('--rd-arrow', `${Math.round(Math.min(w - 16, Math.max(16, rect.left + rect.width / 2 - left)))}px`);
  }

  function hidePopover() {
    if (state.els && state.els.pop) state.els.pop.hidden = true;
    state.editingId = '';
  }

  function onSelectionEnd() {
    setTimeout(() => {
      const sel = selectionInContent();
      if (!sel) return;
      state.selection = sel;
      if (state.markMode) {
        const mark = createMark(sel, { color: state.lastColor || 'y' });
        const el = state.els.content.querySelector(`mark.rd-hl[data-mark-id="${cssEscape(mark.id)}"]`);
        if (el) showPopover(el.getBoundingClientRect(), mark);
        return;
      }
      showPopover(sel.rect, null);
    }, 10);
  }

  async function askNote(current) {
    const title = current ? 'Editar nota' : 'Nota da marcação';
    if (typeof window.appPrompt === 'function') {
      const value = await window.appPrompt(title, current || '', { maxLength: 1000, multiline: true });
      return value == null ? null : String(value);
    }
    return null;
  }

  async function onPopoverClick(event) {
    const btn = event.target.closest('button');
    if (!btn) return;
    event.preventDefault();
    const editing = state.editingId && findMark(state.editingId);
    const sel = state.selection;
    if (btn.hasAttribute('data-rd-color')) {
      const color = btn.getAttribute('data-rd-color');
      state.lastColor = color;
      if (editing) updateMark(editing.id, { color: editing.color === color && editing.underline ? '' : color });
      else if (sel) createMark(sel, { color });
      hidePopover();
    } else if (btn.hasAttribute('data-rd-underline')) {
      if (editing) updateMark(editing.id, { underline: !editing.underline, color: editing.underline && !editing.color ? 'y' : editing.color });
      else if (sel) createMark(sel, { color: '', underline: true });
      hidePopover();
    } else if (btn.hasAttribute('data-rd-popnote')) {
      hidePopover();
      const target = editing || (sel && createMark(sel, { color: 'y' }));
      if (target) await editNote(target.id);
    } else if (btn.hasAttribute('data-rd-popflash')) {
      hidePopover();
      const target = editing || (sel && createMark(sel, { color: 'y' }));
      if (target) await makeFlashcard(target.id);
    } else if (btn.hasAttribute('data-rd-popremove')) {
      if (editing) removeMark(editing.id);
      hidePopover();
    }
  }

  async function editNote(id) {
    const mark = findMark(id);
    if (!mark) return;
    const value = await askNote(mark.note);
    if (value == null) return;
    updateMark(id, { note: value.trim().slice(0, 1000) });
  }

  // ---------- Virar flashcard ----------

  function toast(message) {
    if (typeof window.showToast === 'function') window.showToast(message);
  }

  async function makeFlashcard(id) {
    const mark = findMark(id);
    if (!mark || state.flashBusy) return;
    if (typeof window.storeDerivedQuestion !== 'function') { toast('Não deu para criar o flashcard nesta tela.'); return; }
    state.flashBusy = id;
    const chip = state.els.marksList.querySelector(`[data-rd-flash="${cssEscape(id)}"]`);
    if (chip) { chip.disabled = true; chip.innerHTML = '<span class="material-symbol-font rd-spin" aria-hidden="true">progress_activity</span>Criando…'; }
    toast('Criando flashcard com o trecho marcado…');
    const subtitle = document.getElementById('readerModalSubtitle')?.textContent || '';
    const subject = (typeof currentStudySubject === 'string' && currentStudySubject) || subtitle.split('•')[0].trim() || 'Clínica Médica';
    const request = {
      originalQuestion: '',
      originalExplanation: [mark.quote.prefix, mark.quote.exact, mark.quote.suffix].join('').trim(),
      contexts: [
        mark.source === 'pdf'
          ? `Trecho que o aluno marcou no PDF "${state.title}"${mark.page ? ` (página ${mark.page})` : ''}: "${mark.quote.exact}"`
          : `Trecho que o aluno marcou no Tratado: "${mark.quote.exact}"`,
        mark.section && mark.source !== 'pdf' ? `Seção do Tratado: ${mark.section}` : '',
        mark.note ? `Nota do aluno sobre o trecho: ${mark.note}` : ''
      ].filter(Boolean),
      subject,
      topic: (mark.source === 'pdf' ? state.title : mark.section) || state.title
    };
    try {
      const res = await fetch('/api/quizzes/gerar-derivada', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Não deu certo agora.');
      const raw = data && typeof data.question === 'object' ? data.question : data;
      const stored = window.storeDerivedQuestion(raw, { subject: request.subject, topic: request.topic, contexts: request.contexts });
      if (!stored) throw new Error('A pergunta gerada não passou na checagem. Tente de novo.');
      stored.origin = 'leitura';
      if (typeof window.saveSharedQuestionsBank === 'function') window.saveSharedQuestionsBank();
      if (typeof window.renderSharedStudyItems === 'function') window.renderSharedStudyItems();
      updateMark(id, { flashcardId: stored.id });
      toast('Flashcard criado com o trecho marcado.');
    } catch (error) {
      toast(error.message || 'Não deu para criar o flashcard agora.');
      renderMarks();
    }
    state.flashBusy = '';
  }

  function trainFlashcard(questionId) {
    if (typeof window.closeModals === 'function') window.closeModals();
    if (typeof window.trainTutorPractice === 'function') window.trainTutorPractice(questionId);
  }

  // ---------- Menus e gavetas ----------

  function closeMenus() {
    document.querySelectorAll('#readerModal .rd-menu').forEach(menu => { menu.hidden = true; });
    document.querySelectorAll('#readerModal [aria-expanded="true"]').forEach(btn => btn.setAttribute('aria-expanded', 'false'));
  }

  function toggleMenu(name, anchor) {
    const menu = document.getElementById(name === 'aa' ? 'rdMenuAa' : 'rdMenuExport');
    if (!menu) return;
    const open = menu.hidden;
    closeMenus();
    if (!open) return;
    menu.hidden = false;
    anchor.setAttribute('aria-expanded', 'true');
    const r = anchor.getBoundingClientRect();
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const left = Math.min(window.innerWidth - w - 8, Math.max(8, r.right - w));
    const top = r.bottom + 8 + h > window.innerHeight ? r.top - h - 8 : r.bottom + 8;
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  function closeDrawers() {
    state.els.modal.classList.remove('rd-show-toc', 'rd-show-marks');
  }

  function toggleDrawer(which) {
    const cls = which === 'toc' ? 'rd-show-toc' : 'rd-show-marks';
    const open = !state.els.modal.classList.contains(cls);
    closeDrawers();
    closeMenus();
    if (open) state.els.modal.classList.add(cls);
  }

  function setMarkMode(on) {
    state.markMode = !!on;
    document.querySelectorAll('[data-rd-action="mark"]').forEach(btn => btn.setAttribute('aria-pressed', String(state.markMode)));
    state.els.modal.classList.toggle('rd-mark-mode', state.markMode);
    if (state.markMode) toast('Modo marca-texto: selecione um trecho e ele já fica marcado.');
  }

  function runExport(kind) {
    closeMenus();
    if (kind === 'pdf' && typeof window.printAcademicReport === 'function') window.printAcademicReport();
    if (kind === 'word' && typeof window.downloadActiveReportAsWord === 'function') window.downloadActiveReportAsWord();
    if (kind === 'copy' && typeof window.copyReaderModalText === 'function') window.copyReaderModalText();
  }

  // ---------- Ciclo de vida ----------

  function refresh() {
    if (!state.els) return;
    const { modal, content, scroll } = state.els;
    if (!modal.classList.contains('active')) return;
    state.applying = true;
    updateWideBlocks();
    buildToc();
    state.applying = false;
    const key = currentDocKey();
    if (key !== state.docKey) {
      state.docKey = key;
      state.marks = loadLocal(key);
      scroll.scrollTop = 0;
      pullCloud(key);
    }
    applyHighlights();
    renderMarks();
    updateProgress();
    content.setAttribute('data-rd-ready', 'true');
    ignoreOwnMutations();
  }

  function scheduleRefresh() {
    if (state.applying) return;
    clearTimeout(state.refreshTimer);
    state.refreshTimer = setTimeout(refresh, 60);
  }

  function onOpenChange() {
    const open = state.els.modal.classList.contains('active');
    if (open === state.wasOpen) return;
    state.wasOpen = open;
    if (open) {
      applyPrefs();
      state.docKey = '';
      scheduleRefresh();
    } else {
      hidePopover();
      closeMenus();
      closeDrawers();
      if (state.saveTimer) { clearTimeout(state.saveTimer); pushCloud(); }
    }
  }

  function onClick(event) {
    const t = event.target;
    const action = t.closest('[data-rd-action]');
    if (action) {
      const name = action.getAttribute('data-rd-action');
      if (name === 'aa') toggleMenu('aa', action);
      else if (name === 'export') toggleMenu('export', action);
      else if (name === 'toc') toggleDrawer('toc');
      else if (name === 'marks') toggleDrawer('marks');
      else if (name === 'mark') setMarkMode(!state.markMode);
      else if (name === 'font-down') changeFont(-1);
      else if (name === 'font-up') changeFont(1);
      else if (name === 'theme') toggleTheme();
      else if (name === 'scrim') { closeDrawers(); closeMenus(); }
      return;
    }
    const themeChoice = t.closest('[data-rd-theme-choice]');
    if (themeChoice) { setTheme(themeChoice.getAttribute('data-rd-theme-choice')); return; }
    const exp = t.closest('[data-rd-export]');
    if (exp) { runExport(exp.getAttribute('data-rd-export')); return; }
    const go = t.closest('[data-rd-go]');
    if (go) { goToHeading(Number(go.getAttribute('data-rd-go'))); return; }
    const jump = t.closest('[data-rd-jump]');
    if (jump) { jumpToMark(jump.getAttribute('data-rd-jump')); return; }
    const flash = t.closest('[data-rd-flash]');
    if (flash) { makeFlashcard(flash.getAttribute('data-rd-flash')); return; }
    const train = t.closest('[data-rd-train]');
    if (train) { trainFlashcard(train.getAttribute('data-rd-train')); return; }
    const note = t.closest('[data-rd-note]');
    if (note) { editNote(note.getAttribute('data-rd-note')); return; }
    const remove = t.closest('[data-rd-remove]');
    if (remove) { removeMark(remove.getAttribute('data-rd-remove')); return; }
    if (!t.closest('.rd-menu')) closeMenus();
    const hl = t.closest('mark.rd-hl');
    if (hl && state.els.content.contains(hl)) {
      const sel = window.getSelection && window.getSelection();
      if (sel && !sel.isCollapsed) return;
      const mark = findMark(hl.getAttribute('data-mark-id'));
      if (mark) { showPopover(hl.getBoundingClientRect(), mark); return; }
    }
    if (!t.closest('.rd-pop')) hidePopover();
  }

  function onKey(event) {
    if (!state.els.modal.classList.contains('active')) return;
    if (event.key === 'Escape') {
      // Outra janela aberta por cima (ex.: a nota) fecha primeiro, sozinha.
      if ([...document.querySelectorAll('.modal-overlay.active, .app-dialog-overlay')].some(el => el !== state.els.modal && !state.els.modal.contains(el))) return;
      if (!state.els.pop.hidden) { hidePopover(); event.stopPropagation(); return; }
      if (state.els.modal.matches('.rd-show-toc, .rd-show-marks')) { closeDrawers(); event.stopPropagation(); return; }
      if ([...document.querySelectorAll('#readerModal .rd-menu')].some(m => !m.hidden)) { closeMenus(); event.stopPropagation(); return; }
      if (typeof window.closeModals === 'function') window.closeModals();
    }
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function cssEscape(value) {
    return (window.CSS && CSS.escape) ? CSS.escape(value) : String(value).replace(/["\\]/g, '\\$&');
  }

  function boot() {
    const start = () => {
      const modal = document.getElementById('readerModal');
      const content = document.getElementById('readerModalContent');
      if (!modal || !content || state.els) return;
      state.els = {
        modal,
        content,
        scroll: document.getElementById('rdScroll'),
        toc: document.getElementById('rdToc'),
        marksList: document.getElementById('rdMarksList'),
        progress: document.getElementById('rdProgress'),
        pop: document.getElementById('rdPop')
      };
      if (!state.els.scroll || !state.els.toc || !state.els.marksList || !state.els.pop) { state.els = null; return; }
      readPrefs();
      applyPrefs();
      new MutationObserver(onOpenChange).observe(modal, { attributes: true, attributeFilter: ['class'] });
      state.contentObserver = new MutationObserver(scheduleRefresh);
      state.contentObserver.observe(content, { childList: true, subtree: true, characterData: true });
      new MutationObserver(() => { if (state.prefs.theme === 'auto') applyPrefs(); })
        .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      state.els.scroll.addEventListener('scroll', onScroll, { passive: true });
      // A janela para a propagação do clique (para não fechar ao clicar dentro),
      // então os cliques são ouvidos nela mesma.
      (modal.querySelector('.rd-win') || modal).addEventListener('click', onClick);
      state.els.pop.addEventListener('mousedown', event => event.preventDefault());
      state.els.pop.addEventListener('click', onPopoverClick);
      content.addEventListener('mouseup', onSelectionEnd);
      content.addEventListener('touchend', onSelectionEnd, { passive: true });
      content.addEventListener('keyup', event => { if (event.shiftKey) onSelectionEnd(); });
      document.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', () => { if (modal.classList.contains('active')) { updateWideBlocks(); hidePopover(); } });
      onOpenChange();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
  }

  return {
    boot,
    hashKey,
    docKeyFor,
    buildQuote,
    locateQuote,
    markMeta,
    mergeMarks,
    liveMarks,
    clampFont,
    changeFont: delta => state.els && changeFont(delta),
    toggleTheme: () => state.els && toggleTheme(),
    refresh: () => refresh(),
    currentDocKey: () => state.docKey
  };
});
