// Vigia de memória do MedTutor.
//
// De vez em quando a memória do app sobe a mais de 1 GB por alguns segundos na
// abertura (medido em 2026-12-09), e isso faz o Safari recarregar a página. O
// pico é raro e não se repetiu com o medidor ligado. Este vigia fica ligado o
// tempo todo e, quando o pico acontece, anota o que o app estava fazendo.
//
// - Anota só neste aparelho (localStorage). Nada vai para a nuvem.
// - Guarda nomes de funções, tempos e tamanhos. Nunca o conteúdo das aulas,
//   das questões ou das conversas.
// - Só liga onde o navegador informa a memória (Chrome e parecidos). No Safari
//   o arquivo não faz nada.
(function (root) {
  'use strict';

  const STORAGE_KEY = 'medtutor_memory_watch_v1';
  const MB = 1048576;
  const DEFAULTS = {
    sampleMs: 500,
    alarmMb: 1024,        // memória acima disso dispara a anotação
    jumpMb: 500,          // ou um salto deste tamanho...
    jumpWindowMs: 2000,   // ...dentro desta janela
    cooldownMs: 30000,    // uma anotação por pico, não uma por amostra
    maxRecords: 5,
    maxCrumbs: 80,
    maxSamples: 60,
    crumbWindowMs: 20000,
    slowMs: 30,           // chamada síncrona mais curta que isso não é anotada
    bigChars: 1000000     // JSON ou gravação acima de 1 milhão de caracteres
  };

  function createMemoryWatch(env) {
    const cfg = Object.assign({}, DEFAULTS, env && env.config);
    const readHeapMb = env.readHeapMb;
    const now = env.now;
    const storage = env.storage;
    const describe = env.describe || (() => ({}));
    const samples = [];
    const crumbs = [];
    let lastAlarmAt = -Infinity;

    function pushCrumb(crumb) {
      crumbs.push(crumb);
      if (crumbs.length > cfg.maxCrumbs) crumbs.shift();
      return crumb;
    }

    // Anota uma etapa do app pelo nome. Usado nos pontos do app.js em que o
    // trabalho pesado não está dentro de uma única função.
    function mark(name, detail) {
      return pushCrumb({ name: String(name), at: Math.round(now()), ms: 0, detail: detail === undefined ? undefined : String(detail).slice(0, 60) });
    }

    // Embrulha uma função para anotar quando ela roda. Chamadas assíncronas
    // são sempre anotadas (ficam "em andamento" até terminar); as síncronas só
    // quando demoram, para não encher a lista com chamadas rápidas.
    function wrap(fn, name) {
      if (typeof fn !== 'function' || fn.__mtWatched) return fn;
      const watched = function () {
        const startedAt = now();
        let result;
        try {
          result = fn.apply(this, arguments);
        } catch (error) {
          const elapsed = now() - startedAt;
          if (elapsed >= cfg.slowMs) pushCrumb({ name, at: Math.round(startedAt), ms: Math.round(elapsed), failed: true });
          throw error;
        }
        if (result && typeof result.then === 'function') {
          const crumb = pushCrumb({ name, at: Math.round(startedAt), ms: null });
          const finish = () => { crumb.ms = Math.round(now() - startedAt); };
          try { result.then(finish, finish); } catch (error) { /* promessa fora do padrão */ }
        } else {
          const elapsed = now() - startedAt;
          if (elapsed >= cfg.slowMs) pushCrumb({ name, at: Math.round(startedAt), ms: Math.round(elapsed) });
        }
        return result;
      };
      watched.__mtWatched = true;
      return watched;
    }

    function readRecords() {
      try {
        const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || '[]');
        return Array.isArray(parsed) ? parsed : [];
      } catch (error) {
        return [];
      }
    }

    function record(reason, heapMb) {
      const at = now();
      const entry = {
        when: new Date().toISOString(),
        reason,
        heapMb: Math.round(heapMb),
        sinceOpenS: Math.round(at / 1000),
        samples: samples.map(sample => [Math.round(sample[0] / 100) / 10, Math.round(sample[1])]),
        running: crumbs.filter(crumb => crumb.ms === null).map(crumb => crumb.name),
        crumbs: crumbs.filter(crumb => at - crumb.at <= cfg.crumbWindowMs)
          .map(crumb => [crumb.name, Math.round(crumb.at / 100) / 10, crumb.ms, crumb.detail].filter(value => value !== undefined)),
        app: describe()
      };
      try {
        const records = readRecords();
        records.push(entry);
        storage.setItem(STORAGE_KEY, JSON.stringify(records.slice(-cfg.maxRecords)));
      } catch (error) { /* armazenamento cheio: o vigia nunca atrapalha o app */ }
      return entry;
    }

    function sample() {
      let heapMb;
      try { heapMb = readHeapMb(); } catch (error) { return null; }
      if (!(heapMb >= 0)) return null;
      const at = now();
      samples.push([at, heapMb]);
      if (samples.length > cfg.maxSamples) samples.shift();
      if (at - lastAlarmAt < cfg.cooldownMs) return null;
      let reason = '';
      if (heapMb >= cfg.alarmMb) {
        reason = 'acima de ' + cfg.alarmMb + ' MB';
      } else {
        const floor = samples.filter(item => at - item[0] <= cfg.jumpWindowMs)
          .reduce((lowest, item) => Math.min(lowest, item[1]), heapMb);
        if (heapMb - floor >= cfg.jumpMb) reason = 'salto de ' + Math.round(heapMb - floor) + ' MB em ' + (cfg.jumpWindowMs / 1000) + ' s';
      }
      if (!reason) return null;
      lastAlarmAt = at;
      return record(reason, heapMb);
    }

    return {
      mark,
      wrap,
      sample,
      report: readRecords,
      clear() { try { storage.removeItem(STORAGE_KEY); } catch (error) {} },
      _crumbs: crumbs
    };
  }

  // ---- Ligação com o navegador -------------------------------------------
  function startInBrowser() {
    if (typeof window === 'undefined' || !window.performance || !performance.memory
      || typeof performance.memory.usedJSHeapSize !== 'number') return null;
    let storage;
    try { storage = window.localStorage; storage.getItem(STORAGE_KEY); } catch (error) { return null; }

    const count = getter => { try { const list = getter(); return Array.isArray(list) ? list.length : null; } catch (error) { return null; } };
    const watch = createMemoryWatch({
      readHeapMb: () => performance.memory.usedJSHeapSize / MB,
      now: () => performance.now(),
      storage,
      describe: () => ({
        version: ((document.querySelector('script[src*="/app.min.js"]') || {}).src || '').split('v=')[1] || '',
        path: location.pathname,
        visible: document.visibilityState,
        swControlled: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
        aulas: count(() => chatDriveMaterials),
        questoes: count(() => sharedQuestionsBank),
        conversas: count(() => chatSessions)
      })
    });

    // Funções do app onde o trabalho pesado costuma estar. Só as que não
    // guardam dados na própria função (as que usam ".cache" ficam de fora).
    ['renderActiveTabContent', 'renderSharedStudyItems', 'renderQuizzesList', 'renderSlideSelectors',
      'getFilteredQuestions', 'mergeStudyMaterialsPreservingContent', 'rebuildStudyRouteSchedule',
      'flushSharedQuestionsBankSave', 'syncFrameCatalogUnlocks', 'backfillFrameCatalogHistory',
      'renderHomeView', 'renderSceBars', 'updateCardDisplay'
    ].forEach(name => {
      try { if (typeof window[name] === 'function') window[name] = watch.wrap(window[name], name); } catch (error) {}
    });

    // Serviços declarados com const no app.js: não ficam em window, mas são
    // visíveis pelo nome para os scripts carregados depois.
    const services = {};
    try { if (typeof MedTutorFirebaseService === 'object') services.Firebase = MedTutorFirebaseService; } catch (error) {}
    try { if (typeof MedTutorLocalDB === 'object') services.LocalDB = MedTutorLocalDB; } catch (error) {}
    try { if (typeof MedTutorAuthService === 'object') services.Auth = MedTutorAuthService; } catch (error) {}
    Object.keys(services).forEach(label => {
      const service = services[label];
      Object.keys(service).forEach(key => {
        if (typeof service[key] !== 'function') return;
        try { service[key] = watch.wrap(service[key], label + '.' + key); } catch (error) {}
      });
    });

    // Operações grandes do próprio navegador: só o tamanho é anotado.
    const big = (name, size) => { if (size >= DEFAULTS.bigChars) watch.mark(name, Math.round(size / MB * 10) / 10 + ' M caracteres'); };
    try {
      const stringify = JSON.stringify;
      JSON.stringify = function () {
        const text = stringify.apply(this, arguments);
        if (typeof text === 'string') big('JSON.stringify', text.length);
        return text;
      };
      const parse = JSON.parse;
      JSON.parse = function (text) {
        if (typeof text === 'string') big('JSON.parse', text.length);
        return parse.apply(this, arguments);
      };
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (typeof value === 'string' && key !== STORAGE_KEY) big('localStorage:' + String(key).replace(/[A-Za-z0-9]{20,}/g, '…').slice(0, 40), value.length);
        return setItem.apply(this, arguments);
      };
      if (window.IDBObjectStore) {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function () {
          watch.mark('IndexedDB:' + this.name);
          return put.apply(this, arguments);
        };
      }
    } catch (error) { /* navegador sem alguma dessas APIs */ }

    setInterval(() => { try { watch.sample(); } catch (error) {} }, DEFAULTS.sampleMs);
    window.MedTutorMemoryWatch = { report: watch.report, clear: watch.clear, mark: watch.mark };
    return watch;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createMemoryWatch, STORAGE_KEY, DEFAULTS };
  } else {
    try { startInBrowser(); } catch (error) { /* o vigia nunca derruba o app */ }
  }
})(typeof window !== 'undefined' ? window : globalThis);
