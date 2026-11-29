const assert = require('node:assert/strict');
const { isVagueQuestionStem, rewriteVagueQuestionStems } = require('../src/modules/quizzes/vague-stem.rewrite');

const validators = {
  isValidStem: stem => stem.length >= 18 && /^\p{Lu}/u.test(stem) && /\?$/.test(stem),
  hasUnresolvedContext: () => false
};

assert.equal(isVagueQuestionStem('Quais os neurotransmissores envolvidos?'), true, 'enunciado genérico é vago');
assert.equal(isVagueQuestionStem('Quais neurotransmissores participam da via nigroestriatal que liga a substância negra ao estriado?'), false, 'enunciado com estrutura nomeada não é vago');

(async () => {
  const questions = [
    { pergunta: 'Quais os neurotransmissores envolvidos?', alternativas: ['A', 'B'], gabarito: 'A' },
    { pergunta: 'Quais neurotransmissores participam da via nigroestriatal que liga a substância negra ao estriado?', alternativas: ['A', 'B'], gabarito: 'A' }
  ];
  let calls = 0;
  const rewritten = await rewriteVagueQuestionStems(questions, {
    genAI: {}, materialText: 'Texto sobre a via nigroestriatal.', subject: 'Neuroanatomia', validators,
    modelOptions: {},
    generateWithFallback: async () => {
      calls++;
      return { result: { response: { text: () => JSON.stringify({ reescritas: [
        { indice: 0, pergunta: 'Quais neurotransmissores são liberados pela via nigroestriatal dos núcleos da base?' },
        { indice: 1, pergunta: 'Esta pergunta mudou sem motivo?' }
      ] }) } } };
    }
  });
  assert.equal(calls, 1, 'uma única chamada à IA para todos os enunciados genéricos');
  assert.equal(rewritten[0].pergunta, 'Quais neurotransmissores são liberados pela via nigroestriatal dos núcleos da base?', 'enunciado genérico é reescrito');
  assert.equal(rewritten[0].gabarito, 'A', 'gabarito é mantido');
  assert.equal(rewritten[1].pergunta, questions[1].pergunta, 'enunciado que já era bom não é alterado');

  const failing = await rewriteVagueQuestionStems(questions, {
    genAI: {}, materialText: '', subject: '', modelOptions: {}, validators,
    generateWithFallback: async () => { throw new Error('indisponível'); }
  });
  assert.equal(failing[0].pergunta, questions[0].pergunta, 'se a IA falhar, a pergunta original é mantida');
  console.log('  [PASS] Enunciado genérico é reescrito pela IA, com gabarito mantido, e sem reescrita quando a IA falha');
})().catch(error => { console.error(error); process.exit(1); });

// A resposta da IA pode vir com cercas de markdown ou com vírgula sobrando.
(async () => {
  const { parseRewriteJson } = require('../src/modules/quizzes/vague-stem.rewrite');
  assert.deepEqual(parseRewriteJson('```json\n{"reescritas":[{"indice":0,"pergunta":"x"}],}\n```'), { reescritas: [{ indice: 0, pergunta: 'x' }] });
  const questions = [{ pergunta: 'Quais os neurotransmissores envolvidos?', gabarito: 'A' }];
  const out = await rewriteVagueQuestionStems(questions, {
    genAI: {}, materialText: '', subject: '', modelOptions: {}, validators,
    generateWithFallback: async () => ({ result: { response: { text: () => '```json\n{"reescritas":[{"indice":0,"pergunta":"Quais neurotransmissores atuam na via nigroestriatal dos núcleos da base?"}]}\n```' } } })
  });
  assert.equal(out[0].pergunta, 'Quais neurotransmissores atuam na via nigroestriatal dos núcleos da base?', 'resposta com cercas de markdown é aceita');
  console.log('  [PASS] Resposta da IA com cercas de markdown é aceita na reescrita');
})().catch(error => { console.error(error); process.exit(1); });

// Enunciado que fala de "crise", "dor" ou "quadro" sem nomear a doença é vago,
// mesmo com mais de 8 palavras (flashcard "Duração e periodicidade da dor").
(async () => {
  const { lacksClinicalAnchor } = require('../src/modules/quizzes/vague-stem.rewrite');
  const semAncora = [
    'Quanto tempo exatamente dura cada crise após a alimentação?',
    'Para onde a dor costuma irradiar durante a crise?',
    'Qual fator costuma desencadear o quadro após refeições gordurosas?'
  ];
  semAncora.forEach(stem => {
    assert.equal(isVagueQuestionStem(stem), true, `sem doença nomeada é vago: ${stem}`);
    assert.equal(lacksClinicalAnchor(stem), true, `sem âncora clínica: ${stem}`);
  });
  const comAncora = [
    'Na cólica biliar, quanto tempo dura cada crise de dor após a alimentação?',
    'Quanto tempo dura a dor da cólica biliar após a alimentação?',
    'Quanto tempo dura a dor na colecistite aguda após a alimentação?',
    'Em que região a dor biliar costuma irradiar após refeições gordurosas?',
    'Qual achado semiológico define o sinal de Murphy na palpação abdominal?',
    'Quanto tempo dura a dor em pacientes com angina estável após esforço?',
    'Quais neurotransmissores participam da via nigroestriatal que liga a substância negra ao estriado?'
  ];
  comAncora.forEach(stem => assert.equal(isVagueQuestionStem(stem), false, `doença nomeada não é vago: ${stem}`));

  let prompt = '';
  const out = await rewriteVagueQuestionStems([
    { pergunta: semAncora[0], texto_resposta_correta: 'De 1 a 5 horas', evidencia_fonte: 'Na cólica biliar a dor dura de 1 a 5 horas após a refeição.' }
  ], {
    genAI: {}, materialText: 'Na cólica biliar a dor dura de 1 a 5 horas após a refeição.', subject: 'Clínica cirúrgica', modelOptions: {}, validators,
    generateWithFallback: async (ai, options, text) => {
      prompt = text;
      return { result: { response: { text: () => JSON.stringify({ reescritas: [
        { indice: 0, pergunta: 'Na cólica biliar, quanto tempo dura cada crise de dor após a alimentação?' }
      ] }) } } };
    }
  });
  assert.match(prompt, /evidência no texto-base: Na cólica biliar/, 'a evidência do item vai para a reescrita');
  assert.match(prompt, /resposta correta: De 1 a 5 horas/, 'a resposta correta vai para a reescrita');
  assert.equal(out[0].pergunta, 'Na cólica biliar, quanto tempo dura cada crise de dor após a alimentação?', 'enunciado sem doença é reescrito nomeando a doença');

  const stillVague = await rewriteVagueQuestionStems([{ pergunta: semAncora[0] }], {
    genAI: {}, materialText: '', subject: '', modelOptions: {}, validators,
    generateWithFallback: async () => ({ result: { response: { text: () => JSON.stringify({ reescritas: [
      { indice: 0, pergunta: 'Quanto tempo dura, em horas, cada crise após a alimentação?' }
    ] }) } } })
  });
  assert.equal(stillVague[0].pergunta, semAncora[0], 'reescrita que continua sem doença não é aceita');
  console.log('  [PASS] Enunciado que fala de crise/dor/quadro sem nomear a doença é reescrito com a evidência do item');
})().catch(error => { console.error(error); process.exit(1); });
