'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const search = require('../web/topic-report-search');
const consulta = require('../src/modules/relatorios/consulta.service');

const root = path.join(__dirname, '..');
const filler = topic => Array.from({ length: 6 }, (_, index) => `Parágrafo ${index + 1} sobre ${topic}, com detalhes didáticos da aula e exemplos clínicos comentados.`).join('\n\n');

const materials = [
  {
    id: 'ic',
    name: 'Insuficiência cardíaca',
    text: `# Insuficiência cardíaca\n\n${filler('epidemiologia cardiovascular')}\n\nNa IC com fração de ejeção reduzida, o tratamento inclui betabloqueadores, IECA e antagonistas mineralocorticoides.\n\n${filler('classificação funcional NYHA')}`
  },
  {
    id: 'has',
    name: 'Hipertensão arterial',
    text: `${filler('medida da pressão')}\n\nA HAS é diagnosticada com medidas repetidas; o tratamento inicial combina mudança de estilo de vida e anti-hipertensivos.\n\n${filler('lesão de órgão-alvo')}`
  },
  {
    id: 'asma',
    name: 'Asma',
    text: `${filler('broncoespasmo')}\n\nA asma é uma doença inflamatória crônica das vias aéreas com sibilância e dispneia.\n\n${filler('espirometria')}`
  }
];

// 1. Siglas curtas (IC, HAS) contam como conceito; palavras de ligação não.
const icConcepts = search.buildConcepts('tratamento da IC');
assert.deepEqual(icConcepts.map(concept => concept.label), ['tratamento', 'IC']);
assert.equal(search.buildConcepts('como fazer a percussão do abdome').some(concept => concept.label === 'fazer'), false);

// 2. Acentos e plural não impedem a correspondência.
assert.equal(search.stemWord(search.normalizeText('cardíacas')), search.stemWord(search.normalizeText('cardiaca')));

// 3. A busca por sigla acha a matéria certa e deixa as outras de fora.
const icRanking = search.rankMaterials('tratamento da IC', materials);
assert.deepEqual(icRanking.materials.filter(material => material.relevant).map(material => material.id), ['ic']);
const icMaterial = icRanking.materials.find(material => material.id === 'ic');
assert.ok(icMaterial.passages.some(passage => passage.includes('betabloqueadores')), 'o trecho pertinente deve seguir para o relatório');
assert.ok(icMaterial.chars < materials[0].text.length, 'só trechos, não a matéria inteira, devem ser enviados');
assert.equal(icRanking.materials.find(material => material.id === 'asma').passages.length, 0, 'matéria alheia não envia texto');

// 4. Os sinônimos da IA ampliam a busca: "insuficiência cardíaca" escrita por extenso acha a sigla.
const expanded = search.rankMaterials('tratamento da insuficiência cardíaca', materials.map(material => material.id === 'ic'
  ? { ...material, name: 'Aula 3', text: material.text.replace(/# Insuficiência cardíaca/, '# Cardiologia') }
  : material), {
  expansions: [{ label: 'insuficiência cardíaca', terms: ['IC', 'ICC'] }]
});
assert.deepEqual(expanded.materials.filter(material => material.relevant).map(material => material.id), ['ic']);

// 5. Pergunta sem relação com a disciplina não seleciona nada.
assert.equal(search.rankMaterials('fratura de fêmur', materials).materials.some(material => material.relevant), false);

// 6. Com muitas matérias pertinentes, o total respeita o limite da rota.
const many = Array.from({ length: 40 }, (_, index) => ({
  id: `m${index}`,
  name: `Aula ${index}`,
  text: Array.from({ length: 30 }, () => 'A asma causa sibilância e dispneia por inflamação crônica das vias aéreas. '.repeat(15)).join('\n\n')
}));
const budget = search.rankMaterials('asma sibilância', many, { maxTotalChars: 60000 });
assert.ok(budget.materials.every(material => material.relevant));
assert.ok(budget.materials.reduce((sum, material) => sum + material.chars, 0) <= 60000 + 40 * 2400, 'cada matéria cede espaço para caber no limite');

// 7. Trechos longos sem quebra de linha também são divididos.
const passages = search.splitPassages('Frase clínica comprida. '.repeat(400));
assert.ok(passages.length > 3 && passages.every(passage => passage.text.length <= 4800));

// 8. Validação da rota.
assert.throws(() => consulta.sanitizeMaterials([{ name: 'x', passages: ['a'.repeat(consulta.MAX_TOTAL_CHARS + 1)] }]), /limite/);
assert.deepEqual(consulta.sanitizeMaterials([{ name: 'Sem trechos', passages: [] }, { name: ' Aula  1 ', passages: [' texto '] }]), [{ id: '', name: 'Aula 1', passages: ['texto'] }]);
assert.deepEqual(consulta.parseExpansionJson('{"conceitos":[{"label":"asma","termos":["broncoespasmo"]}]}'), [{ label: 'asma', terms: ['broncoespasmo'] }]);
(async () => {
  await assert.rejects(consulta.generate({ subject: 'Clínica', query: 'IC', materials: [] }), error => error.status === 400);
  await assert.rejects(consulta.generate({ subject: 'Clínica', query: 'tratamento da IC', materials: [] }), /Nenhuma matéria/);

  // 9. App: botão, janela, script e rotas ligados.
  const app = fs.readFileSync(path.join(root, 'web/app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'web/service-worker.js'), 'utf8');
  const routes = fs.readFileSync(path.join(root, 'src/modules/relatorios/relatorios.routes.js'), 'utf8');
  assert.ok(app.includes("{ icon: 'search', label: 'Relatório por tema', run: () => openTopicReportModal(subjectName) }"), 'Relatório por tema no ⋯ de cada disciplina');
  assert.ok(html.includes('id="topicReportModal"') && html.includes('/topic-report-search.js?v='));
  assert.ok(sw.includes('/topic-report-search.js?v='));
  assert.ok(routes.includes("router.post('/consulta'") && routes.includes("router.post('/consulta/termos'"));

  console.log('✅ Relatório por tema: siglas, acentos, sinônimos, exclusão de matérias alheias, limite de envio e rotas.');
})().catch(error => { console.error(error); process.exit(1); });
