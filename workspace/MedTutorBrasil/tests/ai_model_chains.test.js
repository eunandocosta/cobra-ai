'use strict';

// Cadeias de modelos por função (Haiku/Luna/Gemini) e o adaptador de outros fornecedores.
const assert = require('node:assert/strict');

const saved = { ...process.env };
function resetEnv() {
  for (const key of ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'HAIKU_API_KEY', 'AI_CHAIN_QUESTIONS']) delete process.env[key];
}

async function run() {
  resetEnv();
  const fallback = require('../src/shared/gemini-model-fallback');
  const providers = require('../src/shared/ai-providers');

  assert.deepEqual(fallback.modelChain('questions'), ['claude-haiku-5-5', 'gpt-6-luna', 'gemini-3.5-flash-lite']);
  assert.deepEqual(fallback.modelChain('grading'), ['gpt-6-luna', 'gemini-3.5-flash-lite']);
  assert.equal(fallback.modelChain('chat')[0], 'claude-haiku-5-5');
  process.env.AI_CHAIN_QUESTIONS = 'gemini-3.5-flash-lite, gpt-6-luna';
  assert.deepEqual(fallback.modelChain('questions'), ['gemini-3.5-flash-lite', 'gpt-6-luna'], 'a cadeia pode ser trocada por variável de ambiente');
  delete process.env.AI_CHAIN_QUESTIONS;
  console.log('[PASS] Cadeias por função e troca por variável de ambiente');

  assert.equal(providers.providerFor('claude-haiku-5-5'), 'anthropic');
  assert.equal(providers.providerFor('gpt-6-luna'), 'openai');
  assert.equal(providers.providerFor('gemini-4-hydrogen'), 'gemini');

  process.env.GEMINI_API_KEY = 'g';
  assert.deepEqual(fallback.usableModels(['claude-haiku-5-5', 'gpt-6-luna', 'gemini-3.5-flash-lite']), ['gemini-3.5-flash-lite'], 'sem chave da OpenAI/Anthropic a cadeia pula direto para o Gemini');
  process.env.HAIKU_API_KEY = 'a';
  assert.deepEqual(fallback.usableModels(['claude-haiku-5-5', 'gpt-6-luna', 'gemini-3.5-flash-lite']), ['claude-haiku-5-5', 'gemini-3.5-flash-lite']);
  console.log('[PASS] Modelos de fornecedor sem chave são pulados');

  const schema = providers.toJsonSchema({ type: 'ARRAY', items: { type: 'OBJECT', properties: { pergunta: { type: 'STRING' } }, required: ['pergunta'] } });
  assert.deepEqual(schema, { type: 'array', items: { type: 'object', properties: { pergunta: { type: 'string' } }, required: ['pergunta'] } });
  console.log('[PASS] Schema do Gemini convertido para JSON Schema');

  // Haiku falha → a cadeia segue para o Gemini sem quebrar a função.
  const previousFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 529, json: async () => ({ error: { message: 'overloaded' } }) });
  const fakeGenAI = { getGenerativeModel: ({ model }) => ({ generateContent: async () => ({ response: { text: () => `ok:${model}` } }) }) };
  const warn = console.warn; console.warn = () => {};
  try {
    const generated = await fallback.generateContentWithFallback(fakeGenAI, { generationConfig: { responseMimeType: 'application/json' } }, 'teste', ['claude-haiku-5-5', 'gemini-3.5-flash-lite']);
    assert.equal(generated.modelName, 'gemini-3.5-flash-lite');
    assert.equal(generated.result.response.text(), 'ok:gemini-3.5-flash-lite');
  } finally { console.warn = warn; global.fetch = previousFetch; }
  console.log('[PASS] Falha do Haiku cai no próximo modelo da cadeia');

  // Resposta do Haiku com schema vem pela ferramenta e é devolvida como texto JSON, igual ao Gemini.
  let sentBody = null;
  global.fetch = async (url, init) => { sentBody = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', input: { resultado: [{ pergunta: 'Qual?' }] } }], usage: { input_tokens: 10, output_tokens: 5 } }) }; };
  try {
    const model = providers.getExternalModel('claude-haiku-5-5', { generationConfig: { temperature: 0.2, responseSchema: { type: 'ARRAY', items: { type: 'OBJECT', properties: { pergunta: { type: 'STRING' } } } } } });
    const result = await model.generateContent('gere');
    assert.deepEqual(JSON.parse(result.response.text()), [{ pergunta: 'Qual?' }]);
    assert.equal(sentBody.temperature, undefined, 'o Haiku 5.5 recusa temperature');
    assert.equal(sentBody.tool_choice.name, 'saida');
  } finally { global.fetch = previousFetch; }
  console.log('[PASS] Saída estruturada do Haiku chega no formato que o app espera');
  // A geração principal de questões (não só revisão/reescrita) precisa seguir a cadeia.
  const quizSource = require('fs').readFileSync(require('path').join(__dirname, '../src/modules/quizzes/quizzes.service.js'), 'utf8');
  assert.match(quizSource, /const flashGenerate = flashPrompt => generateContentWithFallback\(genAI, quizModelOptions, flashPrompt, modelChain\('questions'\)/, 'gerar questões usa modelChain(questions)');
  console.log('[PASS] Geração de questões usa a cadeia de questões');
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { process.env = saved; });
