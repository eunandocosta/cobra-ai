const assert = require('assert');
const fs = require('fs');
const path = require('path');

// Questões recebidas da nuvem ficam anotadas como já sincronizadas quando a
// cópia do aparelho é igual ao documento; assim o aparelho não reenvia o que
// acabou de receber (o reenvio fazia os outros aparelhos baixarem tudo de novo).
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
const api = new Function('localStorage', `${['firestoreFingerprint', 'firestoreSafeValue', 'questionImageForCloud', 'getFirestoreSyncRegistry', 'saveFirestoreSyncRegistry', 'buildQuestionCloudPayload', 'stableCloudValueText', 'registerCloudQuestionsAsSynced'].map(extract).join('\n')}
  return { firestoreFingerprint, buildQuestionCloudPayload, registerCloudQuestionsAsSynced, getFirestoreSyncRegistry };`)(localStorage);

const local = {
  id: 'q1', question: 'Qual o agente da erisipela?', answer: 'Streptococcus pyogenes', options: ['A', 'B', 'C', 'D'],
  subject: 'Dermatologia', topic: 'Piodermites', slideName: 'Aula 1', disease: 'Erisipela', difficultyLevel: 'iniciante',
  srs: { interval: 3, ease: 2.5, due: '2026-12-12' }, quizStats: { right: 2, wrong: 1 }, explanation: { why: 'x', steps: ['a', 'b'] }
};
// O documento volta da nuvem com as chaves em outra ordem e com atualizadoEm.
const reorder = value => Array.isArray(value) ? value.map(reorder)
  : (value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().reverse().map(key => [key, reorder(value[key])])) : value);
const cloudDoc = { ...reorder(api.buildQuestionCloudPayload(local, 'q1')), atualizadoEm: '2026-12-10T15:00:00.000Z' };

// 1. Igual à nuvem: fica anotada com a mesma impressão que o envio calcula.
assert.strictEqual(api.registerCloudQuestionsAsSynced('u1', new Map([['q1', cloudDoc]]), [local]), 1);
assert.strictEqual(api.getFirestoreSyncRegistry('u1', 'questoes').q1, api.firestoreFingerprint(api.buildQuestionCloudPayload(local, 'q1')), 'o envio seguinte não regrava');
assert.strictEqual(api.registerCloudQuestionsAsSynced('u1', new Map([['q1', cloudDoc]]), [local]), 0, 'segunda vez não muda nada');

// 2. Diferente da nuvem (progresso mais novo no aparelho): não anota, continua sendo enviada.
const changed = { ...local, id: 'q2', srs: { interval: 7, ease: 2.6, due: '2026-12-17' } };
const cloudOld = { ...api.buildQuestionCloudPayload({ ...local, id: 'q2' }, 'q2') };
assert.strictEqual(api.registerCloudQuestionsAsSynced('u1', new Map([['q2', cloudOld]]), [changed]), 0);
assert.strictEqual(api.getFirestoreSyncRegistry('u1', 'questoes').q2, undefined);

// 3. Questão só do aparelho não entra no registro (senão o envio a pularia).
assert.strictEqual(api.registerCloudQuestionsAsSynced('u1', new Map(), [{ ...local, id: 'q3' }]), 0);
assert.strictEqual(api.getFirestoreSyncRegistry('u1', 'questoes').q3, undefined);

// 4. A doença gravada na nuvem não se perde em aparelho que só tem o campo remoto.
assert.strictEqual(api.buildQuestionCloudPayload({ id: 'q4', doenca: 'Escabiose' }, 'q4').doenca, 'Escabiose');

// 5. O envio e a leitura usam a mesma função de formato.
assert(/const payload = buildQuestionCloudPayload\(q, docId\);/.test(app), 'saveAllQuestions usa buildQuestionCloudPayload');
assert(/registerCloudQuestionsAsSynced\(uid, cloudQuestionDocsById, sharedQuestionsBank\)/.test(app), 'a leitura completa anota as questões recebidas');
console.log('question_sync_registry: ok');
