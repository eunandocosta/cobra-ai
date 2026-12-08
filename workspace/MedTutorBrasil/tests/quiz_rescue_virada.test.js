const assert = require('assert');
const rules = require('../web/gamification-rules');

let n = 0;
const ev = (outcome, extra = {}) => ({ eventId: `d:quiz:${++n}`, kind: 'quiz', outcome, difficulty: 'iniciante', dayKey: '2026-12-08', ...extra });
const apply = (state, event) => rules.applyEvent(state, event, 1000 + n);

// 7 seguidas, 2 erros: o 2º erro pede o resgate e abre a Virada guardando as 7.
let state = rules.createInitialState();
for (let i = 0; i < 7; i++) state = apply(state, ev('correct')).state;
assert.strictEqual(state.combo, 7);
let r = apply(state, ev('incorrect'));
assert.strictEqual(r.award.rescue, false, 'o 1º erro não traz resgate');
assert.strictEqual(r.state.lostCombo, 7);
r = apply(r.state, ev('incorrect'));
assert.strictEqual(r.award.rescue, true, 'o 2º erro seguido traz o resgate');
assert.deepStrictEqual([r.state.virada.lost, r.state.virada.step, r.state.missStreak], [7, 0, 2]);
state = r.state;

// Resposta rápida não conta nem para a Virada.
r = apply(state, ev('correct', { fast: true }));
assert.strictEqual(r.state.virada.step, 0);
state = r.state;

// 3 acertos: 1/3, 2/3 e a Virada devolve 7 + 3 = 10 seguidas, já com ×2 no 3º.
r = apply(state, ev('correct'));
assert.deepStrictEqual([r.award.viradaStep, r.award.viradaDone, r.state.combo], [1, false, 1]);
r = apply(r.state, ev('correct'));
assert.strictEqual(r.award.viradaStep, 2);
r = apply(r.state, ev('correct'));
assert.deepStrictEqual([r.award.viradaDone, r.award.viradaRestored, r.state.combo, r.state.virada], [true, 7, 10, null]);
assert.strictEqual(r.award.comboMultiplier, 2, 'o acerto da virada já vale o multiplicador recuperado');
assert.strictEqual(r.award.coins, 1, 'a Virada não cria moeda nova');

// Errar durante a Virada cancela; outro resgate só depois de mais 2 erros seguidos.
state = rules.createInitialState();
for (let i = 0; i < 5; i++) state = apply(state, ev('correct')).state;
state = apply(state, ev('incorrect')).state;
state = apply(state, ev('incorrect')).state;
state = apply(state, ev('correct')).state;
r = apply(state, ev('incorrect'));
assert.deepStrictEqual([r.award.viradaLost, r.state.virada, r.award.rescue], [true, null, false]);
r = apply(r.state, ev('incorrect'));
assert.strictEqual(r.award.rescue, true, '2 erros seguidos de novo trazem outro resgate');
assert.strictEqual(r.state.virada, null, 'sequência curta (1) não abre Virada: só o resgate');

// Virada só com 5 ou mais seguidas perdidas (Fernando, 2026-12-08).
for (const [streak, opens] of [[0, false], [1, false], [4, false], [5, true]]) {
  let st = rules.createInitialState();
  for (let i = 0; i < streak; i++) st = apply(st, ev('correct')).state;
  st = apply(st, ev('incorrect')).state;
  const rr = apply(st, ev('incorrect'));
  assert.strictEqual(rr.award.rescue, true, `resgate com ${streak} seguidas`);
  assert.strictEqual(Boolean(rr.state.virada), opens, `Virada com ${streak} seguidas perdidas`);
}
assert.strictEqual(rules.normalizeState({ ...rules.createInitialState(), virada: { lost: 1, step: 0, at: 1 } }).virada, null, 'Virada antiga de 1 seguida some ao carregar');

// 4 erros seguidos: sugere o Tutor e não traz outro resgate.
state = rules.createInitialState();
const flags = [];
for (let i = 0; i < 4; i++) { r = apply(state, ev('incorrect')); state = r.state; flags.push([r.award.rescue, r.award.tutorHint]); }
assert.deepStrictEqual(flags, [[false, false], [true, false], [false, false], [false, true]]);

