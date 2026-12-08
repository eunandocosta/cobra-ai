'use strict';

// Precisão do "Buscar com IA" (medida em 27 aulas reais do M007): assunto do
// objetivo, aula que mais trata do tema, tema que volta em vários trechos,
// trechos mais densos quando passa do limite e só temas principais na geração.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const search = require('../web/topic-report-search');
const consulta = require('../src/modules/relatorios/consulta.service');

const filler = (topic, count = 4) => Array.from({ length: count }, (_, index) => `Parágrafo ${index + 1} sobre ${topic}, com detalhes didáticos da aula que não citam o assunto pedido.`).join('\n\n');
const passage = text => `${text} ${'Texto de apoio da aula. '.repeat(45)}`;

// 1. A IA devolve o assunto do objetivo e o parser guarda.
const parsed = consulta.parseTopicExpansionJson(JSON.stringify({ itens: [{ n: 1, titulo: 'Complicações do CVC', assunto: { label: 'punção venosa central', termos: ['CVC', 'acesso venoso central'] }, conceitos: [{ label: 'pneumotórax', termos: [] }, { label: 'trombose', termos: [] }] }] }), 5, [{ label: 'Descrever as complicações da punção venosa central e como preveni-las' }]);
assert.deepEqual(parsed[0].subject, { label: 'punção venosa central', terms: ['CVC', 'acesso venoso central'] });

// 2. Objetivo sem o assunto na aula não conta (pneumotórax + trombose numa aula
// de dor torácica não é "complicação da punção venosa central").
const objective = 'Descrever as complicações da punção venosa central e como preveni-las';
const expansions = [{ index: 1, label: objective, title: 'Complicações do CVC', concepts: parsed[0].concepts, subject: parsed[0].subject }];
const materials = [
  { id: 'torax', name: 'Dor torácica', text: [filler('angina'), passage('O pneumotórax e a trombose venosa causam dor torácica aguda.'), filler('isquemia')].join('\n\n') },
  { id: 'cvc', name: 'Cateterização venosa', text: [filler('anatomia'), passage('Na punção venosa central o pneumotórax é a complicação imediata e a trombose a tardia.'), passage('O CVC exige técnica asséptica; acesso venoso central guiado por ultrassom.'), filler('técnica')].join('\n\n') }
];
const result = search.searchTopicList([objective], materials, { expansions });
const ids = result.materials.map(item => item.id);
assert.deepEqual(ids, ['cvc'], 'só a aula que trata do assunto');
// 3. Mesmo com 1 trecho forte, a aula que mais trata do objetivo vira principal (vem marcada).
assert.equal(result.materials[0].topics[0].strength, 'principal');
assert.equal(result.materials[0].hasMain, true);

// 4. Tema que volta em 3+ menções por 2+ trechos é principal; 1 parágrafo só é citação.
const temaMaterials = [
  { id: 'a', name: 'Técnica operatória', text: [filler('instrumental'), passage('O bisturi faz a diérese. O cabo do bisturi nº 3.'), passage('Lâmina do bisturi nº 15.'), filler('campo')].join('\n\n') },
  { id: 'b', name: 'Assepsia', text: [filler('degermação'), passage('O bisturi é esterilizado em autoclave. Bisturi elétrico.'), filler('autoclave')].join('\n\n') },
  { id: 'c', name: 'Sutura', text: [filler('fios', 6), passage('Bisturi, bisturi e bisturi no mesmo parágrafo.'), passage('Bisturi.'), passage('Bisturi.'), filler('nós')].join('\n\n') }
];
const temas = search.searchTopicList(['Bisturi'], temaMaterials, { expansions: [] });
const strengthOf = id => temas.materials.find(item => item.id === id)?.topics[0].strength;
assert.equal(strengthOf('a'), 'principal');
assert.equal(strengthOf('b'), 'citada');

