// Banco de questões compartilhado, etapa 3: avisos de problema, escolhas por
// alternativa, decisão do admin e painel. Sem IA.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createQuestionBank, bankRecord, choiceIndex, BANK } = require('../src/modules/banco/question-bank');
const { extractAnchors } = require('../src/modules/banco/anchors');

function memoryDb() {
  const store = new Map();
  const ref = (collection, id) => ({
    path: `${collection}/${id}`,
    id,
    collection: sub => ({ doc: subId => ref(`${collection}/${id}/${sub}`, subId) }),
    get: async () => { const data = store.get(`${collection}/${id}`); return { exists: Boolean(data), id, data: () => data, get: field => data?.[field] }; },
    set: async data => { store.set(`${collection}/${id}`, JSON.parse(JSON.stringify(data))); }
  });
  const applyUpdate = (key, update) => {
    const data = JSON.parse(JSON.stringify(store.get(key) || {}));
    Object.entries(update).forEach(([field, value]) => {
      const parts = field.split('.');
      let target = data;
      parts.slice(0, -1).forEach(part => { target[part] = target[part] || {}; target = target[part]; });
      target[parts[parts.length - 1]] = value;
    });
    store.set(key, data);
  };
  return {
    store,
    collection: name => ({
      doc: id => ref(name, id),
      where: (field, op, value) => ({
        limit: () => ({
          get: async () => ({ docs: [...store.entries()].filter(([key, data]) => key.split('/').length === 2 && key.startsWith(`${name}/`) && data[field] === value).map(([key, data]) => ({ id: key.split('/')[1], data: () => data })) })
        })
      })
    }),
    runTransaction: async fn => fn({ get: r => r.get(), update: (r, update) => applyUpdate(r.path, update) })
  };
}

(async () => {
  const db = memoryDb();
  const bank = createQuestionBank({ getDb: () => db, catalog: { linkMap: async () => ({ links: {} }) }, embed: null, log: { warn() {} } });
  const stem = 'Qual imunoglobulina predomina nas secreções mucosas?';
  const item = { question: stem, correctAnswerText: 'IgA', quizOptions: ['IgA', 'IgG', 'IgE', 'IgD'], correctIndex: 0, explanation: 'IgA secretora.', conceptStep: 1, bankAnchors: extractAnchors({ question: stem, answer: 'IgA' }) };
  const id = 'BankQuestion0001';
  db.store.set(`${BANK}/${id}`, { ...bankRecord(item, { key: 'K', catalogId: 'C', style: 'padrao', authorHash: 'x', now: () => 0 }), groupId: id });

  // Escolhas por alternativa (ordem guardada no banco, comparação sem acento/caixa).
  assert.strictEqual(choiceIndex(db.store.get(`${BANK}/${id}`).item, 'igg'), 1);
  assert.strictEqual(choiceIndex(db.store.get(`${BANK}/${id}`).item, 'IgM'), -1);
  await bank.recordAnswer('u1', id, { correct: false, choice: 'IgG' });
  await bank.recordAnswer('u2', id, { correct: true, choice: 'IgA' });
  await bank.recordAnswer('u2', id, { correct: false, choice: 'IgE' });
  let doc = db.store.get(`${BANK}/${id}`);
  assert.deepStrictEqual(doc.picks, { 0: 1, 1: 1 }, 'cada aluno conta uma vez, e a escolha vai para a alternativa certa');

  // Aviso: motivo desconhecido não conta; o primeiro aviso tira da fila na hora.
  assert.strictEqual((await bank.flag('u1', id, 'nao_gostei')).flagged, false);
  let result = await bank.flag('u1', id, 'duas_respostas');
  assert.strictEqual(result.status, 'aviso');
  assert.strictEqual((await bank.flag('u1', id, 'duas_respostas')).flagged, false, 'o mesmo aluno avisa uma vez');
  doc = db.store.get(`${BANK}/${id}`);
  assert.strictEqual(doc.statusBefore, 'candidata');
  assert.strictEqual(doc.flagReasons.duas_respostas, 1);

  // Questão com aviso não é entregue a ninguém.
  assert.ok(!['testada', 'candidata'].includes(doc.status));

  // Painel mostra a que espera decisão, com escolhas e motivo.
  let panel = await bank.panel();
  assert.strictEqual(panel.counts.aviso, 1);
  assert.strictEqual(panel.waiting.length, 1);
  assert.strictEqual(panel.waiting[0].options[1].picks, 1);
  assert.strictEqual(panel.waiting[0].answer, 'IgA');
  assert.ok(!JSON.stringify(panel).includes('answeredBy') && !JSON.stringify(panel).includes('"flags"'), 'o painel não expõe quem respondeu');

  // Manter: volta à fila e só sai de novo com 3 avisos novos.
  assert.strictEqual((await bank.decide(id, 'manter')).status, 'candidata');
  await bank.flag('u3', id, 'contestada');
  await bank.flag('u4', id, 'duas_respostas');
  assert.strictEqual(db.store.get(`${BANK}/${id}`).status, 'candidata', 'mantida pelo admin: 2 avisos novos não bastam');
  await bank.flag('u5', id, 'duas_respostas');
  assert.strictEqual(db.store.get(`${BANK}/${id}`).status, 'aviso', 'com 3 avisos novos volta a esperar decisão');

  // Retirar: sai de vez e não recebe mais aviso.
  assert.strictEqual((await bank.decide(id, 'retirar')).status, 'retirada');
  assert.strictEqual((await bank.flag('u6', id, 'duas_respostas')).flagged, false);
  await assert.rejects(() => bank.decide(id, 'apagar'), /inválida/);
  panel = await bank.panel();
  assert.strictEqual(panel.counts.retirada, 1);
  assert.strictEqual(panel.waiting.length, 0);

  // Retirada não ocupa a cota da chave.
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'banco', 'question-bank.js'), 'utf8');
  assert.ok(source.includes("existing.filter(doc => doc.status !== 'retirada')"), 'retirada libera a vaga da cota');

  // Servidor: rotas e admin.
  const routes = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.routes.js'), 'utf8');
  assert.ok(routes.includes("'/banco/aviso'") && routes.includes("'/banco/painel'") && routes.includes("'/banco/decisao'"));
  const controller = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.controller.js'), 'utf8');
  assert.ok(controller.includes("profile.get('role') !== 'admin'") && /bankPanel[\s\S]*requireBankAdmin/.test(controller), 'painel e decisão só para admin');

  // App: aviso sai das checagens que já existem, sem botão novo; painel no menu do admin.
  const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  assert.ok(/function markAmbiguity[\s\S]{0,300}reportBankFlag\(item, 'duas_respostas'\)/.test(app), 'duas respostas confirmadas avisam o banco');
  assert.ok(app.includes("reportBankFlag(item, 'contestada')"), 'flashcard contestado com razão avisa o banco');
  assert.ok(app.includes('choice: item.quizOptions?.[optIdx]'), 'a escolha do Quiz vai junto com a resposta');
  assert.ok(app.includes('function openQuestionBankPanel') && app.includes('/api/quizzes/banco/decisao'));
  const index = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  assert.ok(index.includes('id="questionBankMenuEntry"') && /questionBankMenuEntry[^>]*hidden/.test(index), 'entrada do menu escondida para quem não é admin');

  console.log('question_bank_stage3: ok');
})().catch(error => { console.error(error); process.exit(1); });
