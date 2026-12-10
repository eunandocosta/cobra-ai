const assert = require('assert');
const fs = require('fs');
const path = require('path');
const rules = require('../web/gamification-rules');
const catalog = require('../web/gamification-frames');

let n = 0;
const ev = (outcome, extra = {}) => ({ eventId: `d:quiz:${++n}`, kind: 'quiz', outcome, difficulty: 'iniciante', dayKey: '2026-12-08', ...extra });
const apply = (state, event) => rules.applyEvent(state, event, 1000 + n);

// "Lembra dessa?" a cada 10 questões do Quiz; prova, rápida e a própria Lembra não contam.
let state = rules.createInitialState();
const due = [];
for (let i = 0; i < 20; i++) { const r = apply(state, ev('correct')); state = r.state; if (r.award.lembraDue) due.push(i + 1); }
assert.deepStrictEqual(due, [10, 20]);
state = apply(state, ev('correct', { fast: true })).state;
state = apply(state, ev('correct', { noSurprise: true })).state;
state = apply(state, ev('correct', { lembra: true })).state;
assert.strictEqual(state.lembraAnswers, 0);

// Cada momento vencido conta uma vez (Surpresa, Lembra, Revanche, Virada); errar não conta.
state = rules.createInitialState();
let r = apply(state, ev('correct', { surprise: true }));
assert.deepStrictEqual([r.award.momentUp, r.state.moments.surprise], ['surprise', 1]);
r = apply(r.state, ev('correct', { lembra: true }));
assert.deepStrictEqual([r.award.momentUp, r.award.lembraWon, r.state.moments.lembra], ['lembra', true, 1]);
assert.strictEqual(r.award.earnedXp > 0 && rules.pickCorrectCelebration(r.award, () => 0.99).effect, 'lembra');
r = apply(r.state, { eventId: 'mw1', kind: 'mistake-won', sourceKind: 'quiz', outcome: 'correct', revanche: true, difficulty: 'iniciante', dayKey: '2026-12-08' });
assert.deepStrictEqual([r.award.momentUp, r.state.moments.revanche], ['revanche', 1]);
for (let i = 0; i < 5; i++) r = apply(r.state, ev('correct')); // a Virada só vale com 5+ seguidas perdidas
r = apply(r.state, ev('incorrect', { lembra: true }));
assert.deepStrictEqual([r.award.momentUp, r.state.moments.lembra], ['', 1]);
state = r.state;
state = apply(state, ev('incorrect')).state; // 2º erro seguido abre a Virada
for (let i = 0; i < 3; i++) { r = apply(state, ev('correct')); state = r.state; }
assert.deepStrictEqual([r.award.viradaDone, r.award.momentUp, state.moments.virada], [true, 'virada', 1]);

// Nuvem: contagens sobem pelo maior valor e o aparelho com mais avisa a sincronização.
const merged = rules.mergeStates({ ...rules.createInitialState(), moments: { surprise: 7, virada: 1 } }, { ...rules.createInitialState(), moments: { surprise: 3, virada: 4, lembra: 2 } });
assert.deepStrictEqual([merged.moments.surprise, merged.moments.virada, merged.moments.revanche, merged.moments.lembra], [7, 4, 0, 2]);
assert.ok(rules.hasProgressBeyond({ moments: { revanche: 1 } }, {}));

// Molduras: 11 momentos × 6 marcos (50 a 2000; Chefão e Dourada de 10 a 500), liberadas pela contagem.
const defs = catalog.getDefinitions().filter(item => item.family === 'momentos');
assert.strictEqual(defs.length, 66);
assert.deepStrictEqual([...new Set(defs.map(item => item.moment))], ['surprise', 'virada', 'revanche', 'lembra', 'chefao', 'dourada', 'pausa', 'reta', 'diagnostico', 'conceito', 'escrita']);
assert.deepStrictEqual(defs.filter(item => item.moment === 'chefao').map(item => item.rule.min), [10, 25, 50, 100, 250, 500]);
assert.deepStrictEqual(defs.filter(item => item.moment === 'virada').map(item => item.rule.min), [50, 100, 250, 500, 1000, 2000]);
assert.ok(catalog.FAMILIES.some(family => family.id === 'momentos'));
const metrics = catalog.metricsFromProgress({}, { moments: { surprise: 120, revanche: 49 } });
const unlocked = catalog.collectNewUnlocks({}, metrics, new Date('2026-12-08T12:00:00Z')).newlyUnlocked.filter(id => id.startsWith('momento-'));
assert.deepStrictEqual(unlocked, ['momento-surprise-1', 'momento-surprise-2']);
assert.ok(/Vença 250 questões surpresa\. Você tem 120/.test(catalog.evaluate(catalog.getDefinition('momento-surprise-3'), metrics).requirement));
for (const item of defs) {
  const svg = catalog.buildSvg(item.id);
  assert.ok(svg.includes('pf-metal'), item.id);
  assert.strictEqual((svg.match(/<g\b/g) || []).length, (svg.match(/<\/g>/g) || []).length, `${item.id}: grupos`);
}
assert.ok(catalog.buildSvg('momento-lembra-6').includes('#c9a7ff'), '2000 é Prisma');

