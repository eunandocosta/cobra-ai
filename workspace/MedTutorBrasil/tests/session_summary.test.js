// Tela de fim de sessão (2026-12-09): placar da sessão, aulas com erro e os
// ganchos no app (erro, acerto, fim da fila do flashcard e "Concluir" no Quiz).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createSession, recordAnswer, summarize, headline } = require('../web/session-summary.js');
const read = file => fs.readFileSync(path.join(__dirname, '..', 'web', file), 'utf8');
const app = read('app.js');
const html = read('index.html');
const sw = read('service-worker.js');
const css = read('session-summary.css');

// 1. Placar: vale a primeira resposta; o que falta refazer vale a última.
let session = createSession(1000);
recordAnswer(session, { id: 'a', mode: 'quiz', correct: false, topic: 'Hemostasia' });
recordAnswer(session, { id: 'b', mode: 'quiz', correct: true, topic: 'Hemostasia' });
recordAnswer(session, { id: 'c', mode: 'quiz', correct: false, topic: 'Anemias' });
recordAnswer(session, { id: 'd', mode: 'quiz', correct: false, topic: 'Anemias' });
recordAnswer(session, { id: 'e', mode: 'flashcard', correct: false, topic: 'Linfomas' });
recordAnswer(session, { id: 'a', mode: 'quiz', correct: true, topic: 'Hemostasia' }); // refez e acertou
let quiz = summarize(session, 'quiz');
assert.deepStrictEqual([quiz.answered, quiz.correct, quiz.wrong, quiz.accuracy], [4, 1, 3, 25]);
assert.deepStrictEqual(quiz.pendingIds, ['c', 'd'], 'a que foi refeita e acertada sai do que falta');
assert.deepStrictEqual(quiz.topics.map(topic => [topic.name, topic.wrong, topic.total]), [['Anemias', 2, 2], ['Hemostasia', 1, 2]], 'aulas com mais erros primeiro');
console.log('  [PASS] Placar pela primeira resposta e pendências pela última');

// 2. Quiz e Flashcard não se misturam.
const fc = summarize(session, 'fc');
assert.deepStrictEqual([fc.answered, fc.wrong, fc.pendingIds], [1, 1, ['e']]);
assert.strictEqual(summarize(createSession(), 'quiz').answered, 0);
console.log('  [PASS] Quiz e Flashcard têm resumos separados');

// 3. Erro anulado ("Não concordo" aceito) não entra na conta.
quiz = summarize(session, 'quiz', { isAnnulled: id => id === 'c' });
assert.deepStrictEqual([quiz.answered, quiz.wrong, quiz.pendingIds], [3, 2, ['d']]);
console.log('  [PASS] Erro anulado sai do resumo');

assert.strictEqual(headline({ answered: 3, wrong: 0, accuracy: 100 }), 'Sessão concluída sem erros');
assert.strictEqual(headline({ answered: 3, wrong: 2, accuracy: 33 }), 'Sessão concluída');

// 4. Ganchos no app.
const add = app.slice(app.indexOf('function addToMistakeNotebook'), app.indexOf('function getMistakeRetryRemainingMs'));
assert.ok(add.includes('StudySessionSummary.record(question, false, source)'), 'todo erro entra na sessão');
const ok = app.slice(app.indexOf('function registerMistakeNotebookCorrect'), app.indexOf('var pvpBattleState'));
assert.ok(ok.indexOf('StudySessionSummary.record(question, true') < ok.indexOf('if (!isInMistakeNotebook(question)) return null;'), 'todo acerto entra na sessão, mesmo fora do Caderno');
assert.strictEqual((app.match(/registerMistakeNotebookCorrect\(item, undefined, '(quiz|flashcard)'\)/g) || []).length, 4, 'as quatro chamadas dizem se é Quiz ou Flashcard');
assert.ok(/if \(list\.length === 0\) \{\s*\/\/[^\n]*\n\s*if \(typeof StudySessionSummary !== 'undefined'\) StudySessionSummary\.autoOpen\('fc'\);/.test(app), 'fila vazia do flashcard abre o resumo');
const nav = app.slice(app.indexOf('function quizCarouselCanFinish'), app.indexOf('// Leva o carrossel até uma questão específica'));
assert.ok(nav.includes("StudySessionSummary.open('quiz')") && nav.includes("'Concluir'") && nav.includes('button.disabled = last && !finish'), 'última questão do Quiz conclui a sessão');
assert.ok(nav.includes('function redoQuizSessionMistakes') && nav.includes("setQuizProgressFilter('not_mastered')"), 'refazer só as erradas da sessão');
console.log('  [PASS] Ganchos de erro, acerto, fim da fila e Concluir');

// 5. Arquivos servidos, em cache, sem emoji e só com tokens.
const version = (html.match(/session-summary\.js\?v=([\w-]+)/) || [])[1];
assert.ok(version && html.includes(`/session-summary.css?v=${version}`), 'index.html carrega js e css');
assert.ok(sw.includes(`/session-summary.js?v=${version}`) && sw.includes(`/session-summary.css?v=${version}`), 'service worker guarda os dois');
assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), 'o css usa só tokens, sem cor fixa');
assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(read('session-summary.js')), 'sem emoji na tela');
console.log('  [PASS] Arquivos em cache, sem cor fixa e sem emoji');

