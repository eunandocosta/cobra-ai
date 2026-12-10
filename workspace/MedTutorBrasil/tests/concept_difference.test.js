// Questão "qual a diferença entre os tipos": sugerida no mapa e montada pelo código.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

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
const sandbox = { escapeHtml: value => String(value).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])) };
vm.createContext(sandbox);
const names = ['conceptSeededOrder', 'conceptBlockKind', 'conceptTwoStepColumn', 'buildConceptStudyPlan', 'conceptDiffNorm', 'conceptDiffValuesDistinct', 'conceptDiffShortNames',
  'conceptDiffPermutationLabel', 'conceptDiffSeed', 'conceptDiffComparison', 'buildConceptDifferenceSuggestions', 'buildConceptDifferenceItems',
  'conceptComparisonTableHtml', 'conceptPairsCoveredByDifferences', 'withoutCoveredContrasts', 'conceptPlanSummary'];
vm.runInContext([...names.map(extract), `this.api = { ${names.join(', ')} };`].join('\n'), sandbox);
const ui = sandbox.api;

// Mapa real da aula de hanseníase (resumido): a baciloscopia repete "geralmente negativa".
const map = {
  theme: 'Hanseníase',
  blocks: [
    {
      id: 'b1', name: 'Formas Clínicas da Hanseníase',
      dimensions: ['Resistência imunológica', 'Lesões cutâneas', 'Baciloscopia'],
      concepts: [
        { id: 'b1c1', name: 'Hanseníase Indeterminada', depth: 'aprofundado', values: ['Forma inicial da doença', 'Mancha hipocrômica única', 'Geralmente negativa'] },
        { id: 'b1c2', name: 'Hanseníase Tuberculoide', depth: 'aprofundado', values: ['Polo de alta resistência (Th1)', 'Poucas lesões bem delimitadas', 'Geralmente negativa (baixa carga)'] },
        { id: 'b1c3', name: 'Hanseníase Virchowiana', depth: 'aprofundado', values: ['Polo de baixa resistência celular', 'Múltiplas lesões infiltradas', 'Alta carga bacilar, positiva'] },
        { id: 'b1c4', name: 'Hanseníase Dimorfa (Borderline)', depth: 'aprofundado', values: ['Forma intermediária instável', 'Lesões numerosas e assimétricas', 'Positiva ou negativa'] }
      ]
    },
    {
      id: 'b2', name: 'Reações Hansênicas',
      dimensions: ['Mecanismo', 'Manifestação'],
      concepts: [
        { id: 'b2c1', name: 'Reação Tipo 1', depth: 'aprofundado', values: ['Hipersensibilidade celular tardia', 'Lesões antigas inflamam e neurite'] },
        { id: 'b2c2', name: 'Reação Tipo 2', depth: 'aprofundado', values: ['Imunocomplexos', 'Nódulos dolorosos e febre'] }
      ]
    }
  ],
  confusions: [
    { a: 'b1c2', b: 'b1c3', criterion: 'Tuberculoide: alta resistência; virchowiana: baixa resistência.' },
    { a: 'b2c1', b: 'b2c2', criterion: 'Celular × imunocomplexos.' }
  ]
};

const suggestions = JSON.parse(JSON.stringify(ui.buildConceptDifferenceSuggestions(map)));
assert.strictEqual(suggestions.length, 2, 'um card de sugestão por bloco');
const [forms, reactions] = suggestions;
const assoc = forms.entries.find(entry => entry.kind === 'associacao');
assert(assoc, 'bloco com 4 tipos ganha associação');
assert.notStrictEqual(assoc.dimension, 'Baciloscopia', 'coluna com valores repetidos daria dois gabaritos');
assert(forms.entries.some(entry => entry.kind === 'dois_lados' && entry.a === 'b1c2' && entry.b === 'b1c3'), 'par que confunde vira dois lados');
assert.deepStrictEqual(reactions.entries.map(entry => entry.kind), ['dois_lados']);
assert.strictEqual(reactions.title, 'Reações Hansênicas: qual a diferença entre Tipo 1 e Tipo 2?');
assert.deepStrictEqual(ui.conceptDiffShortNames(['Hanseníase Indeterminada', 'Hanseníase Dimorfa (Borderline)']), ['Indeterminada', 'Dimorfa']);

// Desmarcar um tipo: com 2 sobrando no bloco não há associação.
const partial = ui.buildConceptDifferenceSuggestions(map, ['b1c1', 'b1c2', 'b2c1', 'b2c2']);
assert(!partial.some(suggestion => suggestion.entries.some(entry => entry.kind === 'associacao')));

