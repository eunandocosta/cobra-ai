// Flashcard com pergunta aberta (tinea pedis × tinea cruris, 08/12/2026).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const open = require('../src/modules/quizzes/flashcard-open-question');

const Q = 'Qual forma clínica de dermatofitose, comum em homens adultos, se apresenta com placas pruriginosas?';
const REF = 'Tinea cruris\n\n💡 Ponto-chave: acomete a região inguinal (virilha), comum em homens adultos.';

// O trecho citado precisa existir na pergunta (o corretor citava "virilha", que só está no gabarito).
assert.strictEqual(open.excerptInQuestion(Q, 'comum em homens adultos'), true);
assert.strictEqual(open.excerptInQuestion(Q, 'placas pruriginosas na virilha'), false);
assert.strictEqual(open.excerptInQuestion(Q, 'Comum em HOMENS adultos…placas pruriginosas'), true);
assert.strictEqual(open.excerptInQuestion(Q, ''), false);
assert.strictEqual(open.excerptInQuestion(Q, 'de'), false);
assert.deepStrictEqual(open.answerSignature(REF), ['cruris']);

// Modelo falso: responde exigência por exigência conforme a tabela.
function fakeDeps(table, calls = []) {
  return {
    genAI: {},
    models: ['luna', 'haiku'],
    generateWith: async (ai, options, prompt, models) => {
      calls.push(models[0]);
      const answer = Object.keys(table).find(key => prompt.includes(`"${key}"`));
      const byModel = table[answer] || {};
      const verdict = byModel[models[0]];
      if (verdict === 'erro') throw new Error('fora do ar');
      const exigencias = verdict === 'sim'
        ? [{ trecho: 'forma clínica de dermatofitose', vale: 'sim' }, { trecho: 'comum em homens adultos', vale: 'sim' }]
        : [{ trecho: 'forma clínica de dermatofitose', vale: 'sim' }, { trecho: 'comum em homens adultos', vale: 'nao' }];
      return { modelName: models[0], result: { response: { text: () => JSON.stringify({ exigencias }) } } };
    }
  };
}