// 6. Meta da sessão: sugerida pelo app (padrão), questões ou tempo ativo.
const S = require('../web/session-summary.js');
assert.deepStrictEqual(S.normalizeGoal(null), { type: 'auto', questions: 20, minutes: 60 }, 'sem escolha, vale a sugerida pelo app');
assert.deepStrictEqual(S.normalizeGoal({ type: 'x', questions: 7, minutes: 5 }), { type: 'auto', questions: 20, minutes: 60 });
assert.strictEqual(S.suggestGoal({ dailyGoal: 20, dailyDone: 0 }).target, 20);
assert.strictEqual(S.suggestGoal({ dailyGoal: 20, dailyDone: 6 }).target, 14, 'sugere o que falta para a meta do dia');
assert.strictEqual(S.suggestGoal({ dailyGoal: 100, dailyDone: 0 }).target, 20, 'no máximo 20 por sessão');
assert.strictEqual(S.suggestGoal({ dailyGoal: 20, dailyDone: 35 }).target, 10, 'no mínimo 10, mesmo com a meta do dia batida');
assert.strictEqual(S.suggestGoal().target, 20);
assert.deepStrictEqual(S.resolveGoal({ type: 'questions', questions: 30 }, {}), { type: 'questions', target: 30, auto: false });
assert.deepStrictEqual(S.resolveGoal({ type: 'time', minutes: 90 }, {}), { type: 'time', target: 90, auto: false });
assert.deepStrictEqual([S.formatMinutes(30), S.formatMinutes(60), S.formatMinutes(90), S.formatMinutes(120)], ['30 min', '1 h', '1 h 30', '2 h']);
let goalSession = createSession(0);
for (let i = 0; i < 10; i++) recordAnswer(goalSession, { id: `q${i}`, mode: i % 2 ? 'quiz' : 'flashcard', correct: true }, 1000 + i * 60000);
recordAnswer(goalSession, { id: 'q0', mode: 'flashcard', correct: true }, 1000 + 9 * 60000 + 1000); // repetida não conta duas vezes
let state = S.goalProgress(goalSession, { type: 'questions', target: 10 });
assert.deepStrictEqual([state.value, state.reached, state.text], [10, true, '10 de 10 questões'], 'Quiz e flashcard contam juntos');
assert.strictEqual(S.goalProgress(goalSession, { type: 'questions', target: 20 }).reached, false);
assert.strictEqual(state.activeMinutes, 9, 'tempo ativo soma os intervalos entre respostas');
recordAnswer(goalSession, { id: 'q20', mode: 'quiz', correct: true }, 1000 + 9 * 60000 + 1000 + 6 * 60000); // 6 min parado
assert.strictEqual(S.goalProgress(goalSession, { type: 'time', target: 30 }).activeMinutes, 9, 'mais de 5 min sem responder não conta');
goalSession.activeMs = 30 * 60000;
state = S.goalProgress(goalSession, { type: 'time', target: 30 });
assert.deepStrictEqual([state.reached, state.text], [true, '30 min de 30 min de estudo ativo']);
assert.strictEqual(headline({ answered: 10, wrong: 2 }, true), 'Meta da sessão cumprida');
assert.strictEqual(headline({ answered: 10, wrong: 0 }, true), 'Meta da sessão cumprida sem erros');
const summaryJs = read('session-summary.js');
assert.ok(summaryJs.includes("typeChip('auto', 'Sugerida pelo app')") && summaryJs.includes("typeChip('questions', 'Questões')") && summaryJs.includes("typeChip('time', 'Tempo ativo')"), 'as três opções básicas ficam no Hoje');
const goalCardFn = app.slice(app.indexOf('function renderDailyGoalCard'), app.indexOf('// A meta do dia mora dentro do botão Continuar.'));
assert.ok(goalCardFn.includes('StudySessionSummary.renderHomeCard()'), 'o Hoje desenha o cartão da meta da sessão');
console.log('  [PASS] Meta da sessão: sugerida, questões e tempo ativo');

