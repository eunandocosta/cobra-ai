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
  vm.runInContext(['var CONCEPT_BATCH_SIZE = 8;', ...['conceptSeededOrder', 'conceptBlockKind', 'conceptTwoStepColumn', 'buildConceptStudyPlan', 'chunkConceptPlan', 'decodeConceptText', 'computeConceptCoverage'].map(extract),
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

  // ===== Lacunas de aprendizagem (2026-12-10) =====
  // Pontos da aula fora do quadro: ligados ao conceito pelo nome exato, sem repetir célula.
  const points = conceptMap.normalizePoints([
    { titulo: 'Tempo do tipo I', tipo: 'porque', conceito: 'Tipo I', afirmacao: 'O tipo I começa em minutos porque a IgE já está presa ao mastócito antes do contato.' },
    { titulo: 'Tipo I de novo', tipo: 'porque', conceito: 'Tipo I', afirmacao: 'O tipo I começa em minutos porque a IgE já está presa ao mastócito antes do contato.' },
    { titulo: 'Hiper tipo IV', tipo: 'numero', conceito: 'Hiper-Tipo IV', afirmacao: 'A leitura do teste de contato é feita em 48 a 72 horas depois da aplicação.' },
    { titulo: 'Curto', tipo: 'numero', conceito: '', afirmacao: 'Curto demais.' },
    { titulo: 'Conduta', tipo: 'tipo-inventado', conceito: 'nenhum', afirmacao: 'Na anafilaxia a primeira conduta é adrenalina intramuscular na coxa.' }
  ], map.blocks);
  assert.deepStrictEqual(points.map(point => [point.id, point.type, point.conceptId]), [['p1', 'porque', 'b1c1'], ['p2', 'numero', ''], ['p3', 'definicao', '']], 'repetido e curto saem; nome parecido não liga; tipo desconhecido vira definição');
  const mapWithPoints = { ...map, points };
  // Mapa da aula inteira faz a segunda leitura dos pontos; se ela falhar, o mapa segue sem "points".
  let calls = 0;
  const built = await conceptMap.buildConceptMap('x'.repeat(300), {
    genAI: {},
    generateWithFallback: async (ai, options) => {
      calls++;
      const wantsPoints = Boolean(options.generationConfig.responseSchema.properties.pontos);
      if (wantsPoints) assert.ok(options.generationConfig.responseSchema.properties.pontos.items.properties.conceito.enum.includes('nenhum'), 'conceito do ponto é lista fechada');
      return { result: { response: { text: () => JSON.stringify(wantsPoints
        ? { pontos: [{ titulo: 'Tempo', tipo: 'porque', conceito: 'A', afirmacao: 'A começa antes de B porque o mediador já está pronto na célula.' }] }
        : { tema: 't', blocos: [{ nome: 'G', dimensoes: ['Causa'], conceitos: [{ nome: 'A', profundidade: 'aprofundado', valores: ['x'] }, { nome: 'B', profundidade: 'aprofundado', valores: ['y'] }] }], confusoes: [] }) } } };
    }
  });
  assert.strictEqual(calls, 2);
  assert.deepStrictEqual(built.points.map(point => point.conceptId), ['b1c1']);
  const noPoints = await conceptMap.buildConceptMap('x'.repeat(300), {
    genAI: {},
    generateWithFallback: async (ai, options) => {
      if (options.generationConfig.responseSchema.properties.pontos) throw new Error('fora do ar');
      return { result: { response: { text: () => JSON.stringify({ tema: 't', blocos: [{ nome: 'G', dimensoes: ['Causa'], conceitos: [{ nome: 'A', valores: ['x'] }, { nome: 'B', valores: ['y'] }] }], confusoes: [] }) } } };
    }
  });
  assert.strictEqual(noPoints.points, undefined, 'sem pontos o app pede de novo depois');

  // Plano: cada ponto vira uma linha; o do conceito vem logo depois dele, o solto no fim.
  const planPoints = JSON.parse(JSON.stringify(ui.buildConceptStudyPlan(mapWithPoints, { perConcept: 1 })));
  const pointLines = planPoints.filter(entry => entry.direction === 'ponto');
  assert.deepStrictEqual(pointLines.map(entry => [entry.pointId, entry.conceptId, entry.step]), [['p1', 'b1c1', 2], ['p2', 'p2', 2], ['p3', 'p3', 2]]);
  assert.strictEqual(planPoints.findIndex(entry => entry.pointId === 'p1'), planPoints.findIndex(entry => entry.conceptId === 'b1c1') + 1);
  assert.ok(!ui.buildConceptStudyPlan(mapWithPoints, { perConcept: 1, pointsOff: ['p1', 'p3'] }).some(entry => entry.pointId === 'p1' || entry.pointId === 'p3'), 'ponto desmarcado sai');
  assert.ok(!ui.buildConceptStudyPlan(mapWithPoints, { selected: ['b1c2'], perConcept: 1, loosePoints: 'selected' }).some(entry => entry.direction === 'ponto'), 'tentar de novo um conceito não puxa pontos soltos');
  // Nova rodada avança: quem já reconheceu ganha a situação curta, ponto acertado não volta,
  // ponto no Caderno de Erros volta, célula ainda não cobrada vem antes.
  const progress = { recognized: ['b1c1'], applied: [], pointsAsked: ['p1', 'p2'], pointsBad: ['p2'], cellsAsked: ['b1c2|Motor imune'] };
  const advanced = JSON.parse(JSON.stringify(ui.buildConceptStudyPlan(mapWithPoints, { perConcept: 1, round: 2, progress })));
  const applied = advanced.find(entry => entry.conceptId === 'b1c1' && entry.direction !== 'contraste');
  assert.strictEqual(applied.direction, 'aplicar');
  assert.strictEqual(applied.step, 3);
  assert.ok(applied.findings.length >= 2 && applied.distractors.length === 3);
  assert.deepStrictEqual(advanced.filter(entry => entry.direction === 'ponto').map(entry => entry.pointId), ['p2', 'p3']);
  const typeIIline = advanced.find(entry => entry.conceptId === 'b1c2');
  assert.notStrictEqual(typeIIline.askDimension || typeIIline.givenDimension, 'Motor imune', 'célula já cobrada fica para depois');
  assert.ok(!ui.buildConceptStudyPlan(mapWithPoints, { perConcept: 1, round: 3, progress: { recognized: ['b1c1'], applied: ['b1c1'] } }).some(entry => entry.direction === 'aplicar'), 'já aplicou: volta às células');

  // Grupo de 2 conceitos: nunca "qual dos dois"; nomes de outros grupos completam as alternativas.
  const twoMap = { blocks: [
    { id: 'b1', name: 'Formas', dimensions: ['Local', 'Função'], concepts: [{ id: 'b1c1', name: 'Membrana', values: ['superfície', 'sinaliza'] }, { id: 'b1c2', name: 'Secretado', values: ['sangue', 'neutraliza'] }] },
    { id: 'b2', name: 'Isotipos', dimensions: ['Cadeia'], concepts: [{ id: 'b2c1', name: 'IgA', values: ['alfa'] }, { id: 'b2c2', name: 'IgG', values: ['gama'] }, { id: 'b2c3', name: 'IgM', values: ['mi'] }] }
  ], confusions: [] };
  const twoPlan = JSON.parse(JSON.stringify(ui.buildConceptStudyPlan(twoMap, { perConcept: 2 })));
  assert.ok(twoPlan.filter(entry => entry.blockName === 'Formas').every(entry => entry.direction === 'causa_para_efeito'));
  assert.deepStrictEqual(twoPlan.filter(entry => entry.conceptId === 'b1c1').map(entry => entry.askDimension).sort(), ['Função', 'Local'], 'duas colunas diferentes, sem repetir');
  const padded = twoPlan.find(entry => entry.blockName === 'Isotipos' && entry.direction === 'efeito_para_causa');
  assert.strictEqual(padded.distractors.length, 3);
  assert.ok(padded.distractors.every(name => ['IgA', 'IgG', 'IgM', 'Membrana', 'Secretado'].includes(name)), 'só nomes reais do mapa');

  // Progresso a partir das questões salvas e reposição das linhas barradas.
  vm.runInContext(['conceptLooksLikeCase', 'conceptItemIsPlainApply', 'conceptProgressFromItems', 'conceptPlanLineKey', 'conceptPlanMissingLines'].map(extract).join('\n') + '\nthis.api2 = { conceptProgressFromItems, conceptPlanLineKey, conceptPlanMissingLines };', sandbox);

  // ===== Aula com muitos conceitos: mapa recolhido e tela de quantidade (2026-12-10) =====
  vm.runInContext(extract('conceptPlanParts') + '\nthis.api3 = { conceptPlanParts };', sandbox);
  const partsOf = blocks => JSON.parse(JSON.stringify(sandbox.api3.conceptPlanParts(blocks)));
  assert.deepStrictEqual(partsOf([{ id: 'a', questions: 20 }, { id: 'b', questions: 18 }]), [{ blockIds: ['a', 'b'], questions: 38 }], 'aula pequena: uma parte só');
  const bigBlocks = [13, 12, 10, 12, 9, 8, 13, 10, 13, 7, 7, 8].map((questions, index) => ({ id: `b${index}`, questions }));
  const bigParts = partsOf(bigBlocks.concat([{ id: 'solto', questions: 15, done: true }]));
  assert.ok(bigParts.length >= 4 && bigParts.length <= 5, 'aula grande vira 4 a 5 partes');
  assert.strictEqual(bigParts.reduce((sum, part) => sum + part.questions, 0), 137, 'nenhuma questão some na divisão');
  assert.deepStrictEqual(bigParts.flatMap(part => part.blockIds).slice(0, 12), bigBlocks.map(block => block.id), 'blocos inteiros, na ordem da aula');
  assert.ok(bigParts.every(part => part.questions >= 15 && part.questions <= 45), 'partes de tamanho parecido');
  assert.strictEqual(bigParts[bigParts.length - 1].blockIds.includes('solto'), true, 'pontos soltos ficam no fim');
  const resumed = partsOf(bigBlocks.map((block, index) => ({ ...block, done: index < 2 })));
  assert.strictEqual(resumed[0].blockIds[0], 'b2', 'bloco que já tem questões vai para o fim: a sugestão é a parte seguinte');
  assert.deepStrictEqual(partsOf([{ id: 'a', questions: 0 }]), [], 'nada marcado: nenhuma parte');
  const appSource = require('fs').readFileSync(require('path').join(__dirname, '..', 'web', 'app.js'), 'utf8');
  assert.ok(appSource.includes('data-block-toggle') && appSource.includes('class="concept-fold-body" hidden'), 'o quadro de cada bloco começa recolhido');
  assert.ok(appSource.includes('Sugerido pelo app') && appSource.includes('data-qty-confirm'), 'tela de quantidade com a sugestão do app');
  assert.ok(!appSource.includes('concept-stepper'), 'o controle pequeno de quantidade saiu');
  assert.ok(appSource.includes("selected: choice.selectedAll || choice.selected"), 'o mapa guarda tudo o que está marcado, não só a parte gerada');
  assert.ok(appSource.includes("loosePoints: narrowRound || choice.loose === false ? 'selected' : 'all'"), 'pontos soltos só entram na parte que os inclui');
  const foldCss = require('fs').readFileSync(require('path').join(__dirname, '..', 'web', 'design-system.css'), 'utf8');
  assert.ok(foldCss.includes('.concept-map-blocks.is-folded') && foldCss.includes('.concept-qty-option.is-suggested'));
  const saved = [
    { conceptMapId: 'm1', conceptId: 'b1c1', conceptDirection: 'causa_para_efeito', conceptDimension: 'Motor imune', quizStats: { correct: 1 } },
    { conceptMapId: 'm1', conceptId: 'b1c2', conceptDirection: 'efeito_para_causa', conceptDimension: 'Lesão na pele', quizStats: { correct: 1 } },
    { conceptMapId: 'm1', conceptId: 'b1c2', conceptDirection: 'causa_para_efeito', conceptDimension: 'Motor imune', errorNotebook: { active: true } },
    { conceptMapId: 'm1', conceptId: 'b1c1', conceptDirection: 'ponto', conceptPointId: 'p1', quizStats: { correct: 1 } },
    { conceptMapId: 'm1', conceptId: 'p2', conceptDirection: 'ponto', conceptPointId: 'p2', errorNotebook: { active: true } },
    { conceptMapId: 'm1', conceptId: 'b1c4', conceptDirection: 'aplicar', quizStats: { lastStatus: 'correct' } },
    { conceptMapId: 'outro', conceptId: 'b1c3', conceptDirection: 'causa_para_efeito', quizStats: { correct: 1 } }
  ];
  const fromItems = JSON.parse(JSON.stringify(sandbox.api2.conceptProgressFromItems('m1', saved)));
  assert.deepStrictEqual(fromItems.recognized, ['b1c1'], 'com erro no Caderno o conceito não sobe de degrau');
  assert.deepStrictEqual(fromItems.applied, ['b1c4']);
  assert.deepStrictEqual([fromItems.pointsAsked, fromItems.pointsBad], [['p1', 'p2'], ['p2']]);
  assert.ok(fromItems.cellsAsked.includes('b1c2|Lesão na pele'));
  const missingLines = sandbox.api2.conceptPlanMissingLines(planPoints, [
    { conceptId: 'b1c1', conceptDirection: planPoints[0].direction, conceptDimension: planPoints[0].askDimension || planPoints[0].givenDimension },
    { conceptId: 'b1c1', conceptDirection: 'ponto', conceptPointId: 'p1' }
  ]);
  assert.strictEqual(missingLines.length, planPoints.filter(entry => entry.direction !== 'contraste').length - 2, 'só as linhas sem questão voltam');
  assert.ok(!missingLines.some(entry => entry.pointId === 'p1') && missingLines.some(entry => entry.conceptId === 'b1c2'));

  // Servidor: linhas novas no plano, nível pelo que a questão exige e ligação pelo id do ponto.
  const newLines = [...pointLines, applied].map(conceptMap.sanitizePlanEntry);
  assert.ok(newLines.every(Boolean));
  assert.deepStrictEqual(newLines.map(conceptMap.planEntryLevel), ['intermediario', 'intermediario', 'intermediario', 'avancado']);
  assert.strictEqual(conceptMap.planEntryLevel({ direction: 'ponto', pointType: 'conduta' }), 'avancado');
  assert.strictEqual(conceptMap.sanitizePlanEntry({ direction: 'ponto', pointId: 'p9', conceptId: 'p9', statement: 'curto' }), null);
  const newInstructions = conceptMap.buildConceptPlanInstructions(newLines, 'Hipersensibilidades');
  assert.ok(newInstructions.includes('[p1, ponto]') && newInstructions.includes('Pergunte o PORQUÊ') && newInstructions.includes('[b1c1, aplicar]'));
  assert.ok(newInstructions.includes('Nunca invente nome de conceito'));
  const byPoint = conceptMap.matchPlanEntry({ conceito_id: 'p1', sentido: 'ponto' }, newLines, new Set());
  assert.strictEqual(byPoint.entry.conceptId, 'b1c1');
  assert.strictEqual(conceptMap.matchPlanEntry({ texto_resposta_correta: 'qualquer coisa' }, newLines.slice(0, 3), new Set()), null, 'linha de ponto não liga por resposta vazia');
  const serviceSource = fs.readFileSync(path.join(__dirname, '../src/modules/quizzes/quizzes.service.js'), 'utf8');
  assert.ok(serviceSource.includes('"contraste", "ponto", "aplicar"') && serviceSource.includes('conceptPointId: entry.pointId') && serviceSource.includes('pointsFor'));
  assert.ok(app.includes('conceptPointId: typeof q.conceptPointId') && app.includes('conceptDimension: typeof q.conceptDimension'), 'degrau e ponto vão para a nuvem com a questão');
  assert.ok(app.includes('requestConceptPoints(materialText, record.map)'), 'mapa antigo ganha os pontos sem refazer o quadro');

  // Cobertura honesta: verde só com todas as questões do conceito certas; pontos soltos têm barra própria.
  const honest = JSON.parse(JSON.stringify(ui.computeConceptCoverage([
    { conceptId: 'b1c1', quizStats: { correct: 1 } },
    { conceptId: 'b1c1', conceptPointId: 'p1', quizStats: { attempts: 0 } },
    { conceptId: 'b1c2', quizStats: { correct: 1 } },
    { conceptId: 'p2', conceptPointId: 'p2', quizStats: { correct: 1 } }
  ], mapWithPoints, ['b1c1', 'b1c2'])));
  assert.deepStrictEqual(honest.map(concept => [concept.id, concept.status, concept.right, concept.total]), [['b1c1', 'part', 1, 2], ['b1c2', 'ok', 1, 1], ['p2', 'ok', 1, 1]]);
  const coverageCss = fs.readFileSync(path.join(__dirname, '../web/design-system.css'), 'utf8');
  assert.ok(coverageCss.includes('.concept-coverage-bar i.is-part') && coverageCss.includes('.concept-point-row'));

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
  // O lote do modo conceitos vai inteiro (sem a divisão do ENARE), passando antes pelo banco compartilhado.
  assert.ok(service.includes("if (payload.generationMode === 'concepts') return this.generateConceptsWithBank(payload);"));
  assert.ok(/if \(!bank.eligible\(payload, uid\)\) return this.generateQuestionsWithRetry\(payload\);/.test(service));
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
  vm.runInContext(['var CONCEPT_BATCH_SIZE = 8;', ...['conceptSeededOrder', 'conceptBlockKind', 'conceptTwoStepColumn', 'buildConceptStudyPlan', 'chunkConceptPlan', 'conceptStyleConfig', 'splitConceptBatchesByStyle'].map(extract),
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