(async () => {
  // Nota 0 com trecho real, mas o aluno respondeu outra coisa: a conferência roda e aceita.
  let calls = [];
  let r = await open.reviewGrade({ question: Q, studentAnswer: 'Tinha pedis', accuracy: 0, excerpt: 'comum em homens adultos', differentAnswer: true }, fakeDeps({ 'Tinha pedis': { luna: 'sim' } }, calls));
  assert.deepStrictEqual([r.accuracy, r.openQuestion, r.excludedBy], [100, true, '']);
  assert.deepStrictEqual(calls, ['luna']);

  // O 1º modelo recusa e o 2º aceita: vale (basta um ver todas as exigências valendo).
  calls = [];
  r = await open.reviewGrade({ question: Q, studentAnswer: 'Tinha pedis', accuracy: 0, excerpt: '', differentAnswer: true }, fakeDeps({ 'Tinha pedis': { luna: 'nao', haiku: 'sim' } }, calls));
  assert.deepStrictEqual([r.accuracy, r.openQuestion], [100, true]);
  assert.deepStrictEqual(calls, ['luna', 'haiku']);

  // Errada de verdade: os dois recusam, nota mantida e o trecho da pergunta aparece.
  r = await open.reviewGrade({ question: Q, studentAnswer: 'Tinea capitis', accuracy: 0, excerpt: 'placas na virilha', differentAnswer: true }, fakeDeps({ 'Tinea capitis': { luna: 'nao', haiku: 'nao' } }));
  assert.deepStrictEqual([r.accuracy, r.openQuestion, r.excludedBy], [0, false, 'comum em homens adultos']);

  // Sem nenhum modelo respondendo: a nota original fica.
  r = await open.reviewGrade({ question: Q, studentAnswer: 'Tinha pedis', accuracy: 0, excerpt: '', differentAnswer: true }, fakeDeps({ 'Tinha pedis': { luna: 'erro', haiku: 'erro' } }));
  assert.deepStrictEqual([r.accuracy, r.openQuestion, r.blind.checked], [0, false, false]);

  // Resposta incompleta do mesmo assunto, com trecho real: não gasta conferência.
  calls = [];
  r = await open.reviewGrade({ question: Q, studentAnswer: 'Tinea', accuracy: 30, excerpt: 'forma clínica', differentAnswer: false }, fakeDeps({}, calls));
  assert.deepStrictEqual([r.accuracy, calls.length], [30, 0]);

  // "Não concordo" confere mesmo com nota parcial.
  r = await open.reviewGrade({ question: Q, studentAnswer: 'Tinha pedis', accuracy: 60, excerpt: 'comum em homens adultos', differentAnswer: false, contest: true }, fakeDeps({ 'Tinha pedis': { luna: 'sim' } }));
  assert.deepStrictEqual([r.accuracy, r.openQuestion], [100, true]);

  // Nota alta com outra resposta e nada na pergunta que a exclua: pergunta aberta.
  r = await open.reviewGrade({ question: Q, studentAnswer: 'Tinha pedis', accuracy: 100, excerpt: '', differentAnswer: true }, fakeDeps({}));
  assert.strictEqual(r.openQuestion, true);
  r = await open.reviewGrade({ question: Q, studentAnswer: 'Tinea cruris', accuracy: 100, excerpt: '', differentAnswer: false }, fakeDeps({}));
  assert.strictEqual(r.openQuestion, false);

  // Reescrita: recusa a frente que entrega o gabarito ou que não exclui a outra resposta.
  const rewriteWith = reply => ({ genAI: {}, models: ['haiku'], generateWith: async () => ({ modelName: 'haiku', result: { response: { text: () => JSON.stringify(reply) } } }) });
  const good = await open.rewriteOpenFront({ question: Q, referenceAnswer: REF, alsoAccepted: 'Tinha pedis' }, rewriteWith({ pergunta: 'Qual forma clínica de dermatofitose, comum em homens adultos, se apresenta com placas pruriginosas na região inguinal?', trecho_que_exclui: 'na região inguinal' }));
  assert.ok(good && good.front.includes('região inguinal'));
  assert.strictEqual(await open.rewriteOpenFront({ question: Q, referenceAnswer: REF, alsoAccepted: 'Tinha pedis' }, rewriteWith({ pergunta: 'Qual a forma de tinea cruris que acomete a virilha?', trecho_que_exclui: 'virilha' })), null);
  assert.strictEqual(await open.rewriteOpenFront({ question: Q, referenceAnswer: REF, alsoAccepted: 'Tinha pedis' }, rewriteWith({ pergunta: 'Qual dermatofitose da região inguinal é comum em homens adultos?', trecho_que_exclui: 'nos pés não' })), null);
  assert.strictEqual(await open.rewriteOpenFront({ question: Q, referenceAnswer: REF, alsoAccepted: 'Tinha pedis' }, rewriteWith({ pergunta: Q, trecho_que_exclui: 'comum em homens adultos' })), null);

  // Serviço e app ligados.
  const service = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.service.js'), 'utf8');
  assert.ok(service.includes('trecho_que_exclui: { type: "STRING" }') && service.includes('flashcardOpenQuestion.reviewGrade('), 'a correção pede o trecho e revisa a nota');
  const controller = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.controller.js'), 'utf8');
  assert.ok(controller.includes('contest: contest === true'), 'a rota aceita a reconferência');
  const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  const dispute = app.slice(app.indexOf('    async function disputeFlashcardMistake(itemId, feedbackId) {'), app.indexOf("    if (typeof window !== 'undefined') {\n      window.disputeFlashcardMistake"));
  assert.ok(dispute.includes('contest: true') && dispute.includes("kind: 'annul-miss'") && dispute.includes("makeGamificationEventId('flashcard-contest'"), '"Não concordo" reconfere, anula o erro e devolve o acerto');
  assert.ok(dispute.includes("refreshFlashcardNotebookSlot(item, 'contest-lost', feedbackId)"), 'recusa mostra o trecho');
  assert.ok(app.includes('if (evaluationResult.openQuestion?.rewrittenFront) applyFlashcardOpenQuestionFix(item, evaluationResult.openQuestion);'), 'o card se conserta na correção normal');
  console.log('flashcard_open_question ok');
})().catch(error => {
  console.error('❌ flashcard_open_question falhou:', error);
  process.exit(1);
});
