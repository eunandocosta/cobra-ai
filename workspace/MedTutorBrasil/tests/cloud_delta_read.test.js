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
const fakeFirebase = { firestore: { FieldValue: { serverTimestamp: () => ({ __serverTime: true }) } } };
const names = ['getCloudSyncMarks', 'saveCloudSyncMarks', 'latestCloudUpdateMark', 'cloudDeltaStart', 'cloudServerStampField', 'takeCloudServerStamp', 'nextCloudServerMark', 'mergeCloudSnapshots', 'decodeCloudRestValue', 'decodeCloudRestFields', 'cloudRestSnapshot'];
const build = firebase => new Function('localStorage', 'firebase', `const CLOUD_DELTA_OVERLAP_MS = 60 * 60 * 1000; const CLOUD_SERVER_OVERLAP_MS = 5 * 60 * 1000;
  ${names.map(extract).join('\n')}
  return { ${names.join(', ')} };`)(localStorage, firebase);
const api = build(fakeFirebase);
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

// 6. Na leitura: só com cópia validada; a grade segue inteira e os chats só
// entram na leitura parcial depois de uma leitura inteira já com marcas.
assert(/const hasValidatedLocalCopy = !!localRevision && chatsCacheHydrated && \(materialsCacheHydrated \|\| hasLocalMaterialsCache\);/.test(app));
assert(/readCollection\('materiais_estudo', materialsDeltaStart, syncMarks\.materiaisServidor\)/.test(app) && /readCollection\('banco_questoes', questionsDeltaStart, syncMarks\.questoesServidor\)/.test(app));
assert(app.includes("collection('grade_curricular').get()") && app.includes("readCollection('historico_chats', chatsDeltaStart, syncMarks.chatsServidor)"));
assert(/\? cloudDeltaStart\(syncMarks\.chats\) : '';/.test(app), 'chats sem marca são lidos inteiros');
assert(/readCloudCollectionLight\(uid, name, \{ field: 'atualizadoEm', value: deltaStart \}\)/.test(app) && /readCloudCollectionLight\(uid, name, \{ field: 'sincronizadoEm', value: new Date\(/.test(app), 'busca pelas duas datas');
// 7. As marcas só são gravadas depois da união, logo antes da revisão local.
const marksAt = app.indexOf('saveCloudSyncMarks(uid, {');
const revisionAt = app.indexOf("localStorage.setItem(revisionKey, remoteRevision || 'legacy-v1')");
const chatsSavedAt = app.indexOf("await MedTutorLocalDB.set('chats', uid, chatSessions);");
assert(marksAt > chatsSavedAt && marksAt < revisionAt && revisionAt - marksAt < 1200, 'marcas gravadas no fim da leitura');

// 8. Toda gravação de questão, aula e chat leva a hora do servidor.
assert.deepStrictEqual(api.cloudServerStampField(), { sincronizadoEm: { __serverTime: true } });
assert.deepStrictEqual(build(undefined).cloudServerStampField(), {}, 'sem Firebase não quebra');
assert(app.split('...cloudServerStampField()').length - 1 >= 11, 'carimbo nos envios');
assert(/data: \{ \.\.\.payload, atualizadoEm: new Date\(\)\.toISOString\(\), \.\.\.cloudServerStampField\(\) \}/.test(app), 'questões');
assert(/atualizadoEm: session\.updatedAt \|\| new Date\(\)\.toISOString\(\), \.\.\.cloudServerStampField\(\)/.test(app), 'chats');
// 9. O carimbo recebido sai do documento (não vai para a cópia do aparelho) e vira milissegundos.
const received = { id: 'q1', sincronizadoEm: { toMillis: () => 1765390000000 } };
assert.strictEqual(api.takeCloudServerStamp(received), 1765390000000);
assert(!('sincronizadoEm' in received));
assert.strictEqual(api.takeCloudServerStamp({ sincronizadoEm: { seconds: 10, nanoseconds: 5e8 } }), 10500);
assert.strictEqual(api.takeCloudServerStamp({ sincronizadoEm: null }), 0);
assert.strictEqual(api.takeCloudServerStamp({ id: 'antigo' }), 0);
// 10. Marca do servidor: a maior recebida, sem usar o relógio do aparelho.
assert.strictEqual(api.nextCloudServerMark([5, 9, 0], 7), 9);
assert.strictEqual(api.nextCloudServerMark([], 7), 7);
assert.strictEqual(api.nextCloudServerMark([0, 0], 0), 0);
assert(/collectionRef\.where\('sincronizadoEm', '>', new Date\(Math\.max\(0, \(Number\(serverMarkMs\) \|\| 0\) - CLOUD_SERVER_OVERLAP_MS\)\)\)\.get\(\)/.test(app), 'reserva pelo SDK com as mesmas buscas');
// 10b. A marca da data do aparelho avança até o início da leitura (um lote
// grande na última hora antes da marca voltava inteiro a cada leitura).
assert(/const readStartedMark = new Date\(readStartedMs\)\.toISOString\(\);/.test(app));
assert(/questoes: latestCloudUpdateMark\(receivedQuestionDates, readStartedMark\)/.test(app) && /materiais: latestCloudUpdateMark\(receivedMaterialDates, readStartedMark\)/.test(app) && /chats: latestCloudUpdateMark\(receivedChatDates, readStartedMark\)/.test(app));
// 11. As duas buscas juntas não repetem documento.
const merged = api.mergeCloudSnapshots([{ docs: [{ id: 'a', n: 1 }, { id: 'b' }] }, { docs: [{ id: 'a', n: 2 }, { id: 'c' }] }, null]);
assert.deepStrictEqual(merged.docs.map(doc => doc.id), ['a', 'b', 'c']);
assert.strictEqual(merged.size, 3); assert.strictEqual(merged.empty, false);
assert.strictEqual(api.mergeCloudSnapshots([{ docs: [] }]).empty, true);
// 12. Na leitura parcial o registro das conversas que não vieram é mantido.
assert(/const priorChatRegistry = chatsDeltaStart \? getFirestoreSyncRegistry\(uid, 'chats'\) : \{\};\s+const remoteChatRegistry = \{ \.\.\.priorChatRegistry \};/.test(app));
assert(/if \(!cloudSession && priorChatRegistry\[id\]\) \{[\s\S]{0,200}mergedChats\.set\(id, localSession\);\s+return;/.test(app));
// 13. Leitura leve (REST): os valores viram os mesmos tipos que o SDK entrega.
const restDoc = { name: 'projects/p/databases/(default)/documents/users/u1/banco_questoes/q_9', fields: {
  id: { stringValue: 'q_9' }, requer_imagem: { booleanValue: false }, redundancyScore: { integerValue: '3' }, nota: { doubleValue: 2.5 }, srs: { nullValue: null },
  quizStats: { mapValue: { fields: { right: { integerValue: '2' }, hist: { arrayValue: { values: [{ stringValue: 'a' }, { mapValue: { fields: { ok: { booleanValue: true } } } }] } } } } },
  distratores: { arrayValue: {} }, vazio: { mapValue: {} }, sincronizadoEm: { timestampValue: '2026-12-10T17:50:00.250Z' } } };
const fakeCollection = { doc: id => ({ id, path: `banco_questoes/${id}` }) };
const snapshot = api.cloudRestSnapshot([restDoc, { semNome: true }], fakeCollection);
assert.strictEqual(snapshot.size, 1); assert.strictEqual(snapshot.empty, false);
assert.strictEqual(snapshot.docs[0].id, 'q_9'); assert.strictEqual(snapshot.docs[0].ref.path, 'banco_questoes/q_9');
const decoded = snapshot.docs[0].data();
assert.deepStrictEqual({ ...decoded, sincronizadoEm: undefined }, { id: 'q_9', requer_imagem: false, redundancyScore: 3, nota: 2.5, srs: null, quizStats: { right: 2, hist: ['a', { ok: true }] }, distratores: [], vazio: {}, sincronizadoEm: undefined });
assert.strictEqual(api.takeCloudServerStamp(decoded), Date.parse('2026-12-10T17:50:00.250Z'));
assert.strictEqual(api.cloudRestSnapshot([], fakeCollection).empty, true);
// 14. Na falha da leitura leve o app volta para o SDK; a leitura inteira é paginada.
assert(/catch \(lightReadError\) \{[\s\S]{0,200}return readCollectionWithSdk\(name, deltaStart, serverMarkMs\);/.test(app));
assert(/if \(!deltaStart\) return await readCloudCollectionLight\(uid, name, null\);/.test(app));
assert(/limit: CLOUD_REST_PAGE_SIZE/.test(app) && /startAt: \{ values: \[\{ referenceValue: lastName \}\], before: false \}/.test(app));
console.log('cloud_delta_read: ok');
