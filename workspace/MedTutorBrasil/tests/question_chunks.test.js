// Banco de questões no aparelho em pedaços (2026-12-10): cada resposta regravava
// o banco inteiro no IndexedDB (16 MB com 2.326 questões). Agora o banco fica em
// 64 pedaços e só o pedaço que mudou é gravado. Este teste roda o código real do
// app.js contra um IndexedDB de mentira, em memória.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');

function sliceBlock(startText) {
  const start = app.indexOf(startText);
  assert.ok(start > 0, `${startText} encontrado`);
  let depth = 0;
  for (let i = app.indexOf('{', start + startText.length - 1); i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}' && --depth === 0) return app.slice(start, i + 1);
  }
  throw new Error('bloco sem fim');
}

function makeFakeIndexedDb(records, puts) {
  const clone = value => (typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value)));
  const db = {
    objectStoreNames: { contains: () => true },
    transaction(storeName) {
      const tx = { pending: 0, oncomplete: null, failNext: db.failNext };
      db.failNext = false;
      const staged = [];
      const request = run => {
        const req = { result: undefined, onsuccess: null, onerror: null };
        tx.pending++;
        setImmediate(() => {
          run(req);
          if (req.onsuccess) req.onsuccess({ target: req });
          if (--tx.pending === 0) setImmediate(() => {
            if (tx.failNext) { if (tx.onabort) tx.onabort(); return; }
            staged.forEach(apply => apply());
            if (tx.oncomplete) tx.oncomplete();
          });
        });
        return req;
      };
      const key = id => `${storeName}/${id}`;
      tx.objectStore = () => ({
        get: id => request(req => { req.result = records.has(key(id)) ? clone(records.get(key(id))) : undefined; }),
        put: value => { const copy = clone(value); puts.push(String(value.id)); return request(() => { staged.push(() => records.set(key(value.id), copy)); }); },
        delete: target => request(() => { staged.push(() => {
          if (target && target.lower !== undefined) [...records.keys()].forEach(k => { const id = k.slice(storeName.length + 1); if (k.startsWith(`${storeName}/`) && id >= target.lower && id <= target.upper) records.delete(k); });
          else records.delete(key(target));
        }); })
      });
      return tx;
    }
  };
  return {
    db,
    indexedDB: { open() { const req = {}; setImmediate(() => req.onsuccess({ target: { result: db } })); return req; } },
    IDBKeyRange: { bound: (lower, upper) => ({ lower, upper }) }
  };
}

function makeApp(records, puts) {
  const fake = makeFakeIndexedDb(records, puts);
  const sandbox = { indexedDB: fake.indexedDB, IDBKeyRange: fake.IDBKeyRange, setImmediate, Promise, Date, JSON, Math, console, fakeDb: fake.db };
  vm.createContext(sandbox);
  vm.runInContext(`${sliceBlock('function firestoreFingerprint(')}
    function dropUploadedImageCopies() {} function packMaterialTextAliases(d) { return d; } function unpackMaterialTextAliases(d) { return d; }
    ${sliceBlock('const MedTutorLocalDB = {')};
    this.DB = MedTutorLocalDB;`, sandbox);
  return sandbox;
}

const plain = value => JSON.parse(JSON.stringify(value));
const makeBank = count => Array.from({ length: count }, (_, i) => ({ id: `q_${1796000000000 + i * 37}`, question: `Pergunta ${i}`, srs: { interval: i % 7 }, quizStats: { right: 0 } }));

