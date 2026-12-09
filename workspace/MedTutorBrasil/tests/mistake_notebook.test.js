// Caderno de Erros único do Quiz e dos Flashcards, com a regra dos 2 minutos.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
const index = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');

function extract(name) {
  const match = app.match(new RegExp(`function\\s+${name}\\s*\\(`));
  if (!match) throw new Error(`função ${name} não encontrada`);
  let depth = 0;
  const bodyStart = match.index + app.slice(match.index).search(/\)\s*\{/);
  for (let i = app.indexOf('{', bodyStart); i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}' && --depth === 0) return app.slice(match.index, i + 1);
  }
  throw new Error(`função ${name} sem fim`);
}

const sandbox = { Date, Math, Number, Object };
vm.createContext(sandbox);
vm.runInContext(['const MISTAKE_RETRY_DELAY_MS = 2 * 60 * 1000;',
  ...['isInMistakeNotebook', 'isQuizMistake', 'addToMistakeNotebook', 'getMistakeRetryRemainingMs', 'formatMistakeRetryCountdown', 'registerMistakeNotebookCorrect'].map(extract),
  'this.api = { isInMistakeNotebook, isQuizMistake, addToMistakeNotebook, getMistakeRetryRemainingMs, formatMistakeRetryCountdown, registerMistakeNotebookCorrect };'].join('\n'), sandbox);
const nb = sandbox.api;

const t0 = new Date('2026-12-02T10:00:00Z');
const at = seconds => new Date(t0.getTime() + seconds * 1000);

// Registro antigo do quiz continua no caderno.
assert.strictEqual(nb.isQuizMistake({ quizStats: { lastStatus: 'incorrect' } }), true);
assert.strictEqual(nb.isQuizMistake({ quizStats: { lastStatus: 'correct' } }), false);

// Erro no flashcard entra no mesmo caderno que o quiz enxerga.
const card = { quizStats: { lastStatus: 'correct' } };
nb.addToMistakeNotebook(card, 'flashcard', t0);
assert.strictEqual(nb.isQuizMistake(card), true, 'erro do flashcard aparece no caderno do quiz');
assert.strictEqual(card.errorNotebook.source, 'flashcard');

// Antes de 2 minutos, acertar não conta.
assert.strictEqual(nb.getMistakeRetryRemainingMs(card, at(30)), 90000);
assert.strictEqual(nb.formatMistakeRetryCountdown(nb.getMistakeRetryRemainingMs(card, at(48))), '1:12');
assert.strictEqual(nb.registerMistakeNotebookCorrect(card, at(119)), 'too-soon');
assert.strictEqual(nb.isInMistakeNotebook(card), true);

// Reescrita guardada sobrevive a um novo erro, e o novo erro reinicia o prazo.
card.errorNotebook.rewrite = 'Nervo torácico longo';
nb.addToMistakeNotebook(card, 'quiz', at(60));
assert.strictEqual(card.errorNotebook.rewrite, 'Nervo torácico longo');
assert.strictEqual(card.errorNotebook.since, t0.toISOString());
assert.strictEqual(nb.registerMistakeNotebookCorrect(card, at(150)), 'too-soon');

// Depois de 2 minutos, o acerto tira a questão do caderno (quiz e flashcard).
assert.strictEqual(nb.registerMistakeNotebookCorrect(card, at(180)), 'removed');
assert.strictEqual(nb.isInMistakeNotebook(card), false);
assert.strictEqual(nb.isQuizMistake(card), false);
assert.strictEqual(nb.registerMistakeNotebookCorrect(card, at(400)), null);

// O registro novo vale mais que o status antigo do quiz.
const migrated = { quizStats: { lastStatus: 'incorrect' }, errorNotebook: { active: false } };
assert.strictEqual(nb.isQuizMistake(migrated), false);

// Ligações com a interface.
const quizAnswer = extract('answerQuizOption');
assert(/isTrainingAnswer\) \{[\s\S]*?renderQuizFeedbackHtml[\s\S]*?return;[\s\S]*?quizStats\.attempts\+\+/.test(quizAnswer), 'quiz: antes de 2 min responde como treino, sem salvar');
assert(quizAnswer.includes("addToMistakeNotebook(item, 'quiz')"));
const evaluate = extract('evaluateWrittenAnswer');
assert(!/getMistakeRetryRemainingMs\(item\)[^\n]*\n[^\n]*return;/.test(evaluate), 'flashcard: correção nunca fica travada');
assert(/if \(isTrainingAnswer\) \{\s*notebookOutcome = 'training';\s*\} else \{[\s\S]*?item\.lastEvaluation = evaluationResult;[\s\S]*?recordFlashcardMistake\(item[,)]/.test(evaluate), 'treino não salva nota; erro é gravado na hora');
assert(/sameCard\(getSrsFilteredList\(getFilteredQuestions\(\)\)\[currentCardIndex\]\)/.test(evaluate) && evaluate.includes('String(other.id) === String(item.id)'), 'correção atrasada não aparece sobre outro card');
const rating = extract('applyFlashcardSrsRating');
assert(/rating\) >= 2 && getMistakeRetryRemainingMs\(item\) > 0\)[\s\S]*?return null;[\s\S]*?calculateSrsNext/.test(rating), 'Bom/Fácil antes de 2 min não salvam acerto no SRS');
assert(rating.includes("addToMistakeNotebook(item, 'flashcard')"), 'Repetir registra o erro');
assert(index.includes("setSrsQueueFilter('mistakes')") && index.includes('id="fcMistakeBadge"'), 'fila e selo nos flashcards');
console.log('mistake_notebook (treino antes de 2 min): ok');
