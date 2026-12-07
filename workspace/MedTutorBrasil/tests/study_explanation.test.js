// Explicação didática, complemento "além da aula" com crédito e "Fixe com suas palavras".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const explanation = require('../src/modules/quizzes/explanation');

const fakeGenerate = responder => async (genAI, options, prompt) => ({
  result: { response: { text: () => JSON.stringify(responder(prompt, options)) } }
});
const article = {
  title: 'Immune complex-mediated hypersensitivity', journal: 'J Immunol', journalAbbrev: 'J Immunol', year: '2021',
  authors: [{ lastName: 'Silva', initials: 'AB' }, { lastName: 'Costa', initials: 'C' }, { lastName: 'Lima', initials: 'D' }],
  pmid: '123456', doi: '10.1/x', url: 'https://pubmed.ncbi.nlm.nih.gov/123456/',
  abstract: 'Type III hypersensitivity reactions are caused by deposition of antigen-antibody immune complexes in tissues, activating complement and recruiting neutrophils, as in serum sickness and lupus nephritis.'
};

(async () => {
  // Campos da IA viram campos do item; complemento sem busca não é proposto.
  const fields = explanation.explanationFieldsFromModel({ ideia_central: ' Tipo III = imunocomplexos ', justificativa: 'Porque…', perola_clinica: 'III = complexo', complemento_fora_da_aula: 'Doença do soro é exemplo.', busca_complemento: 'type III hypersensitivity' });
  assert.strictEqual(fields.keyIdea, 'Tipo III = imunocomplexos');
  assert.deepStrictEqual(fields.complement, { proposal: 'Doença do soro é exemplo.', query: 'type III hypersensitivity' });
  assert.strictEqual(explanation.explanationFieldsFromModel({ complemento_fora_da_aula: 'x', busca_complemento: '' }).complement, undefined);

  // Complemento sustentado por um artigo: texto reescrito do resumo + crédito aos autores.
  const questions = [
    { question: 'Qual o motor do tipo III?', complement: { proposal: 'Doença do soro é exemplo de tipo III.', query: 'type III hypersensitivity' } },
    { question: 'Sem complemento' },
    { question: 'Nada encontrado', complement: { proposal: 'Algo raro.', query: 'nothing' } }
  ];
  await explanation.attachVerifiedComplements(questions, {
    genAI: {},
    search: async query => (query === 'nothing' ? [] : [article]),
    generateWithFallback: fakeGenerate(prompt => {
      assert.ok(prompt.includes('Resumo: Type III'), 'a conferência lê o resumo do artigo');
      return [{ indice: 0, artigo: 1, texto: 'Na doença do soro, imunocomplexos se depositam nos tecidos e ativam o complemento.' }];
    })
  });
  assert.strictEqual(questions[0].complement.text, 'Na doença do soro, imunocomplexos se depositam nos tecidos e ativam o complemento.');
  assert.strictEqual(questions[0].complement.cite, '(Silva et al., 2021)');
  assert.ok(questions[0].complement.reference.includes('Silva AB, Costa C, Lima D. Immune complex-mediated hypersensitivity.'));
  assert.ok(questions[0].complement.reference.includes('PMID: 123456'));
  assert.strictEqual(questions[0].complement.url, 'https://pubmed.ncbi.nlm.nih.gov/123456/');
  assert.strictEqual(questions[1].complement, undefined);
  assert.strictEqual(questions[2].complement, undefined, 'sem artigo, o complemento cai');

  // Resumo não sustenta (artigo 0) ou IA fora do ar: complemento cai, nada quebra.
  const unsupported = [{ question: 'Q', complement: { proposal: 'P', query: 'q' } }];
  await explanation.attachVerifiedComplements(unsupported, { genAI: {}, search: async () => [article], generateWithFallback: fakeGenerate(() => [{ indice: 0, artigo: 0, texto: '' }]) });
  assert.strictEqual(unsupported[0].complement, undefined);
  const failing = [{ question: 'Q', complement: { proposal: 'P', query: 'q' } }];
  await explanation.attachVerifiedComplements(failing, { genAI: {}, search: async () => [article], generateWithFallback: async () => { throw new Error('503'); } });
  assert.strictEqual(failing[0].complement, undefined);
  const noAbstract = [{ question: 'Q', complement: { proposal: 'P', query: 'q' } }];
  await explanation.attachVerifiedComplements(noAbstract, { genAI: {}, search: async () => [{ ...article, abstract: '' }], generateWithFallback: fakeGenerate(() => [{ indice: 0, artigo: 1, texto: 'x' }]) });
  assert.strictEqual(noAbstract[0].complement, undefined, 'artigo sem resumo não serve de fonte');

  // "Explicar melhor": distratores por letra, sem a correta.
  const explained = await explanation.explainQuestion({ question: 'Pênfigo vulgar é de qual tipo?', options: ['Tipo I', 'Tipo II', 'Tipo III', 'Tipo IV'], correctIndex: 1 }, {
    genAI: {},
    search: async () => [],
    generateWithFallback: fakeGenerate(() => ({
      ideia_central: 'Pênfigo vulgar é tipo II.', justificativa: 'Autoanticorpos atacam a adesão entre células.', perola_clinica: 'Bolha = cola solta.',
      analise_distratores: [{ letra: 'A', explicacao: 'Tipo I é IgE.' }, { letra: 'B', explicacao: 'não deveria entrar' }, { letra: 'D', explicacao: 'Tipo IV é célula T.' }],
      complemento_fora_da_aula: '', busca_complemento: ''
    }))
  });
  assert.strictEqual(explained.keyIdea, 'Pênfigo vulgar é tipo II.');
  assert.deepStrictEqual(explained.distractorAnalysis, { A: 'Tipo I é IgE.', D: 'Tipo IV é célula T.' });
  assert.strictEqual(explained.complement, null);
  await assert.rejects(() => explanation.explainQuestion({ question: 'x', options: ['a'], correctIndex: 0 }, {}), /incompleta/);

  // Conferir escrita: retorno sem nota.
  const checked = await explanation.checkWrittenAnswer({ question: 'Q', referenceAnswer: 'R', studentText: 'minha explicação' }, { genAI: {}, generateWithFallback: fakeGenerate(() => ({ absorvido: true, retorno: 'Boa.' })) });
  assert.deepStrictEqual(checked, { absorbed: true, feedback: 'Boa.' });
  await assert.rejects(() => explanation.checkWrittenAnswer({ question: 'Q', referenceAnswer: 'R', studentText: '' }, {}), /Escreva/);

  // A geração pede os campos novos e proíbe justificar com "segundo o material".
  const service = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.service.js'), 'utf8');
  assert.ok(service.includes('...explanation.EXPLANATION_SCHEMA_PROPERTIES'));
  assert.ok(service.includes('"ideia_central",') && service.includes('"busca_complemento",'));
  assert.ok(service.includes('explanation.attachVerifiedComplements(formatadas'));
  assert.ok(/segundo o material/.test(explanation.EXPLANATION_SCHEMA_PROPERTIES.justificativa.description));
  const routes = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.routes.js'), 'utf8');
  assert.ok(routes.includes("'/explicar'") && routes.includes("'/conferir-escrita'"));

  // Front: funções puras extraídas do app.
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
  const sandbox = { Date, Math, Number, Object, String, JSON };
  vm.createContext(sandbox);
  vm.runInContext([
    'var STUDY_WRITTEN_MAX = 5;',
    'function escapeHtml(s){return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");}',
    'function jsAttrArg(v){return JSON.stringify(String(v)).replace(/"/g,"&quot;");}',
    ...['studyRichInline', 'hasDidacticExplanation', 'renderStudyComplementHtml', 'renderStudyExplanationHtml', 'renderWrittenPracticeHtml', 'recordWrittenAnswer', 'applyExplanationToItem'].map(extract),
    'this.api = { renderStudyExplanationHtml, renderWrittenPracticeHtml, recordWrittenAnswer, applyExplanationToItem };'
  ].join('\n'), sandbox);
  const ui = sandbox.api;

  const item = { id: 'q1', keyIdea: 'Angioedema é profundo.', perola_clinica: 'Superficial coça; profundo incha.', complement: { text: 'Pode ocorrer sem urticária.', cite: '(Silva et al., 2021)', reference: 'Silva AB. Título. J. 2021.', url: 'https://pubmed.ncbi.nlm.nih.gov/1/' } };
  const html = ui.renderStudyExplanationHtml(item, { chosenIndex: 0, correctIndex: 1, correctReason: 'A histamina age em vasos mais fundos.', distractorEntries: [[0, 'Derme superficial é urticária.'], [2, 'Corpo todo é anafilaxia.']] });
  assert.ok(html.includes('A ideia em 1 frase') && html.includes('Angioedema é profundo.'));
  assert.ok(html.includes('Por que é a B'));
  assert.ok(html.includes('Por que a sua (A) não é') && html.includes('Derme superficial é urticária.'));
  assert.ok(html.includes('E as outras alternativas') && html.includes('Corpo todo é anafilaxia.'));
  assert.ok(html.includes('Para lembrar'));
  assert.ok(html.includes('Além da aula') && html.includes('(Silva et al., 2021)') && html.includes('Fonte: Silva AB.') && html.includes('Abrir no PubMed'));
  assert.ok(!html.includes('Explicar melhor'));
  const oldHtml = ui.renderStudyExplanationHtml({ id: 'old', justificativa: 'Está no material.' }, { correctIndex: 0, correctReason: 'Está no material.' });
  assert.ok(oldHtml.includes('Explicar melhor'), 'questão antiga oferece a explicação nova');
  assert.ok(!ui.renderStudyExplanationHtml({ id: 'x', keyIdea: 'k', complement: { text: 'sem fonte' } }, {}).includes('Além da aula'), 'complemento sem referência não aparece');

  // Escrita: guarda só as 5 últimas e mostra a última.
  const card = { id: 'c1' };
  for (let n = 1; n <= 7; n++) ui.recordWrittenAnswer(card, { text: `escrita ${n}`, at: `2026-12-0${Math.min(n, 9)}T12:00:00Z` });
  assert.strictEqual(card.writtenAnswers.length, 5);
  assert.strictEqual(card.writtenAnswers[0].text, 'escrita 3');
  ui.recordWrittenAnswer(card, { text: 'final', absorbed: false, feedback: 'Faltou a via aérea.' });
  const written = ui.renderWrittenPracticeHtml(card, 'slot1');
  assert.ok(written.includes('Você escreveu') && written.includes('“final”') && written.includes('Faltou a via aérea.'));
  assert.ok(written.includes('não vale nota') && written.includes('Só salvar') && written.includes('Conferir'));

  // Explicação nova substitui a antiga; complemento sem fonte é removido.
  const legacy = { keyIdea: '', justificativa: 'velha', tripartite: { correctReason: 'velha', distractorAnalysis: { A: 'x' } }, complement: { text: 'antigo', reference: 'r' } };
  ui.applyExplanationToItem(legacy, { keyIdea: 'nova', justificativa: 'porque sim', perola_clinica: 'gancho', distractorAnalysis: { C: 'c' }, complement: null });
  assert.strictEqual(legacy.keyIdea, 'nova');
  assert.strictEqual(legacy.explanation, 'porque sim');
  assert.strictEqual(JSON.stringify(legacy.tripartite), JSON.stringify({ correctReason: 'porque sim', distractorAnalysis: { C: 'c' }, pearl: 'gancho' }));
  assert.strictEqual(legacy.complement, undefined);

  // Quiz: "Refazer agora" é treino e as escritas sobem para a nuvem.
  assert.ok(/const isTrainingAnswer = retryRemainingMs > 0 \|\| isRedoAnswer;/.test(app));
  assert.ok(app.includes('onclick="retryQuizNow('));
  assert.ok(app.includes('writtenAnswers: Array.isArray(q.writtenAnswers)') && app.includes('complement: firestoreSafeValue(q.complement'));

  console.log('study_explanation: ok');
})().catch(error => { console.error(error); process.exit(1); });

