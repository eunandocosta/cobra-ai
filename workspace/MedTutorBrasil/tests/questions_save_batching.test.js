// Salvamento das questões (2026-12-07): chamadas seguidas viram uma gravação só,
// nunca duas ao mesmo tempo, e a cópia em texto grande demais não é reescrita.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');

const start = app.indexOf('var SHARED_QUESTIONS_SAVE_DELAY_MS');
const end = app.indexOf('// Um salvamento completo por vez: chamadas seguidas enquanto um envio');
assert.ok(start > 0 && end > start, 'bloco de salvamento das questões encontrado');
const block = app.slice(start, end);

function makeSandbox({ quotaAt = Infinity } = {}) {
  const store = new Map();
  const listeners = {};
  const sandbox = {
    console: { warn() {} },
    setTimeout, clearTimeout, Promise,
    scheduleDailyGoalRefresh() { sandbox.goalRefresh++; },
    goalRefresh: 0,
    sharedQuestionsBank: [{ id: 'q1' }],
    saves: 0, running: 0, maxRunning: 0, stringified: 0,
    localStorage: {
      setItem(key, value) { sandbox.stringified++; if (value.length > quotaAt) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; } store.set(key, value); },
      removeItem(key) { store.delete(key); },
      getItem(key) { return store.has(key) ? store.get(key) : null; }
    },
    window: { addEventListener(name, fn) { listeners[name] = fn; } },
    document: { visibilityState: 'visible', addEventListener(name, fn) { listeners[name] = fn; } },
    MedTutorFirebaseService: {
      async saveAllQuestions(list) {
        sandbox.saves++; sandbox.running++; sandbox.maxRunning = Math.max(sandbox.maxRunning, sandbox.running);
        sandbox.writeQuestionsLocalCopy(list);
        await new Promise(resolve => setTimeout(resolve, 30));
        sandbox.running--;
      }
    },
    listeners
  };
  vm.createContext(sandbox);
  vm.runInContext(block + '\nthis.saveSharedQuestionsBank = saveSharedQuestionsBank; this.flushSharedQuestionsBankSave = flushSharedQuestionsBankSave; this.writeQuestionsLocalCopy = writeQuestionsLocalCopy; this.SHARED_QUESTIONS_SAVE_DELAY_MS = 20;', sandbox);
  return sandbox;
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  // 1. Dez respostas seguidas = uma gravação, e a meta do dia atualiza em todas.
  let box = makeSandbox();
  for (let i = 0; i < 10; i++) box.saveSharedQuestionsBank();
  assert.strictEqual(box.saves, 0, 'nada é gravado na mesma hora');
  await wait(120);
  assert.strictEqual(box.saves, 1, 'dez chamadas seguidas viram uma gravação');
  assert.strictEqual(box.goalRefresh, 10);
  console.log('  [PASS] Chamadas seguidas viram uma gravação só');

  // 2. Nunca duas gravações ao mesmo tempo; a que chega durante outra roda depois.
  box = makeSandbox();
  box.flushSharedQuestionsBankSave();
  box.flushSharedQuestionsBankSave();
  box.flushSharedQuestionsBankSave();
  await wait(150);
  assert.strictEqual(box.maxRunning, 1, 'uma gravação por vez');
  assert.strictEqual(box.saves, 2, 'as chamadas durante a gravação viram uma extra no fim');
  console.log('  [PASS] Uma gravação por vez, com uma extra no fim');

  // 3. Ao esconder ou sair da página, o que estava pendente é gravado na hora.
  box = makeSandbox();
  box.saveSharedQuestionsBank();
  box.document.visibilityState = 'hidden';
  box.listeners.visibilitychange();
  await Promise.resolve();
  assert.strictEqual(box.saves, 1, 'grava ao esconder a página, sem esperar o atraso');
  box.listeners.pagehide();
  await Promise.resolve();
  assert.strictEqual(box.saves, 1, 'sem pendência, sair da página não grava de novo');
  await wait(80);
  console.log('  [PASS] Pendência gravada ao esconder ou sair da página');

  // 4. Cópia em texto grande demais: apaga a velha e não tenta de novo até encolher.
  box = makeSandbox({ quotaAt: 200 });
  box.localStorage.setItem('medtutor_shared_questions_v2', '[]');
  const big = Array.from({ length: 50 }, (_, i) => ({ id: 'q' + i, text: 'x'.repeat(20) }));
  box.stringified = 0;
  assert.strictEqual(box.writeQuestionsLocalCopy(big), false);
  assert.strictEqual(box.localStorage.getItem('medtutor_shared_questions_v2'), null, 'a cópia velha é apagada');
  box.writeQuestionsLocalCopy(big);
  box.writeQuestionsLocalCopy(big.concat([{ id: 'x' }]));
  assert.strictEqual(box.stringified, 1, 'não transforma o banco em texto de novo enquanto não couber');
  assert.strictEqual(box.writeQuestionsLocalCopy(big.slice(0, 2)), true, 'volta a gravar quando o banco encolhe');
  console.log('  [PASS] Cópia em texto grande demais não é reescrita a cada gravação');

  // 5. Com o banco gravado no IndexedDB a cópia em texto sai do localStorage.
  box = makeSandbox();
  box.localStorage.setItem('medtutor_shared_questions_v2', '[{"id":"q1"}]');
  vm.runInContext('dropQuestionsLocalCopy()', box);
  assert.strictEqual(box.localStorage.getItem('medtutor_shared_questions_v2'), null);
  vm.runInContext('dropQuestionsLocalCopy()', box);
  console.log('  [PASS] Cópia em texto dispensada quando o IndexedDB gravou');

  assert.ok(/const savedInLocalDb = await MedTutorLocalDB\.set\('questions', uid, questionsArray\);\s*if \(savedInLocalDb\) dropQuestionsLocalCopy\(\);\s*else writeQuestionsLocalCopy\(questionsArray\);/.test(app), 'a cópia em texto só é gravada quando o IndexedDB falha');
  assert.ok(/if \(loadedQuestions\.length > 0\) dropQuestionsLocalCopy\(\);/.test(app), 'banco lido do IndexedDB dispensa a cópia em texto');
  console.log('  [PASS] saveAllQuestions usa a cópia protegida');
})().catch(error => { console.error(error); process.exit(1); });