// 5. Acima do limite ficam os trechos que mais tratam do tema, na ordem da aula.
const long = [passage('Bisturi citado uma vez.'), filler('outro', 2), passage('Bisturi, bisturi, bisturi: cabo, lâmina e bisturi elétrico.'), filler('mais', 2), passage('Bisturi e bisturi de novo.')].join('\n\n');
const focus = search.extractTopicPassages(long, ['Bisturi'], { neighbors: 0, maxChars: 2600 });
assert.ok(focus.text.includes('cabo, lâmina'), 'o trecho mais denso entra');
assert.ok(focus.text.includes('de novo'), 'o segundo mais denso entra');
assert.ok(!focus.text.includes('citado uma vez'), 'o de uma menção fica de fora quando não cabe');
assert.ok(focus.text.indexOf('cabo, lâmina') < focus.text.indexOf('de novo'), 'texto sai na ordem da aula');

// 6. Na geração, só os temas principais da aula vão para o mapa (sem principal, todos).
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
assert.match(app, /const mainHits = item\.topics\.filter\(hit => hit\.strength === 'principal'\);/);
assert.match(app, /const labels = \[\.\.\.new Set\(usedHits\.map/);

// 7. O prompt pede o assunto dos objetivos.
const service = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'relatorios', 'consulta.service.js'), 'utf8');
assert.match(service, /dê também o "assunto"/);

console.log('ai_material_search_precision ok');

// 8. Prévia do Buscar com IA: um quadro só com os conceitos de todas as aulas,
// repetidos entre aulas desmarcados, e a geração só com os marcados.
{
  const vm = require('node:vm');
  const start = app.indexOf('    function buildAiStudyPreview(');
  const end = app.indexOf('    async function generateAiMaterialStudy()');
  const context = {
    sharedQuestionsBank: [
      { subject: 'M009', conceptName: 'IgM' }, { subject: 'M009', conceptName: 'IgM' },
      { subject: 'Outra', conceptName: 'IgG' }
    ],
    isSameCurriculumSubject: (a, b) => a === b
  };
  vm.createContext(context);
  vm.runInContext(`${app.slice(start, end)}\nthis.buildAiStudyPreview = buildAiStudyPreview;`, context);
  const lesson = (name, concepts) => ({ item: { name }, map: { blocks: [{ name: 'Bloco', dimensions: ['x'], concepts: concepts.map((c, i) => ({ id: `c${i}`, name: c, values: ['v'] })) }], confusions: [{ a: 'c0', b: 'c1', criterion: 'x' }] } });
  const preview = context.buildAiStudyPreview([lesson('Aula A', ['IgM', 'IgG', 'Fab']), lesson('Aula B', ['Fab', 'Fc'])], 'M009', 1);
  assert.deepEqual([...preview.selected], ['a0:c1', 'a0:c2', 'a1:c1'], 'IgM já tem 2 no deck e Fab repete a Aula A');
  assert.equal(preview.duplicates, 1);
  assert.equal(preview.covered, 1);
  assert.equal(preview.notes.get('a1:c0').text, 'já está em Aula A');
  assert.equal(preview.deckCounts.get('a0:c0'), 2);
  assert.equal(preview.map.blocks[1].name, 'Aula B · Bloco');
  assert.deepEqual({ ...preview.map.confusions[1] }, { a: 'a1:c0', b: 'a1:c1', criterion: 'x' });
  assert.match(app, /const choice = await openConceptMapReview\(preview\.map,/);
  assert.match(app, /conceptPrebuiltMap: map, conceptSelected: ids/);
  assert.match(app, /config\.conceptPrebuiltMap && Array\.isArray\(config\.conceptSelected\)/);
}

// 9. Geradas recentemente: apagar o lote inteiro, com Desfazer.
assert.match(app, /async function deleteRecentBatch\(index\)/);
assert.match(app, /onclick="deleteRecentBatch\(\$\{index\}\)"/);
assert.match(app, /window\.deleteRecentBatch = deleteRecentBatch;/);
console.log('prévia e apagar lote ok');
