'use strict';

// Economia de IA (05/12/2026): ENARE avançado agrupado, modo flex do Hydrogen,
// casos de exemplo para o Flash-Lite e cache de contexto no chat. Sem chamar a API.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

process.env.ENARE_FLEX = '1';
process.env.ENARE_FLEX_BUDGET_MS = '60000';

const premium = require('../src/modules/quizzes/clinical-case-premium');
const examples = require('../src/modules/quizzes/clinical-case-examples');
const jobs = require('../src/modules/quizzes/generation-jobs');
const contextCache = require('../src/modules/chat/chat-context-cache');

const httpError = status => Object.assign(new Error(`HTTP ${status}`), { status });

function fakeGenAI(script) {
  const calls = [];
  return {
    calls,
    getGenerativeModel(options) {
      return {
        async generateContent(request) {
          calls.push({ model: options.model, tier: request.serviceTier || 'standard' });
          const next = script.shift();
          if (next instanceof Error) throw next;
          return next;
        }
      };
    }
  };
}

(async () => {
  // 1. Flex: recusa 503, espera, tenta de novo e sai no flex.
  {
    const genAI = fakeGenAI([httpError(503), httpError(503), { ok: 'flex' }]);
    let clock = 0;
    const out = await premium.generatePremiumClinicalCase({
      genAI, prompt: 'p', fallback: async () => { throw new Error('não deveria cair'); },
      sleep: async ms => { clock += ms; }, now: () => clock, log: {}
    });
    assert.strictEqual(out.tier, 'flex');
    assert.strictEqual(out.modelName, 'gemini-4-hydrogen');
    assert.deepStrictEqual(genAI.calls.map(call => call.tier), ['flex', 'flex', 'flex']);
  }

  // 2. Flex esgota o tempo → uma tentativa no modo normal.
  {
    const genAI = fakeGenAI([httpError(503), httpError(503), httpError(503), httpError(503), { ok: 'standard' }]);
    let clock = 0;
    const out = await premium.generatePremiumClinicalCase({
      genAI, prompt: 'p', fallback: async () => { throw new Error('não deveria cair'); },
      sleep: async ms => { clock += ms; }, now: () => clock, log: {}
    });
    assert.strictEqual(out.tier, 'standard');
    assert.strictEqual(genAI.calls.at(-1).tier, 'standard');
  }

  // 3. Hydrogen fora do ar → Flash-Lite com o prompt que traz os exemplos.
  {
    process.env.ENARE_FLEX = '0';
    const genAI = fakeGenAI([httpError(500)]);
    let usedPrompt = '';
    const out = await premium.generatePremiumClinicalCase({
      genAI, prompt: 'p', fallbackPrompt: 'EXEMPLOS + p',
      fallback: async prompt => { usedPrompt = prompt; return { result: 'lite', modelName: 'gemini-3.5-flash-lite' }; },
      log: {}
    });
    assert.strictEqual(out.tier, 'fallback');
    assert.strictEqual(usedPrompt, 'EXEMPLOS + p');
    process.env.ENARE_FLEX = '1';
  }

  // 4. Erro que não é de capacidade não fica repetindo no flex.
  {
    const genAI = fakeGenAI([httpError(400), { ok: 'standard' }]);
    const out = await premium.generatePremiumClinicalCase({ genAI, prompt: 'p', fallback: async () => ({}), sleep: async () => {}, log: {} });
    assert.strictEqual(out.tier, 'standard');
    assert.strictEqual(genAI.calls.length, 2);
  }

  // 5. Casos de exemplo: compactação, bloco no prompt, gravação e leitura (Firestore falso).
  {
    const item = { vignette: 'Homem, 68 anos, varfarina, RNI 4,2, hematêmese.', question: 'Qual a conduta imediata?', quizOptions: ['A', 'Complexo protrombínico + vitamina K', 'C', 'D'], correctIndex: 1 };
    const compact = examples.compactExample(item);
    assert.strictEqual(compact.correta, 'Complexo protrombínico + vitamina K');
    assert.strictEqual(examples.compactExample({ question: 'sem alternativas' }), null);
    const block = examples.buildExamplesBlock([compact]);
    assert(block.includes('DECIDIR') && block.includes('Não copie'));
    assert.strictEqual(examples.buildExamplesBlock([]), '');

    const store = new Map();
    const db = { collection: () => ({ doc: key => ({
      get: async () => ({ exists: store.has(key), data: () => store.get(key) }),
      set: async value => { store.set(key, value); }
    }) }) };
    const context = { materialId: 'aula-1', subject: 'Hematologia' };
    assert.strictEqual(await examples.saveExamples(context, [item, item], { getDb: () => db }), 2);
    assert.strictEqual(store.size, 2, 'guarda por aula e por disciplina');
    const loaded = await examples.loadExamples({ materialId: 'outra-aula', subject: 'hematologia' }, { getDb: () => db });
    assert.strictEqual(loaded.length, 1, 'outra aula da mesma disciplina reaproveita, sem repetir o mesmo caso');
    const failing = await examples.loadExamples(context, { getDb: () => { throw new Error('offline'); } });
    assert.deepStrictEqual(failing, [], 'falha no Firestore não bloqueia');
  }

  // 6. Tarefas em segundo plano: só o dono vê; resultado chega quando termina.
  {
    let release;
    const id = jobs.start('aluno-1', () => new Promise(resolve => { release = resolve; }));
    assert.strictEqual(jobs.get(id, 'aluno-2'), null);
    assert.strictEqual(jobs.get(id, 'aluno-1').state, 'pending');
    await new Promise(resolve => setImmediate(resolve));
    release({ status: 200, body: [1] });
    await new Promise(resolve => setImmediate(resolve));
    const job = jobs.get(id, 'aluno-1');
    assert.strictEqual(job.state, 'done');
    assert.deepStrictEqual(job.outcome.body, [1]);
  }

  // 7. Cache do chat: cria uma vez, reaproveita, recria se a aula muda; aula curta não usa cache.
  {
    let created = 0;
    const create = async ({ model, systemInstruction, now }) => { created += 1; return { name: `cachedContents/${created}`, model, systemInstruction, expiresAt: now + 30 * 60 * 1000 }; };
    const session = {};
    const material = 'x'.repeat(contextCache.MIN_MATERIAL_CHARS + 10);
    const first = await contextCache.ensureSessionCache(session, { model: 'm', systemInstruction: 's', materialContent: material, create, now: 0 });
    const second = await contextCache.ensureSessionCache(session, { model: 'm', systemInstruction: 's', materialContent: material, create, now: 60_000 });
    assert.strictEqual(first.name, second.name);
    assert.strictEqual(created, 1);
    await contextCache.ensureSessionCache(session, { model: 'm', systemInstruction: 's', materialContent: material, create, now: 29 * 60 * 1000 });
    assert.strictEqual(created, 2, 'renova perto de expirar');
    assert.strictEqual(await contextCache.ensureSessionCache({}, { model: 'm', systemInstruction: 's', materialContent: 'curta', create }), null);
    const broken = {};
    const fail = async () => { throw new Error('HTTP 400'); };
    assert.strictEqual(await contextCache.ensureSessionCache(broken, { model: 'm', systemInstruction: 's', materialContent: material, create: fail, log: {} }), null);
    assert.strictEqual(broken.contextCacheDisabled, true, 'não insiste a cada mensagem');
  }

  // 8. Chat: janela de 3 trocas e modelo padrão fixo.
  {
    const chat = require('../src/modules/chat/chat.service');
    const history = Array.from({ length: 10 }, (_, index) => ({ role: index % 2 ? 'model' : 'user', parts: [{ text: String(index) }] }));
    const recent = chat.recentHistory(history);
    assert.strictEqual(recent.length, 6);
    assert.strictEqual(recent[0].role, 'user');
    const source = fs.readFileSync(path.join(__dirname, '../src/modules/chat/chat.service.js'), 'utf8');
    assert(source.includes("CHAT_DEFAULT_MODEL = String(process.env.CHAT_DEFAULT_MODEL || 'gemini-3.8-flash')"));
  }

  // 9. Front: ENARE equilibrado pede as avançadas do deck à parte, em segundo plano.
  {
    const app = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
    assert(app.includes('skipAdvanced: groupedAdvanced'));
    assert(app.includes("difficulty: 'avancado',\n            asyncJob: true"));
    assert(app.includes('async function waitForQuizGenerationJob('));
    const service = fs.readFileSync(path.join(__dirname, '../src/modules/quizzes/quizzes.service.js'), 'utf8');
    assert(service.includes('payload.skipAdvanced === true'));
  }

  console.log('✅ ai_cost_savings: ENARE agrupado/flex/exemplos e cache do chat');
})().catch(error => { console.error(error); process.exit(1); });
