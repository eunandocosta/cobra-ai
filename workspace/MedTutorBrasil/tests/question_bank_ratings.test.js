// "Essa questão ajudou?" nas questões do banco (2026-12-10). Sem IA.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createQuestionBank, bankRecord, BANK, QUOTA, RATING_REASONS } = require('../src/modules/banco/question-bank');

function memoryDb() {
  const store = new Map();
  const ref = (collection, id) => ({
    path: `${collection}/${id}`,
    get: async () => { const data = store.get(`${collection}/${id}`); return { exists: Boolean(data), id, data: () => data, get: field => data?.[field] }; }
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
      where: (field, op, value) => ({ limit: () => ({ get: async () => ({ docs: [...store.entries()].filter(([key, data]) => key.startsWith(`${name}/`) && data[field] === value).map(([key, data]) => ({ id: key.split('/')[1], data: () => data })) }) }) })
    }),
    runTransaction: async fn => fn({ get: r => r.get(), update: (r, update) => applyUpdate(r.path, update) })
  };
}

(async () => {
  assert.ok(QUOTA >= 300, 'sem cota de 8: toda questão única fica no banco');
  assert.deepStrictEqual(RATING_REASONS, ['confusa', 'resposta_errada', 'facil_demais', 'fora_da_aula']);
  const db = memoryDb();
  const bank = createQuestionBank({ getDb: () => db, catalog: {}, log: { warn() {} } });
  const item = { question: 'Qual imunoglobulina predomina nas mucosas?', correctAnswerText: 'IgA', quizOptions: ['IgA', 'IgG'], conceptStep: 1, bankAnchors: { numbers: [], terms: [] } };
  const id = 'BankQuestion0002';
  db.store.set(`${BANK}/${id}`, { ...bankRecord(item, { key: 'K', catalogId: 'C', style: 'padrao', authorHash: 'x', now: () => 0 }), groupId: id });
  const doc = () => db.store.get(`${BANK}/${id}`);

  assert.strictEqual((await bank.rate('u1', id, { helpful: 'sim' })).rated, false, 'só aceita verdadeiro ou falso');
  assert.strictEqual((await bank.rate('u1', id, { helpful: true })).rated, true);
  assert.strictEqual((await bank.rate('u1', id, { helpful: true })).rated, false, 'cada aluno avalia uma vez');
  assert.strictEqual(doc().helpful, 1);

  // 👎 e depois o motivo: conta um "não" só, com o motivo.
  await bank.rate('u2', id, { helpful: false });
  await bank.rate('u2', id, { helpful: false, reason: 'confusa' });
  assert.strictEqual(doc().notHelpful, 1);
  assert.strictEqual(doc().ratingReasons.confusa, 1);
  // Troca de motivo não soma duas vezes.
  await bank.rate('u2', id, { helpful: false, reason: 'facil_demais' });
  assert.strictEqual(doc().ratingReasons.confusa, 0);
  assert.strictEqual(doc().ratingReasons.facil_demais, 1);
  assert.strictEqual(doc().notHelpful, 1);
  // Muda de ideia para 👍.
  await bank.rate('u2', id, { helpful: true });
  assert.strictEqual(doc().helpful, 2);
  assert.strictEqual(doc().notHelpful, 0);

  // 3 alunos com "resposta errada" tiram da fila.
  await bank.rate('u3', id, { helpful: false, reason: 'resposta_errada' });
  await bank.rate('u4', id, { helpful: false, reason: 'resposta_errada' });
  assert.strictEqual(doc().status, 'candidata', '2 não bastam');
  await bank.rate('u5', id, { helpful: false, reason: 'resposta_errada' });
  assert.strictEqual(doc().status, 'aviso', 'com 3 sai da fila até a decisão');

  // Mantida pelo admin: precisa de 3 novos.
  await bank.decide(id, 'manter');
  await bank.rate('u6', id, { helpful: false, reason: 'resposta_errada' });
  assert.strictEqual(doc().status, 'candidata');
  await bank.rate('u7', id, { helpful: false, reason: 'resposta_errada' });
  await bank.rate('u8', id, { helpful: false, reason: 'resposta_errada' });
  assert.strictEqual(doc().status, 'aviso');

  // Painel: % de ajudou e lista das pouco úteis na fila.
  await bank.decide(id, 'manter');
  const panel = await bank.panel();
  assert.strictEqual(panel.helpful, 2);
  assert.strictEqual(panel.notHelpful, 6);
  assert.strictEqual(panel.leastHelpful.length, 1);
  assert.strictEqual(panel.leastHelpful[0].ratingReasons.resposta_errada, 6);
  assert.ok(!JSON.stringify(panel).includes('"ratings"'), 'o painel não mostra quem avaliou');

  // Rota e app.
  const routes = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.routes.js'), 'utf8');
  assert.ok(routes.includes("'/banco/avaliacao'"));
  const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  assert.ok(app.includes('const BANK_RATING_EVERY = 10;'), 'cerca de 1 a cada 10');
  assert.ok(app.includes("if (!item?.bankServed || !/^[A-Za-z0-9]{10,40}$/.test(bankId)) return;"), 'só questões que vieram do banco');
  assert.ok(app.includes("feedbackBanner.insertAdjacentHTML('beforeend', bankRatingHtml(item))"), 'a pergunta fica no fim da correção do Quiz');
  assert.ok(app.includes('if (!answeredTooFast && typeof noteBankRatingTurn'), 'resposta rápida demais não conta');
  console.log('question_bank_ratings: ok');
})().catch(error => { console.error(error); process.exit(1); });
