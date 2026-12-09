const assert = require('assert');
const fs = require('fs');
const path = require('path');
const rules = require('../web/gamification-rules');

let n = 0;
const ev = (outcome, extra = {}) => ({ eventId: `d:quiz:${++n}`, kind: 'quiz', outcome, difficulty: 'iniciante', dayKey: '2026-12-08', ...extra });
const apply = (state, event) => rules.applyEvent(state, event, 1000 + n);

// 15 respostas de Quiz (certas ou erradas) pedem a surpresa e zeram a contagem.
let state = rules.createInitialState();
const due = [];
for (let i = 0; i < 15; i++) { const r = apply(state, ev(i % 4 === 0 ? 'incorrect' : 'correct')); state = r.state; due.push(r.award.surpriseDue); }
assert.deepStrictEqual(due.map((d, i) => d ? i + 1 : 0).filter(Boolean), [15], 'surpresa na 15ª resposta');
assert.deepStrictEqual([state.surprise.answers, state.surprise.count], [0, 1]);

// Resposta rápida, prova e escrita não contam; o flashcard conta (2026-12-09).
state = rules.createInitialState();
state = apply(state, ev('correct', { fast: true })).state;
state = apply(state, ev('correct', { noSurprise: true })).state;
state = apply(state, { eventId: `w:${++n}`, kind: 'writing', dayKey: '2026-12-08' }).state;
state = apply(state, { eventId: `f:${++n}`, kind: 'flashcard', outcome: 'correct', difficulty: 'iniciante', dayKey: '2026-12-08' }).state;
assert.strictEqual(state.surprise.answers, 1);

// 30 min de estudo desde a última surpresa: a próxima questão do Quiz já é a vez.
state = rules.createInitialState();
state = apply(state, ev('correct')).state; // marca o início
state = rules.applyStudyTimeProgress(state, 'sessao-teste-1', 30 * 60, 5000).state;
let r = apply(state, ev('correct'));
assert.strictEqual(r.award.surpriseDue, true, '30 min de estudo trazem a surpresa');
assert.strictEqual(r.state.surprise.answers, 0);
r = apply(r.state, ev('correct'));
assert.strictEqual(r.award.surpriseDue, false, 'depois zera: não repete na seguinte');

// Acertar a surpresa vale XP ×2 (moedas iguais) e pede o efeito próprio; errar não ganha nada.
const plain = apply(rules.createInitialState(), ev('correct')).award;
const won = apply(rules.createInitialState(), ev('correct', { surprise: true })).award;
assert.strictEqual(won.surpriseWon, true);
assert.strictEqual(won.earnedXp, plain.earnedXp * rules.SURPRISE_XP_MULTIPLIER);
assert.strictEqual(won.coins, plain.coins, 'sem moeda nova');
assert.deepStrictEqual(rules.pickCorrectCelebration(won, () => 0.99), { effect: 'surprise' });
const lost = apply(rules.createInitialState(), ev('incorrect', { surprise: true })).award;
assert.deepStrictEqual([lost.surpriseWon, lost.earnedXp], [false, 0]);

// A contagem vai para a nuvem e sobrevive ao merge (o mais recente leva; o total nunca volta).
const saved = rules.normalizeState(JSON.parse(JSON.stringify({ ...state, surprise: { answers: 7, studyMark: 120, count: 3 }, lastActivityAt: 99 })));
assert.deepStrictEqual(saved.surprise, { answers: 7, studyMark: 120, count: 3 });
const merged = rules.mergeStates({ ...rules.createInitialState(), surprise: { answers: 2, studyMark: 0, count: 5 }, lastActivityAt: 1 }, saved);
assert.deepStrictEqual(merged.surprise, { answers: 7, studyMark: 120, count: 5 });

