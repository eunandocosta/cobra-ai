// Cópia das questões que não pôde ser lida (2026-12-10): "não consegui ler o
// banco do aparelho" não pode ser tratado como "banco vazio". Sem a proteção,
// o salvamento seguinte apagaria da nuvem todas as questões que "sumiram".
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
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(`${sliceFn('isQuestionsDeviceCopyUnknown')}; this.check = isQuestionsDeviceCopyUnknown;`, sandbox);

// 1. Leitura falhou, banco vazio e o aparelho já tinha enviado questões: desconhecido.
assert.strictEqual(sandbox.check(true, [], { q1: 'a' }), true);
// 2. Leitura deu certo e veio vazio: é vazio de verdade.
assert.strictEqual(sandbox.check(false, [], { q1: 'a' }), false);
// 3. Leitura falhou mas a cópia de reserva preencheu o banco: segue normal.
assert.strictEqual(sandbox.check(true, [{ id: 'q1' }], { q1: 'a' }), false);
// 4. Aparelho novo (nunca enviou nada): banco vazio é normal.
assert.strictEqual(sandbox.check(true, [], {}), false);

// 5. A leitura do IndexedDB distingue falha de registro ausente.
const dbStart = app.indexOf('const MedTutorLocalDB = {');
const dbBlock = app.slice(dbStart, app.indexOf('const STARTUP_DATA_WAIT_MS', dbStart));
const run = async (indexedDB) => {
  const box = { indexedDB, Promise, Date, console };
  vm.createContext(box);
  vm.runInContext(`function dropUploadedImageCopies() {} function unpackMaterialTextAliases(d) { return d; } function packMaterialTextAliases(d) { return d; } function firestoreFingerprint(v) { return String(v).length; }
    ${dbBlock}; this.DB = MedTutorLocalDB;`, box);
  const value = await box.DB.get('questions', 'u1');
  return { value, failed: box.DB.readFailed.questions };
};
const fakeDb = behaviour => ({ open() { const req = {}; setImmediate(() => req.onsuccess({ target: { result: {
  transaction() { if (behaviour === 'throw') throw new Error('Connection to Indexed Database server lost'); return { objectStore: () => ({ get() { const r = {}; setImmediate(() => { if (behaviour === 'error') r.onerror(); else { r.result = behaviour === 'absent' ? undefined : { data: [{ id: 'q1' }] }; r.onsuccess(); } }); return r; } }) }; }
} } })); return req; } });

(async () => {
  assert.deepStrictEqual(await run(undefined).then(r => r.failed), true, 'sem IndexedDB: leitura falhou');
  assert.strictEqual((await run(fakeDb('throw'))).failed, true, 'erro ao abrir a transação: leitura falhou');
  assert.strictEqual((await run(fakeDb('error'))).failed, true, 'erro no pedido: leitura falhou');
  assert.strictEqual((await run(fakeDb('absent'))).failed, false, 'registro ausente não é falha');
  const ok = await run(fakeDb('ok'));
  assert.strictEqual(ok.failed, false);
  assert.strictEqual(ok.value.length, 1);

  // 6. O salvamento respeita a proteção: não grava por cima nem apaga da nuvem.
  const saveStart = app.indexOf('async saveAllQuestions(questionsArray) {');
  const save = app.slice(saveStart, app.indexOf('async saveChatSessions(', saveStart));
  assert.ok(/if \(!deviceCopyUnknown\) \{\s*const savedInLocalDb = await MedTutorLocalDB\.set\('questions'/.test(save), 'cópia do aparelho não é regravada enquanto desconhecida');
  assert.ok(save.includes("if (!deviceCopyUnknown) Object.keys(registry).forEach(docId => {"), 'nada é apagado da nuvem enquanto desconhecida');
  // 7. A abertura pede a leitura inteira das questões e só então libera.
  assert.ok(app.includes('|| questionsDeviceCopyUnknown[uid] === true;'), 'força a leitura da nuvem');
  assert.ok(app.includes("hasValidatedLocalCopy && questionsDeviceCopyUnknown[uid] !== true && Array.isArray(sharedQuestionsBank)"), 'leitura inteira, não parcial');
  assert.ok(app.includes('if (!questionsDeltaStart) questionsDeviceCopyUnknown[uid] = false;'), 'libera depois da leitura inteira');
  console.log('questions_copy_unknown.test.js: ok');
})().catch(error => { console.error(error); process.exit(1); });
