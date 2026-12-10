require('./helpers_blind_check_ok');
'use strict';

// Correções vindas do teste de qualidade com o material M007 (30 gerações reais):
// rótulos de estudo no enunciado, pedaços de pergunta, erros de OCR, menções ao
// material, dados de caso, pista de tamanho na alternativa correta e aula sem texto.
// O teste simula só o Gemini: sem isso, as chaves da OpenAI/Anthropic do ambiente fazem a cadeia chamar a API real.
for (const key of ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'HAIKU_API_KEY']) delete process.env[key];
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

  // 8. Pergunta sobre a grade do curso com outro nome ("eixo curricular", "módulo").
  [
    'Qual é o eixo curricular associado ao roteiro de anamnese e à caracterização de sintomas torácicos?',
    'A qual módulo pertence o estudo da dor torácica na anamnese?',
    'Em que aula é ensinada a caracterização da dispneia na anamnese?'
  ].forEach(stem => assert.strictEqual(service.isSharedQuestionStemValid(stem), false, stem));
  [
    'Qual é o eixo elétrico normal do coração no eletrocardiograma de adultos?',
    'Em qual unidade de medida é expressa a pressão arterial sistêmica?'
  ].forEach(stem => assert.strictEqual(service.isSharedQuestionStemValid(stem), true, stem));
  console.log('  [PASS] Perguntas sobre eixo, módulo ou aula do curso são barradas; eixo elétrico não');

  // 10. Banco de estilo de outras aulas não leva fatos alheios; queixa do caso é barrada.
  const lesson = 'A dor visceral abdominal é mal localizada, percebida na linha média, e conduzida por fibras C amielínicas. A dor parietal é bem localizada e conduzida por fibras A-delta.';
  const kept = service.filterStyleBankByMaterial([
    'Quais fibras nervosas conduzem a dor visceral e a dor parietal abdominal?',
    'Por que a declaração do paciente "Acho que tive febre" não deve ser registrada como febre?',
    'Qual é a diferença entre abdome globoso e abdome batráquio em pacientes com ascite?'
  ], lesson);
  assert.deepStrictEqual(kept, ['Quais fibras nervosas conduzem a dor visceral e a dor parietal abdominal?']);
  assert.strictEqual(service.isSharedQuestionStemValid('Durante a caracterização semiológica de uma dor abdominal aguda em um paciente atendido no serviço de saúde, qual é a queixa principal registrada textualmente no relato clínico?'), false);
  assert.strictEqual(service.isSharedQuestionStemValid('Qual é a distinção técnica formal entre a Queixa Principal (QP) e a História da Doença Atual (HDA)?'), true);
  console.log('  [PASS] Banco de estilo sem fatos de outras aulas; queixa registrada no caso é barrada');

  // 11. Roteiro de simulação: cabeçalho administrativo sai, dados do paciente simulado são barrados.
  const header = '--- - **Exercício – Anamnese:** Caracterização de um Sintoma – Roteiro do MÉDICO (A) - **Disciplina:** Habilidades e Atitudes Profissionais II\nDisciplina: HAP II\nO período de incubação da doença é de 7 dias.';
  const stripped = service.stripAdministrativeHeaderFields(header);
  assert(!/Habilidades|HAP II/.test(stripped), 'campo Disciplina sai');
  assert(/Caracterização de um Sintoma/.test(stripped) && /período de incubação da doença é de 7 dias/.test(stripped), 'texto didático fica');
  assert.strictEqual(service.isAnamnesisSimulationScript(header), true);
  [
    'Durante a investigação da dor torácica, para quais regiões anatômicas o paciente relata que a dor irradia?',
    'Segundo o relato registrado na queixa principal do paciente com dor torácica, há quantos dias iniciou-se a dor no peito?',
    'Qual dado de identificação pessoal e sociodemográfica do paciente simulado descreve explicitamente a sua ocupação profissional?'
  ].forEach(stem => assert.strictEqual(service.isSharedQuestionStemValid(stem), false, stem));
  [
    'Um paciente relata dor em aperto que irradia para o braço esquerdo. Qual atributo semiológico descreve a expressão em aperto?',
    'Na etapa de identificação de uma anamnese médica, quais dados sociodemográficos devem ser colhidos do paciente?'
  ].forEach(stem => assert.strictEqual(service.isSharedQuestionStemValid(stem), true, stem));
  console.log('  [PASS] Roteiro de simulação: sem cabeçalho administrativo e sem dado do paciente simulado');

  // 12. Revisão pela IA: só descarta pelos motivos listados; falha na chamada mantém tudo.
  const reviewModule = require('../src/modules/quizzes/question-review');
  const reviewGeneratedQuestions = reviewModule.reviewGeneratedQuestions.real || reviewModule.reviewGeneratedQuestions;
  const reviewInput = [
    { pergunta: 'Qual é a disciplina associada ao roteiro de anamnese?', alternativas: ['a', 'b', 'c', 'd'], gabarito: 'A' },
    { pergunta: 'Por que a dor visceral da cólica biliar é percebida no epigástrio?', alternativas: ['a', 'b', 'c', 'd'], gabarito: 'B' },
    { pergunta: 'Qual atributo da dor é investigado ao perguntar o que a melhora?', alternativas: ['a', 'b', 'c', 'd'], gabarito: 'C' },
    { pergunta: 'Questão autoral do professor sobre o caso 1?', alternativas: ['a', 'b', 'c', 'd'], gabarito: 'D', origem_pergunta: 'reaproveitada_da_fonte' }
  ];
  let reviewPromptSeen = '';
  const reviewed = await reviewGeneratedQuestions(reviewInput, {
    genAI: {}, modelOptions: {},
    shouldReview: question => question.origem_pergunta !== 'reaproveitada_da_fonte',
    generateWithFallback: async (ai, options, prompt) => {
      reviewPromptSeen = prompt;
      return { result: { response: { text: () => JSON.stringify({ revisoes: [
        { indice: 0, veredito: 'descartar', motivo: 'sobre_material' },
        { indice: 1, veredito: 'manter', motivo: '' },
        { indice: 2, veredito: 'descartar', motivo: 'achei fraca' }
      ] }) } } };
    }
  });
  assert.deepStrictEqual(reviewed.kept.map(q => q.gabarito), ['B', 'C', 'D'], 'só a pergunta sobre o material sai; motivo fora da lista não descarta');
  assert.strictEqual(reviewed.dropped[0].reason, 'sobre_material');
  assert(!reviewPromptSeen.includes('Questão autoral do professor'), 'questão autoral não vai para a revisão');
  // O modelo escreve o código seguido de explicação: o descarte tem de valer.
  const explained = await reviewGeneratedQuestions(reviewInput, { genAI: {}, modelOptions: {}, generateWithFallback: async () => ({ result: { response: { text: () => JSON.stringify({ revisoes: [
    { indice: 1, veredito: 'descartar', motivo: 'mais_de_uma_correta: hanseníase e psoríase também têm protocolo no SUS', tambem_cabe: 'B' },
    { indice: 2, veredito: 'descartar', motivo: 'Mais_de_uma_correta' },
    { indice: 3, veredito: 'descartar', motivo: 'acho que mais_de_uma_correta talvez' }
  ] }) } } }) });
  assert.deepStrictEqual(explained.dropped.map(entry => entry.reason), ['mais_de_uma_correta', 'mais_de_uma_correta'], 'motivo com explicação ou maiúscula ainda descarta; código no meio da frase não');
  const { buildReviewPrompt } = require('../src/modules/quizzes/question-review');
  assert(buildReviewPrompt([{ indice: 0, pergunta: 'Q', alternativas: ['a', 'b'], gabarito: 'A' }]).includes('teste da troca'), 'revisão faz o teste da troca');
  // Falha fechada (10/12/2026): sem revisão, as revisáveis não são entregues; a autoral segue.
  const failClosed = await reviewGeneratedQuestions(reviewInput, { genAI: {}, modelOptions: {}, shouldReview: question => question.origem_pergunta !== 'reaproveitada_da_fonte', generateWithFallback: async () => { throw new Error('429'); } });
  assert.deepStrictEqual(failClosed.kept.map(q => q.gabarito), ['D'], 'falha na revisão não entrega as revisáveis');
  assert(failClosed.dropped.every(entry => entry.reason === 'nao_revisada'));
  // Flash-Lite devolve a lista solta: os descartes valem.
  const bareReview = await reviewGeneratedQuestions(reviewInput.slice(0, 3), { genAI: {}, modelOptions: {}, generateWithFallback: async () => ({ modelName: 'gemini-3.5-flash-lite', result: { response: { text: () => '[ { "indice": 0, "veredito": "descartar", "motivo": "alternativas_fora_da_pergunta" }, { "indice": 1, "veredito": "manter" }, { "indice": 2, "veredito": "manter" } ]' } } }) });
  assert.deepStrictEqual(bareReview.dropped.map(entry => entry.reason), ['alternativas_fora_da_pergunta'], 'lista solta do Flash-Lite é lida');
  // Resposta sem vereditos legíveis: tenta o próximo modelo da cadeia, avisando quem já foi.
  const excludes = [];
  const retried = await reviewGeneratedQuestions(reviewInput.slice(0, 3), { genAI: {}, modelOptions: {}, generateWithFallback: async (ai, options, prompt, { exclude }) => {
    excludes.push([...exclude]);
    return exclude.length
      ? { modelName: 'gpt-6-luna', result: { response: { text: () => JSON.stringify({ revisoes: [{ indice: 1, veredito: 'descartar', motivo: 'gabarito_errado' }] }) } } }
      : { modelName: 'claude-haiku-5-5', result: { response: { text: () => 'não sei' } } };
  } });
  assert.deepStrictEqual(excludes, [[], ['claude-haiku-5-5']]);
  assert.deepStrictEqual(retried.dropped.map(entry => entry.reason), ['gabarito_errado']);
  const nobody = await reviewGeneratedQuestions(reviewInput.slice(0, 3), { genAI: {}, modelOptions: {}, generateWithFallback: async (ai, o, p, { exclude }) => ({ modelName: ['claude-haiku-5-5', 'gpt-6-luna', 'gemini-3.5-flash-lite'][exclude.length], result: { response: { text: () => '{}' } } }) });
  assert.strictEqual(nobody.kept.length, 0, 'nenhum modelo revisou: nada sai');
  assert(buildReviewPrompt([{ indice: 0, pergunta: 'Q', alternativas: ['a', 'b'], gabarito: 'A' }]).includes('lâmina basal'), 'exemplo do caso inverso no prompt');
  console.log('  [PASS] Revisão pela IA descarta só pelos motivos listados e falha fechada');

  // 13. Estilo ENARE: a revisão também descarta caso decorativo e avançado sem decisão,
  // mas esses motivos não esvaziam o lote (voltam se descartariam tudo).
  const enareInput = [
    { pergunta: 'Mulher de 46 anos com dor no hipocôndrio direito. À palpação com inspiração profunda, interrompe a inspiração. Qual o nome desta manobra?', alternativas: ['a', 'b', 'c', 'd'], gabarito: 'A', nivel_dificuldade: 'iniciante' },
    { pergunta: 'Mulher de 52 anos com febre, icterícia e dor no hipocôndrio direito, hipotensa e confusa. Qual a hipótese diagnóstica mais provável?', alternativas: ['a', 'b', 'c', 'd'], gabarito: 'B', nivel_dificuldade: 'avancado' }
  ];
  let enarePrompt = '';
  const enareReview = await reviewGeneratedQuestions(enareInput, {
    genAI: {}, modelOptions: {}, clinicalCaseStyle: true,
    generateWithFallback: async (ai, options, prompt) => {
      enarePrompt = prompt;
      return { result: { response: { text: () => JSON.stringify({ revisoes: [{ indice: 0, veredito: 'descartar', motivo: 'caso_decorativo' }] }) } } };
    }
  });
  assert.deepStrictEqual(enareReview.kept.map(q => q.gabarito), ['B']);
  assert(enarePrompt.includes('avancado_sem_decisao') && enarePrompt.includes('(nível: avancado)'));
  const bloomReview = await reviewGeneratedQuestions(enareInput, {
    genAI: {}, modelOptions: {},
    generateWithFallback: async (ai, options, prompt) => {
      assert(!prompt.includes('caso_decorativo'), 'Bloom não recebe os motivos do ENARE');
      return { result: { response: { text: () => JSON.stringify({ revisoes: [{ indice: 0, veredito: 'descartar', motivo: 'caso_decorativo' }] }) } } };
    }
  });
  assert.strictEqual(bloomReview.kept.length, 2, 'no Bloom, caso_decorativo não é motivo válido');
  const wholeBatch = await reviewGeneratedQuestions(enareInput, {
    genAI: {}, modelOptions: {}, clinicalCaseStyle: true,
    generateWithFallback: async () => ({ result: { response: { text: () => JSON.stringify({ revisoes: [
      { indice: 0, veredito: 'descartar', motivo: 'caso_decorativo' },
      { indice: 1, veredito: 'descartar', motivo: 'avancado_sem_decisao' }
    ] }) } } })
  });
  assert.strictEqual(wholeBatch.kept.length, 2, 'motivos do ENARE não esvaziam o lote');
  console.log('  [PASS] ENARE: revisão descarta caso decorativo e avançado sem decisão sem esvaziar o lote');

  // 9. Lote todo recusado: uma nova tentativa recebe o motivo das recusas antes do 422.
  const { GoogleGenerativeAI } = require('@google/generative-ai');
  const originalGetModel = GoogleGenerativeAI.prototype.getGenerativeModel;
  process.env.GEMINI_API_KEY = 'test-api-key';
  const evidence = 'A dor torácica anginosa é desencadeada por esforço e alivia com repouso ou nitrato, durando poucos minutos.';
  const goodQuestion = {
    pergunta: 'Qual característica temporal define a dor torácica da angina estável?',
    alternativas: ['Surge ao esforço e alivia com repouso', 'Piora com inspiração profunda', 'Melhora ao inclinar o tronco', 'Persiste por horas sem fator desencadeante'],
    gabarito: 'A', texto_resposta_correta: 'Surge ao esforço e alivia com repouso',
    justificativa: 'A angina estável é desencadeada por esforço e alivia com repouso ou nitrato.',
    analise_distratores: [
      { alternativa: 'Piora com inspiração profunda', explicacao: 'Dor pleurítica.' },
      { alternativa: 'Melhora ao inclinar o tronco', explicacao: 'Pericardite.' },
      { alternativa: 'Persiste por horas sem fator desencadeante', explicacao: 'Sugere infarto ou causa não isquêmica.' }
    ],
    perola_clinica: 'Esforço e repouso definem a angina estável.', titulo_flashcard: 'Angina estável',
    origem_pergunta: 'nova_a_partir_da_fonte', indice_questao_fonte: 0, nivel_dificuldade: 'iniciante',
    secao_origem: 'Dor torácica', eixo_aprendizagem: 'reconhecimento', evidencia_fonte: evidence
  };
  const curricularQuestion = { ...goodQuestion, pergunta: 'Qual é o eixo curricular associado ao roteiro de anamnese e à caracterização de sintomas torácicos?' };
  const prompts = [];
  GoogleGenerativeAI.prototype.getGenerativeModel = function () {
    return { generateContent: async prompt => {
      const text = String(typeof prompt === 'string' ? prompt : JSON.stringify(prompt));
      if (text.includes('Crie ')) prompts.push(text);
      const isRetry = text.includes('TENTATIVA ANTERIOR RECUSADA');
      return { response: { text: () => JSON.stringify([isRetry ? goodQuestion : curricularQuestion]) } };
    } };
  };
  try {
    const lessonText = `# Eixo curricular da semiologia\nRoteiro de anamnese do aparelho respiratório e cardiovascular.\n\n# Dor torácica\n${evidence} A dor pleurítica piora com a inspiração profunda.`;
    const retried = await service.generateQuestions({ materialText: lessonText, quantidade: 1, difficulty: 'iniciante' });
    assert.strictEqual(retried.length, 1);
    assert.strictEqual(retried[0].question || retried[0].pergunta, goodQuestion.pergunta);
    assert(prompts.length >= 2, 'houve segunda tentativa');
    assert(prompts[prompts.length - 1].includes('eixo curricular associado'), 'a segunda tentativa vê a pergunta recusada');
  } finally {
    GoogleGenerativeAI.prototype.getGenerativeModel = originalGetModel;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = previousKey;
  }
  console.log('  [PASS] Lote todo recusado tenta de novo com o motivo antes de devolver 422');
})().catch(error => { console.error(error); process.exit(1); });
