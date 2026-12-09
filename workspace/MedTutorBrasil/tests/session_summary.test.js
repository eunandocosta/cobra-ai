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
