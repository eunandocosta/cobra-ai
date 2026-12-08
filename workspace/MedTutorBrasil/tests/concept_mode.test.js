// Modo "Conceito por conceito": mapa da aula, plano nos dois sentidos, contraste e cobertura.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const conceptMap = require('../src/modules/quizzes/concept-map');

(async () => {
  // Mapa: tira coluna "Ideia-chave", fala do professor e blocos sem comparação.
  const map = conceptMap.normalizeConceptMap({
    tema: 'Hipersensibilidades na pele',
    blocos: [
      {
        nome: 'Tipos de hipersensibilidade',
        dimensoes: ['Motor imune', 'Ideia-chave', 'Tempo de início', 'Lesão na pele'],
        conceitos: [
          { nome: 'Tipo I', profundidade: 'aprofundado', valores: ['IgE e mastócitos', 'Minutos; aprofundaremos hoje', 'Minutos; aprofundaremos hoje', 'Urticária'] },
          { nome: 'Tipo II', profundidade: 'citado', valores: ['Anticorpos contra células', 'Não é IgE', '', 'Pênfigo vulgar'] },
          { nome: 'Tipo III', profundidade: 'citado', valores: ['Imunocomplexos', '', 'não informado na aula', ''] },
          { nome: 'Tipo IV', profundidade: 'aprofundado', valores: ['Células T e macrófagos', 'Dias', 'Dias', 'Dermatite de contato'] },
          { nome: 'Tipo I', profundidade: 'aprofundado', valores: ['repetido'] }
        ]
      },
      { nome: 'Sozinho', dimensoes: ['X'], conceitos: [{ nome: 'Único', valores: ['a'] }] },
      { nome: 'Sem coluna útil', dimensoes: ['Observação'], conceitos: [{ nome: 'A', valores: ['x'] }, { nome: 'B', valores: ['y'] }] }
    ],
    confusoes: [{ a: 'Tipo I', b: 'tipo iv', criterio: 'minutos × dias' }, { a: 'Tipo I', b: 'Inexistente', criterio: '' }]
  });
  assert.strictEqual(map.blocks.length, 1);
  const types = map.blocks[0];
  assert.deepStrictEqual(types.dimensions, ['Motor imune', 'Tempo de início', 'Lesão na pele']);
  assert.deepStrictEqual(types.concepts.map(concept => concept.id), ['b1c1', 'b1c2', 'b1c3', 'b1c4']);
  assert.strictEqual(types.concepts[0].values[1], 'Minutos', 'tira "aprofundaremos hoje" e mantém o fato');
  assert.strictEqual(types.concepts[2].values[1], '', '"não informado" vira célula vazia');
  assert.strictEqual(types.concepts[1].depth, 'citado');
  assert.deepStrictEqual(map.confusions, [{ a: 'b1c1', b: 'b1c4', criterion: 'minutos × dias' }]);

  // Mapa vazio vira erro claro, sem gerar nada.
  await assert.rejects(() => conceptMap.buildConceptMap('x'.repeat(300), {
    genAI: {}, generateWithFallback: async () => ({ result: { response: { text: () => JSON.stringify({ tema: 't', blocos: [], confusoes: [] }) } } })
  }), error => error.code === 'CONCEPT-MAP-EMPTY');

  // Plano no front: dois sentidos por conceito, distratores do mesmo bloco, contraste no fim.
  const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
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
  const sandbox = { isInMistakeNotebook: item => Boolean(item.errorNotebook?.active) };
  vm.createContext(sandbox);
  vm.runInContext(['var CONCEPT_BATCH_SIZE = 8;', ...['conceptSeededOrder', 'buildConceptStudyPlan', 'chunkConceptPlan', 'decodeConceptText', 'computeConceptCoverage'].map(extract),
    'this.api = { buildConceptStudyPlan, chunkConceptPlan, computeConceptCoverage };'].join('\n'), sandbox);
  const ui = sandbox.api;
  const plan = JSON.parse(JSON.stringify(ui.buildConceptStudyPlan(map, { perConcept: 2 })));
  assert.strictEqual(plan.filter(entry => entry.direction !== 'contraste').length, 8, '4 conceitos × 2');
  for (const id of ['b1c1', 'b1c2', 'b1c3', 'b1c4']) {
    const directions = plan.filter(entry => entry.conceptId === id && entry.direction !== 'contraste').map(entry => entry.direction).sort();
    assert.deepStrictEqual(directions, ['causa_para_efeito', 'efeito_para_causa'], `${id} nos dois sentidos`);
  }
  const typeIII = plan.filter(entry => entry.conceptId === 'b1c3');
  assert.ok(typeIII.every(entry => entry.askDimension === 'Motor imune' || entry.givenDimension === 'Motor imune'), 'tipo III só usa a coluna que a aula preencheu');
  const reverse = plan.find(entry => entry.conceptId === 'b1c2' && entry.direction === 'efeito_para_causa');
  assert.strictEqual(reverse.answer, 'Tipo II');
  assert.deepStrictEqual(reverse.distractors.slice().sort(), ['Tipo I', 'Tipo III', 'Tipo IV']);
  const forward = plan.find(entry => entry.conceptId === 'b1c1' && entry.direction === 'causa_para_efeito');
  assert.ok(!forward.distractors.includes(forward.answer));
  const contrast = plan.filter(entry => entry.direction === 'contraste');
  assert.strictEqual(contrast.length, 1);
  assert.deepStrictEqual([contrast[0].answer, contrast[0].distractors[0]], ['Tipo I', 'Tipo IV']);

  // Desmarcar o tipo IV tira as questões e o contraste dele; erro ganha uma a mais.
  const partial = ui.buildConceptStudyPlan(map, { selected: ['b1c1', 'b1c2', 'b1c3'], perConcept: 1, extraFor: ['b1c2'] });
  assert.ok(!partial.some(entry => entry.conceptId === 'b1c4'));
  assert.ok(!partial.some(entry => entry.direction === 'contraste'));
  assert.strictEqual(partial.filter(entry => entry.conceptId === 'b1c2').length, 2);
  assert.strictEqual(partial.filter(entry => entry.conceptId === 'b1c1').length, 1);
  // Rodadas diferentes alternam o sentido da primeira questão.
  const round2 = ui.buildConceptStudyPlan(map, { perConcept: 1, round: 2 });
  const round1 = ui.buildConceptStudyPlan(map, { perConcept: 1, round: 1 });
  assert.notStrictEqual(round1[0].direction, round2[0].direction);

  // Lotes de até 8.
  const batches = ui.chunkConceptPlan(Array.from({ length: 19 }, (_, index) => ({ blockName: index < 10 ? 'A' : 'B' })));
  assert.ok(batches.every(batch => batch.length <= 8));
  assert.strictEqual(batches.flat().length, 19);

  // Cobertura: acertou, no caderno, falta (inclusive conceito sem questão).
  const items = [
    { conceptId: 'b1c1', quizStats: { lastStatus: 'correct', correct: 1 } },
    { conceptId: 'b1c2', quizStats: { lastStatus: 'incorrect' }, errorNotebook: { active: true } },
    { conceptId: 'b1c3', quizStats: { attempts: 0 } }
  ];
  const coverage = JSON.parse(JSON.stringify(ui.computeConceptCoverage(items, map, ['b1c1', 'b1c2', 'b1c3', 'b1c4'])));
  assert.deepStrictEqual(coverage.map(concept => [concept.id, concept.status]), [['b1c1', 'ok'], ['b1c2', 'bad'], ['b1c3', 'todo'], ['b1c4', 'todo']]);

  // Servidor: plano saneado, instruções sem "conceito do bloco" e ligação questão → conceito.
  const sanitized = plan.map(conceptMap.sanitizePlanEntry).filter(Boolean);
  assert.strictEqual(sanitized.length, plan.length);
  assert.strictEqual(conceptMap.sanitizePlanEntry({ direction: 'outro', conceptId: 'x', answer: 'y' }), null);
  const instructions = conceptMap.buildConceptPlanInstructions(sanitized, 'Hipersensibilidades');
  assert.ok(instructions.includes('[b1c2, efeito_para_causa]') && instructions.includes('nunca use a palavra "conceito"'));
  assert.ok(instructions.includes('Distratores: '));
  // A resposta é o conceito: alternativas só com nomes, e a etiqueta 🧩 só aparece depois de responder.
  assert.ok(instructions.includes('As alternativas são só os nomes'), 'alternativas não repetem a característica dada');
  assert.ok(app.includes("(item.conceptDirection !== 'causa_para_efeito' || conceptNameMatchesOption(item)) ? ' is-spoiler' : ''"), 'etiqueta do conceito escondida antes de responder');
  assert.ok(fs.readFileSync(path.join(__dirname, '../web/design-system.css'), 'utf8').includes('.quiz-box:not(:has(.correct)) .concept-tag.is-spoiler{display:none}'));
  const used = new Set();
  const byId = conceptMap.matchPlanEntry({ conceito_id: 'b1c2', sentido: 'efeito_para_causa' }, sanitized, used);
  assert.strictEqual(byId.entry.answer, 'Tipo II');
  used.add(byId.index);
  const byAnswer = conceptMap.matchPlanEntry({ texto_resposta_correta: 'Pênfigo vulgar' }, sanitized, used);
  assert.ok(byAnswer && byAnswer.entry.conceptId === 'b1c2' && byAnswer.entry.direction === 'causa_para_efeito', 'sem id, liga pela resposta');
  assert.strictEqual(conceptMap.matchPlanEntry({ texto_resposta_correta: 'Algo sem relação' }, sanitized, new Set()), null);

  // Relatório: quais conceitos ganharam questão e por que os outros não.
  const reasonsSource = app.match(/const CONCEPT_MISS_REASONS = \[[\s\S]*?\n    \];/)[0];
  const reportBox = {};
  vm.createContext(reportBox);
  vm.runInContext([reasonsSource, ...['describeConceptMiss', 'buildConceptGenerationReport', 'countDeckItemsPerConcept'].map(extract),
    'this.api = { buildConceptGenerationReport, countDeckItemsPerConcept };'].join('\n'), reportBox);
  const report = JSON.parse(JSON.stringify(reportBox.api.buildConceptGenerationReport(map, ['b1c1', 'b1c2', 'b1c3', 'b1c4'],
    [{ conceptId: 'b1c1' }, { conceptId: 'b1c1' }, { conceptId: 'b1c4' }],
    [
      { conceptId: 'b1c2', status: 'rejected', rejectionReasons: ['evidence:answer_not_grounded_in_source'] },
      { conceptId: 'b1c1', status: 'accepted', rejectionReasons: [] }
    ])));
  assert.deepStrictEqual(report.covered.map(entry => [entry.id, entry.count]), [['b1c1', 2], ['b1c4', 1]]);
  assert.deepStrictEqual(report.missing.map(entry => entry.id), ['b1c2', 'b1c3']);
  assert.ok(report.missing[0].reason.includes('aula não traz texto suficiente'));
  assert.ok(report.missing[1].reason.includes('não chegou a escrever'));
  const deckCounts = reportBox.api.countDeckItemsPerConcept(map, 'cmap_x', [
    { conceptMapId: 'cmap_x', conceptId: 'b1c2' },
    { conceptMapId: 'cmap_antigo', conceptId: 'b9c9', conceptName: 'tipo iv' },
    { question: 'sem conceito' }
  ]);
  assert.strictEqual(deckCounts.get('b1c2'), 1);
  assert.strictEqual(deckCounts.get('b1c4'), 1, 'mapa antigo da mesma aula conta pelo nome');
  assert.ok(app.includes('deckCounts: countDeckItemsPerConcept(record.map, record.id, existingItems)'));
  assert.ok(app.includes('openConceptReportDialog(config.__conceptReport'));
  assert.ok(/generated\.length === 0\) && config\.__conceptReport\) \{[\s\S]{0,220}openConceptReportDialog/.test(app), 'sem nenhuma questão aceita, abre o relatório em vez do erro');
  assert.ok(app.includes("['QUIZ-EMPTY-VALIDATION', 'QUIZ-INVALID-OPTIONS'].includes(serverReason?.code)"), 'lote todo barrado não vira aviso de erro');
  assert.ok(app.includes('[MedTutor Quiz] Resumo das candidatas:'), 'motivos em texto no console');

  const routes = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.routes.js'), 'utf8');
  assert.ok(routes.includes("'/mapa-conceitos'"));
  const service = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.service.js'), 'utf8');
  assert.ok(service.includes("['curated', 'science_based', 'concepts'].includes(payload.generationMode)"));
  // O estilo da prova vale dentro do modo (antes era forçado para Bloom).
  assert.ok(!service.includes("payload = { ...payload, examStyle: 'bloom', difficulty: 'balanced' }"), 'modo conceitos não força mais o Bloom');
  assert.ok(service.includes("if (payload.generationMode === 'concepts') return this.generateQuestionsWithRetry(payload);"));
  assert.ok(service.includes("{ style: examStyle, alternatives: professorAlternatives, stemChars: professorProfile?.caracteres_enunciado }"));
  const quizzesService = require('../src/modules/quizzes/quizzes.service');
  assert.ok(quizzesService.alternativeCountAccepted(4, 4) && quizzesService.alternativeCountAccepted(5, 5) && quizzesService.alternativeCountAccepted(4, 5));
  assert.ok(!quizzesService.alternativeCountAccepted(3, 4) && !quizzesService.alternativeCountAccepted(5, 4));

  const plain = conceptMap.buildConceptPlanInstructions(sanitized.slice(0, 2), 'Hipersensibilidade');
  assert.ok(plain.includes('complete até 4') && !plain.includes('ESTILO DA PROVA DENTRO DO MODO'), 'Bloom continua igual');
  const enare = conceptMap.buildConceptPlanInstructions(sanitized.slice(0, 2), 'Hipersensibilidade', { style: 'enare' });
  assert.ok(enare.includes('caso clínico curto') && enare.includes('nunca os de um conceito irmão'), 'ENARE: caso do conceito da linha');
  const prof = conceptMap.buildConceptPlanInstructions(sanitized.slice(0, 2), '', { style: 'professor', alternatives: 5, stemChars: 450 });
  assert.ok(prof.includes('complete até 5') && prof.includes('exatamente 5 alternativas'), 'professor: número de alternativas da prova');
  assert.ok(prof.includes('cerca de 450 caracteres'), 'professor: parágrafo no tamanho da prova');

  // App: estilo e nível no modo; avançado do ENARE num lote à parte.
  const sb2 = { isInMistakeNotebook: () => false };
  vm.createContext(sb2);
  vm.runInContext(['var CONCEPT_BATCH_SIZE = 8;', ...['conceptSeededOrder', 'buildConceptStudyPlan', 'chunkConceptPlan', 'conceptStyleConfig', 'splitConceptBatchesByStyle'].map(extract),
    'this.api = { buildConceptStudyPlan, conceptStyleConfig, splitConceptBatchesByStyle };'].join('\n'), sb2);
  const ui2 = sb2.api;
  const fullPlan = ui2.buildConceptStudyPlan(map, { perConcept: 2 });
  const bloomSplit = ui2.splitConceptBatchesByStyle(fullPlan, ui2.conceptStyleConfig({ examStyle: 'bloom' }));
  assert.ok(bloomSplit.levels.every(level => level === ''), 'Bloom: níveis pelo sentido, como antes');
  const enareStyle = ui2.conceptStyleConfig({ examStyle: 'enare', difficulty: 'balanced' });
  const enareSplit = ui2.splitConceptBatchesByStyle(fullPlan, enareStyle);
  const advancedBatches = enareSplit.batches.filter((_, i) => enareSplit.levels[i] === 'avancado');
  assert.strictEqual(advancedBatches.length, 1, 'ENARE balanceado: um lote avançado');
  assert.ok(advancedBatches[0].every(entry => entry.direction === 'efeito_para_causa'), 'avançado = reconhecer pelos achados');
  assert.strictEqual(enareSplit.batches.flat().length, fullPlan.length, 'nenhuma linha some');
  const fixed = ui2.splitConceptBatchesByStyle(fullPlan, ui2.conceptStyleConfig({ examStyle: 'enare', difficulty: 'iniciante' }));
  assert.ok(fixed.levels.every(level => level === 'iniciante'), 'nível fixo vale para todos os lotes');
  const profSplit = ui2.splitConceptBatchesByStyle(fullPlan, ui2.conceptStyleConfig({ examStyle: 'professor', difficulty: 'iniciante' }));
  assert.ok(profSplit.levels.every(level => level === ''), 'professor: o servidor põe tudo como avançado');
  assert.ok(!app.includes("examStyle: 'bloom',\n            difficulty: 'balanced',\n            conceptPlan"), 'lotes do modo não forçam Bloom');
  assert.ok(app.includes("...(style.clinicalCase && !level ? { skipAdvanced: true } : {})"));
  assert.ok(app.includes("...(config.conceptLevel ? { conceptLevel: config.conceptLevel } : {})"), 'nível do lote vai ao servidor');

  // Mapa da aula na nuvem.
  const store = require('../src/modules/quizzes/concept-maps.store');
  assert.ok(store.validMapId('cmap_abc123_x1y2z') && !store.validMapId('../x') && !store.validMapId('cmap_'));
  const stored = store.serializeRecord({ map: { blocks: [{ concepts: [{ values: ['a'] }] }] }, updatedAt: '2026-12-07T00:00:00Z', materialName: 'Aula 1' }, 'cmap_abc123');
  assert.strictEqual(store.parseStored(stored).id, 'cmap_abc123');
  assert.strictEqual(store.serializeRecord({ map: {} }, 'cmap_abc123'), null, 'sem blocos não grava');
  assert.ok(routes.includes("router.get('/mapas-conceitos'") && routes.includes("router.put('/mapas-conceitos/:mapId'"));
  assert.ok(app.includes('pushConceptMapToCloud(record);') && app.includes("fetch('/api/quizzes/mapas-conceitos')"));

  // Só Conceito por conceito para alunos; outros modos em "Mais opções" só para o admin.
  assert.ok(app.includes("if (!isGenerateStudyAdmin()) return 'concepts';"));
  assert.ok(app.includes("modeBox.hidden = !isGenerateStudyAdmin();"));
  // Buscar com IA e ✨ Gerar questões pelo modo conceitos.
  assert.ok(app.includes("examStyle: 'bloom', difficulty: 'balanced', generationMode: 'concepts',\n              conceptPrebuiltMap: map, conceptSelected: ids, conceptPerConcept: perConcept"));
  const quick = fs.readFileSync(path.join(__dirname, '..', 'web', 'quick-generate.js'), 'utf8');
  assert.ok(quick.includes("generationMode: 'concepts'") && quick.includes('conceptOnlyMistakes: true'));
  assert.ok(service.includes('conceptId: conceptMap.matchPlanEntry('), 'candidata leva o conceito para o relatório');

  const index = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  assert.ok(index.includes('<option value="concepts" selected>'));
  assert.ok(index.includes('id="generateStudyModeBox"') && index.includes('id="generateStudyPerConceptRow"'));
  assert.ok(app.includes("conceptMapId: typeof q.conceptMapId === 'string'"), 'o conceito sobe com a questão');
  assert.ok(app.includes("renderConceptCoverageHtml(list, list[quizCarouselIndex]?.conceptMapId || '')"));

  console.log('concept_mode: ok');
})().catch(error => { console.error(error); process.exit(1); });

