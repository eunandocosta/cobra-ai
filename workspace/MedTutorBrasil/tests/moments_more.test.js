const assert = require('assert');
const fs = require('fs');
const path = require('path');
const rules = require('../web/gamification-rules');
const catalog = require('../web/gamification-frames');

// Os 7 momentos novos (2026-12-08): Chefão, Dourada, Pausa, Reta final,
// Diagnóstico certeiro, Conceito dominado e Escrita de ouro.
let n = 0;
const ev = (outcome, extra = {}) => ({ eventId: `d:quiz:${++n}`, kind: 'quiz', outcome, difficulty: 'iniciante', dayKey: '2026-12-08', ...extra });
const apply = (state, event) => rules.applyEvent(state, event, 1000 + n);
const plain = apply(rules.createInitialState(), ev('correct')).award.earnedXp;

// Chefão: XP ×2, uma vez por aula (lista na nuvem).
let r = apply(rules.createInitialState(), ev('correct', { chefao: true, chefaoKey: 'm009|aula 3' }));
assert.deepStrictEqual([r.award.chefaoWon, r.award.momentUp, r.state.moments.chefao, r.award.earnedXp], [true, 'chefao', 1, plain * 2]);
assert.strictEqual(rules.pickCorrectCelebration(r.award, () => 0.99).effect, 'chefao');
r = apply(r.state, ev('correct', { chefao: true, chefaoKey: 'm009|aula 3' }));
assert.deepStrictEqual([r.award.chefaoWon, r.state.moments.chefao], [false, 1]);
assert.strictEqual(apply(rules.createInitialState(), ev('incorrect', { chefao: true, chefaoKey: 'x' })).state.moments.chefao, 0);

// Dourada: XP ×3 (não soma com a surpresa).
r = apply(rules.createInitialState(), ev('correct', { golden: true, surprise: true }));
assert.deepStrictEqual([r.award.goldenWon, r.state.moments.dourada, r.award.earnedXp], [true, 1, plain * 3]);

// Diagnóstico certeiro: 5 casos clínicos certos seguidos; erro em caso zera; questão sem caso não mexe.
let state = rules.createInitialState();
const wins = [];
const seq = ['c', 'c', 'x', 'c', 'c', 'c', 'n', 'c', 'c', 'c', 'c', 'c', 'c', 'c'];
seq.forEach((kind, i) => {
  r = apply(state, kind === 'n' ? ev('correct') : ev(kind === 'c' ? 'correct' : 'incorrect', { clinical: true }));
  state = r.state;
  if (r.award.diagnosticoWon) wins.push(i);
});
assert.deepStrictEqual([wins, state.moments.diagnostico], [[8, 13], 2]);

// Conceito dominado: uma vez por conceito.
r = apply(rules.createInitialState(), ev('correct', { conceptDone: 'm009|escabiose' }));
r = apply(r.state, ev('correct', { conceptDone: 'm009|escabiose' }));
assert.deepStrictEqual([r.state.moments.conceito, r.state.conceptsDone], [1, ['m009|escabiose']]);

// Escrita de ouro: cada reescrita que ganha XP conta.
r = apply(rules.createInitialState(), { eventId: 'w1', kind: 'writing', dayKey: '2026-12-08' });
assert.deepStrictEqual([r.award.momentUp, r.state.moments.escrita], ['escrita', 1]);

// Reta final: cada meta do dia fechada conta.
r = apply(rules.createInitialState(), { eventId: '2026-12-08:goal-day', kind: 'goal-day', dayKey: '2026-12-08' });
assert.deepStrictEqual([r.award.momentUp, r.state.moments.reta], ['reta', 1]);

// Pausa premiada: só vale entre 5 e 15 min fora, e o mesmo bloco não conta duas vezes.
r = apply(rules.createInitialState(), { eventId: 'pause:3', kind: 'pause-done', awayMs: 4 * 60000 });
assert.deepStrictEqual([r.award.earnedXp, r.state.moments.pausa], [0, 0]);
r = apply(rules.createInitialState(), { eventId: 'pause:3', kind: 'pause-done', awayMs: 20 * 60000 });
assert.strictEqual(r.state.moments.pausa, 0);
r = apply(rules.createInitialState(), { eventId: 'pause:3', kind: 'pause-done', awayMs: 7 * 60000 });
assert.deepStrictEqual([r.award.earnedXp, r.award.momentUp, r.state.moments.pausa], [rules.PAUSE_XP, 'pausa', 1]);
assert.ok(apply(r.state, { eventId: 'pause:3', kind: 'pause-done', awayMs: 7 * 60000 }).duplicate);

