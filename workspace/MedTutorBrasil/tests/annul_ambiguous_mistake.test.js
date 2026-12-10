// Erro anulado quando a questão é confirmada como ambígua (Tutor + conferência cega).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const rules = require('../web/gamification-rules');

let n = 0;
const ev = (outcome, extra = {}) => ({ eventId: `d:quiz:${++n}`, kind: 'quiz', outcome, difficulty: 'iniciante', dayKey: '2026-12-08', ...extra });
const annul = id => ({ eventId: `d:annul-miss:${id}`, kind: 'annul-miss', questionId: String(id), dayKey: '2026-12-08' });
const apply = (state, event) => rules.applyEvent(state, event, 1000 + (++n));

// 5 seguidas e 1 erro anulado: a sequência volta inteira, sem XP nem moeda.
let state = rules.createInitialState();
for (let i = 0; i < 5; i++) state = apply(state, ev('correct')).state;
const xp = state.totalXp;
state = apply(state, ev('incorrect')).state;
assert.deepStrictEqual([state.combo, state.missStreak, state.lostCombo], [0, 1, 5]);
let r = apply(state, annul('q1'));
assert.deepStrictEqual([r.state.combo, r.state.missStreak, r.state.lostCombo, r.state.virada], [5, 0, 0, null]);
assert.deepStrictEqual([r.award.annulled, r.award.comboRestored, r.award.earnedXp, r.state.totalXp], [true, 5, 0, xp]);
// O retrato anulado ganha do retrato antigo do aparelho na junção.
assert.strictEqual(rules.mergeStates(r.state, state).combo, 5);
// O mesmo evento não vale duas vezes.
assert.strictEqual(apply(r.state, annul('q1')).duplicate, true);

// 2 erros abrem a Virada; anular um deles desfaz a Virada, mas o outro erro continua valendo.
state = apply(apply(r.state, ev('incorrect')).state, ev('incorrect')).state;
assert.deepStrictEqual([state.missStreak, state.virada.lost, state.combo], [2, 5, 0]);
r = apply(state, annul('q2'));
assert.deepStrictEqual([r.state.missStreak, r.state.virada, r.state.combo, r.state.lostCombo], [1, null, 0, 5]);
// Anular o segundo também devolve as 5.
r = apply(r.state, annul('q3'));
assert.deepStrictEqual([r.state.missStreak, r.state.combo], [0, 5]);

// Virada já em andamento (o aluno acertou depois): não há erro em aberto para desfazer.
state = apply(apply(r.state, ev('incorrect')).state, ev('incorrect')).state;
state = apply(state, ev('correct')).state;
assert.deepStrictEqual([state.missStreak, state.virada.step], [0, 1]);
r = apply(state, annul('q4'));
assert.deepStrictEqual([r.award.annulled, r.state.virada.step, r.state.combo], [false, 1, state.combo]);

// App: só anula com os dois testes de acordo, tira do Caderno e esconde a questão.
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
assert(app.includes('if (data.troca?.defensavel && data.troca?.confirmada) annulAmbiguousMistake(state.item);'), 'anula só com a confirmação cega');
const fn = app.slice(app.indexOf('    function annulNotebookMiss(item, wrongAt) {'), app.indexOf('    function scheduleAmbiguityAutoCheck() {'));
assert(fn.includes("markAmbiguity(item, 'hidden', { verdict: 'duas_respostas', alsoFits: [], by: 'tutor' })"), 'a questão sai de cena');
assert(fn.includes('active: false') && fn.includes('annulled: true'), 'sai do Caderno de Erros');
assert(fn.includes("kind: 'annul-miss'") && fn.includes('isAmbiguityHidden(item)) return false'), 'desfaz a sequência uma vez só');
console.log('annul_ambiguous_mistake ok');
