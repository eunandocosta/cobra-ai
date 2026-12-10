const assert = require('assert');
const fs = require('fs');
const path = require('path');

// Aparelho que já tem cópia baixa só as aulas e questões atualizadas desde a
// última leitura (a leitura das coleções inteiras chegava a ~2 GB de memória).
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
function extract(name) {
  const start = app.indexOf(`function ${name}(`);
  assert(start >= 0, `função ${name} não encontrada`);
  let depth = 0;
  for (let i = app.indexOf('{', app.indexOf(')', start)); i < app.length; i += 1) {
    if (app[i] === '{') depth += 1;
    else if (app[i] === '}' && --depth === 0) return app.slice(start, i + 1);
  }
  throw new Error(`fim de ${name} não encontrado`);
}
const store = {};
const localStorage = { getItem: key => (key in store ? store[key] : null), setItem: (key, value) => { store[key] = String(value); } };
const api = new Function('localStorage', `const CLOUD_DELTA_OVERLAP_MS = 60 * 60 * 1000;
  ${['getCloudSyncMarks', 'saveCloudSyncMarks', 'latestCloudUpdateMark', 'cloudDeltaStart'].map(extract).join('\n')}
  return { getCloudSyncMarks, saveCloudSyncMarks, latestCloudUpdateMark, cloudDeltaStart };`)(localStorage);
assert(/const CLOUD_DELTA_OVERLAP_MS = 60 \* 60 \* 1000;/.test(app), 'folga de uma hora');

const now = Date.parse('2026-12-10T18:00:00.000Z');
const items = [{ atualizadoEm: '2026-12-10T15:00:00.000Z' }, { atualizadoEm: '2026-12-09T10:00:00.000Z' }, {}, null, { atualizadoEm: 'ontem' }, { atualizadoEm: 123 }];
// 1. A marca é a data mais recente recebida; a anterior vale se for maior.
assert.strictEqual(api.latestCloudUpdateMark(items, '', now), '2026-12-10T15:00:00.000Z');
assert.strictEqual(api.latestCloudUpdateMark(items, '2026-12-10T16:00:00.000Z', now), '2026-12-10T16:00:00.000Z');
assert.strictEqual(api.latestCloudUpdateMark([], '2026-12-10T16:00:00.000Z', now), '2026-12-10T16:00:00.000Z', 'leitura vazia mantém a marca');
// 2. Sem nenhuma data não há marca: a coleção é lida inteira.
assert.strictEqual(api.latestCloudUpdateMark([{}, null], '', now), '');
assert.strictEqual(api.cloudDeltaStart(''), '');
assert.strictEqual(api.cloudDeltaStart('lixo'), '');
// 3. Relógio adiantado em outro aparelho não empurra a marca para o futuro.
assert.strictEqual(api.latestCloudUpdateMark([{ atualizadoEm: '2027-01-01T00:00:00.000Z' }], '', now), '2026-12-10T18:00:00.000Z');
// 4. A busca começa uma hora antes da marca.
assert.strictEqual(api.cloudDeltaStart('2026-12-10T15:00:00.000Z'), '2026-12-10T14:00:00.000Z');
// 5. As marcas ficam guardadas por usuário e sobrevivem a conteúdo inválido.
api.saveCloudSyncMarks('u1', { questoes: '2026-12-10T15:00:00.000Z' });
assert.deepStrictEqual(api.getCloudSyncMarks('u1'), { questoes: '2026-12-10T15:00:00.000Z' });
assert.deepStrictEqual(api.getCloudSyncMarks('u2'), {});
store.medtutor_firestore_sync_marks_v1_u3 = '[1,2';
assert.deepStrictEqual(api.getCloudSyncMarks('u3'), {});

// 6. Na leitura: só com cópia validada, e a grade e os chats seguem inteiros.
assert(/const hasValidatedLocalCopy = !!localRevision && chatsCacheHydrated && \(materialsCacheHydrated \|\| hasLocalMaterialsCache\);/.test(app));
assert(/readCollection\('materiais_estudo', materialsDeltaStart\)/.test(app) && /readCollection\('banco_questoes', questionsDeltaStart\)/.test(app));
assert(app.includes("collection('grade_curricular').get()") && app.includes("collection('historico_chats').get()"));
assert(/deltaStart \? collectionRef\.where\('atualizadoEm', '>', deltaStart\) : collectionRef\)\.get\(\)/.test(app));
// 7. As marcas só são gravadas depois da união, logo antes da revisão local.
const marksAt = app.indexOf('saveCloudSyncMarks(uid, {');
const revisionAt = app.indexOf("localStorage.setItem(revisionKey, remoteRevision || 'legacy-v1')");
const chatsSavedAt = app.indexOf("await MedTutorLocalDB.set('chats', uid, chatSessions);");
assert(marksAt > chatsSavedAt && marksAt < revisionAt && revisionAt - marksAt < 900, 'marcas gravadas no fim da leitura');
console.log('cloud_delta_read: ok');
