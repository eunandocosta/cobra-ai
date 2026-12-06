// Meus PDFs: leitor de PDF e biblioteca na nuvem (Premium e admin).
//
// Carregado só quando o aluno abre "Meus PDFs", para não pesar no app.
// Quem não é Premium nem admin abre um PDF do aparelho, lê e navega, mas o
// arquivo não fica guardado. Quem pode guardar envia o PDF ao servidor, que
// confere o Premium e a cota antes de gravar no Firebase Storage.
// Depois de aberto uma vez, o PDF fica no IndexedDB do aparelho e não é
// baixado de novo. A página em que o aluno parou fica na nuvem.
(function () {
  'use strict';

  const PDFJS_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const IDB_NAME = 'medtutor-pdfs';
  const IDB_STORE = 'files';
  // Páginas desenhadas ao mesmo tempo. As que saem de perto da tela voltam a
  // ser só um espaço reservado, para o Safari não estourar a memória.
  const MAX_RENDERED_PAGES = 6;
  const ZOOM_STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

  const state = {
    overlay: null,
    library: null, // resposta de GET /api/pdfs
    reader: null
  };

  // ---------- utilidades ----------
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    for (const child of [].concat(children)) {
      if (child == null || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function icon(name) {
    return el('span', { class: 'material-symbol-font mtpdf-icon', 'aria-hidden': 'true', text: name });
  }

  function formatBytes(bytes) {
    const value = Number(bytes || 0);
    if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`;
    if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
    return `${Math.max(1, Math.round(value / 1024))} KB`;
  }

  function toast(message) {
    if (typeof window.showToast === 'function') window.showToast(message);
    else console.info('[Meus PDFs]', message);
  }

  async function confirmDialog(message, options) {
    if (typeof window.appConfirm === 'function') return window.appConfirm(message, options);
    return false;
  }

  async function promptDialog(title, value, options) {
    if (typeof window.appPrompt === 'function') return window.appPrompt(title, value, options);
    return null;
  }

  async function api(path, options = {}) {
    const response = await fetch(path, options);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(body?.error || 'Não foi possível falar com o servidor.'), { status: response.status, code: body?.code });
    return body;
  }

  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${PDFJS_SRC}"]`);
      const script = existing || el('script', { src: PDFJS_SRC, async: true });
      script.addEventListener('load', () => (window.pdfjsLib ? resolve(window.pdfjsLib) : reject(new Error('Leitor de PDF não carregou.'))));
      script.addEventListener('error', () => { script.remove(); reject(new Error('Sem internet para carregar o leitor de PDF.')); });
      if (!existing) document.head.appendChild(script);
    }).then(lib => {
      if (!lib.GlobalWorkerOptions.workerSrc) lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
      return lib;
    });
  }

  // ---------- cache no aparelho (IndexedDB) ----------
  function idb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('IndexedDB indisponível'));
      const request = indexedDB.open(IDB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(IDB_STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function cacheGet(id) {
    try {
      const db = await idb();
      return await new Promise(resolve => {
        const request = db.transaction(IDB_STORE).objectStore(IDB_STORE).get(id);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => resolve(null);
      });
    } catch (error) { return null; }
  }

  async function cachePut(id, buffer) {
    try {
      const db = await idb();
      await new Promise(resolve => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(buffer, id);
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
      });
    } catch (error) { /* sem cache: baixa de novo da próxima vez */ }
  }

  async function cacheDelete(id) {
    try {
      const db = await idb();
      db.transaction(IDB_STORE, 'readwrite').objectStore(IDB_STORE).delete(id);
    } catch (error) { /* nada a limpar */ }
  }

  // ---------- estrutura ----------
  function ensureOverlay() {
    if (state.overlay && document.body.contains(state.overlay)) return state.overlay;
    state.overlay = el('div', { class: 'mtpdf-overlay', id: 'mtPdfOverlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Meus PDFs' });
    state.overlay.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); state.reader ? closeReader() : close(); }
    });
    document.body.appendChild(state.overlay);
    return state.overlay;
  }

  function close() {
    closeReader(true);
    if (state.overlay) state.overlay.remove();
    state.overlay = null;
    document.documentElement.classList.remove('mtpdf-open');
  }

  async function open() {
    ensureOverlay();
    document.documentElement.classList.add('mtpdf-open');
    renderLibrary({ loading: true });
    try {
      state.library = await api('/api/pdfs');
    } catch (error) {
      state.library = { canStore: false, files: [], usedBytes: 0, quotaBytes: 0, error: error.message };
    }
    renderLibrary();
  }

  // ---------- biblioteca ----------
  function renderLibrary({ loading = false } = {}) {
    const overlay = ensureOverlay();
    const lib = state.library || { files: [] };
    const fileInput = el('input', { type: 'file', accept: 'application/pdf,.pdf', hidden: true });
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (file) openLocalFile(file);
    });
    const storeInput = el('input', { type: 'file', accept: 'application/pdf,.pdf', hidden: true });
    storeInput.addEventListener('change', () => {
      const file = storeInput.files?.[0];
      storeInput.value = '';
      if (file) storeFile(file);
    });

    const tag = lib.isAdmin ? 'ADMIN' : (lib.canStore ? 'PREMIUM' : '');
    const header = el('header', { class: 'mtpdf-top' }, [
      el('button', { class: 'mtpdf-iconbtn', type: 'button', 'aria-label': 'Fechar Meus PDFs', title: 'Fechar', onclick: close }, icon('close')),
      el('div', { class: 'mtpdf-title' }, [el('strong', { text: 'Meus PDFs' }), tag ? el('span', { class: 'mtpdf-tag', text: tag }) : null]),
      el('div', { class: 'mtpdf-spacer' }),
      el('button', { class: 'mtpdf-btn', type: 'button', onclick: () => fileInput.click() }, [icon('folder_open'), el('span', { text: 'Abrir do aparelho' })]),
      lib.canStore ? el('button', { class: 'mtpdf-btn primary', type: 'button', onclick: () => storeInput.click() }, [icon('add'), el('span', { text: 'Guardar PDF' })]) : null,
      fileInput, storeInput
    ]);

    const body = el('div', { class: 'mtpdf-library' });
    if (loading) {
      body.append(el('p', { class: 'mtpdf-muted', text: 'Carregando seus PDFs…' }));
    } else {
      if (lib.error) body.append(el('div', { class: 'mtpdf-banner' }, [icon('cloud_off'), el('span', { text: `Não foi possível carregar a lista: ${lib.error}` })]));
      if (lib.canStore) {
        const quota = Number(lib.quotaBytes || 0);
        const used = Number(lib.usedBytes || 0);
        const pct = quota ? Math.min(100, Math.max(used ? 1 : 0, Math.round((used / quota) * 100))) : 0;
        body.append(el('div', { class: 'mtpdf-usage' }, [
          el('div', { class: 'mtpdf-usage-label' }, [`Espaço usado: `, el('b', { text: `${formatBytes(used)} de ${formatBytes(quota)}` }), ` · ${lib.files.length} PDF${lib.files.length === 1 ? '' : 's'}`]),
          el('div', { class: 'mtpdf-usage-track', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' }, el('div', { class: 'mtpdf-usage-fill', style: `width:${pct}%` }))
        ]));
      } else if (!lib.error && lib.storageEnabled === false) {
        body.append(el('div', { class: 'mtpdf-banner' }, [
          icon('cloud_off'),
          el('div', {}, [el('b', { text: 'Guardar PDFs na nuvem ainda não está ligado. ' }), 'Por enquanto, abra o PDF do aparelho para ler; ao fechar ele não fica salvo.'])
        ]));
      } else if (!lib.error) {
        body.append(el('div', { class: 'mtpdf-banner' }, [
          icon('lock'),
          el('div', {}, [el('b', { text: 'Guardar PDFs no app é do Premium. ' }), 'Você pode abrir um PDF do aparelho e ler agora, mas ao fechar ele não fica salvo.'])
        ]));
      }

      if (lib.files.length) {
        const list = el('div', { class: 'mtpdf-list' });
        for (const file of lib.files) list.append(libraryRow(file));
        body.append(list);
        body.append(el('p', { class: 'mtpdf-muted', text: 'Os PDFs ficam guardados só para você. Abriu uma vez, ele fica no aparelho e abre sem baixar de novo.' }));
      } else {
        body.append(el('div', { class: 'mtpdf-empty' }, [
          icon('picture_as_pdf'),
          el('strong', { text: lib.canStore ? 'Nenhum PDF guardado ainda' : 'Abra um PDF para ler' }),
          el('p', { text: lib.canStore ? 'Guarde apostilas, artigos e capítulos para ler em qualquer aparelho.' : 'O PDF abre aqui no leitor e não é enviado para a nuvem.' }),
          el('button', { class: 'mtpdf-btn primary', type: 'button', onclick: () => (lib.canStore ? storeInput : fileInput).click() }, [icon(lib.canStore ? 'add' : 'folder_open'), el('span', { text: lib.canStore ? 'Guardar PDF' : 'Abrir PDF do aparelho' })])
        ]));
      }
    }
    overlay.replaceChildren(header, body);
    overlay.tabIndex = -1;
    overlay.focus({ preventScroll: true });
  }

  function libraryRow(file) {
    const progress = file.pages ? (file.lastPage >= file.pages ? 'Lido até o fim' : (file.lastPage > 1 ? `Parou na página ${file.lastPage}` : 'Não iniciado')) : '';
    const meta = [file.subject, file.pages ? `${file.pages} p` : '', formatBytes(file.size)].filter(Boolean).join(' · ');
    return el('article', { class: 'mtpdf-row' }, [
      el('div', { class: 'mtpdf-fileicon', 'aria-hidden': 'true', text: 'PDF' }),
      el('div', { class: 'mtpdf-rowtext' }, [el('b', { text: file.name }), el('small', { text: meta })]),
      el('small', { class: 'mtpdf-rowprogress', text: progress }),
      el('button', { class: 'mtpdf-btn', type: 'button', onclick: () => openStoredFile(file) }, 'Abrir'),
      el('button', { class: 'mtpdf-iconbtn', type: 'button', title: 'Renomear', 'aria-label': `Renomear ${file.name}`, onclick: () => renameFile(file) }, icon('edit')),
      el('button', { class: 'mtpdf-iconbtn', type: 'button', title: 'Apagar', 'aria-label': `Apagar ${file.name}`, onclick: () => deleteFile(file) }, icon('delete'))
    ]);
  }

  async function renameFile(file) {
    const name = await promptDialog('Renomear PDF', file.name, { maxLength: 160 });
    if (!name || name === file.name) return;
    try {
      const result = await api(`/api/pdfs/${file.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      file.name = result.name || name;
      renderLibrary();
    } catch (error) { toast(error.message); }
  }

  async function deleteFile(file) {
    const ok = await confirmDialog(`Apagar "${file.name}"? O arquivo sai da nuvem e deste aparelho.`, { title: 'Apagar PDF', confirmLabel: 'Apagar', tone: 'danger' });
    if (!ok) return;
    try {
      const result = await api(`/api/pdfs/${file.id}`, { method: 'DELETE' });
      await cacheDelete(file.id);
      state.library.files = state.library.files.filter(item => item.id !== file.id);
      state.library.usedBytes = result.usedBytes;
      renderLibrary();
      toast('PDF apagado.');
    } catch (error) { toast(error.message); }
  }

  async function countPages(buffer) {
    try {
      const lib = await loadPdfJs();
      const doc = await lib.getDocument({ data: buffer.slice(0) }).promise;
      const pages = doc.numPages;
      doc.destroy();
      return pages;
    } catch (error) { return 0; }
  }

  // Envia um PDF para a nuvem. Devolve o registro salvo ou null.
  async function storeFile(file, { buffer = null, pages = 0 } = {}) {
    const lib = state.library || {};
    if (!lib.canStore) { toast('Guardar PDFs no app é do Premium.'); return null; }
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { toast('Escolha um arquivo PDF.'); return null; }
    if (lib.maxFileBytes && file.size > lib.maxFileBytes) { toast(`O PDF passa de ${formatBytes(lib.maxFileBytes)}.`); return null; }
    if (lib.quotaBytes && Number(lib.usedBytes || 0) + file.size > lib.quotaBytes) { toast('Seu espaço de PDFs está cheio. Apague algum PDF para guardar outro.'); return null; }
    toast(`Guardando "${file.name}"…`);
    try {
      const data = buffer || await file.arrayBuffer();
      const pageCount = pages || await countPages(data);
      const result = await api('/api/pdfs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf', 'X-Pdf-Name': encodeURIComponent(file.name), 'X-Pdf-Pages': String(pageCount || 0) },
        body: new Blob([data], { type: 'application/pdf' })
      });
      await cachePut(result.file.id, data);
      lib.files = [result.file, ...(lib.files || [])];
      lib.usedBytes = result.usedBytes;
      if (!state.reader) renderLibrary();
      toast('PDF guardado em Meus PDFs.');
      return result.file;
    } catch (error) {
      toast(error.message);
      return null;
    }
  }

  async function openStoredFile(file) {
    toast('Abrindo o PDF…');
    let buffer = await cacheGet(file.id);
    if (!buffer) {
      try {
        const response = await fetch(`/api/pdfs/${file.id}/arquivo`);
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error || 'Não foi possível baixar o PDF.');
        }
        buffer = await response.arrayBuffer();
        cachePut(file.id, buffer);
      } catch (error) { toast(error.message); return; }
    }
    openReader({ buffer, name: file.name, stored: file });
  }

  async function openLocalFile(file) {
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { toast('Escolha um arquivo PDF.'); return; }
    openReader({ buffer: await file.arrayBuffer(), name: file.name, localFile: file });
  }

  // ---------- leitor ----------
  async function openReader({ buffer, name, stored = null, localFile = null }) {
    closeReader(true);
    const overlay = ensureOverlay();
    const reader = {
      name, stored, localFile, buffer,
      doc: null, pages: [], zoom: 1, fitWidth: true, current: 1,
      rendered: new Map(), observer: null, saveTimer: null, destroyed: false
    };
    state.reader = reader;

    const pageLabel = el('span', { class: 'mtpdf-pagelabel', 'aria-live': 'polite', text: '–' });
    const zoomLabel = el('span', { class: 'mtpdf-zoomlabel', text: '100%' });
    const progress = el('div', { class: 'mtpdf-progress' });
    const subtitle = stored
      ? `Meus PDFs${stored.subject ? ` · ${stored.subject}` : ''} · salvo na nuvem`
      : 'Aberto do aparelho · não salvo';
    const canStore = !!state.library?.canStore;
    const saveButton = !stored && canStore
      ? el('button', { class: 'mtpdf-btn primary', type: 'button', onclick: async event => {
          const button = event.currentTarget;
          button.disabled = true;
          const saved = await storeFile(localFile, { buffer: reader.buffer, pages: reader.doc?.numPages || 0 });
          if (saved && state.reader === reader) {
            reader.stored = saved;
            reader.localFile = null;
            subtitleEl.textContent = 'Meus PDFs · salvo na nuvem';
            banner?.remove();
            button.remove();
          } else button.disabled = false;
        } }, [icon('cloud_upload'), el('span', { text: 'Guardar' })])
      : null;
    const subtitleEl = el('span', { text: subtitle });

    const top = el('header', { class: 'mtpdf-top' }, [
      el('button', { class: 'mtpdf-iconbtn', type: 'button', 'aria-label': 'Fechar o PDF', title: 'Fechar', onclick: () => closeReader() }, icon('close')),
      el('div', { class: 'mtpdf-title stack' }, [el('strong', { text: name }), subtitleEl]),
      el('div', { class: 'mtpdf-spacer' }),
      el('div', { class: 'mtpdf-zoom' }, [
        el('button', { class: 'mtpdf-iconbtn', type: 'button', 'aria-label': 'Diminuir zoom', onclick: () => stepZoom(-1) }, icon('remove')),
        zoomLabel,
        el('button', { class: 'mtpdf-iconbtn', type: 'button', 'aria-label': 'Aumentar zoom', onclick: () => stepZoom(1) }, icon('add')),
        el('button', { class: 'mtpdf-btn ghost', type: 'button', onclick: () => { reader.fitWidth = true; layout(); } }, 'Ajustar à largura')
      ]),
      saveButton,
      progress
    ]);

    let banner = null;
    if (!stored) {
      banner = el('div', { class: 'mtpdf-banner reader' }, [
        icon(canStore ? 'info' : 'lock'),
        el('div', {}, canStore
          ? [el('b', { text: 'Este PDF ainda não está guardado. ' }), 'Toque em Guardar para ler em qualquer aparelho.']
          : [el('b', { text: 'Este PDF não fica guardado. ' }), state.library?.storageEnabled === false ? 'Você pode ler agora, mas ao fechar ele sai do app.' : 'Você pode ler agora, mas ao fechar ele sai do app. Guardar PDFs é do Premium.'])
      ]);
    }

    const pageList = el('nav', { class: 'mtpdf-pages', 'aria-label': 'Páginas' }, el('h6', { text: 'PÁGINAS' }));
    const canvasArea = el('div', { class: 'mtpdf-canvas', tabindex: '0' });
    const bottom = el('nav', { class: 'mtpdf-bottom', 'aria-label': 'Navegação do PDF' }, [
      el('button', { type: 'button', onclick: () => pageList.classList.toggle('open') }, [icon('view_list'), el('span', { text: 'Páginas' })]),
      el('button', { type: 'button', onclick: () => stepZoom(-1), 'aria-label': 'Diminuir zoom' }, [icon('zoom_out'), el('span', { text: 'Menos' })]),
      pageLabel.cloneNode(),
      el('button', { type: 'button', onclick: () => stepZoom(1), 'aria-label': 'Aumentar zoom' }, [icon('zoom_in'), el('span', { text: 'Mais' })]),
      el('button', { type: 'button', onclick: () => { reader.fitWidth = true; layout(); } }, [icon('fit_width'), el('span', { text: 'Ajustar' })])
    ]);
    const bottomPageLabel = bottom.querySelector('.mtpdf-pagelabel');
    const view = el('div', { class: 'mtpdf-reader' }, [pageList, el('div', { class: 'mtpdf-main' }, [banner, canvasArea])]);
    top.querySelector('.mtpdf-spacer').after(pageLabel);
    overlay.replaceChildren(top, view, bottom);
    Object.assign(reader, { canvasArea, pageList, pageLabel, bottomPageLabel, zoomLabel, progress });
    canvasArea.append(el('p', { class: 'mtpdf-muted center', text: 'Abrindo o PDF…' }));

    try {
      const lib = await loadPdfJs();
      // PDF.js transfere o buffer para o worker; manda uma cópia para manter
      // o original disponível para guardar na nuvem.
      reader.doc = await lib.getDocument({ data: buffer.slice(0) }).promise;
    } catch (error) {
      canvasArea.replaceChildren(el('p', { class: 'mtpdf-muted center', text: `Não foi possível abrir este PDF. ${error.message || ''}` }));
      return;
    }
    if (reader.destroyed) return;
    const first = await reader.doc.getPage(1);
    reader.baseViewport = first.getViewport({ scale: 1 });
    canvasArea.replaceChildren();
    for (let number = 1; number <= reader.doc.numPages; number += 1) {
      const holder = el('div', { class: 'mtpdf-page', 'data-page': String(number) }, el('span', { class: 'mtpdf-pagenum', text: String(number) }));
      reader.pages.push(holder);
      canvasArea.append(holder);
      pageList.append(el('button', { type: 'button', class: 'mtpdf-pagelink', 'data-page': String(number), onclick: () => { goToPage(number); pageList.classList.remove('open'); } }, `Página ${number}`));
    }
    reader.observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) renderPage(Number(entry.target.dataset.page));
      }
    }, { root: canvasArea, rootMargin: '600px 0px' });
    reader.pages.forEach(page => reader.observer.observe(page));
    canvasArea.addEventListener('scroll', () => onScroll(), { passive: true });
    reader.onResize = () => { if (reader.fitWidth) layout(); };
    window.addEventListener('resize', reader.onResize);
    layout();
    const resumeAt = Number(stored?.lastPage || 0);
    if (resumeAt > 1 && resumeAt <= reader.doc.numPages) goToPage(resumeAt);
    onScroll();
    canvasArea.focus({ preventScroll: true });
  }

  function layout() {
    const reader = state.reader;
    if (!reader?.baseViewport) return;
    const anchor = reader.current;
    if (reader.fitWidth) {
      // Largura confortável de leitura: ocupa a tela no celular, até 900px no computador.
      const available = Math.max(200, Math.min(900, reader.canvasArea.clientWidth - 32));
      reader.zoom = Math.min(3, available / reader.baseViewport.width);
    }
    const width = Math.round(reader.baseViewport.width * reader.zoom);
    const height = Math.round(reader.baseViewport.height * reader.zoom);
    for (const page of reader.pages) {
      page.style.width = `${width}px`;
      page.style.height = `${height}px`;
    }
    reader.zoomLabel.textContent = `${Math.round(reader.zoom * 100)}%`;
    // Zoom mudou: desenha de novo o que está perto da tela.
    for (const number of [...reader.rendered.keys()]) releasePage(number);
    goToPage(anchor, { instant: true });
    reader.pages.forEach(page => { reader.observer?.unobserve(page); reader.observer?.observe(page); });
  }

  function stepZoom(direction) {
    const reader = state.reader;
    if (!reader) return;
    const current = reader.zoom;
    const next = direction > 0 ? ZOOM_STEPS.find(step => step > current + 0.01) : [...ZOOM_STEPS].reverse().find(step => step < current - 0.01);
    if (!next) return;
    reader.fitWidth = false;
    reader.zoom = next;
    layout();
  }

  async function renderPage(number) {
    const reader = state.reader;
    if (!reader?.doc || reader.rendered.has(number)) return;
    const holder = reader.pages[number - 1];
    const job = { canvas: null, task: null, zoom: reader.zoom };
    reader.rendered.set(number, job);
    try {
      const page = await reader.doc.getPage(number);
      if (state.reader !== reader || reader.rendered.get(number) !== job) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: job.zoom * ratio });
      const canvas = el('canvas', { class: 'mtpdf-pagecanvas', 'aria-label': `Página ${number}` });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      job.canvas = canvas;
      job.task = page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport });
      await job.task.promise;
      if (reader.rendered.get(number) !== job) { canvas.width = canvas.height = 0; return; }
      holder.querySelector('canvas')?.remove();
      holder.append(canvas);
      trimRendered();
    } catch (error) {
      if (error?.name !== 'RenderingCancelledException') console.warn('[Meus PDFs] página', number, error);
      if (reader.rendered.get(number) === job) reader.rendered.delete(number);
    }
  }

  function releasePage(number) {
    const reader = state.reader;
    const job = reader?.rendered.get(number);
    if (!job) return;
    try { job.task?.cancel(); } catch (error) { /* já terminou */ }
    const canvas = reader.pages[number - 1]?.querySelector('canvas');
    if (canvas) { canvas.width = canvas.height = 0; canvas.remove(); }
    reader.rendered.delete(number);
  }

  // Mantém desenhadas só as páginas mais perto da atual.
  function trimRendered() {
    const reader = state.reader;
    if (!reader || reader.rendered.size <= MAX_RENDERED_PAGES) return;
    const far = [...reader.rendered.keys()].sort((a, b) => Math.abs(b - reader.current) - Math.abs(a - reader.current));
    for (const number of far.slice(0, reader.rendered.size - MAX_RENDERED_PAGES)) releasePage(number);
  }

  function goToPage(number, { instant = false } = {}) {
    const reader = state.reader;
    const holder = reader?.pages[number - 1];
    if (!holder) return;
    reader.canvasArea.scrollTo({ top: holder.offsetTop - 12, behavior: instant ? 'auto' : 'smooth' });
    setCurrent(number);
  }

  function onScroll() {
    const reader = state.reader;
    if (!reader?.pages.length) return;
    const area = reader.canvasArea;
    const middle = area.scrollTop + area.clientHeight / 3;
    let current = 1;
    for (const page of reader.pages) {
      if (page.offsetTop <= middle) current = Number(page.dataset.page);
      else break;
    }
    const max = Math.max(1, area.scrollHeight - area.clientHeight);
    reader.progress.style.width = `${Math.min(100, (area.scrollTop / max) * 100)}%`;
    if (current !== reader.current) setCurrent(current);
  }

  function setCurrent(number) {
    const reader = state.reader;
    if (!reader) return;
    reader.current = number;
    const total = reader.doc?.numPages || reader.pages.length;
    const label = `${number} / ${total}`;
    reader.pageLabel.textContent = label;
    if (reader.bottomPageLabel) reader.bottomPageLabel.textContent = label;
    reader.pageList.querySelectorAll('.mtpdf-pagelink').forEach(link => link.classList.toggle('on', Number(link.dataset.page) === number));
    trimRendered();
    scheduleProgressSave();
  }

  // A página em que o aluno parou vai para a nuvem (continuidade entre aparelhos).
  function scheduleProgressSave() {
    const reader = state.reader;
    if (!reader?.stored) return;
    clearTimeout(reader.saveTimer);
    reader.saveTimer = setTimeout(() => saveProgress(reader), 2500);
  }

  function saveProgress(reader) {
    if (!reader?.stored || reader.current === reader.stored.lastPage) return;
    const lastPage = reader.current;
    reader.stored.lastPage = lastPage;
    fetch(`/api/pdfs/${reader.stored.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lastPage }), keepalive: true }).catch(() => {});
  }

  function closeReader(silent = false) {
    const reader = state.reader;
    if (!reader) return;
    reader.destroyed = true;
    clearTimeout(reader.saveTimer);
    saveProgress(reader);
    reader.observer?.disconnect();
    if (reader.onResize) window.removeEventListener('resize', reader.onResize);
    for (const number of [...reader.rendered.keys()]) releasePage(number);
    try { reader.doc?.destroy(); } catch (error) { /* já fechado */ }
    reader.buffer = null;
    state.reader = null;
    if (!silent) renderLibrary();
  }

  window.MedTutorPdfLibrary = { open, close, openLocalFile, _formatBytes: formatBytes };
})();
