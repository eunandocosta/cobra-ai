const assert = require('assert');
const fs = require('fs');
const path = require('path');
const T = require('../web/material-tags.js');

// Nome: até 12 caracteres (acentos e emoji contam como 1), espaços limpos.
assert.strictEqual(T.cleanName('  Prova   final de semestre '), 'Prova final ');
assert.strictEqual(T.cleanName('Imunologia ✨!'), 'Imunologia ✨');
assert.strictEqual(T.MAX_NAME, 12);
assert.strictEqual(T.PALETTE.length, 8);

let state = T.normalizeState({});
let n = 0;
const makeId = () => `t${++n}`;
const a = T.createTag(state, 'Prova 2', 'vermelho', { makeId, now: '2026-12-05' });
state = a.state;
assert.strictEqual(a.tagId, 't1');
assert.deepStrictEqual(a.patch.catalog.t1, { name: 'Prova 2', color: 'vermelho', createdAt: '2026-12-05' });

// Mesmo nome (sem acento/maiúscula) reaproveita a tag: uma tag liga aulas de disciplinas diferentes.
const again = T.createTag(state, 'prova 2', 'azul', { makeId });
assert.strictEqual(again.tagId, 't1');
state = again.state;
assert.strictEqual(T.activeTags(state).length, 1);
assert.deepStrictEqual(again.patch.catalog, {}, 'reaproveitar não regrava');
assert.strictEqual(T.activeTags(state)[0].hex, '#C23333', 'mantém a cor original');

// Aplicar em aulas de M009 e M010: patch só com o que mudou.
let r = T.setTagOnMaterials(state, 't1', ['m009-a', 'm010-b'], true);
state = r.state;
assert.deepStrictEqual(r.patch.assign, { 'm009-a': ['t1'], 'm010-b': ['t1'] });
r = T.setTagOnMaterials(state, 't1', ['m009-a'], true);
assert.deepStrictEqual(r.patch.assign, {}, 'aplicar de novo não grava nada');
assert.deepStrictEqual(T.countByTag(state), { t1: 2 });
assert.deepStrictEqual(T.countByTag(state, ['m009-a']), { t1: 1 }, 'aula apagada não conta');
assert.strictEqual(T.selectionState(state, 't1', ['m009-a', 'x']), 'some');
assert.strictEqual(T.selectionState(state, 't1', ['m009-a', 'm010-b']), 'on');
assert.strictEqual(T.selectionState(state, 't1', ['x']), 'off');
assert.deepStrictEqual(T.tagsOf(state, 'm010-b').map(t => t.name), ['Prova 2']);
assert.deepStrictEqual(T.searchTags(state, 'PROVA').map(t => t.id), ['t1']);

// Tirar de uma aula grava lista vazia (o merge do Firestore substitui a lista).
r = T.setTagOnMaterials(state, 't1', ['m010-b'], false);
assert.deepStrictEqual(r.patch.assign, { 'm010-b': [] });
state = r.state;
assert.strictEqual(state.assign['m010-b'], undefined);

// Apagar: some da faixa e das aulas, e recriar com o mesmo nome revive.
const b = T.createTag(state, 'Revisar', 'verde', { makeId });
state = T.setTagOnMaterials(b.state, b.tagId, ['m009-a'], true).state;
const del = T.deleteTag(state, 't1');
state = del.state;
assert.strictEqual(del.patch.catalog.t1.deleted, true);
assert.deepStrictEqual(del.patch.assign, { 'm009-a': ['t2'] });
assert.deepStrictEqual(T.activeTags(state).map(t => t.name), ['Revisar']);
assert.deepStrictEqual(T.tagsOf(state, 'm009-a').map(t => t.name), ['Revisar']);
const revived = T.createTag(state, 'Prova 2', 'roxo', { makeId });
assert.strictEqual(revived.tagId, 't1');
assert.strictEqual(T.activeTags(revived.state).length, 2);

// Estado vindo da nuvem com lixo é limpo.
const dirty = T.normalizeState({ catalog: { x: { name: '', color: 'azul' }, y: { name: 'Ok', color: 'rosa' } }, assign: { m1: ['x', 'y', 'y'], m2: 'y' } });
assert.deepStrictEqual(dirty, { catalog: { y: { name: 'Ok', color: 'cinza', createdAt: '' } }, assign: { m1: ['y'] }, qassign: {} });

