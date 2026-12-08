// Foguete da Curadoria (2026-12-08): muda na hora do clique, grava em segundo
// plano, junta cliques seguidos e, se o servidor falhar, volta ao que está
// salvo e oferece "Tentar novamente"; ao gravar, avisa que funcionou.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');

const start = app.indexOf('const CURATION_SAVE_TIMEOUT_MS');
const end = app.indexOf('    function setUserRole(role) {');
assert.ok(start > 0 && end > start, 'bloco do foguete encontrado');
const block = app.slice(start, end);

function makeButton(id) {
  const classes = new Set();
  return {
    dataset: { questionId: id }, title: '', attrs: {},
    classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); }, contains: name => classes.has(name) },
    setAttribute(name, value) { this.attrs[name] = value; }
  };
}

function makeSandbox() {
  const button = makeButton('q1');
  const pending = [];
  const sandbox = {
    console: { error() {}, warn() {} }, setTimeout, clearTimeout, Promise, JSON, Map, Error,
    AbortController,
    institutionCuratedStudyQuestions: [],
    isQuizCurationFilterActive: false, isStudyCurationFilterActive: false,
    currentStudySubject: 'M011',
    toasts: [], renders: 0, requests: [],
    button,
    document: { querySelectorAll: () => [button], getElementById: () => null },
    isCuratorUser: () => true,
    isInstitutionCuratedQuestion: id => sandbox.institutionCuratedStudyQuestions.some(q => String(q.id) === String(id)),
    resolveCanonicalCurriculumSubjectName: name => name,
    buildCurationQuestionPayload: item => ({ id: item.id, question: item.question }),
    updateCuratedStudyToolbar() {},
    renderQuizzesList() { sandbox.renders++; },
    renderSharedStudyItems() { sandbox.renders++; },
    showToast(message, opts = {}) { sandbox.toasts.push({ message, opts }); },
    // Cada chamada fica pendurada até o teste decidir a resposta.
    fetch(url, options) {
      return new Promise((resolve, reject) => {
        sandbox.requests.push({ url, method: options.method });
        pending.push({
          ok: () => resolve({ ok: true, status: 200, json: async () => ({ question: { id: 'q1', question: 'Q' } }) }),
          fail: () => resolve({ ok: false, status: 500, json: async () => ({ error: 'Falha no servidor' }) }),
          hang: () => options.signal?.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); })
        });
      });
    },
    pending
  };
  vm.createContext(sandbox);
  vm.runInContext(block, sandbox);
  return sandbox;
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const item = { id: 'q1', question: 'Qual estrutura conduz o impulso?' };

(async () => {
  // 1) Muda na hora, antes do servidor responder, sem remontar a questão.
  let s = makeSandbox();
  s.toggleInstitutionCuratedQuestion(item, 'quizzes');
  assert.ok(s.button.classList.contains('curated'), 'foguete acende no clique');
  assert.ok(s.button.classList.contains('is-saving'), 'pulsa enquanto grava');
  assert.strictEqual(s.renders, 0, 'não remonta a tela da questão');
  assert.strictEqual(s.requests.length, 1);
  s.pending.shift().ok(); await tick(); await tick();
  assert.ok(!s.button.classList.contains('is-saving'), 'para de pulsar quando grava');
  assert.ok(s.button.classList.contains('curated'));
  assert.match(s.toasts.at(-1).message, /enviada à Curadoria/, 'avisa que funcionou');

  // 2) Cliques seguidos: só o último estado vai para o servidor.
  s = makeSandbox();
  s.toggleInstitutionCuratedQuestion(item, 'quizzes'); // liga (envia)
  s.toggleInstitutionCuratedQuestion(item, 'quizzes'); // desliga (espera)
  s.toggleInstitutionCuratedQuestion(item, 'quizzes'); // liga de novo
  assert.strictEqual(s.requests.length, 1, 'um envio por vez');
  s.pending.shift().ok(); await tick(); await tick();
  assert.strictEqual(s.requests.length, 1, 'estado final igual ao gravado: nada a reenviar');
  s.toggleInstitutionCuratedQuestion(item, 'quizzes'); // desliga
  assert.strictEqual(s.requests.at(-1).method, 'DELETE');

  // 3) Falha: volta ao que está salvo e oferece Tentar novamente, que funciona.
  s = makeSandbox();
  s.toggleInstitutionCuratedQuestion(item, 'quizzes');
  s.pending.shift().fail(); await tick(); await tick();
  assert.ok(!s.button.classList.contains('curated'), 'volta ao estado salvo na nuvem');
  assert.strictEqual(s.institutionCuratedStudyQuestions.length, 0);
  const failure = s.toasts.at(-1);
  assert.strictEqual(failure.opts.tone, 'bad');
  assert.strictEqual(failure.opts.action.label, 'Tentar novamente');
  failure.opts.action.onClick();
  assert.ok(s.button.classList.contains('curated'), 'tentar de novo já acende');
  s.pending.shift().ok(); await tick(); await tick();
  assert.match(s.toasts.at(-1).message, /enviada à Curadoria/, 'avisa quando a nova tentativa funciona');
  assert.strictEqual(s.toasts.at(-1).opts.tone, 'ok');

  // 4) Servidor que não responde: desiste no tempo limite e oferece Tentar novamente.
  s = makeSandbox();
  s.setTimeout = fn => setTimeout(fn, 5); // encurta os 15 s do tempo limite
  s.toggleInstitutionCuratedQuestion(item, 'quizzes');
  s.pending.shift().hang();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.ok(!s.button.classList.contains('curated'), 'sem resposta, volta ao estado salvo');
  assert.match(s.toasts.at(-1).opts.text, /não respondeu/);
  assert.strictEqual(s.toasts.at(-1).opts.action.label, 'Tentar novamente');
  console.log('✅ Foguete da Curadoria: instantâneo, junta cliques, volta atrás e tenta de novo.');
})().catch(error => { console.error(error); process.exitCode = 1; });
