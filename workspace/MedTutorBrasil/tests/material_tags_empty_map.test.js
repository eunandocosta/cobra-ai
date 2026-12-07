const assert = require('assert');
const fs = require('fs');
const path = require('path');
const T = require('../web/material-tags.js');

// Firestore set(merge) trata mapa vazio como "substituir": { catalog: {} } apagava todas as tags.
let state = T.normalizeState({});
const a = T.createTag(state, 'AV2', 'verde', { makeId: () => 't1', now: '2026-12-05' });
state = a.state;
const reuse = T.createTag(state, 'av2', 'azul');
assert.deepStrictEqual(reuse.patch, { catalog: {} }, 'reaproveitar devolve catálogo vazio');
const applied = T.setTagOnItems(state, 't1', ['q1'], true, 'qassign');
const risky = { catalog: reuse.patch.catalog, qassign: applied.patch.qassign, assign: {} };
assert.deepStrictEqual(T.cloudPatch(risky), { qassign: { q1: ['t1'] } }, 'sem mapas vazios no que vai para a nuvem');
assert.deepStrictEqual(T.cloudPatch({ assign: { m1: [] } }), { assign: { m1: [] } }, 'lista vazia (tirei a tag) continua');
assert.deepStrictEqual(T.cloudPatch({ catalog: {}, qassign: {} }), {}, 'nada a gravar');

// Recuperar: nuvem com catálogo apagado, aparelho com a cópia boa.
const local = { catalog: { t1: { name: 'AV2', color: 'verde' }, t2: { name: 'Prova', color: 'azul' } }, assign: { m1: ['t1'], m2: ['t2'] }, qassign: { q1: ['t1'] } };
const wiped = { catalog: {}, assign: { m1: ['t1'] }, qassign: {} };
let r = T.recoverState(wiped, local);
assert.deepStrictEqual(T.activeTags(r.state).map(t => t.name), ['AV2', 'Prova']);
assert.deepStrictEqual(r.state.assign, { m1: ['t1'], m2: ['t2'] });
assert.deepStrictEqual(r.state.qassign, { q1: ['t1'] });
assert.deepStrictEqual(Object.keys(r.patch.catalog).sort(), ['t1', 't2']);
assert.deepStrictEqual(r.patch.assign, { m2: ['t2'] });

// Sem cópia no aparelho: marcações órfãs viram "Recuperada N" (cinza).
r = T.recoverState({ catalog: {}, assign: { m1: ['tx'], m2: ['tx', 'ty'] }, qassign: { q9: ['ty'] } }, null, { now: 'x' });
assert.deepStrictEqual(T.activeTags(r.state).map(t => t.name), ['Recuperada 1', 'Recuperada 2']);
assert.deepStrictEqual(T.countByTag(r.state), { tx: 2, ty: 1 });
assert.deepStrictEqual(r.patch.catalog.tx, { name: 'Recuperada 1', color: 'cinza', createdAt: 'x' });

// Nuvem em dia: nada a gravar, tag apagada continua apagada.
r = T.recoverState({ catalog: { t1: { name: 'AV2', color: 'verde', deleted: true } }, assign: {} }, local);
assert.strictEqual(r.state.catalog.t1.deleted, true, 'não ressuscita tag apagada');
assert.deepStrictEqual(Object.keys(r.patch.catalog || {}), ['t2']);

const app = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
assert(app.includes('window.MaterialTags.cloudPatch(patch)'), 'save grava só o patch sem mapas vazios');
assert(app.includes('window.MaterialTags.recoverState(remote, this.readLocal(uid))'), 'load recupera da cópia do aparelho');
console.log('material_tags_empty_map ok');
