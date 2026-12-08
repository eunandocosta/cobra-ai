'use strict';

// Buscar com IA com objetivos de aprendizagem (roteiro de prova da M009).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const search = require('../web/topic-report-search');
const consulta = require('../src/modules/relatorios/consulta.service');

const root = path.join(__dirname, '..');
const roteiro = fs.readFileSync(path.join(__dirname, 'fixtures/roteiro-m009.txt'), 'utf8');
const filler = topic => Array.from({ length: 4 }, (_, index) => `Parágrafo ${index + 1} sobre ${topic}, com detalhes da aula.`).join('\n\n');

// 1. Roteiro com títulos numerados: título vira seção, cada "•" vira um objetivo
//    inteiro (a vírgula não corta a frase) e o título em negrito é ignorado.
const items = search.parseTopicItems(roteiro);
assert.equal(items.length, 34);
assert.equal(items[0].label, 'Revisar a estrutura molecular das imunoglobulinas, regiões constantes, variáveis e hipervariáveis');
assert.equal(items[0].section, 'Anticorpos: estrutura e função');
assert.equal(items[2].label, 'Diferenciar reconhecimento antigênico, afinidade, avidez e neutralização');
assert.ok(items.every(item => search.isObjective(item.label)));
assert.ok(!items.some(item => /Direcionamento/.test(item.label)));
assert.ok(items.every(item => !/(lesã|inv)$/.test(item.label)), 'frases não são cortadas em 80 caracteres');
// Listas de nomes continuam separadas por vírgula.
assert.deepEqual(search.parseTopicList('Hanseníase, Impetigo, Erisipela'), ['Hanseníase', 'Impetigo', 'Erisipela']);
assert.deepEqual(search.parseTopicList('- Hanseníase\n- Impetigo, Erisipela'), ['Hanseníase', 'Impetigo', 'Erisipela']);

// 2. Sem a IA, o objetivo vira siglas + palavras de conteúdo; a sigla da seção dá contexto.
const hivCycle = items.find(item => item.label.startsWith('Revisar todas as etapas do ciclo replicativo'));
const fallback = search.fallbackObjectiveConcepts(hivCycle.label, hivCycle.section);
assert.ok(fallback.some(concept => concept.label === 'HIV' && concept.must), 'a seção "HIV e AIDS" vira contexto obrigatório');
assert.ok(!fallback.some(concept => ['revisar', 'todas', 'etapas', 'funcoes'].includes(concept.label)));

const materials = [
  { id: 'hiv', name: 'Biologia do HIV', text: `${filler('retrovírus')}\n\nO ciclo replicativo do HIV envolve a transcriptase reversa, a integrase e a protease, enzimas virais alvos dos antirretrovirais.\n\n${filler('epidemiologia')}` },
  { id: 'hpv', name: 'Biologia Molecular e Oncogênese do HPV', text: `${filler('papilomavírus')}\n\nAs proteínas E6 e E7 inativam p53 e pRb, liberando E2F.\n\n${filler('colo uterino')}` },
  { id: 'dengue', name: 'Arboviroses', text: `${filler('mosquito')}\n\nO ciclo replicativo dos flavivírus ocorre no citoplasma.\n\n${filler('clínica')}` },
  { id: 'ig', name: 'Anticorpos', text: `${filler('linfócitos B')}\n\nA região Fab liga o antígeno e a região Fc se liga aos receptores FcγR.\n\n${filler('isotipos')}` }
];

// 3. Sem IA: o ciclo do HIV acha só a aula do HIV (a de dengue também fala de ciclo replicativo).
const noAi = search.searchTopicList(items, materials);
const hitsOf = (result, id) => (result.materials.find(item => item.id === id)?.topics || []).map(hit => hit.fullTopic);
assert.ok(hitsOf(noAi, 'hiv').includes(hivCycle.label));
assert.ok(!hitsOf(noAi, 'dengue').includes(hivCycle.label));
const hpvProteins = items.find(item => item.label.startsWith('Compreender as funções das proteínas E1'));
assert.ok(hitsOf(noAi, 'hpv').includes(hpvProteins.label), 'basta uma das siglas E1…L2');
const fab = items.find(item => item.label.startsWith('Compreender as funções das regiões Fab'));
assert.ok(hitsOf(noAi, 'ig').includes(fab.label));

// 4. Com a IA: título curto e conceitos; o número do item liga a resposta ao objetivo.
const fabIndex = items.indexOf(fab) + 1;
const withAi = search.searchTopicList(items, materials, {
  expansions: [{ index: fabIndex, title: 'Regiões Fab e Fc', concepts: [{ label: 'Fab', terms: ['fragmento de ligação ao antígeno'] }, { label: 'Fc', terms: ['porção Fc'] }] }]
});
const fabHit = withAi.materials.find(item => item.id === 'ig').topics.find(hit => hit.fullTopic === fab.label);
assert.equal(fabHit.topic, 'Regiões Fab e Fc');
assert.equal(fabHit.kind, 'objetivo');
const fabEntry = withAi.topics.find(entry => entry.fullTopic === fab.label);
assert.equal(fabEntry.topic, 'Regiões Fab e Fc');
// Objetivos sem aula aparecem pelo título curto em "Não encontrados".
assert.ok(withAi.missing.every(title => title.length <= 90));

// 5. Resposta da IA: número do item, título e conceitos.
const parsed = consulta.parseTopicExpansionJson('{"itens":[{"n":2,"titulo":"Fab e Fc","conceitos":[{"label":"Fab","termos":["x"]},{"label":""}]},{"n":99,"termos":["y"]}]}', 2, [{ label: 'a' }, { label: 'Compreender Fab' }]);
assert.equal(parsed[0].index, 2);
assert.equal(parsed[0].label, 'Compreender Fab');
assert.deepEqual(parsed[0].concepts, [{ label: 'Fab', terms: ['x'] }]);
assert.equal(parsed.length, 1, 'item com número inválido e sem rótulo é descartado');

// 6. Tela: etiqueta "undefined" na vista Por matéria e carregamento que não trava.
const app = fs.readFileSync(path.join(root, 'web/app.js'), 'utf8');
assert.ok(!app.includes('result.materials.map(materialRow)'), 'map(materialRow) passava o índice como tema ("1 · undefined")');
assert.ok(app.includes('result.materials.map(item => materialRow(item))'));
assert.ok(app.includes('partial = false, docTimeoutMs = 30000') && app.includes('const outcome = await withTimeout(pending, label)'), 'cada aula tem tempo limite e nova tentativa');
assert.ok(app.includes('cloudLoadComplete = failedMaterials.length === 0'), 'leitura parcial não vai para o cache');
assert.ok(app.includes('partial: true,') && app.includes('matéria(s) não carregaram'), 'a busca segue com as aulas que carregaram e avisa as que faltaram');
assert.ok(app.includes('search.searchTopicList(items, materials, { expansions })'), 'seções vão junto para a busca');

console.log('✅ ai_material_search_objectives: roteiro com títulos, objetivos longos, siglas e carregamento');

// JSON quebrado do Flash-Lite (aspas faltando) não pode virar erro 500.
{
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'modules', 'relatorios', 'consulta.service.js'), 'utf8');
  if (src.includes('responseSchema:') || !src.includes('[[1, 0], [2, 0.3]]') || !src.includes("return { topics: [], model: null };")) throw new Error('expandTopics tenta de novo e não devolve 500');
  console.log('Sinônimos com JSON quebrado: ok');
}
