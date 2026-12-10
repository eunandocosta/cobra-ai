// Exclusão de questão que vale em todos os aparelhos (2026-12-10): o aparelho que
// exclui grava uma "lápide" no perfil; os outros tiram a questão da cópia deles.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');

function sliceFn(name) {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start > 0, `${name} encontrado`);
  let depth = 0;
  for (let i = app.indexOf('{', app.indexOf(')', start)); i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}' && --depth === 0) return app.slice(start, i + 1);
  }
}
const box = { Date, Object, Number, Array };
vm.createContext(box);
vm.runInContext(`const QUESTION_TOMBSTONE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000; const QUESTION_TOMBSTONE_MAX = 2000;
  ${sliceFn('pruneQuestionTombstones')}; ${sliceFn('applyQuestionTombstones')};
  this.prune = pruneQuestionTombstones; this.apply = applyQuestionTombstones;`, box);
const plain = value => JSON.parse(JSON.stringify(value));

const deletedAt = '2026-12-10T12:00:00.000Z';
const bank = [
  { id: 'q1', question: 'fica' },
  { id: 'q2', question: 'excluída em outro aparelho', atualizadoEm: '2026-12-01T00:00:00.000Z' },
  { id: 'q3', question: 'excluída, sem data' },
  { id: 'q4', question: 'gravada depois da exclusão', atualizadoEm: '2026-12-10T12:30:00.000Z' }
];

// 1. Sem lápides nada muda (mesma lista, sem cópia).
const none = box.apply(bank, {});
assert.strictEqual(none.bank, bank);
assert.strictEqual(none.removedIds.length, 0);

// 2. Questão com lápide sai; a gravada na nuvem depois da exclusão fica e a lápide cai.
const result = box.apply(bank, { q2: deletedAt, q3: deletedAt, q4: deletedAt, q9: deletedAt });
assert.deepStrictEqual(plain(result.bank.map(q => q.id)), ['q1', 'q4']);
assert.deepStrictEqual(plain(result.removedIds), ['q2', 'q3']);
assert.deepStrictEqual(plain(result.revivedIds), ['q4']);
assert.strictEqual(bank.length, 4, 'a lista original não é alterada');

// 3. Lápides vencidas (90 dias), sem data ou além do limite saem; ficam as mais novas.
const now = Date.parse('2026-12-10T18:00:00.000Z');
const pruned = box.prune({ nova: deletedAt, velha: '2026-08-01T00:00:00.000Z', torta: 'ontem', '': deletedAt }, now);
assert.deepStrictEqual(plain(pruned), { nova: deletedAt });
const many = {};
for (let i = 0; i < 2500; i++) many[`q${i}`] = new Date(now - i * 1000).toISOString();
const capped = box.prune(many, now);
assert.strictEqual(Object.keys(capped).length, 2000);
assert.ok(capped.q0 && !capped.q2499, 'ficam as exclusões mais recentes');
assert.deepStrictEqual(plain(box.prune(null, now)), {});

// 4. O salvamento grava a lápide antes de apagar e respeita a proteção da cópia não lida.
const saveStart = app.indexOf('async saveAllQuestions(questionsArray) {');
const save = app.slice(saveStart, app.indexOf('async saveChatSessions(', saveStart));
assert.ok(save.includes('questionTombstones[docId] = tombstoneNow;'), 'exclusão grava lápide');
assert.ok(save.indexOf("set({ questoes_excluidas: tombstonePatch }, { merge: true })") < save.indexOf('await batch.commit()'), 'lápide vai antes da exclusão');
const deleteLoop = save.slice(save.indexOf('if (!deviceCopyUnknown) Object.keys(registry)'));
assert.ok(deleteLoop.indexOf('questionTombstones[docId] = tombstoneNow;') > 0 && deleteLoop.indexOf('questionTombstones[docId] = tombstoneNow;') < deleteLoop.indexOf('removedCount++'), 'lápide só nasce dentro do laço protegido');
assert.ok(save.includes('tombstonePatch[docId] = firebase.firestore.FieldValue.delete();'), 'questão recriada neste aparelho derruba a lápide');

// 5. A leitura aplica as lápides do perfil, tira do registro de envio e limpa as vencidas.
assert.ok(app.includes("pruneQuestionTombstones(rawQuestionTombstones)"), 'lê as lápides do perfil');
assert.ok(app.includes("tombstoneResult.removedIds.forEach(id => { delete questionRegistry[id]; });"), 'questão removida sai do registro de envio (não vira nova exclusão)');
console.log('question_tombstones.test.js: ok');