// App: Lembra dessa? no Quiz, contagem das molduras, sons e versões.
const web = path.join(__dirname, '..', 'web');
const app = fs.readFileSync(path.join(web, 'app.js'), 'utf8');
for (const name of ['pickQuizLembraCandidate', 'tryQuizLembra', 'maybePlayQuizLembraIntro(current)', "entry.kind === 'lembra'", "pick.effect === 'lembra'", 'lembra: isQuizLembraInsert(qId)', 'moments: { ...(MedTutorGamification.state.moments', 'if (award.momentUp) setTimeout']) assert.ok(app.includes(name), name);
assert.ok(fs.existsSync(path.join(web, 'assets', 'audio', 'gamification', 'lembra-relogio.mp3')));
const css = fs.readFileSync(path.join(web, 'styles.css'), 'utf8');
assert.ok(css.includes('.qz-session-banner.is-lembra{') && !/is-lembra[^{]*\{[^}]*#(EF4444|DC2626|B91C1C)/i.test(css));
const html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(web, 'service-worker.js'), 'utf8');
assert.ok(html.includes('/gamification-frames.js?v=20261210-colecoes-dominio-v1') && sw.includes('/gamification-frames.js?v=20261210-colecoes-dominio-v1'));

// Sorteio do Lembra: só acertadas há 7+ dias, da disciplina, fora do Caderno e da fila à frente.
const start = app.indexOf('function pickQuizLembraCandidate');
const body = app.slice(start, app.indexOf('function isQuizLembraInsert', start));
const make = new Function('ctx', `const { currentStudySubject, quizSessionInserts, quizAnsweredThisSession, QUIZ_RESCUE_RECENT_MS, resolveQuizCorrectIndex, isSameCurriculumSubject, isQuizMistake, lastCorrectDayOf, daysBetweenKeys, getLocalDateKey, MedTutorGamificationRules } = ctx; ${body}; return pickQuizLembraCandidate;`);
const pick = make({ currentStudySubject: 'M009', quizSessionInserts: [], quizAnsweredThisSession: new Map(), QUIZ_RESCUE_RECENT_MS: 600000, resolveQuizCorrectIndex: () => 0, isSameCurriculumSubject: (a, b) => a === b, isQuizMistake: q => q.mistake === true, lastCorrectDayOf: q => q.day || '', daysBetweenKeys: (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000), getLocalDateKey: () => '2026-12-08', MedTutorGamificationRules: rules });
const q = (id, extra = {}) => ({ id, subject: 'M009', quizOptions: ['a', 'b'], quizStats: { lastStatus: 'correct' }, ...extra });
const bank = [q('recente', { day: '2026-12-05' }), q('errada', { day: '2026-11-01', quizStats: { lastStatus: 'incorrect' } }), q('caderno', { day: '2026-11-01', mistake: true }), q('outra', { day: '2026-11-01', subject: 'M007' }), q('frente', { day: '2026-11-01' }), q('boa', { day: '2026-11-20' })];
assert.strictEqual(pick(bank, q('atual'), { exclude: ['frente'], random: () => 0.5, answeredAt: new Map() }).id, 'boa');
assert.strictEqual(pick([q('recente', { day: '2026-12-05' })], q('atual'), { random: () => 0.5, answeredAt: new Map() }), null);

console.log('moment_frames: ok');