// 7. Faixa de meta cumprida com confetes e aplausos.
assert.ok(summaryJs.includes('session-goal-banner') && summaryJs.includes('throwConfetti(level);') && summaryJs.includes('playApplause();'), 'a faixa solta confetes e aplausos');
assert.ok(summaryJs.includes("sounds()?.play('sessionGoalApplause')") && summaryJs.includes("getAudio('sessionGoalApplause')?.load()"), 'o aplauso passa pela chave de sons e é carregado antes');
assert.ok(app.includes("sessionGoalApplause: '/assets/audio/gamification/meta-sessao-aplausos.mp3'"), 'som cadastrado no app');
const applause = path.join(__dirname, '..', 'web', 'assets', 'audio', 'gamification', 'meta-sessao-aplausos.mp3');
assert.ok(fs.existsSync(applause) && fs.statSync(applause).size < 80000, 'aplauso leve');
assert.ok(css.includes('.session-goal-confetti') && /prefers-reduced-motion: reduce\) \{[^}]*\}[^}]*\.session-goal-confetti \{ display: none; \}/.test(css), 'sem confete para quem pede menos movimento');
assert.ok(summaryJs.includes('throwRibbon(level);') && summaryJs.includes('session-goal-ribbon-band') && css.includes('.session-goal-ribbon { position: fixed;') && css.includes('pointer-events: none'), 'a faixa atravessa a tela sem bloquear o toque');
assert.ok(fs.readFileSync(path.join(path.dirname(applause), 'CREDITOS.md'), 'utf8').includes('CC0'), 'aplauso é gravação real com licença livre e crédito');
console.log('  [PASS] Faixa de meta cumprida com confetes e aplausos');

// 8. Supermeta (meta × 2) e hipermeta (supermeta × 4 = meta × 8).
{
  const L = require('../web/session-summary.js');
  const sess = L.createSession(0);
  for (let i = 0; i < 20; i++) L.recordAnswer(sess, { id: `s${i}`, mode: 'quiz', correct: true }, 1000 + i * 1000);
  let p = L.goalProgress(sess, { type: 'questions', target: 10 });
  assert.deepStrictEqual(p.levels.map(step => step.target), [10, 20, 80], 'meta, supermeta = ×2, hipermeta = ×8');
  assert.deepStrictEqual([p.level, p.next.key, p.remaining, p.nextText], [2, 'hiper', 60, 'Hipermeta em mais 60 questões']);
  assert.strictEqual(p.text, '10 de 10 questões', 'a linha da meta continua igual');
  for (let i = 20; i < 80; i++) L.recordAnswer(sess, { id: `s${i}`, mode: 'quiz', correct: true }, 30000 + i * 1000);
  p = L.goalProgress(sess, { type: 'questions', target: 10 });
  assert.deepStrictEqual([p.level, p.next], [3, null]);
  assert.deepStrictEqual(L.goalLevels({ type: 'time', target: 30 }).map(step => step.target), [30, 60, 240], 'tempo ativo também tem os três degraus');
  assert.strictEqual(L.headline({ answered: 20, wrong: 1 }, 2), 'Supermeta da sessão cumprida');
  assert.strictEqual(L.headline({ answered: 80, wrong: 0 }, 3), 'Hipermeta da sessão cumprida sem erros');
  assert.ok(summaryJs.includes('throwFireworks(level)') && summaryJs.includes('playLevelSounds(level)'), 'cada degrau tem a sua comemoração');
  console.log('  [PASS] Supermeta e hipermeta');
}

