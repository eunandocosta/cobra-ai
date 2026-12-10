// Banco de questões compartilhado, etapa 2: entrega antes de gerar, gêmeas,
// cota, "já vi", contagem de respostas e as partes do app. Sem IA.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createQuestionBank, bankKey, isTwin, bankRecord, BANK } = require('../src/modules/banco/question-bank');
const { extractAnchors } = require('../src/modules/banco/anchors');

// ---------- Firestore em memória ----------
function memoryDb() {
  const store = new Map();
  let auto = 0;
  const ref = (collection, id) => ({
    path: `${collection}/${id}`,
    id,
    collection: sub => ({ doc: subId => ref(`${collection}/${id}/${sub}`, subId) }),
    get: async () => snapshot(`${collection}/${id}`, id),
    set: async data => { store.set(`${collection}/${id}`, JSON.parse(JSON.stringify(data))); }
  });
  const snapshot = (key, id) => {
    const data = store.get(key);
    return { exists: Boolean(data), id, data: () => data, get: field => data?.[field] };
  };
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
  const db = {
    store,
    collection: name => ({
      doc: id => ref(name, id || `auto${String(++auto).padStart(10, '0')}`),
      where: (field, op, value) => ({
        limit: () => ({
          get: async () => ({ docs: [...store.entries()].filter(([key, data]) => key.split('/').length === 2 && key.startsWith(`${name}/`) && data[field] === value).map(([key, data]) => ({ id: key.split('/')[1], data: () => data })) })
        })
      })
    }),
    batch: () => {
      const ops = [];
      return { set: (r, data) => ops.push([r, data]), commit: async () => ops.forEach(([r, data]) => store.set(r.path, JSON.parse(JSON.stringify(data)))) };
    },
    runTransaction: async fn => fn({ get: r => r.get(), update: (r, update) => applyUpdate(r.path, update) })
  };
  return db;
}

const fakeCatalog = { linkMap: async () => ({ links: { 'c:b1c1': 'CAT_IGA', 'c:b1c2': 'CAT_IGM', 'p:p1': 'CAT_P_MUCOSA' }, stats: {} }) };
const lesson = 'As imunoglobulinas são produzidas pelos plasmócitos. A IgA secretora predomina nas secreções das mucosas e no colostro. A IgM é a primeira a surgir.';
const plan = [
  { conceptId: 'b1c1', conceptName: 'IgA', blockName: 'Classes', direction: 'causa_para_efeito', step: 1, answer: 'mucosas' },
  { conceptId: 'b1c2', conceptName: 'IgM', blockName: 'Classes', direction: 'causa_para_efeito', step: 1, answer: 'primeira' },
  { conceptId: 'b1c1', conceptName: 'IgA', blockName: 'Classes', direction: 'ponto', pointId: 'p1', pointType: 'definicao', statement: 'A IgA secretora predomina nas secreções das mucosas e no colostro.', step: 2 },
  { conceptId: 'b1c2', conceptName: 'IgM', blockName: 'Classes', direction: 'aplicar', step: 3, answer: 'IgM' },
  { conceptId: 'b1c1', conceptName: 'IgA', blockName: 'Classes', direction: 'aplicar', step: 3, answer: 'IgA' }
];
const question = (stem, answer, extra = {}) => ({
  question: stem, pergunta: stem, correctAnswerText: answer, answer, quizOptions: [answer, 'IgG', 'IgE', 'IgD'], correctIndex: 0,
  explanation: 'explicação completa', generatorModel: 'claude-haiku-5-5', conceptStep: 1, conceptDirection: 'causa_para_efeito',
  bankAnchors: extractAnchors({ question: stem, answer }), ...extra
});
const fieldsFor = entry => ({ conceptMapId: 'cmap_meu', conceptId: entry.conceptId, conceptStep: entry.step, conceptDirection: entry.direction, ...(entry.pointId ? { conceptPointId: entry.pointId } : {}) });

