const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Tags sumidas no Estudar: logo após o login a conta já tem uid, mas o acesso
// ainda não foi confirmado. A primeira leitura caía só na cópia do aparelho e
// ficava marcada como carregada; a nuvem nunca era lida depois.
const source = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
const start = source.indexOf('const MaterialTagStore = {');
const end = source.indexOf('window.MaterialTagStore = MaterialTagStore;', start);
assert(start > 0 && end > start, 'MaterialTagStore no app.js');
const storeSource = source.slice(start, end);

const remoteTags = { catalog: { t1: { name: 'AV2', color: 'verde' } }, assign: { m1: ['t1'] } };
const storage = {};
let cloudReads = 0;
const env = {
  cloudReady: false,
  uid: 'fernando',
};
const context = {
  window: { MaterialTags: require('../web/material-tags.js') },
  localStorage: { getItem: k => storage[k] ?? null, setItem: (k, v) => { storage[k] = v; } },
  console,
  isFirebaseCloudActive: true,
  firestoreDb: { collection: () => ({ doc: () => ({ get: async () => { cloudReads++; return { data: () => ({ material_tags: remoteTags }) }; } }) }) },
  MedTutorFirebaseService: { getUserId: () => env.uid, hasAuthenticatedCloudSession: () => env.cloudReady },
};
vm.createContext(context);
vm.runInContext(`${storeSource}; this.MaterialTagStore = MaterialTagStore;`, context);
const store = context.MaterialTagStore;

(async () => {
  // 1) Aparelho sem cópia, nuvem ainda fechada: nada a mostrar, mas não fica "de vez".
  await store.load();
  assert.strictEqual(cloudReads, 0);
  assert.strictEqual(Object.keys(store.state.catalog).length, 0);
  assert.strictEqual(store.isFresh('fernando'), true, 'sem nuvem liberada, a cópia do aparelho basta por ora');

  // 2) Acesso confirmado: a próxima tela pede de novo e as tags da conta chegam.
  env.cloudReady = true;
  assert.strictEqual(store.isFresh('fernando'), false, 'nuvem liberada e ainda não lida: precisa ler');
  await store.load();
  assert.strictEqual(cloudReads, 1);
  assert.deepStrictEqual(Object.keys(store.state.catalog), ['t1']);
  assert(storage.medtutor_material_tags_fernando.includes('AV2'), 'guarda a cópia no aparelho');

  // 3) Já veio da nuvem: não lê de novo a cada tela.
  await store.load();
  assert.strictEqual(cloudReads, 1);
  assert.strictEqual(store.isFresh('fernando'), true);

  // 4) Outra conta no mesmo aparelho lê a nuvem dela.
  env.uid = 'outra';
  assert.strictEqual(store.isFresh('outra'), false);
  await store.load();
  assert.strictEqual(cloudReads, 2);

  // A faixa do Estudar e a sincronização inicial usam a mesma regra.
  assert(source.includes('!MaterialTagStore.isFresh(accountUid)'), 'renderStudyGroupBars recarrega quando a nuvem libera');
  assert(/cloudRefreshPromise = null;[\s\S]{0,300}renderStudyGroupBars\(\)/.test(source), 'fim da sincronização redesenha as tags');
  console.log('material_tags_cloud_load ok');
})().catch(error => { console.error(error); process.exit(1); });
