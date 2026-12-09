// Sem travada depois de responder (2026-12-09): o painel Desempenho fora da tela
// não redesenha, salvar espera a comemoração, o relógio de estudo só redesenha
// na virada do minuto e as entradas dos momentos não desfocam a tela inteira.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const web = path.join(__dirname, '..', 'web');
const app = fs.readFileSync(path.join(web, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(web, 'styles.css'), 'utf8');

// 1. renderSceBars só trabalha com a aba Desempenho aberta.
const sceStart = app.indexOf('    function renderSceBars(');
const sceHead = app.slice(sceStart, sceStart + 200);
assert.ok(/if \(!force && currentTab !== 'sce'\) return;/.test(sceHead), 'painel Desempenho não redesenha fora da aba');
assert.ok(/tabId === 'sce'\) \{\s*renderSceTimeline\(\);\s*renderSceBars\(\);/.test(app), 'abrir a aba redesenha o painel');
console.log('  [PASS] Painel Desempenho só redesenha na aba dele');

// 2. Salvar espera 2,5 s sem resposta nova, mas nunca mais que 15 s.
const start = app.indexOf('var SHARED_QUESTIONS_SAVE_DELAY_MS');
const end = app.indexOf('// Grava agora o que estiver pendente');
const block = app.slice(start, end);
const timers = [];
let clock = 0;
const box = {
  Date: { now: () => clock },
  Math,
  setTimeout(fn, ms) { timers.push(ms); return timers.length; },
  clearTimeout() {},
  scheduleDailyGoalRefresh() {},
  flushSharedQuestionsBankSave() {}
};
vm.createContext(box);
vm.runInContext(block + '\nthis.save = saveSharedQuestionsBank;', box);
assert.ok(/SAVE_DELAY_MS = 2500/.test(block) && /SAVE_MAX_WAIT_MS = 15000/.test(block));
box.save();
assert.strictEqual(timers.at(-1), 2500, 'primeira resposta grava depois da comemoração');
clock = 14000; box.save();
assert.strictEqual(timers.at(-1), 1000, 'respondendo sem parar, grava até 15 s depois da primeira');
console.log('  [PASS] Salvar espera a comemoração e não adia para sempre');

// 3. Relógio de estudo: render completo só quando o minuto muda.
const tracker = app.indexOf('const MedTutorStudyTimeTracker');
const tick = app.slice(app.indexOf('      tick() {', tracker), app.indexOf('      init() {', tracker));
assert.ok(/!== previousMinute\) MedTutorGamification\.render\(\)/.test(tick), 'tick só redesenha na virada do minuto');
assert.ok(!/\n\s*MedTutorGamification\.render\(\);\n/.test(tick), 'tick não redesenha a cada segundo');
console.log('  [PASS] Relógio de estudo não redesenha a cada segundo');

// 4. Sem desfoque nas entradas dos momentos e no ×1,75.
['.sq-full{', '.rv-full{', '.xp-hit-mult{'].forEach(selector => {
  const rule = css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)));
  assert.ok(!/backdrop-filter/.test(rule), `${selector} sem backdrop-filter`);
});
console.log('  [PASS] Sem desfoque de tela cheia nos momentos');
