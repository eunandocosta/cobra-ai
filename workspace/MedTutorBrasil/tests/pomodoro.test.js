const assert = require('assert');
const fs = require('fs');
const path = require('path');
const rules = require('../web/gamification-rules');

// Pomodoro (2026-12-08): a Pausa premiada é a pausa do fim de cada foco.
const MIN = 60000;
const T0 = Date.UTC(2026, 11, 8, 13, 0, 0);
let n = 0;
const act = (state, action, at, extra = {}) => rules.applyEvent(state, { eventId: `pomo:t:${++n}`, kind: 'pomodoro', action, dayKey: '2026-12-08', ...extra }, at);

// Ligar começa o foco com a duração escolhida (padrão 25 + 5, longa 15 a cada 4).
let r = act(rules.createInitialState(), 'start', T0, { studySeconds: 100 });
assert.deepStrictEqual([r.state.pomodoro.phase, r.state.pomodoro.endsAt - T0, r.state.pomodoro.focusStudyStart], ['focus', 25 * MIN, 100]);
assert.strictEqual(r.award.earnedXp, 0);

// Fim do foco antes da hora não vale; na hora, vai para a pausa.
assert.strictEqual(act(r.state, 'focus-end', T0 + 10 * MIN, { studySeconds: 1600 }).award.ok, false);
r = act(r.state, 'focus-end', T0 + 25 * MIN, { studySeconds: 100 + 20 * 60 });
assert.deepStrictEqual([r.state.pomodoro.phase, r.state.pomodoro.cycle, r.state.pomodoro.focusOk, r.state.pomodoro.long, r.state.pomodoro.focusToday], ['pause', 1, true, false, 1]);
const pauseState = r.state;

// Voltar antes do fim da pausa não dá XP; depois do fim (até 10 min a mais) dá +10 e conta para a moldura.
let early = act(pauseState, 'pause-done', T0 + 27 * MIN);
assert.deepStrictEqual([early.award.ok, early.award.earnedXp, early.state.pomodoro.phase], [false, 0, 'focus']);
let done = act(pauseState, 'pause-done', T0 + 31 * MIN);
const doneId = `pomo:t:${n}`;
assert.deepStrictEqual([done.award.ok, done.award.earnedXp, done.award.momentUp, done.state.moments.pausa, done.state.pomodoro.pausesToday], [true, rules.POMODORO_PAUSE_XP, 'pausa', 1, 1]);
assert.strictEqual(done.state.totalXp, pauseState.totalXp + 10);
assert.strictEqual(act(pauseState, 'pause-done', T0 + 41 * MIN).award.ok, false);

// Foco sem 60% de estudo de verdade: a pausa acontece, mas sem prêmio.
r = act(rules.createInitialState(), 'start', T0, { studySeconds: 0 });
r = act(r.state, 'focus-end', T0 + 25 * MIN, { studySeconds: 5 * 60 });
assert.strictEqual(r.state.pomodoro.focusOk, false);
assert.strictEqual(act(r.state, 'pause-done', T0 + 31 * MIN).award.earnedXp, 0);

// Pular a pausa: segue estudando, sem XP e sem castigo no combo.
const withCombo = { ...pauseState, combo: 7 };
const skipped = act(withCombo, 'skip', T0 + 26 * MIN);
assert.deepStrictEqual([skipped.state.pomodoro.phase, skipped.award.earnedXp, skipped.state.combo], ['focus', 0, 7]);

// 4º foco: pausa longa de 15 min que vale +25, e o ciclo recomeça.
let s = rules.createInitialState();
let t = T0;
s = act(s, 'start', t, { studySeconds: 0 }).state;
for (let i = 1; i <= 4; i += 1) {
  t += 25 * MIN;
  s = act(s, 'focus-end', t, { studySeconds: i * 25 * 60 }).state;
  const pause = s.pomodoro.long ? 15 : 5;
  assert.strictEqual(s.pomodoro.endsAt - t, pause * MIN);
  t += pause * MIN;
  const res = act(s, 'pause-done', t);
  assert.strictEqual(res.award.earnedXp, i === 4 ? rules.POMODORO_LONG_XP : rules.POMODORO_PAUSE_XP);
  s = res.state;
}
assert.deepStrictEqual([s.pomodoro.cycle, s.moments.pausa, s.pomodoro.pausesToday], [0, 4, 4]);