// Resposta que é só uma sigla ("IgM", "Th1", "HPV"): antes o corte de 4 letras
// a apagava e a questão caía como genérica e sem apoio na aula.
{
  const svcSiglas = require('../src/modules/quizzes/quizzes.service.js');
  const index = svcSiglas.buildGroundingIndex('A IgM é o primeiro anticorpo da resposta primária, pentamérica, e ativa fortemente o complemento.\n\nCélulas Th1 produzem interferon gama e ativam macrófagos.');
  const ok = svcSiglas.isQuestionGroundedInMaterial('Qual anticorpo pentamérico surge primeiro na resposta primária?', 'IgM', '', index);
  assert.strictEqual(ok.valid, true, JSON.stringify(ok.reasons));
  assert.strictEqual(svcSiglas.isQuestionGroundedInMaterial('Qual subtipo de linfócito produz interferon gama e ativa macrófagos?', 'Th1', '', index).valid, true);
  assert.strictEqual(svcSiglas.isQuestionGroundedInMaterial('Qual anticorpo pentamérico surge primeiro na resposta primária?', 'IgA', '', index).valid, false, 'sigla que a aula não traz continua recusada');
  // Nome de molécula com uma maiúscula só ("Fc", "Fab"), log de 07/12.
  const fcIndex = svcSiglas.buildGroundingIndex('A porção Fc é formada pelos domínios CH2 e CH3 das duas cadeias pesadas e executa as funções efetoras. O Fab liga o antígeno.');
  const fc = svcSiglas.isQuestionGroundedInMaterial('Na estrutura dos anticorpos IgG, qual região é formada pelos domínios CH2 e CH3 das duas cadeias pesadas e executa as funções efetoras?', 'Fc', '', fcIndex);
  assert.strictEqual(fc.valid, true, JSON.stringify(fc.reasons));
  assert.strictEqual(svcSiglas.isQuestionGroundedInMaterial('Qual região liga o antígeno?', 'Fab', '', fcIndex).valid, true);
  assert.strictEqual(svcSiglas.isQuestionGroundedInMaterial('Na estrutura dos anticorpos, qual região executa as funções efetoras?', 'Na', '', fcIndex).valid, false, 'palavra comum curta não vira termo');
  console.log('Resposta em sigla ancorada na aula: ok');
}

// Buscar com IA: mapa só dos temas pedidos, com trava de blocos e conceitos.
{
  const cm = require('../src/modules/quizzes/concept-map.js');
  const withTopics = cm.buildMapPrompt('texto da aula', ['Estrutura da parede bacteriana']);
  assert.ok(withTopics.includes('SÓ estes temas da prova') && withTopics.includes('"Estrutura da parede bacteriana"'));
  assert.ok(!withTopics.includes('percorra a aula inteira'));
  const whole = cm.buildMapPrompt('texto da aula');
  assert.ok(whole.includes('nenhum conceito fique de fora') && whole.includes('percorra a aula inteira'));
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'web', 'app.js'), 'utf8');
  assert.ok(app.includes('conceptTopics: labels'));
  assert.ok(app.includes("if (focus.text.length < 300) { failures.push(`${item.name}: não achei trecho dos temas`); continue; }"));
  assert.ok(!app.includes('fullText.slice(0, 30000)'));
  console.log('Mapa só dos temas do Buscar com IA: ok');
}
