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
assert.ok(images.includes("figureUnrelated: HIDDEN_FIGURE_ROLES.includes(role)"));
assert.ok(images.includes("const HIDDEN_FIGURE_ROLES = ['mostra_outra_alternativa', 'sem_relacao', 'nao_ajuda', 'sem_foto_clinica']"));
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
assert.ok(app.includes("return getStudyImageAnswerMask(item)?.figureUnrelated ? 'checagem' : '';"));
assert.ok(app.includes('return `m4-${(hash >>> 0).toString(36)}`;'), 'figuras antigas passam pela nova checagem');

console.log('answer_leak: ok');

// Alternativas de tipos misturados (só a correta é estrutura): a revisão descarta
// mesmo na dúvida, e o modo conceito pede distratores do mesmo tipo da resposta.
{
  const reviewPrompt = review.buildReviewPrompt([{ indice: 0, pergunta: 'x', alternativas: ['a', 'b', 'c', 'd'], gabarito: 'A' }]);
  assert.ok(reviewPrompt.includes('Exceção: confira sempre se as 4 alternativas são do mesmo tipo'));
  const conceptMapModule = require('../src/modules/quizzes/concept-map');
  const instructions = conceptMapModule.buildConceptPlanInstructions([{ conceptId: 'c1', conceptName: 'Recepção sensorial', blockName: 'Funções da pele', direction: 'causa_para_efeito', askDimension: 'Mecanismo ou estrutura', answer: 'Terminações nervosas', distractors: ['Ajusta parâmetros térmicos'] }]);
  assert.ok(instructions.includes('As 4 alternativas são do mesmo tipo da resposta'));
  assert.ok(instructions.includes('se a coluna diz "X ou Y"'));
}
console.log('Alternativas do mesmo tipo: ok');

// Enunciado com termos que só a correta tem (caso real do HPV).
{
  const { correctAnswerEchoesStem } = require('../src/modules/quizzes/answer-leak.guard');
  const hpv = {
    pergunta: 'Um homem de 45 anos tem verrugas genitais extensas e o médico opta por congelar as lesões em ambiente ambulatorial. Na infecção por HPV, qual procedimento físico de aplicação médica utiliza nitrogênio líquido para destruir as lesões?',
    alternativas: ['5-fluoruracil', 'Crioterapia com nitrogênio líquido', 'Podofilina a 25%', 'Imiquimod creme a 5%'],
    gabarito: 'B'
  };
  assert.strictEqual(correctAnswerEchoesStem(hpv), true, 'nitrogênio líquido só na correta e no enunciado');
  assert.strictEqual(correctAnswerEchoesStem({ ...hpv, pergunta: 'Na infecção por HPV, qual procedimento ambulatorial destrói verrugas genitais por congelamento?' }), false, 'sem os termos da correta passa');
  // Termos que as erradas também usam não contam.
  assert.strictEqual(correctAnswerEchoesStem({
    pergunta: 'Qual tipo de hipersensibilidade é mediado por IgE ligada a mastócitos?',
    alternativas: ['Tipo II, citotóxica', 'Tipo I, imediata', 'Tipo III, por imunocomplexos', 'Tipo IV, tardia'],
    gabarito: 'B'
  }), false);
  // O que vem entre parênteses só situa a resposta.
  assert.strictEqual(correctAnswerEchoesStem({
    pergunta: 'Na hipersensibilidade tipo III, em quanto tempo surge a lesão da doença do soro e da reação de Arthus?',
    alternativas: ['Minutos', '7 a 14 dias (doença do soro) ou 4 a 10 horas (Arthus)', '48 a 72 horas', 'Meses'],
    gabarito: 'B'
  }), false);
}
console.log('Termos exclusivos da correta no enunciado: ok');

// Só as erradas com absolutos (caso real de Lyme): acerta-se pela palavra.
{
  const { onlyDistractorsAreAbsolute } = require('../src/modules/quizzes/answer-leak.guard');
  const lyme = {
    gabarito: 'B',
    alternativas: [
      'Resposta inata bem adaptada com eliminação imediata do agente extracelular',
      'Respostas contínuas de plasmablastos e falta de centros germinativos funcionais',
      'Ativação eficaz de células T CD4+ e depuração bacteriana completa',
      'Falência completa de células B com descontrole total da carga tecidual'
    ]
  };
  assert.strictEqual(onlyDistractorsAreAbsolute(lyme), true);
  assert.strictEqual(onlyDistractorsAreAbsolute({ ...lyme, alternativas: ['IgM persistente', lyme.alternativas[1], 'IgG de alta afinidade', 'Falta de CD40L'] }), false);
  assert.strictEqual(onlyDistractorsAreAbsolute({ ...lyme, alternativas: [lyme.alternativas[0], 'Depuração completa pela IgG', lyme.alternativas[2], lyme.alternativas[3]] }), false, 'correta também absoluta não é pista');
  assert.strictEqual(onlyDistractorsAreAbsolute({ ...lyme, alternativas: [lyme.alternativas[0], lyme.alternativas[1], 'IgG de alta afinidade', 'Falta de CD40L'] }), false, 'uma errada absoluta só não basta');
  const service = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.service.js'), 'utf8');
  assert.ok(service.includes("markCandidateRejected(questionIndex, 'absolute_distractors')"));
}
console.log('Absolutos só nas erradas: ok');

// Resposta de uma palavra que o enunciado já diz (log de 07/12, inflamação aguda).
{
  const quimio = {
    pergunta: 'No recrutamento leucocitário da inflamação aguda, qual família de moléculas recebe o nome de receptores de quimiocinas, como CCR5 e CXCR4, e é sequestrada pelo HIV como correceptor?',
    alternativas: ['Quimiocinas', 'Selectinas', 'Integrinas', 'Imunoglobulinas'],
    gabarito: 'A'
  };
  assert.strictEqual(correctAnswerEchoesStem(quimio), true, 'a palavra da resposta está no enunciado e em nenhuma errada');
  assert.strictEqual(correctAnswerEchoesStem({ ...quimio, pergunta: 'Qual família de moléculas tem CCR5 e CXCR4 como receptores e é usada pelo HIV como correceptor?' }), false, 'sem a palavra no enunciado, passa');
  assert.strictEqual(correctAnswerEchoesStem({ ...quimio, alternativas: ['Quimiocinas', 'Receptores de quimiocinas tipo CC', 'Integrinas', 'Selectinas'] }), false, 'se uma errada também usa a palavra, não entrega');
  const service = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.service.js'), 'utf8');
  assert.ok(service.includes('Iniciando geração Conceito por conceito'), 'o log diz o modo certo');
}
console.log('Resposta de uma palavra no enunciado: ok');
