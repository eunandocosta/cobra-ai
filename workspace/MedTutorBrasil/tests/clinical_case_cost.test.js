const assert = require('assert');
const service = require('../src/modules/quizzes/quizzes.service');
const quota = require('../src/modules/quizzes/clinical-case-quota');

(async () => {
  console.log('🧪 Testando custo do ENARE/ENAMED (modelo por nível e cota)...');

  // 1. Só o avançado ENARE/ENAMED vai para o Hydrogen; sem cota, segue a cadeia de questões (Haiku primeiro).
  const QUESTIONS_FIRST = require('../src/shared/gemini-model-fallback').modelChain('questions')[0];
  assert.strictEqual(service.quizModelsFor('bloom', ['avancado'])[0], QUESTIONS_FIRST);
  assert.strictEqual(service.quizModelsFor('enare', ['avancado', 'avancado'])[0], 'gemini-4-hydrogen');
  assert.strictEqual(service.quizModelsFor('enamed', ['super_dificil'])[0], 'gemini-4-hydrogen');
  assert.strictEqual(service.quizModelsFor('enare', ['avancado'])[1], QUESTIONS_FIRST, 'se o Hydrogen falhar, cai no Haiku, que empatou melhor que o Flash-Lite no ENARE');
  assert.strictEqual(service.quizModelsFor('enare', ['iniciante', 'intermediario'])[0], QUESTIONS_FIRST);
  assert.strictEqual(service.quizModelsFor('enare', ['iniciante', 'avancado'])[0], QUESTIONS_FIRST);
  assert.strictEqual(service.quizModelsFor('enare', ['avancado'], false)[0], QUESTIONS_FIRST);
  console.log('  [PASS] Hydrogen só no lote todo avançado do ENARE/ENAMED, e só com cota');

  // 2. ENARE equilibrado: o avançado vira um pedido à parte, em paralelo.
  const calls = [];
  const original = service.generateQuestionsWithRetry;
  service.generateQuestionsWithRetry = async payload => {
    calls.push(payload);
    const out = Array.from({ length: payload.quantidade }, (_, i) => ({ pergunta: `${payload.difficulty}-${i}` }));
    Object.defineProperty(out, 'premiumQuestionCount', { value: payload.difficulty === 'avancado' ? out.length : 0 });
    return out;
  };
  try {
    const merged = await service.generateQuestions({ materialText: 'x', quantidade: 10, difficulty: 'balanced', examStyle: 'enare', sectionOffset: 20 });
    assert.strictEqual(calls.length, 2);
    const base = calls.find(call => call.__difficultyPlan);
    const advanced = calls.find(call => call.difficulty === 'avancado');
    assert.deepStrictEqual([...new Set(base.__difficultyPlan)], ['iniciante', 'intermediario']);
    assert.strictEqual(base.quantidade + advanced.quantidade, 10);
    assert.strictEqual(advanced.sectionOffset, 20 + base.quantidade);
    assert.strictEqual(merged.length, 10);
    assert.strictEqual(merged.premiumQuestionCount, advanced.quantidade);
    calls.length = 0;
    await service.generateQuestions({ materialText: 'x', quantidade: 10, difficulty: 'balanced', examStyle: 'bloom' });
    assert.strictEqual(calls.length, 1, 'Bloom não divide o lote');
  } finally {
    service.generateQuestionsWithRetry = original;
  }
  console.log('  [PASS] ENARE equilibrado separa o avançado e soma o uso do modelo caro');

  // 3. Cota semanal: sem usuário não há cota; esgotada ou com falha de leitura, fecha.
  const store = new Map();
  const fakeDb = {
    collection: () => ({ doc: id => ({
      get: async () => ({ exists: store.has(id), data: () => store.get(id) }),
      set: async data => store.set(id, { ...(store.get(id) || {}), ...data })
    }) })
  };
  const now = new Date('2026-12-15T12:00:00Z');
  assert.strictEqual((await quota.getQuotaStatus('', { getDb: () => fakeDb, now })).remaining, Infinity);
  assert.strictEqual(quota.weekKey(now), '2026-W51');
  store.set('aluno_2026-W51', { enareAdvancedQuestions: 97 });
  const status = await quota.getQuotaStatus('aluno', { getDb: () => fakeDb, now });
  assert.deepStrictEqual([status.limit, status.used, status.remaining], [100, 97, 3]);
  store.set('aluno_2026-W51', { enareAdvancedQuestions: 100 });
  assert.strictEqual((await quota.getQuotaStatus('aluno', { getDb: () => fakeDb, now })).remaining, 0);
  assert.strictEqual((await quota.getQuotaStatus('aluno', { getDb: () => fakeDb, now: new Date('2026-12-21T12:00:00Z') })).remaining, 100, 'a cota renova na semana seguinte');
  assert.strictEqual(quota.weekKey(new Date('2027-01-01T12:00:00Z')), '2026-W53');
  const broken = await quota.getQuotaStatus('aluno', { getDb: () => { throw new Error('firestore fora'); }, now });
  assert.strictEqual(broken.remaining, 0, 'falha na leitura fecha a cota');
  process.env.ENARE_ADVANCED_WEEKLY_QUOTA = '40';
  assert.strictEqual(quota.weeklyQuota(), 40);
  delete process.env.ENARE_ADVANCED_WEEKLY_QUOTA;
  console.log('  [PASS] Cota semanal por aluno, configurável, renova por semana e fecha se o Firestore falhar');

  console.log('✅ Custo do ENARE/ENAMED sob controle.');
})().catch(error => { console.error(error); process.exit(1); });