// App: entrada da carta, aviso, efeito, sons e versão do cache.
const web = path.join(__dirname, '..', 'web');
const app = fs.readFileSync(path.join(web, 'app.js'), 'utf8');
for (const name of ['pickQuizSurpriseCandidate', 'tryQuizSurprise', 'playQuizSurpriseIntro', 'showSurpriseWin', 'maybePlayQuizSurpriseIntro(current)', "entry.kind === 'surprise'", "pick.effect === 'surprise'", 'surprise: isQuizSurpriseInsert(qId)']) assert.ok(app.includes(name), name);
for (const f of ['surpresa-carta.mp3', 'surpresa-vencida.mp3']) {
  assert.ok(app.includes(`/assets/audio/gamification/${f}`), f);
  assert.ok(fs.existsSync(path.join(web, 'assets', 'audio', 'gamification', f)), f);
}
const css = fs.readFileSync(path.join(web, 'styles.css'), 'utf8');
assert.ok(/\.qz-session-banner\.is-surprise\{[^}]*#F59E0B/.test(css) && css.includes('.sq-full{') && css.includes('.sq-win-stamp{'), 'estilos da surpresa');
assert.ok(!/is-surprise\{[^}]*#(EF4444|DC2626|B91C1C)/i.test(css), 'nunca vermelho');

// Sorteio: mesma disciplina, fora do Caderno, da fila à frente e do visto há pouco; pesa a aula vista há mais tempo.
const start = app.indexOf('function pickQuizSurpriseCandidate');
const body = app.slice(start, app.indexOf('function isQuizSurpriseInsert', start));
const sandbox = new Function('ctx', `const { currentStudySubject, quizSessionInserts, quizAnsweredThisSession, QUIZ_RESCUE_RECENT_MS, resolveQuizCorrectIndex, isSameCurriculumSubject, isQuizMistake, lastAnsweredDayOf, daysBetweenKeys, getLocalDateKey } = ctx; ${body}; return pickQuizSurpriseCandidate;`);
const daysBetweenKeys = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const lastAnsweredDayOf = q => q.day || '';
const pick = sandbox({ currentStudySubject: 'M009', quizSessionInserts: [], quizAnsweredThisSession: new Map([['recent', Date.now()]]), QUIZ_RESCUE_RECENT_MS: 600000, resolveQuizCorrectIndex: () => 0, isSameCurriculumSubject: (a, b) => a === b, isQuizMistake: q => q.mistake === true, lastAnsweredDayOf, daysBetweenKeys, getLocalDateKey: () => '2026-12-08' });
const q = (id, extra = {}) => ({ id, subject: 'M009', quizOptions: ['a', 'b'], ...extra });
const bank = [q('outra', { subject: 'M007' }), q('caderno', { mistake: true }), q('recent'), q('frente'), q('hoje', { day: '2026-12-08' }), q('velha', { day: '2026-11-08' }), q('ontem', { day: '2026-12-07' })];
const picks = new Set([0, 0.2, 0.5, 0.8, 0.999].map(x => pick(bank, q('atual'), { exclude: ['frente'], random: () => x, answeredAt: new Map([['recent', Date.now()]]) }).id));
assert.ok([...picks].every(id => ['velha', 'ontem'].includes(id)), `só as permitidas: ${[...picks]}`);
assert.strictEqual(pick(bank, q('atual'), { exclude: ['frente'], random: () => 0.9, answeredAt: new Map() }).id, 'velha', 'a vista há mais tempo pesa mais');
assert.strictEqual(pick([q('hoje', { day: '2026-12-08' })], q('atual'), { random: () => 0.5, answeredAt: new Map() }).id, 'hoje', 'sem outra, vale a respondida hoje (fora dos 10 min)');

const sw = fs.readFileSync(path.join(web, 'service-worker.js'), 'utf8');
const html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
const appVersion = (html.match(/\/app\.min\.js\?v=([\w-]+)/) || [])[1];
assert.ok(appVersion && sw.includes(`/app.min.js?v=${appVersion}`), 'versão do app igual no SW e no index');
assert.ok(/medtutor-static-v(\d+)/.test(sw) && Number(sw.match(/medtutor-static-v(\d+)/)[1]) >= 362, 'SW v360+');

console.log('quiz_surprise: ok');