for (const round of [1, 2, 3, 4, 5]) {
  const items = JSON.parse(JSON.stringify(ui.buildConceptDifferenceItems(map, suggestions, { mapId: 'm1', round, subject: 'Derma', slideName: 'Aula 8' })));
  assert.strictEqual(items.length, 3);
  items.forEach(item => {
    assert.strictEqual(item.quizOptions.length, 4);
    assert.strictEqual(new Set(item.quizOptions).size, 4, 'alternativas diferentes');
    assert(item.correctIndex >= 0 && item.correctIndex < 4);
    assert.strictEqual(item.conceptDirection, 'diferenca');
    assert.strictEqual(item.conceptMapId, 'm1');
    assert(item.flashcard.front && item.flashcard.back, 'flashcard com a comparação');
    assert(item.conceptComparison.columns.length >= 2);
  });
  // Associação: o gabarito bate com o enunciado.
  const association = items[0];
  const lines = association.question.split('\n');
  const typeLines = lines.filter(line => /^\d+\. /.test(line)).map(line => line.replace(/^\d+\. /, ''));
  const valueLines = lines.filter(line => line.startsWith('( ) ')).map(line => line.slice(4));
  const column = map.blocks[0].dimensions.indexOf(assoc.dimension);
  const concepts = map.blocks[0].concepts;
  assert.deepStrictEqual(typeLines, ['Indeterminada', 'Tuberculoide', 'Virchowiana', 'Dimorfa']);
  const expected = valueLines.map(value => concepts.findIndex(concept => concept.values[column] === value) + 1);
  assert(!expected.includes(0));
  assert.strictEqual(association.quizOptions[association.correctIndex], expected.join(' – '), `gabarito certo na rodada ${round}`);
  assert.notDeepStrictEqual(expected, [1, 2, 3, 4], 'características nunca na mesma ordem dos tipos');
  // Dois lados: a correta põe cada valor do lado certo; as erradas trocam.
  const sides = items[1];
  const right = sides.quizOptions[sides.correctIndex];
  assert(right.includes('Tuberculoide: Polo de alta resistência (Th1)') && right.includes('Virchowiana: Polo de baixa resistência celular'));
  sides.quizOptions.forEach((option, index) => {
    if (index !== sides.correctIndex) assert(!(option.includes('Tuberculoide: Polo de alta') && option.includes('Tuberculoide: Polo de alta resistência (Th1); Poucas')), 'errada não repete a correta');
  });
  const lengths = sides.quizOptions.map(option => option.length);
  assert(Math.max(...lengths) - Math.min(...lengths) < 40, 'alternativas de tamanho parecido: a maior não entrega a resposta');
}

// O contraste da IA do mesmo par sai do plano (a de dois lados já cobre).
const fullPlan = ui.buildConceptStudyPlan(map, { perConcept: 1 });
assert.strictEqual(fullPlan.filter(entry => entry.direction === 'contraste').length, 2);
assert.strictEqual(ui.withoutCoveredContrasts(fullPlan, suggestions).filter(entry => entry.direction === 'contraste').length, 0);
const summary = ui.conceptPlanSummary(map, null, 1, [], ['b1', 'b2']);
assert.strictEqual(summary.differences, 3);
assert.strictEqual(summary.contrasts, 0);
assert.strictEqual(summary.total, summary.plan.length + 3);
const noDiff = ui.conceptPlanSummary(map, null, 1, []);
assert.strictEqual(noDiff.differences, 0);
assert.strictEqual(noDiff.contrasts, 2, 'sem sugestão marcada, nada muda');

// Quadro lado a lado escapa o texto da aula.
const table = ui.conceptComparisonTableHtml({ conceptComparison: { columns: ['A', 'B<x>'], rows: [{ dimension: 'Mecanismo', values: ['IgE', ''] }] } });
assert(table.includes('Lado a lado') && table.includes('B&lt;x&gt;') && table.includes('<em>—</em>'));
assert.strictEqual(ui.conceptComparisonTableHtml({}), '');

// Ligações no app: mapa sugere, geração monta e confere, quiz mostra o quadro.
assert(/openConceptMapReview\(record\.map, \{[^}]*differences: true \}\)/.test(app), 'mapa do Conceito por conceito traz a sugestão');
assert(app.includes('await acceptConceptDifferenceItems(buildConceptDifferenceItems('), 'questões montadas passam pela checagem');
assert(/async function acceptConceptDifferenceItems[\s\S]{0,600}runAmbiguityCheck\(unique\)[\s\S]{0,400}return \{ items: \[\], dropped: items\.length \}/.test(app), 'falha fechada na checagem de duas respostas');
assert(app.includes('${conceptComparisonTableHtml(item)}'), 'quadro na explicação');
assert(app.includes("conceptComparison: q.conceptComparison && typeof q.conceptComparison === 'object'"), 'quadro vai para a nuvem');
console.log('concept_difference ok');