// 9. A sessão não zera ao recarregar nem ao trocar de aparelho (2026-12-10).
{
  const L = require('../web/session-summary.js');
  const R = require('../web/gamification-rules.js');
  const vm = require('vm');
  const sess = L.createSession(1000);
  for (let i = 0; i < 12; i++) L.recordAnswer(sess, { id: `q${i}`, mode: i % 3 ? 'quiz' : 'fc', correct: i % 4 !== 0, topic: 'Pele', subject: 'Derma' }, 2000 + i * 30000);
  sess.goal = { type: 'questions', target: 10, auto: true }; sess.goalReachedAt = 300000; sess.goalLevel = 1; sess.startXp = 50;
  const snap = L.toSnapshot(sess);
  assert.ok(snap.e.every(item => !Array.isArray(item)), 'cada resposta é um mapa (Firestore não aceita lista dentro de lista)');
  const back = L.fromSnapshot(JSON.parse(JSON.stringify(R.normalizeStudySession(snap))));
  assert.deepStrictEqual(L.summarize(back, 'quiz'), L.summarize(sess, 'quiz'), 'o placar volta igual');
  assert.deepStrictEqual([back.goalLevel, back.goalReachedAt, back.startXp, back.activeMs, back.startedAt], [1, 300000, 50, sess.activeMs, 1000]);

  const now = sess.lastAt + 60000;
  const boot = L.createSession(now); boot.lastAt = 0;
  assert.ok(L.adoptSession(boot, snap, now), 'aba nova (recarregou) pega a sessão guardada');
  assert.strictEqual(L.adoptSession(boot, snap, sess.lastAt + L.SESSION_IDLE_MS + 1), null, 'mais de 60 min parada: começa outra');
  assert.strictEqual(L.adoptSession(sess, snap, now), null, 'a da aba não é trocada por uma igual');
  // Mesma sessão, outro aparelho respondeu depois: junta as respostas.
  const other = L.fromSnapshot(snap);
  L.recordAnswer(other, { id: 'x1', mode: 'quiz', correct: true }, sess.lastAt + 5000);
  const mine = L.fromSnapshot(snap);
  L.recordAnswer(mine, { id: 'y1', mode: 'quiz', correct: true }, sess.lastAt + 3000);
  const joined = L.adoptSession(mine, L.toSnapshot(other), sess.lastAt + 6000);
  assert.ok(joined.entries.has('quiz:x1') && joined.entries.has('quiz:y1'), 'respostas dos dois aparelhos');

  // Regras da nuvem: a sessão mais nova vence a junção, e o aparelho à frente sobe.
  const older = R.normalizeState({ studySession: snap });
  const newer = R.normalizeState({ studySession: L.toSnapshot(other) });
  assert.strictEqual(R.mergeStates(older, newer).studySession.lastAt, other.lastAt);
  assert.strictEqual(R.mergeStates(newer, older).studySession.lastAt, other.lastAt);
  assert.ok(R.hasProgressBeyond(newer, older) && !R.hasProgressBeyond(older, newer));
  assert.strictEqual(R.normalizeState({}).studySession, null);

  // Simula a aba recarregando: mesmo localStorage, script carregado de novo.
  const store = new Map([['medtutor_session_goal_v1', JSON.stringify({ type: 'questions', questions: 10 })]]);
  const commits = [];
  const el = () => ({ setAttribute() {}, addEventListener() {}, appendChild() {}, remove() {}, classList: { add() {} }, querySelector: () => null, insertAdjacentElement() {}, style: {} });
  const boot2 = () => {
    const ctx = {
      console, Date, JSON, Math, Map, Set, Number, String, Boolean, Array, Object, Promise,
      setTimeout: (fn, ms) => (ms === 0 ? (fn(), 0) : 1), clearTimeout() {},
      localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
      document: { getElementById: () => null, createElement: el, addEventListener() {}, body: el(), activeElement: null, visibilityState: 'visible' },
      addEventListener() {},
      MedTutorGamification: { uid: 'u1', state: { totalXp: 0 }, award: () => Promise.resolve() },
      MedTutorFirebaseService: { commitStudySession: (uid, s) => { commits.push([uid, s.e.length]); return Promise.resolve(true); } }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'session-summary.js'), 'utf8'), ctx);
    return ctx.StudySessionSummary;
  };
  let tab = boot2();
  for (let i = 0; i < 9; i++) tab.record({ id: `r${i}` }, true, 'quiz');
  assert.strictEqual(tab.current('quiz').answered, 9);
  tab = boot2(); // atualização do app recarregou a página
  tab.record({ id: 'r9' }, true, 'quiz');
  tab.record({ id: 'r10' }, true, 'quiz');
  assert.strictEqual(tab.current('quiz').answered, 11, 'recarregar não zera a sessão');
  assert.ok(commits.some(([uid, n]) => uid === 'u1' && n === 10), 'ao cumprir a meta a sessão vai já para a nuvem');
  tab.reset();
  tab = boot2();
  assert.strictEqual(tab.hasAnswers('quiz'), false, 'sessão encerrada no resumo não volta ao recarregar');
  assert.ok(summaryJs.includes('Sessão desde ${clockLabel(session.startedAt)}') && summaryJs.includes('Nesta sessão (desde ${clockLabel(session.startedAt)}):'), 'o aviso e o Hoje mostram desde quando a sessão conta');
  assert.ok(app.includes("transaction.update(profileRef, { 'gamification.studySession': local })"), 'a nuvem grava só o campo da sessão');
  assert.strictEqual(L.clockLabel(new Date(2026, 11, 10, 19, 5).getTime()), '19h05');
  console.log('  [PASS] Sessão guardada no aparelho e na nuvem; início visível');
}