// Ligação com a tela.
const web = p => fs.readFileSync(path.join(__dirname, '..', 'web', p), 'utf8');
const index = web('index.html');
const app = web('app.js');
const sw = web('service-worker.js');
assert(index.includes('id="materialTagBar"') && index.includes('id="materialTagResults"'), 'faixa de tags na tela Matérias');
assert(index.indexOf('id="materialTagBar"') < index.indexOf('id="curriculumHeaderBar"'), 'faixa fica logo abaixo dos ciclos');
assert(index.includes('id="materialTagModal"') && index.includes('id="materialTagNewName" type="text" maxlength="12"'));
assert(index.includes('onclick="tagAiMaterialSelection()"'), 'Buscar com IA tem Marcar com tag');
assert(/<script defer src="\/material-tags\.js\?v=[^"]+"><\/script>[\s\S]*app\.min\.js/.test(index), 'material-tags carrega antes do app');
assert(sw.includes("'/material-tags.js?v="), 'material-tags no cache do PWA');
assert(app.includes("collection('users').doc(uid).set({ material_tags: cloudPatch }, { merge: true })"), 'salva só o que mudou na conta');
assert(app.includes("group: 'Tags'"), 'tags aparecem na busca do topo');
assert(app.includes("{ icon: 'sell', label: 'Tag', run: () => openMaterialTagModal([m.id || m.name]) }"), 'Tag no menu ⋯ de cada aula da disciplina');
assert(app.includes('data-material-tags="${escapeHtml(String(item.id))}"'), 'tags nas linhas do Buscar com IA');

console.log('material_tags.test.js OK');
assert(app.includes('class="mt-tag-add"') && app.includes('event.preventDefault();event.stopPropagation();openMaterialTagModal('), '+ Tag em cada matéria do Buscar com IA, sem marcar/desmarcar a caixa');
console.log('material_tags + Tag OK');

// Questões soltas: mesma tag, lista separada (qassign).
{
  let st = T.normalizeState({});
  const c = T.createTag(st, 'AV2', 'azul', { makeId: () => 'av2' });
  st = T.setTagOnMaterials(c.state, 'av2', ['aula-1'], true).state;
  const q = T.setTagOnItems(st, 'av2', ['q-10', 'q-11'], true, 'qassign');
  st = q.state;
  assert.deepStrictEqual(q.patch, { qassign: { 'q-10': ['av2'], 'q-11': ['av2'] } }, 'grava só as questões');
  assert.deepStrictEqual(st.assign, { 'aula-1': ['av2'] }, 'aulas não mudam');
  assert.deepStrictEqual(T.countByTag(st, null, 'qassign'), { av2: 2 });
  assert.strictEqual(T.selectionState(st, 'av2', ['q-10'], 'qassign'), 'on');
  assert.strictEqual(T.selectionState(st, 'av2', ['q-10']), 'off', 'aula e questão com o mesmo id não se misturam');
  assert.deepStrictEqual(T.tagsOf(st, 'q-11', 'qassign').map(t => t.name), ['AV2']);
  const gone = T.deleteTag(st, 'av2');
  assert.deepStrictEqual(gone.patch.qassign, { 'q-10': [], 'q-11': [] }, 'apagar a tag tira das questões');
  assert.deepStrictEqual(gone.patch.assign, { 'aula-1': [] });
  assert.deepStrictEqual(T.normalizeState({ catalog: { a: { name: 'A' } }, qassign: { q1: ['a', 'x'] } }).qassign, { q1: ['a'] });
  assert(app.includes('onclick="openQuestionTagModal([${jsAttrArg(item.id)}])"'), 'botão 🏷 Tag na questão do quiz');
  assert(app.includes('onclick="tagCurrentFlashcard()"'), 'botão Tag no flashcard');
  assert(app.includes('taggedQuestions.has(String(question?.id))'), 'Estudar por tag inclui questões marcadas');
  console.log('material_tags questões OK');
}