// "Certa." mostra o porquê: justificativa que abre repetindo o caso pula para a frase seguinte.
{
  const appSource = require('fs').readFileSync(require('path').join(__dirname, '..', 'web', 'app.js'), 'utf8');
  const grab = name => appSource.match(new RegExp(`    function ${name}\\([\\s\\S]*?\\n    }\\n`))[0];
  const ctx = {};
  require('vm').runInNewContext(`${grab('quizShortReason')}${grab('quizWhyReason')}; this.quizWhyReason = quizWhyReason;`, ctx);
  const stem = 'Homem de 38 anos com doença de Lyme confirmada, infecção persistente por Borrelia burgdorferi após picada de carrapato Ixodes, embora haja controle da carga bacteriana. Qual achado é esperado na resposta humoral?';
  const why = ctx.quizWhyReason('Na doença de Lyme em humanos, a infecção persistente por Borrelia burgdorferi surge após a picada do carrapato Ixodes. A bactéria induz plasmablastos extrafoliculares e impede centros germinativos funcionais. Por isso o controle é parcial.', stem);
  require('assert').ok(why.startsWith('A bactéria induz plasmablastos'), why);
  require('assert').strictEqual(ctx.quizWhyReason('O bloqueio duplo atenua a fibrose. Mais.', 'Por que usar IECA?'), 'O bloqueio duplo atenua a fibrose.');
  require('assert').ok(appSource.includes("correctShort: quizWhyReason(correctReason, item.question || item.front || '')"));
  const explanationSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'modules', 'quizzes', 'explanation.js'), 'utf8');
  require('assert').ok(explanationSrc.includes('A 1ª frase já diz por que a resposta certa é a certa'));
  console.log('Porquê da correta sem repetir o caso: ok');
}
