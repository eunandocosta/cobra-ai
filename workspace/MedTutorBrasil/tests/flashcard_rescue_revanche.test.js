const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Resgate e Revanche no flashcard (Fernando, 2026-12-08: "revisão agendada fica").
console.log('🧪 Iniciando testes do Resgate e da Revanche no flashcard...');
const webDir = path.join(__dirname, '..', 'web');
const app = fs.readFileSync(path.join(webDir, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(webDir, 'styles.css'), 'utf8');
const rules = require('../web/gamification-rules');

function extract(name) {
  const start = app.indexOf(`function ${name}(`);
  assert(start >= 0, `${name} deve existir`);
  let depth = 0;
  const bodyStart = start + app.slice(start).search(/\)\s*\{/);
  for (let i = app.indexOf('{', bodyStart); i < app.length; i++) {
    if (app[i] === '{') depth++;
    if (app[i] === '}' && --depth === 0) return app.slice(start, i + 1);
  }
  throw new Error(`fim de ${name} não encontrado`);
}

const DAY = 86400000;
const now = Date.parse('2026-12-09T12:00:00Z');
const reviewed = (daysAgo, rating) => ({ lastReviewed: new Date(now - daysAgo * DAY).toISOString(), dueDate: new Date(now + 5 * DAY).toISOString(), history: [{ rating }] });
const bank = [
  { id: 'a', conceptName: 'Sífilis', materialId: 'm1', srs: reviewed(1, 1) },            // errado agora
  { id: 'b', conceptName: 'Sífilis', materialId: 'm1', srs: reviewed(3, 3) },            // mesmo conceito
  { id: 'c', conceptName: 'Outro', materialId: 'm1', srs: reviewed(20, 4) },             // mesma aula, antigo
  { id: 'd', conceptName: 'Sífilis', materialId: 'm2', srs: reviewed(2, 2) },            // Difícil: não serve
  { id: 'e', conceptName: 'Sífilis', materialId: 'm1', srs: reviewed(5, 3), notebook: true }, // no Caderno
  { id: 'f', conceptName: 'Sífilis', materialId: 'm1' },                                 // nunca feito
  { id: 'g', conceptName: 'Outro', materialId: 'm9', srs: reviewed(9, 3) }
];
const retry = {};
const ctx = {
  Date, console, Math, Number, String, Array, Set, Map, Infinity,
  currentStudySubject: 'Dermato',
  srsQueueFilter: 'due',
  currentCardIndex: 0,
  QUIZ_RESCUE_RECENT_MS: 10 * 60 * 1000,
  QUIZ_REVANCHE_MIN_ANSWERS: 4,
  sharedQuestionsBank: bank,
  toasts: [],
  document: { getElementById: () => null },
  isInMistakeNotebook: card => Boolean(card?.notebook),
  getMistakeRetryRemainingMs: card => retry[card.id] || 0,
  setTimeout: () => 0,
  clearTimeout: () => {},
  MedTutorGamificationRules: rules,
  MedTutorGamification: { state: {}, previewAward: null, preview() { return this.previewAward; } }
};
ctx.showToast = text => ctx.toasts.push(text);
ctx.getFilteredQuestions = () => bank;
vm.runInNewContext(`
  var flashcardSessionInserts = [];
  var flashcardAnsweredThisSession = new Map();
  var flashcardRevancheTimers = new Map();
  var flashcardRevancheDone = new Set();
  var flashcardRevanchePending = new Map();
  var flashcardAnswerCount = 0;
  var flashcardRevancheLastShownAt = -Infinity;
  var queue = ['a', 'g', 'x', 'y', 'w', 'v'];
  ${['flashcardSessionSubject', 'applyFlashcardSessionInserts', 'flashcardInsertOf', 'insertFlashcardSessionCard', 'currentFlashcardShown',
     'lastFlashcardRating', 'pickFlashcardRescueCandidate', 'handleFlashcardMiss', 'scheduleFlashcardRevanche', 'countFlashcardAnswerForRevanche',
     'tryFlashcardRevanches', 'bringBackFlashcardRevanche', 'questionMaterialKeys', 'normalizeConceptKey'].map(extract).join('\n')}
  function isFlashcardDeckActive() { return true; }
  // Fila "due" de teste: só os ids de queue, mais os cards da sessão.
  function getSrsFilteredList(list) {
    const sorted = list.filter(card => queue.includes(card.id));
    return flashcardSessionInserts.length ? applyFlashcardSessionInserts(sorted, list) : sorted;
  }
  this.api = {
    pick: (missed, opts) => pickFlashcardRescueCandidate(getFilteredQuestions(), missed, opts),
    miss: (item, afterId) => handleFlashcardMiss(item, { eventId: 'e' + Math.random(), kind: 'flashcard' }, afterId),
    list: () => getSrsFilteredList(getFilteredQuestions()).map(card => card.id),
    count: id => countFlashcardAnswerForRevanche(id),
    insertOf: id => flashcardInsertOf(id),
    done: id => { flashcardInsertOf(id).done = true; flashcardSessionInserts = flashcardSessionInserts.filter(entry => !entry.done); },
    pending: () => flashcardRevanchePending.size,
    setQueue: ids => { queue = ids; }
  };
`, ctx);
const api = ctx.api;
bank.push({ id: 'x', srs: reviewed(1, 1) }, { id: 'y', srs: reviewed(1, 1) }, { id: 'w', srs: reviewed(1, 1) }, { id: 'v', srs: reviewed(1, 1) });

// Escolha do Resgate: mesmo conceito e mesma aula, avaliado como Bom ou Fácil, fora do Caderno.
assert.strictEqual(api.pick(bank[0], { now }).id, 'b', 'mesmo conceito e aula vem primeiro');
assert.strictEqual(api.pick(bank[0], { now, exclude: ['b'] }).id, 'c', 'depois a mesma aula');
assert.strictEqual(api.pick({ id: 'z', conceptName: 'Nada' }, { now, exclude: ['b', 'c', 'g'] }), null, 'Difícil, Caderno e card nunca feito não servem');

// 2º erro seguido no card "a" (na tela): o Resgate entra logo depois dele.
ctx.MedTutorGamification.previewAward = { rescue: true, virada: null };
api.miss(bank[0], 'a');
assert.deepStrictEqual(api.list().slice(0, 2), ['a', 'b'], 'o resgate vem logo depois do card errado');
assert.strictEqual(api.insertOf('b').kind, 'rescue');
assert.strictEqual(api.pending(), 1, 'o card errado fica marcado para a Revanche');

// O card errado saiu da fila ao ser avaliado: o resgate fica no lugar dele.
bank[0].notebook = true;
api.setQueue(['g', 'x', 'y', 'w', 'v']);
assert.strictEqual(api.list()[0], 'b');
api.done('b');

// Revanche: precisa de 2 min E 4 cards normais (o próprio card errado conta antes).
ctx.MedTutorGamification.previewAward = { rescue: false };
retry.a = 60000;
api.count('a');
['x', 'y', 'w', 'v'].forEach(id => api.count(id));
assert.strictEqual(api.insertOf('a'), null, 'antes dos 2 min não volta');
retry.a = 0;
ctx.currentCardIndex = 0; // vendo o "g"
api.count('g');
assert.strictEqual(api.insertOf('a')?.kind, 'revanche', 'com 2 min e 4 cards volta');
assert.deepStrictEqual(api.list().slice(0, 2), ['g', 'a'], 'a Revanche entra logo depois do card da tela');
assert(ctx.toasts.some(text => /Revanche/.test(text)));
// Cards de Resgate e Revanche não entram na contagem das 4.
const before = api.pending();
api.count('a');
assert.strictEqual(api.pending(), before);

// Fonte: rating do Resgate não mexe na revisão; vitória da Revanche vira revancheWon.
const rating = extract('applyFlashcardSrsRating');
assert(/if \(!isRescue\) item\.srs = calculateSrsNext/.test(rating), 'o Resgate não muda a revisão agendada');
assert(/flashcard-rescue/.test(rating), 'o Resgate tem id de evento próprio');
assert(/sessionInsert\?\.kind === 'revanche'\) gamificationEvent\.revanche = true/.test(rating));
assert(/flashcardWonByWriting\.delete/.test(rating), 'acerto na escrita depois dos 2 min vira Erro vencido na nota');
const answer = extract('answerFlashcardSrs');
assert(/countFlashcardAnswerForRevanche\(id\)/.test(answer));
assert(/handleFlashcardMiss\(item, event, id\)/.test(answer));
assert(/kind === 'revanche'\) playQuizRevancheIntro/.test(extract('renderFlashcardMomentBanner')), 'faixa e sino quando a Revanche aparece');
assert(/is-rescue/.test(extract('flashcardMomentBannerHtml')) && /is-revanche/.test(extract('flashcardMomentBannerHtml')));
assert(/award\.rescue \|\| !isFlashcardDeckActive/.test(extract('handleFlashcardMomentAward')), 'momento não entra junto com o Resgate');
assert(/session && comboBreak\) handleFlashcardMiss/.test(extract('recordFlashcardMistake')));

// Celebração: o acerto da Revanche no flashcard também é o Nocaute.
assert.strictEqual(rules.pickCorrectCelebration({ revancheWon: true, earnedXp: 20, combo: 1 })?.effect, 'revanche');

// Faixa da Virada no modo foco é azul, não laranja.
assert(/html\.fc-focus #flashcardDeck > \.xp-combo-strip\.is-virada\{[^}]*129,140,248/.test(css));

console.log('✅ Resgate e Revanche no flashcard OK');