// Escrever não mexe; a Virada vai para a nuvem e sobrevive ao merge e à normalização.
let base = rules.createInitialState();
for (let i = 0; i < 6; i++) base = rules.applyEvent(base, ev('correct')).state;
const normalized = rules.normalizeState(JSON.parse(JSON.stringify(rules.applyEvent(rules.applyEvent(base, ev('incorrect')).state, ev('incorrect')).state)));
assert.deepStrictEqual(normalized.virada && [normalized.virada.lost, normalized.virada.step], [6, 0]);
const older = { ...rules.createInitialState(), lastActivityAt: 1 };
const merged = rules.mergeStates(older, { ...normalized, lastActivityAt: 99 });
assert.ok(merged.virada && merged.missStreak === 2, 'o aparelho mais recente leva a Virada');

console.log('quiz_rescue_virada: ok');

// Revanche (PR 2): a errada volta sozinha depois dos 2 min, uma vez por questão.
const fs = require('fs');
const app = fs.readFileSync(require('path').join(__dirname, '..', 'web', 'app.js'), 'utf8');
assert.ok(/addToMistakeNotebook\(item, 'quiz'\);\s*scheduleQuizRevanche\(item\);/.test(app), 'o erro do Quiz agenda a revanche');
assert.ok(app.includes('getMistakeRetryRemainingMs(item)) + 1000') && app.includes("insertQuizSessionQuestion(question, activeId, 'revanche')"), 'volta quando os 2 min passam, depois da questão atual');
assert.ok(app.includes('quizRevancheDone.has(id)') && app.includes('!isQuizMistake(question)'), 'uma revanche por questão e só se ainda estiver no Caderno');
console.log('revanche: ok');
assert.ok(app.includes('const QUIZ_REVANCHE_MIN_ANSWERS = 4;') && app.includes('quizAnswerCount - mark < QUIZ_REVANCHE_MIN_ANSWERS') && app.includes('getMistakeRetryRemainingMs(question) > 0 ||'), 'a revanche só volta com 2 min e 4 questões respondidas');
assert.ok(/quizAnsweredThisSession\.set\(String\(qId\), Date\.now\(\)\);\s*countQuizAnswerForRevanche\(qId\);/.test(app), 'cada resposta contada anda a contagem da revanche');
console.log('revanche 2 min + 4 questões: ok');

// Entrada (faixa A + sino) e Nocaute ao vencer a Revanche (2026-12-08).
{
  const won = rules.applyEvent(rules.createInitialState(), { eventId: 'mw-rv', kind: 'mistake-won', sourceKind: 'quiz', questionId: 'q9', outcome: 'correct', revanche: true, difficulty: 'iniciante' });
  assert.strictEqual(won.award.revancheWon, true, 'vencer a Revanche marca revancheWon');
  assert.deepStrictEqual(rules.pickCorrectCelebration(won.award), { effect: 'revanche' }, 'a comemoração da Revanche é o Nocaute');
  const plain = rules.applyEvent(rules.createInitialState(), { eventId: 'mw-x', kind: 'mistake-won', sourceKind: 'quiz', questionId: 'q8', outcome: 'correct', difficulty: 'iniciante' });
  assert.strictEqual(plain.award.revancheWon, false, 'Erro vencido fora da Revanche continua com o personagem');
  assert.ok(app.includes('revanche: mistakeWon && isQuizRevancheInsert(qId)'), 'o acerto da Revanche manda o sinal no evento');
  assert.ok(app.includes("if (pick.effect === 'revanche') return showRevancheKnockout(anchorRect);"), 'o Nocaute é desenhado na vaga da comemoração');
  assert.ok(app.includes('maybePlayQuizRevancheIntro(current);') && app.includes('entry.introShown = true;'), 'a faixa entra uma vez ao chegar na Revanche');
  assert.ok(app.includes("revancheBell: '/assets/audio/gamification/revanche-sino.mp3?v=2'") && app.includes("revancheKo: '/assets/audio/gamification/revanche-nocaute.mp3?v=2'"), 'sons do sino e do nocaute');
  for (const f of ['revanche-sino.mp3', 'revanche-nocaute.mp3']) assert.ok(fs.existsSync(require('path').join(__dirname, '..', 'web', 'assets', 'audio', 'gamification', f)), f);
  console.log('revanche faixa + nocaute: ok');
}

// Revanche e resgate não contam nas 4 questões; entre duas Revanches passam 4 normais.
assert.ok(app.includes('if (id != null && quizSessionInserts.some(entry => entry.id === String(id))) return;'), 'Revanche e resgate não contam');
assert.ok(app.includes('if (quizAnswerCount - quizRevancheLastShownAt < QUIZ_REVANCHE_MIN_ANSWERS) return \'wait\';') && app.includes('quizRevancheLastShownAt = quizAnswerCount;'), 'uma Revanche por vez, com 4 normais entre elas');
console.log('revanche só conta questões normais: ok');
