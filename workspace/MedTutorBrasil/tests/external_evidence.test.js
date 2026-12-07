// Conceitos sem texto na aula: artigo com confirmação, crédito e filtro "só o que falta".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const external = require('../src/modules/quizzes/external-evidence');

(async () => {
  const plan = [
    { conceptId: 'b1c1', conceptName: 'Th1', blockName: 'Subtipos de linfócitos T', direction: 'causa_para_efeito', answer: 'IFN-γ' },
    { conceptId: 'b1c1', conceptName: 'Th1', blockName: 'Subtipos de linfócitos T', direction: 'efeito_para_causa', answer: 'Th1' },
    { conceptId: 'b1c2', conceptName: 'Th22', blockName: 'Subtipos de linfócitos T', direction: 'causa_para_efeito', answer: 'IL-22' },
    { conceptId: 'b1c1', conceptName: 'Th1', direction: 'contraste', answer: 'Th1' }
  ];
  assert.deepStrictEqual(external.conceptsFromPlan(plan).map(concept => concept.id), ['b1c1', 'b1c2']);

  const calls = [];
  const replies = [
    JSON.stringify([{ conceito_id: 'b1c1', busca: 'Th1 cells skin' }, { conceito_id: 'b1c2', busca: 'Th22 cells skin' }]),
    JSON.stringify([{ conceito_id: 'b1c1', texto: 'Células Th1 produzem interferon gama e ativam macrófagos na pele inflamada, sustentando a resposta contra patógenos intracelulares e a dermatite de contato.' }])
  ];
  const generateWithFallback = async (genAI, options, prompt) => {
    calls.push(prompt);
    const text = replies.shift();
    return { result: { response: { text: () => text } } };
  };
  const searches = [];
  const search = async query => {
    searches.push(query);
    if (query.startsWith('Th22')) return [{ title: 'Sem resumo', abstract: 'curto' }];
    return [{ title: 'Th1 in skin', journal: 'J Derm', year: '2024', authors: ['Silva A', 'Souza B'], abstract: 'Th1 cells produce interferon gamma and activate macrophages in inflamed skin. '.repeat(4), url: 'https://europepmc.org/abstract/MED/1', pmid: '1' }];
  };
  const result = await external.buildExternalConceptEvidence(plan, 'Imunologia da pele', { genAI: {}, generateWithFallback, search });
  assert.deepStrictEqual(searches.sort(), ['Th1 cells skin', 'Th22 cells skin']);
  assert.ok(calls[0].includes('DENTRO do tema da aula') && calls[0].includes('Imunologia da pele'), 'busca presa ao tema da aula');
  assert.ok(calls[1].includes('só traduza'), 'tradução fiel');
  assert.deepStrictEqual([...result.byConcept.keys()], ['b1c1'], 'Th22 sem resumo útil fica de fora');
  assert.ok(result.block.includes('ARTIGOS CIENTÍFICOS') && result.block.includes('interferon gama'));
  assert.ok(result.instructions.includes('Th1 (b1c1)') && result.instructions.includes('SOMENTE o trecho do artigo'));

  const items = [{ conceptId: 'b1c1', question: 'Que citocina as células Th1 produzem para ativar macrófagos?', answer: 'IFN-γ', complement: { text: 'x' } }, { conceptId: 'b1c3' },
    { conceptId: 'b1c1', question: 'Que achado é esperado na resposta humoral?', answer: 'Plasmablastos sem centros germinativos' }];
  const kept = external.creditExternalConceptItems(items, result.byConcept);
  assert.strictEqual(kept.length, 2, 'questão do artigo sem o conceito fica de fora');
  assert.ok(!kept.includes(items[2]));
  assert.strictEqual(items[0].externalEvidence, true);
  assert.ok(items[0].complement.text.includes('A aula não trazia texto suficiente sobre Th1'));
  assert.ok(items[0].complement.reference && items[0].complement.cite);
  assert.strictEqual(items[1].externalEvidence, undefined);

  // Artigo do tema sobre outro assunto não serve: o conceito precisa aparecer.
  const terms = external.conceptTerms({ name: 'IgM (imunoglobulina M)' }, ['IgM', 'immunoglobulin M']);
  assert.strictEqual(external.articleMentionsConcept({ title: 'B cell responses in Lyme disease', abstract: 'Borrelia induces extrafollicular plasmablasts and lacks germinal centers.' }, terms), false);
  assert.strictEqual(external.articleMentionsConcept({ title: 'x', abstract: 'Persistent IgM antibodies after Borrelia infection.' }, terms), true);
  {
    const replies2 = [
      JSON.stringify([{ conceito_id: 'c9', busca: 'IgM antibody response', termos: ['IgM', 'immunoglobulin M'] }]),
      JSON.stringify([{ conceito_id: 'c9', texto: 'A IgM é o primeiro anticorpo da resposta primária e persiste na infecção por Borrelia quando a troca de classe atrasa nos centros germinativos.' }])
    ];
    const gen2 = async () => { const text = replies2.shift(); return { result: { response: { text: () => text } } }; };
    const search2 = async () => [
      { title: 'B cell responses in Lyme disease', abstract: 'Borrelia induces extrafollicular plasmablasts and lacks functional germinal centers. '.repeat(4) },
      { title: 'IgM persistence', abstract: 'Persistent IgM antibodies are common after Borrelia infection because class switching is delayed. '.repeat(4), authors: ['Lee C'], year: '2025' }
    ];
    const r2 = await external.buildExternalConceptEvidence([{ conceptId: 'c9', conceptName: 'IgM', direction: 'causa_para_efeito', answer: 'IgM' }], 'Imunologia', { genAI: {}, generateWithFallback: gen2, search: search2 });
    assert.strictEqual(r2.byConcept.get('c9').article.title, 'IgM persistence', 'pula o artigo que não fala do conceito');
    assert.ok(r2.instructions.includes('cobrar o PRÓPRIO conceito') && !r2.instructions.includes('outro fato do artigo'));
  }

  // Sem IA ou sem plano: nada é buscado.
  assert.strictEqual((await external.buildExternalConceptEvidence([], 't', { genAI: {}, generateWithFallback, search })).block, '');

  // Servidor: só no modo conceitos e só com a confirmação.
  const controller = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.controller.js'), 'utf8');
  assert.ok(controller.includes("payload.generationMode === 'concepts' && payload.conceptExternalEvidence === true"));
  assert.ok(controller.includes('items = creditExternalConceptItems(items, external.byConcept)'));

  // App: opção só para falta de texto, sempre com confirmação.
  const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  assert.ok(app.includes("noLectureText: conceptCandidates.some(candidate => (candidate.rejectionReasons || []).some(reason => /^evidence:/.test(String(reason))))"));
  assert.ok(app.includes("title: 'Buscar em artigos científicos?'"));
  assert.ok(app.includes('if (ok) startConceptNewRound(mapId, noText.map(entry => entry.id), { external: true });'));
  assert.ok(app.includes("conceptExternalEvidence: config.conceptExternalEvidence === true"));

  // Filtro "só o que falta".
  const start = app.indexOf('    function isQuizAnswered(question) {');
  const end = app.indexOf('    function setQuizProgressFilter(mode) {');
  const box = { isInMistakeNotebook: item => Boolean(item.errorNotebook?.active) };
  vm.createContext(box);
  vm.runInContext(app.slice(start, end) + '\nthis.match = matchesQuizProgressFilter;', box);
  const deck = [
    { id: 'novo', quizStats: { attempts: 0, lastStatus: 'unanswered' } },
    { id: 'errou', quizStats: { attempts: 1, lastStatus: 'incorrect' }, errorNotebook: { active: true } },
    { id: 'acertou', quizStats: { attempts: 1, lastStatus: 'correct' } },
    { id: 'acertou-no-caderno', quizStats: { attempts: 2, lastStatus: 'correct' }, errorNotebook: { active: true } },
    { id: 'sem-stats' }
  ];
  const pick = mode => deck.filter(item => box.match(item, mode)).map(item => item.id);
  assert.deepStrictEqual(pick('unanswered'), ['novo', 'sem-stats']);
  assert.deepStrictEqual(pick('not_mastered'), ['errou', 'acertou-no-caderno']);
  assert.deepStrictEqual(pick('pending'), ['novo', 'errou', 'acertou-no-caderno', 'sem-stats']);
  assert.strictEqual(pick('all').length, 5);
  const index = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  assert.ok(index.includes('id="qzProgressFilter"') && index.includes("onclick=\"setQuizProgressFilter('pending')\""));
  assert.ok(app.includes("setQuizProgressFilter(quizProgressFilter === 'pending' ? 'all' : 'pending')"), 'atalho no quadro de cobertura');
  assert.ok(app.includes('const pool = getFilteredQuestions().filter(q => !q.flashcardOnly);'), 'conta só a matéria/slide selecionado');

  console.log('external_evidence: ok');
})().catch(error => { console.error(error); process.exit(1); });
