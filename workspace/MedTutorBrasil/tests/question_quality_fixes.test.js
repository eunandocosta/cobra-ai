'use strict';

// Correções vindas do teste de qualidade com o material M007 (30 gerações reais):
// rótulos de estudo no enunciado, pedaços de pergunta, erros de OCR, menções ao
// material, dados de caso, pista de tamanho na alternativa correta e aula sem texto.
const assert = require('assert');
const service = require('../src/modules/quizzes/quizzes.service');
const { repairPdfLigatures } = require('../src/modules/quizzes/pdf-ligature.repair');
const { lacksClinicalAnchor, referencesSourceDocument, needsFullRewrite } = require('../src/modules/quizzes/vague-stem.rewrite');
const { hasLengthCue, balanceAlternativeLengths } = require('../src/modules/quizzes/alternatives-balance');

(async () => {
  // 1. Rótulo "Pergunta de recordação:" sai do enunciado reaproveitado.
  assert.strictEqual(
    service.buildReusedQuestionStem('Pergunta de recordação: Como é executada a manobra semiológica para a pesquisa do Sinal de Murphy?'),
    'Como é executada a manobra semiológica para a pesquisa do Sinal de Murphy?'
  );
  assert.strictEqual(
    service.buildReusedQuestionStem('Pergunta de comparação/consequência: Por que a dor da cólica biliar inicial é visceral?'),
    'Por que a dor da cólica biliar inicial é visceral?'
  );
  assert.strictEqual(service.buildReusedQuestionStem('Questão 3 - Qual nervo inerva o diafragma?'), 'Qual nervo inerva o diafragma?');
  console.log('  [PASS] Rótulos de estudo saem do enunciado');

  // 2. Pergunta quebrada em várias linhas, começando no meio de uma linha, sai inteira.
  const material = [
    'sobre o sistema fibrinolítico e qual a dose típica inicial intravenosa em cirurgias de',
    'grande porte? Pergunta de comparação/consequência: Por que a administração',
    'isolada de vitamina K é ineficaz para hemostasia imediata no sangramento ativo de',
    'um paciente em uso de varfarina, em comparação com o Concentrado de Complexo',
    'Protrombínico (CCP)? Resposta comentada: O ácido tranexâmico inibe a plasmina.'
  ].join('\n');
  const extracted = service.extractAuthoredQuestionsFromMaterial(material).map(service.buildReusedQuestionStem);
  assert(extracted.includes('Por que a administração isolada de vitamina K é ineficaz para hemostasia imediata no sangramento ativo de um paciente em uso de varfarina, em comparação com o Concentrado de Complexo Protrombínico (CCP)?'), 'pergunta rotulada sai inteira');
  assert(!extracted.some(stem => /^Protromb/.test(stem)), 'o pedaço "Protrombínico (CCP)?" não vira questão');
  assert(!extracted.some(stem => /^Resposta comentada/.test(stem)), 'trecho de resposta não vira questão');
  console.log('  [PASS] Pergunta quebrada no PDF sai inteira e sem pedaços soltos');

  // 3. Ligadura "fi" perdida na extração do PDF.
  assert.strictEqual(repairPdfLigatures('ineScaz su<ciente de2nição Identi\'cação Ssiopatológicos superScial So-guia'), 'ineficaz suficiente definição Identificação fisiopatológicos superficial fio-guia');
  assert.strictEqual(repairPdfLigatures('Staphylococcus, Fluxo, SBAR, SUS, Sinal de Murphy, peau d\'orange, T1 a T4'), 'Staphylococcus, Fluxo, SBAR, SUS, Sinal de Murphy, peau d\'orange, T1 a T4');
  console.log('  [PASS] Erros de OCR "fi" são reparados sem tocar em siglas e nomes');

  // 4. Menção ao material e dado de caso sem o caso.
  assert(referencesSourceDocument('Quais escores clínicos são citados no material para estratificar o risco na dor torácica?'));
  assert(referencesSourceDocument('Como se articulam as fases da cicatrização descritas na fonte?'));
  assert(!referencesSourceDocument('Qual informação deve constar no relatório de alta hospitalar?'), 'relatório de alta é assunto, não o material');
  assert(needsFullRewrite('Quais escores clínicos são citados no material para estratificar o risco na dor torácica?'), 'menção ao material vai para reescrita');
  assert.strictEqual(service.isSharedQuestionStemValid('Quais escores clínicos são citados no material para estratificar o risco na dor torácica?'), false);
  assert.strictEqual(service.isSharedQuestionStemValid('Um paciente masculino, 56 anos, comparece queixando-se de tosse e falta de ar com quantos dias de evolução clínica inicial?'), false);
  assert.strictEqual(service.isSharedQuestionStemValid('Em um paciente de 60 anos com dor retroesternal em repouso há 40 minutos, qual exame deve ser feito em até 10 minutos?'), true, 'vinheta com conceito continua válida');
  [
    'Qual é a disciplina associada ao exercício de anamnese sobre dor abdominal na Clínica Médica?',
    'Qual é a profissão declarada pela paciente Maria Helena no contexto do atendimento por dor abdominal?',
    'Qual é a queixa principal relatada pela paciente Maria Helena ao buscar atendimento médico?',
    'Qual é a profissão do paciente atendido com dor torácica no pronto-socorro?'
  ].forEach(stem => assert.strictEqual(service.isSharedQuestionStemValid(stem), false, stem));
  [
    'Qual dado da identificação na anamnese registra a profissão e a procedência do paciente?',
    'Por que a Queixa Principal deve ser registrada com as palavras do próprio paciente?'
  ].forEach(stem => assert.strictEqual(service.isSharedQuestionStemValid(stem), true, stem));
  console.log('  [PASS] Menções ao material e dados de caso isolados são barrados');

  // 5. Detector de "dor sem doença" não pega perguntas que já nomeiam o quadro.
  [
    'Qual conduta imediata faz parte do manejo inicial na suspeita de síndrome coronariana aguda após a admissão do paciente?',
    'Qual é a correlação entre obstrução intraluminal mecânica e a consequência semiológica da dor em cólica associada a náuseas e vômitos?',
    'Qual é a definição principal da ferramenta SOAP no contexto da documentação médica do paciente?'
  ].forEach(stem => assert.strictEqual(lacksClinicalAnchor(stem), false, stem));
  assert.strictEqual(lacksClinicalAnchor('Quanto tempo exatamente dura cada crise após a alimentação?'), true);
  console.log('  [PASS] Detector de "dor sem doença" sem os falsos positivos do teste');

  // 6. Alternativa correta muito mais longa recebe distratores do mesmo tamanho.
  const cue = {
    pergunta: 'Quais achados caracterizam o pneumotórax hipertensivo no atendimento de urgência?',
    alternativas: ['Dor pleurítica súbita com desvio de traqueia, murmúrio abolido e timpanismo', 'Dor em aperto', 'Febre alta', 'Tosse seca'],
    gabarito: 'A'
  };
  assert.strictEqual(hasLengthCue(cue), true);
  assert.strictEqual(hasLengthCue({ ...cue, alternativas: ['Fibras C', 'Fibras A-beta', 'Fibras B', 'Fibras A-alfa'] }), false, 'respostas curtas não são mexidas');
  const balanced = await balanceAlternativeLengths([cue], {
    genAI: {}, modelOptions: {},
    generateWithFallback: async () => ({ result: { response: { text: () => JSON.stringify({ questoes: [{ indice: 0, distratores: [
      { alternativa: 'Dor retroesternal em aperto com irradiação para o braço esquerdo e sudorese', explicacao: 'Descreve isquemia miocárdica.' },
      { alternativa: 'Dor epigástrica em queimação que melhora com alimentação e antiácidos', explicacao: 'Descreve dispepsia.' },
      { alternativa: 'Dor torácica lancinante migratória para o dorso com assimetria de pulsos', explicacao: 'Descreve dissecção de aorta.' }
    ] }] }) } } })
  });
  assert.strictEqual(balanced[0].alternativas[0], cue.alternativas[0], 'a correta não muda');
  assert.strictEqual(hasLengthCue(balanced[0]), false, 'distratores novos tiram a pista de tamanho');
  assert.strictEqual(balanced[0].analise_distratores.length, 3);
  const unchanged = await balanceAlternativeLengths([cue], {
    genAI: {}, modelOptions: {},
    generateWithFallback: async () => ({ result: { response: { text: () => JSON.stringify({ questoes: [{ indice: 0, distratores: [{ alternativa: 'Curta', explicacao: '' }, { alternativa: 'Outra', explicacao: '' }, { alternativa: 'Mais', explicacao: '' }] }] }) } } })
  });
  assert.deepStrictEqual(unchanged[0].alternativas, cue.alternativas, 'reescrita que mantém a pista é recusada');
  console.log('  [PASS] Pista de tamanho na alternativa correta é removida sem mexer na correta');

  // 7. Aula sem texto (aviso do relatório) não gera perguntas.
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-api-key';
  await assert.rejects(
    service.generateQuestions({ materialText: 'Roteiro de Anamnese Clínica (sem relatório: O relatório não foi emitido porque o Firestore não possui texto clínico válido e su<ciente para este material. Reimporte o arquivo original ou envie um PDF com)', quantidade: 5 }),
    error => error.code === 'QUIZ-MATERIAL-WITHOUT-TEXT' && error.statusCode === 422
  );
  if (previousKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = previousKey;
  console.log('  [PASS] Aula sem texto importado é recusada antes de chamar a IA');
})().catch(error => { console.error(error); process.exit(1); });
