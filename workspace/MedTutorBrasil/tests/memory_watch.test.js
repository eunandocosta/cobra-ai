const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createMemoryWatch, STORAGE_KEY } = require('../web/memory-watch.js');

function setup(config) {
  const store = {};
  const state = { heap: 100, t: 0 };
  const watch = createMemoryWatch({
    readHeapMb: () => state.heap,
    now: () => state.t,
    storage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    describe: () => ({ aulas: 165 }),
    config
  });
  const tick = (ms, heap) => { state.t += ms; state.heap = heap; return watch.sample(); };
  return { watch, state, store, tick };
}

(async () => {
  // Uso normal não anota nada.
  let s = setup();
  for (const heap of [110, 150, 280, 377, 300, 120]) assert.strictEqual(s.tick(500, heap), null);
  assert.deepStrictEqual(s.watch.report(), []);

  // Passou de 1 GB: uma anotação, com o que rodava na hora.
  s = setup();
  s.tick(500, 150);
  const slow = s.watch.wrap(function () { s.state.t += 80; return 'ok'; }, 'renderQuizzesList');
  const fast = s.watch.wrap(function () { s.state.t += 2; return 1; }, 'rapida');
  let release;
  const pending = s.watch.wrap(() => new Promise(resolve => { release = resolve; }), 'Firebase.loadAllData');
  assert.strictEqual(slow(), 'ok');
  assert.strictEqual(fast(), 1);
  const promise = pending();
  s.watch.mark('JSON.stringify', '15.1 M caracteres');
  s.tick(3000, 700);
  const hit = s.tick(3000, 1300);
  assert(hit && hit.reason === 'acima de 1024 MB' && hit.heapMb === 1300);
  assert.deepStrictEqual(hit.running, ['Firebase.loadAllData'], 'chamada assíncrona ainda em andamento');
  const names = hit.crumbs.map(crumb => crumb[0]);
  assert(names.includes('renderQuizzesList') && names.includes('JSON.stringify') && !names.includes('rapida'), 'anota as lentas e as grandes, não as rápidas');
  assert.deepStrictEqual(hit.app, { aulas: 165 });
  assert.strictEqual(s.tick(500, 2400), null, 'um pico gera uma anotação só');
  release(); await promise;
  assert.strictEqual(s.watch._crumbs.find(crumb => crumb.name === 'Firebase.loadAllData').ms, 6500, 'fecha a chamada assíncrona');
  assert.strictEqual(s.watch.report().length, 1);

  // Salto rápido abaixo de 1 GB também é anotado.
  s = setup();
  s.tick(500, 150); s.tick(500, 200);
  const jump = s.tick(500, 760);
  assert(jump && /^salto de 610 MB/.test(jump.reason));

  // Guarda só as 5 últimas e nunca derruba o app se o armazenamento falhar.
  s = setup({ cooldownMs: 0 });
  for (let i = 0; i < 8; i += 1) s.tick(500, 1100 + i);
  assert.strictEqual(s.watch.report().length, 5);
  assert.strictEqual(s.watch.report()[4].heapMb, 1107);
  s.watch.clear();
  assert.deepStrictEqual(s.watch.report(), []);
  const broken = createMemoryWatch({ readHeapMb: () => 2000, now: () => 1, storage: { getItem() { throw new Error('x'); }, setItem() { throw new Error('cheio'); }, removeItem() {} } });
  assert.doesNotThrow(() => broken.sample());

  // Erro da função embrulhada continua sendo erro; this e argumentos passam.
  s = setup();
  const boom = s.watch.wrap(() => { throw new Error('falhou'); }, 'boom');
  assert.throws(boom, /falhou/);
  const obj = { base: 2, mul: s.watch.wrap(function (n) { return this.base * n; }, 'mul') };
  assert.strictEqual(obj.mul(21), 42);

  // Não vai para os alunos: fora da página e do cache; o app só baixa o arquivo
  // no aparelho em que a chave foi ligada à mão.
  const index = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'web', 'service-worker.js'), 'utf8');
  assert(!index.includes('memory-watch') && !sw.includes('memory-watch'), 'o vigia não é carregado para todos');
  const appSource = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  const loaderStart = appSource.indexOf('function loadMemoryWatchIfEnabled()');
  const loaderBody = appSource.slice(loaderStart, appSource.indexOf('\n    }\n', loaderStart) + 7);
  const runLoader = flag => {
    const loaded = [];
    const fn = new Function('localStorage', 'loadExternalScriptOnce', 'window', `${loaderBody}; return loadMemoryWatchIfEnabled();`);
    const result = fn({ getItem: key => (key === 'medtutor_memory_watch_on' ? flag : null) }, src => loaded.push(src), {});
    return { result, loaded };
  };
  assert.deepStrictEqual(runLoader(null), { result: false, loaded: [] }, 'sem a chave, nada é baixado');
  assert.deepStrictEqual(runLoader('0'), { result: false, loaded: [] });
  const on = runLoader('1');
  assert(on.result === true && on.loaded.length === 1 && on.loaded[0].startsWith('/memory-watch.js?v='), 'com a chave, baixa o vigia');
  const blocked = new Function('localStorage', 'loadExternalScriptOnce', `${loaderBody}; return loadMemoryWatchIfEnabled();`)({ getItem() { throw new Error('bloqueado'); } }, () => { throw new Error('não devia baixar'); });
  assert.strictEqual(blocked, false, 'armazenamento bloqueado não derruba o app');
  const source = fs.readFileSync(path.join(__dirname, '..', 'web', 'memory-watch.js'), 'utf8');
  assert(!/firestore|fetch\(|XMLHttpRequest|sendBeacon/i.test(source.replace(/\/\/.*$/gm, '')), 'o vigia não envia nada para fora');
  assert.strictEqual(STORAGE_KEY, 'medtutor_memory_watch_v1');

  const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  const start = app.indexOf('function normalizeStudyComparisonText(');
  let depth = 0, end = -1;
  for (let i = app.indexOf('{', start); i < app.length; i += 1) {
    if (app[i] === '{') depth += 1;
    else if (app[i] === '}' && --depth === 0) { end = i + 1; break; }
  }
  const normalize = new Function(`${app.slice(start, end)}; return normalizeStudyComparisonText;`)();
  const plain = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  for (const value of ['Aula 3 – Insuficiência Cardíaca.pdf', '', null, undefined, 0, 42, '  ÁÉÍ  õ ', 'x'.repeat(400) + ' Ç']) {
    assert.strictEqual(normalize(value), plain(value));
    assert.strictEqual(normalize(value), plain(value), 'segunda chamada (guardada) dá o mesmo');
  }
  assert(normalize.cache.has('Aula 3 – Insuficiência Cardíaca.pdf') && ![...normalize.cache.keys()].some(key => key.length > 300), 'texto longo não é guardado');
  console.log('memory_watch: ok');
})().catch(error => { console.error(error); process.exit(1); });