(async () => {
  const records = new Map();
  const puts = [];
  let { DB } = makeApp(records, puts);
  const bank = makeBank(600);

  // 1. Banco no formato antigo (um registro só) continua sendo lido.
  records.set('questions/u1', { id: 'u1', data: bank.slice(0, 10), updatedAt: 1 });
  const legacy = await DB.get('questions', 'u1');
  assert.strictEqual(legacy.length, 10, 'formato antigo lido');

  // 2. A primeira gravação divide o banco: 64 pedaços + o registro da ordem.
  assert.strictEqual(await DB.set('questions', 'u1', bank), true);
  assert.strictEqual(puts.length, 65, 'primeira gravação escreve os 64 pedaços e a ordem');
  assert.ok(records.get('questions/u1').data.__mtQuestionChunks === 64, 'registro principal guarda a ordem, não as questões');

  // 3. Gravar de novo sem mudança não escreve nada.
  puts.length = 0;
  assert.strictEqual(await DB.set('questions', 'u1', bank), true);
  assert.strictEqual(puts.length, 0, 'sem mudança, nenhuma gravação');

  // 4. Uma resposta muda uma questão: só o pedaço dela é gravado.
  bank[321].srs.interval = 99;
  bank[321].quizStats.right = 1;
  await DB.set('questions', 'u1', bank);
  assert.strictEqual(puts.length, 1, 'uma questão respondida grava um pedaço só');
  assert.ok(/^u1::q::\d\d$/.test(puts[0]), 'chave do pedaço');
  assert.deepStrictEqual(plain(await DB.get('questions', 'u1')), plain(bank), 'banco lido igual ao gravado, na mesma ordem');

  // 5. Questão nova no começo: um pedaço + a ordem.
  bank.unshift({ id: 'q_nova', question: 'Nova' });
  puts.length = 0;
  await DB.set('questions', 'u1', bank);
  assert.strictEqual(puts.length, 2, 'questão nova grava o pedaço dela e a ordem');

  // 6. Questões removidas somem também da leitura.
  bank.splice(100, 40);
  await DB.set('questions', 'u1', bank);
  assert.deepStrictEqual(plain(await DB.get('questions', 'u1')), plain(bank), 'remoção refletida na leitura');

  // 7. Página nova (sem estado na memória): a leitura prepara o estado e a
  //    resposta seguinte continua gravando um pedaço só.
  ({ DB } = makeApp(records, puts));
  const reloaded = await DB.get('questions', 'u1');
  assert.deepStrictEqual(plain(reloaded), plain(bank), 'banco lido depois de recarregar');
  reloaded[7].quizStats.right = 5;
  puts.length = 0;
  await DB.set('questions', 'u1', reloaded);
  assert.strictEqual(puts.length, 1, 'depois de recarregar, uma resposta grava um pedaço só');

  // 8. Gravação que falha no meio não deixa o banco pela metade nem marca o
  //    pedaço como gravado: a tentativa seguinte grava de novo.
  const fresh = makeApp(records, puts);
  DB = fresh.DB;
  const current = await DB.get('questions', 'u1');
  const before = plain(current);
  current[9].quizStats.right = 77;
  fresh.fakeDb.failNext = true;
  assert.strictEqual(await DB.set('questions', 'u1', current), false, 'falha devolve false (o app guarda a cópia de reserva)');
  const again = makeApp(records, puts).DB;
  assert.deepStrictEqual(plain(await again.get('questions', 'u1')), before, 'gravação que falhou não altera o que estava guardado');
  puts.length = 0;
  assert.strictEqual(await DB.set('questions', 'u1', current), true);
  assert.ok(puts.length >= 1, 'depois da falha o pedaço é gravado de novo');
  assert.strictEqual((await again.get('questions', 'u1'))[9].quizStats.right, 77);

  // 9. Questão sem id ou id repetido: grava o banco inteiro, como antes.
  const odd = [bank[0], bank[1], bank[0]];
  puts.length = 0;
  assert.strictEqual(await DB.set('questions', 'u2', odd), true);
  assert.deepStrictEqual(puts, ['u2'], 'id repetido usa o registro único');
  assert.strictEqual((await DB.get('questions', 'u2')).length, 3);
  assert.strictEqual(DB.planQuestionChunks([{ question: 'sem id' }]), null);

  // 10. Lista vazia é um estado válido e volta como lista vazia.
  assert.strictEqual(await DB.set('questions', 'u3', []), true);
  assert.deepStrictEqual(plain(await DB.get('questions', 'u3')), []);

  // 11. Questão num pedaço mas fora da ordem (aba antiga gravando ao mesmo tempo) não se perde.
  const manifest = records.get('questions/u1');
  manifest.data.order = manifest.data.order.slice(0, -1);
  const partial = await makeApp(records, puts).DB.get('questions', 'u1');
  assert.strictEqual(partial.length, current.length, 'questão fora da ordem continua no banco');

  // 11b. Pedaço sumido (cópia danificada): a leitura falha em vez de devolver um banco menor.
  const lostKey = [...records.keys()].find(k => k.startsWith('questions/u1::q::') && records.get(k).data.length > 0);
  const lostValue = records.get(lostKey);
  records.delete(lostKey);
  const damaged = makeApp(records, puts).DB;
  assert.strictEqual(await damaged.get('questions', 'u1'), null, 'cópia danificada não vira banco menor');
  assert.strictEqual(damaged.readFailed.questions, true, 'e fica marcada como leitura que falhou');
  records.set(lostKey, lostValue);

  // 12. Apagar o banco apaga também os pedaços.
  await DB.remove('questions', 'u1');
  assert.strictEqual(await DB.get('questions', 'u1'), null);
  assert.strictEqual([...records.keys()].filter(k => k.startsWith('questions/u1')).length, 0, 'nenhum pedaço sobra');

  console.log('question_chunks.test.js: ok');
})().catch(error => { console.error(error); process.exit(1); });