// Opções do aluno (no Hoje): limites seguros e o relógio pausado guarda o que falta.
r = act(rules.createInitialState(), 'settings', T0, { settings: { focusMin: 200, pauseMin: 1, longMin: 20, longEvery: 3, showMinutes: false } });
assert.deepStrictEqual(r.state.pomodoro.settings, { focusMin: 90, pauseMin: 5, longMin: 20, longEvery: 3, showMinutes: false, sound: true });
r = act(r.state, 'start', T0, { settings: rules.POMODORO_PRESETS.curto });
assert.strictEqual(r.state.pomodoro.endsAt - T0, 15 * MIN);
r = act(r.state, 'hold', T0 + 5 * MIN);
assert.strictEqual(r.state.pomodoro.heldMs, 10 * MIN);
assert.strictEqual(act(r.state, 'focus-end', T0 + 16 * MIN).award.ok, false);
r = act(r.state, 'unhold', T0 + 30 * MIN);
assert.deepStrictEqual([r.state.pomodoro.heldMs, r.state.pomodoro.endsAt], [0, T0 + 40 * MIN]);
assert.strictEqual(act(r.state, 'stop', T0 + 31 * MIN).state.pomodoro.phase, 'off');

// Nuvem: o relógio segue a última mudança de qualquer aparelho; contagens nunca voltam.
const a = act(rules.createInitialState(), 'start', T0).state;
const b = act(rules.createInitialState(), 'stop', T0 + MIN).state;
assert.strictEqual(rules.mergeStates(a, b).pomodoro.phase, 'off');
assert.strictEqual(rules.mergeStates(b, a).pomodoro.phase, 'off');
assert.strictEqual(rules.mergeStates(done.state, rules.createInitialState()).moments.pausa, 1);
// Repetir o mesmo evento não dá XP duas vezes.
const again = rules.applyEvent(done.state, { eventId: doneId, kind: 'pomodoro', action: 'pause-done' }, T0 + 31 * MIN);
assert.ok(again.duplicate);

// Convite a cada 30 min de estudo ativo: pausa de mais de 5 min sem responder não conta.
let a2 = rules.advanceActiveStudy(null, T0);
assert.deepStrictEqual([a2.activeMs, a2.due], [0, false]);
let t2 = T0;
for (let i = 0; i < 14; i += 1) { t2 += 2 * MIN; a2 = rules.advanceActiveStudy(a2, t2); }
assert.deepStrictEqual([a2.activeMs, a2.due], [28 * MIN, false]);
t2 += 20 * MIN; a2 = rules.advanceActiveStudy(a2, t2);
assert.deepStrictEqual([a2.activeMs, a2.due], [28 * MIN, false], '20 min parado não conta');
t2 += 2 * MIN; a2 = rules.advanceActiveStudy(a2, t2);
assert.deepStrictEqual([a2.activeMs, a2.due], [0, true], '30 min ativos: convite e recomeça');
t2 += 5 * MIN; a2 = rules.advanceActiveStudy(a2, t2);
assert.strictEqual(a2.activeMs, 5 * MIN, 'exatamente 5 min ainda conta');

// Front: pílula no topo, cartão no Hoje, convite que liga o Pomodoro, sons.
const app = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
for (const name of ['var MedTutorPomodoro', 'function renderPomodoroHomeCard', "kind: 'pomodoro'", 'pomodoroBell', 'pomodoroReady', 'Continuar estudando sem a pausa', 'de estudo ativo completo', 'function trackActiveStudyForPomodoro', 'ACTIVE_STUDY_BONSAI_PARTS', 'activeStudyBonsai', 'estudo-ativo-gongo.mp3']) assert.ok(app.includes(name), name);
assert.ok(!app.includes('Que tal Pomodoro?'), 'o card de 30 min não convida');
assert.ok(require('fs').readFileSync(require('path').join(__dirname, '..', 'web', 'styles.css'), 'utf8').includes('.ab-card.is-tree .ab-trunk'), 'o bonsai cresce no card');
assert.ok(!app.includes('function maybeOfferPremiumPause'), 'convite antigo de 45 min saiu');
const css = fs.readFileSync(path.join(__dirname, '../web/styles.css'), 'utf8');
assert.ok(css.includes('.pm-pill') && css.includes('.pm-home'));
assert.ok(!/\.pm-[a-z-]+[^{]*\{[^}]*#(EF4444|DC2626|F87171|B91C1C)/i.test(css), 'sem vermelho no Pomodoro');
console.log('pomodoro ok');