(async () => {
  process.env.QUESTION_BANK_DISABLED = '';
  const db = memoryDb();
  const bank = createQuestionBank({ getDb: () => db, catalog: fakeCatalog, embed: async texts => texts.map(() => []), log: { warn() {} } });

  // Elegibilidade: pedido pessoal fica fora.
  const base = { generationMode: 'concepts', conceptPlan: plan, examStyle: 'bloom' };
  assert.strictEqual(bank.eligible(base, 'uidA'), true);
  assert.strictEqual(bank.eligible({ ...base, examStyle: 'professor' }, 'uidA'), false, 'estilo do professor não divide');
  assert.strictEqual(bank.eligible({ ...base, customInstructions: 'foque em pediatria' }, 'uidA'), false, 'instrução pessoal não divide');
  assert.strictEqual(bank.eligible({ ...base, conceptExternalEvidence: true }, 'uidA'), false, 'questão com artigo não divide');
  assert.strictEqual(bank.eligible(base, ''), false, 'sem conta, sem banco');

  // Aluno A: banco vazio, tudo vai para a IA.
  let prep = await bank.prepare(base, 'uidA', plan, { materialText: lesson, fieldsFor });
  assert.strictEqual(prep.served.length, 0);
  assert.strictEqual(prep.remaining.length, plan.length, 'banco vazio: todas as linhas vão para a IA');
  const generatedA = [
    question('Qual imunoglobulina predomina nas secreções mucosas e no colostro?', 'IgA', { conceptId: 'b1c1' }),
    question('Qual imunoglobulina surge primeiro na resposta primária?', 'IgM', { conceptId: 'b1c2' })
  ];
  bank.assignIds(generatedA);
  assert.ok(generatedA.every(item => /^[A-Za-z0-9]{10,40}$/.test(item.bankId)), 'cada questão gerada já sai com o id do banco');
  let stats = await bank.storeGenerated(generatedA, prep.context);
  assert.strictEqual(stats.stored, 2);
  const seenA = await bank.loadSeen('uidA');
  assert.ok(generatedA.every(item => seenA.has(item.bankId)), 'o autor já viu o que gerou');

  // Aluno A de novo: não recebe o que já viu.
  prep = await bank.prepare(base, 'uidA', plan, { materialText: lesson, fieldsFor });
  assert.strictEqual(prep.served.length, 0, 'ninguém recebe do banco a questão que já viu');

  // Aluno B, com 5 linhas: candidatas no máximo 1 em 5.
  prep = await bank.prepare(base, 'uidB', plan, { materialText: lesson, fieldsFor });
  assert.strictEqual(prep.served.length, 1, 'só 1 candidata em 5 linhas');
  assert.strictEqual(prep.remaining.length, 4, 'o resto vai para a IA: o aluno recebe as 5');
  const served = prep.served[0].item;
  assert.strictEqual(served.bankServed, true);
  assert.strictEqual(served.conceptMapId, 'cmap_meu', 'a questão entra no mapa do próprio aluno');
  assert.ok(served.id.startsWith('qb_') && served.bankId);
  assert.strictEqual(served.explanation, 'explicação completa', 'explicação vem junto, sem gerar de novo');

  // Aula editada sem o trecho: a questão não chega.
  const edited = 'As imunoglobulinas são produzidas pelos plasmócitos. A IgM é a primeira a surgir.';
  prep = await bank.prepare(base, 'uidC', plan, { materialText: edited, fieldsFor });
  assert.ok(prep.served.every(entry => entry.item.answer !== 'IgA'), 'aula sem o trecho da IgA não recebe a questão da IgA');

  // Contagem de respostas: cada aluno uma vez; rápida não conta; com 5 vira testada.
  const igaId = generatedA[0].bankId;
  assert.strictEqual((await bank.recordAnswer('u1', igaId, { correct: true, fast: true })).counted, false, 'resposta rápida não conta');
  for (const [uid, correct] of [['u1', true], ['u2', true], ['u3', false], ['u4', true]]) await bank.recordAnswer(uid, igaId, { correct });
  assert.strictEqual((await bank.recordAnswer('u1', igaId, { correct: true })).counted, false, 'o mesmo aluno não conta duas vezes');
  let result = await bank.recordAnswer('u5', igaId, { correct: true });
  assert.strictEqual(result.status, 'testada', '5 alunos e 80% de acerto: testada');
  const igmId = generatedA[1].bankId;
  for (const uid of ['v1', 'v2', 'v3', 'v4', 'v5']) result = await bank.recordAnswer(uid, igmId, { correct: true });
  assert.strictEqual(result.status, 'revisar', '100% de acerto em 5: sai da fila para revisão (fácil demais ou entrega a resposta)');

  // Testada vem antes e não conta como candidata.
  prep = await bank.prepare(base, 'uidD', plan, { materialText: lesson, fieldsFor });
  const igaServed = prep.served.find(entry => entry.item.bankId === igaId);
  assert.ok(igaServed && igaServed.item.bankStatus === 'testada' && igaServed.item.bankStudents === 5, 'testada chega com o número de alunos');
  assert.ok(!prep.served.some(entry => entry.item.bankId === igmId), 'questão em revisão não é entregue');

  // Gêmeas: quase o mesmo enunciado e a mesma resposta não são gravadas de novo.
  const twin = question('Nas secreções mucosas e no colostro, qual imunoglobulina predomina?', 'IgA', { conceptId: 'b1c1' });
  const negated = question('Qual imunoglobulina NÃO predomina nas secreções mucosas e no colostro?', 'IgA', { conceptId: 'b1c1' });
  prep = await bank.prepare(base, 'uidE', plan, { materialText: lesson, fieldsFor });
  bank.assignIds([twin, negated]);
  stats = await bank.storeGenerated([twin, negated], prep.context);
  assert.strictEqual(stats.twins, 1, 'mesma pergunta com outra ordem é gêmea');
  assert.strictEqual(stats.stored, 1, 'com NÃO no enunciado nunca é gêmea');
  assert.ok((await bank.loadSeen('uidE')).has(igaId), 'gêmea entra no "já vi" pelo grupo da original');

  // Regras puras.
  const recA = bankRecord(question('Qual célula produz anticorpos?', 'Plasmócito'), { key: 'k', catalogId: 'c', style: 'padrao', authorHash: 'h', now: Date.now });
  const recB = bankRecord(question('Que célula é a produtora de anticorpos?', 'Plasmócito'), { key: 'k', catalogId: 'c', style: 'padrao', authorHash: 'h', now: Date.now });
  recA.stemVector = [1, 0, 0]; recB.stemVector = [0.99, 0.05, 0];
  assert.strictEqual(isTwin(recA, recB), true, 'palavras diferentes, embedding quase igual e mesma resposta: gêmea');
  assert.strictEqual(isTwin(recA, { ...recB, normAnswer: 'linfocito b' }), false, 'resposta diferente nunca é gêmea');
  assert.strictEqual(isTwin(recA, { ...recB, step: 3 }), false, 'degrau diferente não é gêmea');
  assert.ok(!JSON.parse(recA.item).conceptMapId && !('medicalImage' in JSON.parse(recA.item)), 'campos do aluno não vão para o banco');
  assert.strictEqual(bankKey('', {}), '', 'sem conceito do catálogo, sem chave');
  assert.notStrictEqual(bankKey('c', { direction: 'aplicar', step: 3 }, 'padrao'), bankKey('c', { direction: 'aplicar', step: 3 }, 'enare'), 'ENARE e padrão não se misturam');

  // Sem cota por assunto: toda única é guardada.
  const quotaDb = memoryDb();
  const quotaBank = createQuestionBank({ getDb: () => quotaDb, catalog: fakeCatalog, log: { warn() {} } });
  prep = await quotaBank.prepare(base, 'uidQ', plan, { materialText: lesson, fieldsFor });
  const many = Array.from({ length: 10 }, (_, i) => question(`Pergunta diferente número ${i} sobre ${['tema', 'assunto', 'ideia', 'ponto', 'fato', 'dado', 'achado', 'sinal', 'traço', 'aspecto'][i]} da IgA ${'x'.repeat(i)}`, `Resposta ${i}`, { conceptId: 'b1c1' }));
  quotaBank.assignIds(many);
  stats = await quotaBank.storeGenerated(many, prep.context);
  assert.strictEqual(stats.stored, 10, 'sem cota: toda questão única vem para o banco (regra do Fernando)');
  assert.strictEqual(stats.full, 0, 'nenhuma única fica de fora');

  // ---------- Serviço: o aluno recebe sempre uma questão por linha ----------
  const service = require('../src/modules/quizzes/quizzes.service');
  const original = service.generateQuestionsWithRetry;
  const fakeBank = {
    eligible: () => true,
    prepare: async (payload, uid, cleanPlan) => ({ served: [{ index: 0, item: { id: 'qb_X', bankServed: true } }], remaining: cleanPlan.slice(1), context: {} }),
    assignIds: items => items,
    storeGenerated: async () => ({ stored: 0, twins: 0, full: 0 })
  };
  let askedLines = 0;
  service.generateQuestionsWithRetry = async payload => { askedLines = payload.conceptPlan.length; return payload.conceptPlan.map((_, i) => ({ id: `q${i}` })); };
  let out = await service.generateConceptsWithBank({ ...base, __uid: 'uidS', materialText: lesson }, { bank: fakeBank });
  assert.strictEqual(askedLines, plan.length - 1, 'a IA recebe só as linhas que o banco não cobriu');
  assert.strictEqual(out.length, plan.length, 'pediu 5, recebe 5');
  service.generateQuestionsWithRetry = async () => { throw Object.assign(new Error('lote vazio'), { code: 'QUIZ-EMPTY-VALIDATION' }); };
  out = await service.generateConceptsWithBank({ ...base, __uid: 'uidS', materialText: lesson }, { bank: fakeBank });
  assert.strictEqual(out.length, 1, 'se a IA falhar, as do banco ainda chegam');
  service.generateQuestionsWithRetry = async payload => payload.conceptPlan.map((_, i) => ({ id: `q${i}` }));
  out = await service.generateConceptsWithBank({ ...base, __uid: 'uidS', materialText: lesson }, { bank: { ...fakeBank, prepare: async () => { throw new Error('Firestore fora'); } } });
  assert.strictEqual(out.length, plan.length, 'banco fora do ar: gera tudo normalmente');
  service.generateQuestionsWithRetry = original;

  // ---------- Ligações no código ----------
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const controller = read('src/modules/quizzes/quizzes.controller.js');
  assert.ok(controller.includes('payload.__uid = uid;'), 'a geração sabe quem é o aluno');
  assert.ok(read('src/modules/quizzes/quizzes.routes.js').includes("router.post('/banco/resposta', withAccess("), 'endpoint de resposta exige login');
  const app = read('web/app.js');
  assert.ok(app.includes('${quizModelBadgeHtml(item)}${bankBadgeHtml(item)}'), 'selo do banco na linha de etiquetas do Quiz');
  assert.ok(app.includes('`👥 Testada por ${students} alunos`'), 'selo diz quantos alunos testaram');
  assert.ok(/try \{ reportBankAnswer\(item, isCorrect, fast, choice\); \}/.test(app), 'resposta de questão do banco é contada');
  assert.ok(app.includes("bankId: typeof q.bankId === 'string'"), 'id do banco sobe para a nuvem com a questão');
  assert.ok(app.includes('Você já está em dia com esta aula!') && app.includes("confirmLabel: 'Quero mais questões'"), 'aviso de aula em dia no tom aprovado');
  assert.ok(app.includes('vieram prontas`'), 'aviso de quantas vieram prontas de colegas');
  const sw = read('web/service-worker.js');
  const index = read('web/index.html');
  const version = (index.match(/app\.min\.js\?v=([\w-]+)/) || [])[1];
  assert.ok(version && sw.includes(`/app.min.js?v=${version}`), 'mesma versão do app no index e no service worker');

  console.log('question_bank_stage2: ok');
})().catch(error => { console.error(error); process.exit(1); });
