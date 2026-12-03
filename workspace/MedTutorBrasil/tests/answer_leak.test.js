// Questão que entrega a resposta no enunciado e figura sem relação com a pergunta.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { correctAnswerEchoesStem } = require('../src/modules/quizzes/answer-leak.guard');

// Caso real (2026-12-03): a correta repete o enunciado palavra por palavra.
assert.strictEqual(correctAnswerEchoesStem({
  pergunta: 'Na organização anatômica da pele, qual é a camada cutânea responsável pelo alojamento de células imunes e pelo suporte vascular que nutre o tecido?',
  alternativas: ['Produção exclusiva de peptídeos antimicrobianos', 'Alojamento de células imunes e suporte vascular', 'Camada de adipócitos', 'Epitélio estratificado, queratinócitos são 90 a 95% das células'],
  gabarito: 'B'
}), true);
// Resposta que exige conhecimento passa.
assert.strictEqual(correctAnswerEchoesStem({
  pergunta: 'Qual camada da pele aloja células imunes e dá suporte vascular ao tecido?',
  alternativas: ['Epiderme', 'Derme', 'Hipoderme', 'Estrato córneo'],
  gabarito: 'B'
}), false);
// Resposta curta que repete um termo do enunciado não é vazamento.
assert.strictEqual(correctAnswerEchoesStem({
  pergunta: 'Qual hipersensibilidade da pele é mediada por IgE e mastócitos?',
  alternativas: ['Tipo I', 'Tipo II', 'Tipo III', 'Tipo IV'],
  gabarito: 'A'
}), false);
// Se todas as alternativas repetem o enunciado, a repetição não aponta a correta.
assert.strictEqual(correctAnswerEchoesStem({
  pergunta: 'Na dermatite de contato alérgica, a lesão surge por células T de memória ou por anticorpos circulantes?',
  alternativas: ['Células T de memória sensibilizadas', 'Anticorpos circulantes da classe IgE', 'Anticorpos circulantes contra células', 'Células T reguladoras de memória'],
  gabarito: 'A'
}), false);

const service = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.service.js'), 'utf8');
assert.ok(service.includes("markCandidateRejected(questionIndex, 'answer_echoes_stem')"));
assert.ok(service.includes('4a. As 4 alternativas respondem exatamente ao que o enunciado pergunta'));
const review = require('../src/modules/quizzes/question-review');
assert.ok(review.REVIEW_REASONS.resposta_no_enunciado && review.REVIEW_REASONS.alternativas_fora_da_pergunta);
assert.ok(review.buildReviewPrompt([{ indice: 0, pergunta: 'x', alternativas: ['a', 'b', 'c', 'd'], gabarito: 'A' }]).includes('alternativas_fora_da_pergunta'));

const images = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'imagens', 'imagens.service.js'), 'utf8');
assert.ok(images.includes('figureUnrelated: parsed?.figura_relacionada === false'));
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
assert.ok(app.includes("if (getStudyImageAnswerMask(item)?.figureUnrelated) return '';"));
assert.ok(app.includes('return `m2-${(hash >>> 0).toString(36)}`;'), 'figuras antigas passam pela nova checagem');

console.log('answer_leak: ok');