// Nuvem: listas de aulas e conceitos se juntam; contagens pelo maior valor.
const merged = rules.mergeStates({ ...rules.createInitialState(), chefaoDone: ['a'], conceptsDone: ['x'], moments: { chefao: 1 } }, { ...rules.createInitialState(), chefaoDone: ['b'], conceptsDone: ['x', 'y'], moments: { chefao: 2, pausa: 1 } });
assert.deepStrictEqual([merged.chefaoDone.sort(), merged.conceptsDone.sort(), merged.moments.chefao, merged.moments.pausa], [['a', 'b'], ['x', 'y'], 2, 1]);

// Flashcard (2026-12-09): os mesmos momentos valem e contam na mesma nuvem.
const fc = (outcome, extra = {}) => ({ eventId: `d:fc:${++n}`, kind: 'flashcard', outcome, difficulty: 'iniciante', dayKey: '2026-12-08', ...extra });
let fstate = rules.createInitialState();
const fdue = [];
for (let i = 0; i < 15; i++) { const res = apply(fstate, i % 2 ? fc('correct') : ev('correct')); fstate = res.state; if (res.award.surpriseDue) fdue.push(i + 1); }
assert.deepStrictEqual(fdue, [15], 'Quiz e flashcard somam para a Surpresa');
r = apply(rules.createInitialState(), fc('correct', { surprise: true }));
assert.deepStrictEqual([r.award.surpriseWon, r.state.moments.surprise], [true, 1]);
r = apply(r.state, fc('correct', { lembra: true, golden: true, chefao: true, chefaoKey: 'm009|aula 2', conceptDone: 'm009|x' }));
assert.deepStrictEqual([r.state.moments.lembra, r.state.moments.dourada, r.state.moments.chefao, r.state.moments.conceito], [1, 1, 1, 1]);
fstate = { ...rules.createInitialState(), clinicalStreak: 4 };
r = apply(fstate, fc('correct', { clinical: true }));
assert.strictEqual(r.award.diagnosticoWon, true);
assert.strictEqual(apply(rules.createInitialState(), fc('incorrect', { surprise: true })).state.moments.surprise, 0);
// Molduras liberadas: 10 chefões abrem o Bronze; 50 pausas, o primeiro da pausa.
const metrics = catalog.metricsFromProgress({}, { moments: { chefao: 10, pausa: 50, escrita: 49 } });
const unlocked = catalog.collectNewUnlocks({}, metrics, new Date('2026-12-08T12:00:00Z')).newlyUnlocked.filter(id => id.startsWith('momento-'));
assert.deepStrictEqual(unlocked.sort(), ['momento-chefao-1', 'momento-pausa-1']);

// App: ligações dos momentos.
const web = path.join(__dirname, '..', 'web');
const app = fs.readFileSync(path.join(web, 'app.js'), 'utf8');
for (const name of ['function handleFlashcardMomentAward', 'decorateFlashcardMomentEvent(gamificationEvent, item, rating)', 'renderFlashcardMomentBanner(item)', 'applyFlashcardSessionInserts(sorted, list)', 'function tryQuizChefao', 'maybePlayQuizChefaoIntro(current)', 'function isQuizGoldenQuestion', 'golden: goldenHit', 'event.clinical = true', 'event.conceptDone = conceptKey', 'function showActiveStudyBonsai', "kind: 'pomodoro', action", 'Reta final', "pick.effect === 'dourada'", 'chefao: `Por vencer']) assert.ok(app.includes(name), name);
assert.ok(fs.readFileSync(path.join(web, 'index.html'), 'utf8').includes('id="fcMomentBanner"'), 'faixa do momento no flashcard');
const css = fs.readFileSync(path.join(web, 'styles.css'), 'utf8');
for (const cls of ['.qz-session-banner.is-chefao{', '.qz-session-banner.is-dourada{', '.sq-win.is-diagnostico', '.sq-win.is-conceito', '.pp-full{']) assert.ok(css.includes(cls), cls);
assert.ok(!/(is-chefao|is-dourada|is-diagnostico|is-conceito|is-pausa|\.pp-)[^{]*\{[^}]*#(EF4444|DC2626|B91C1C|F87171)/i.test(css), 'sem vermelho');

// Sorteio da dourada: fixo por dia e por questão, ~1 em 40.
const start = app.indexOf('function quizMomentHash');
const hash = new Function(`${app.slice(start, app.indexOf('function isQuizGoldenQuestion', start))}; return quizMomentHash;`)();
let hits = 0;
for (let i = 0; i < 4000; i++) if (hash(`2026-12-08|q${i}`) % rules.GOLDEN_ONE_IN === 0) hits++;
assert.ok(hits > 60 && hits < 140, `douradas: ${hits}`);

console.log('moments_more: ok');
