'use strict';

const { providerFor, isProviderConfigured, getExternalModel } = require('./ai-providers');

const GENERAL_FLASH_MODELS = Object.freeze([
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.6-flash'
]);

const IMAGE_FLASH_MODELS = Object.freeze([
  'gemini-3.5-flash',
  'gemini-3.6-flash'
]);

// Cadeias por função (testes de 05/12/2026: custo × desempenho às cegas).
// O primeiro modelo com chave configurada é usado; se falhar, a cadeia segue.
// Cada cadeia pode ser trocada por variável de ambiente, ex.:
// AI_CHAIN_QUESTIONS="claude-haiku-5-5,gpt-6-luna,gemini-3.5-flash-lite"
// - questions: geração, revisão e reescrita de questões e flashcards (Haiku venceu os juízes de fora).
// - grading/written: correção do flashcard e "Conferir" (Luna acertou o gabarito por ~1/3 do custo;
//   o Haiku foi duro com respostas certas em linguagem informal e ficou de fora).
// - explain: "Explicar melhor" (o Luna escreve explicações curtas, então fica por último).
// - tutor: chat tutor por trechos da aula.  chat: chat livre com a aula inteira.
// - figure: classifica a figura da questão (entrega, distrator, ajuda); as caixas da tarja seguem no Gemini.
// - vision: descrição/transcrição de páginas enviadas pelo aluno. Tarefas com coordenadas
//   (tarja da resposta, recorte de figuras) continuam no Gemini, que não foi comparado nisso.
const DEFAULT_CHAINS = Object.freeze({
  questions: ['claude-haiku-5-5', 'gpt-6-luna', 'gemini-3.5-flash-lite'],
  grading: ['gpt-6-luna', 'gemini-3.5-flash-lite'],
  written: ['gpt-6-luna', 'gemini-3.5-flash-lite'],
  explain: ['claude-haiku-5-5', 'gemini-3.5-flash-lite', 'gpt-6-luna'],
  tutor: ['claude-haiku-5-5', 'gpt-6-luna', 'gemini-3.5-flash-lite'],
  chat: ['claude-haiku-5-5', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'],
  vision: ['claude-haiku-5-5', 'gpt-6-luna', 'gemini-3.5-flash', 'gemini-3.6-flash'],
  // figure: papel da figura na questão (etapa barata da tarja). Teste de 08/12/2026,
  // 20 casos reais: Luna e Flash-Lite 20/20 na decisão mostrar/esconder; o Haiku
  // estourou o limite de saída em 3 casos e ficou de fora.
  figure: ['gpt-6-luna', 'gemini-3.5-flash-lite'],
  // ambiguity: checagem cega de duas respostas certas (sem gabarito). Teste de 08/12/2026:
  // os três pegaram 23/23 ambíguas conhecidas sem acusar boas; em 120 questões reais o
  // Luna teve menos alarmes falsos e custa ~US$ 0,07 por mil questões. O 2º modelo da
  // cadeia confirma quando o 1º recusa o gabarito.
  ambiguity: ['gpt-6-luna', 'claude-haiku-5-5', 'gemini-3.5-flash-lite']
});

function modelChain(task) {
  const fromEnv = String(process.env[`AI_CHAIN_${String(task).toUpperCase()}`] || '')
    .split(',').map(name => name.trim()).filter(Boolean);
  const chain = fromEnv.length ? fromEnv : (DEFAULT_CHAINS[task] || GENERAL_FLASH_MODELS);
  return Object.freeze([...chain]);
}

function getModelFor(genAI, options, modelName) {
  return providerFor(modelName) === 'gemini'
    ? genAI.getGenerativeModel({ ...options, model: modelName })
    : getExternalModel(modelName, options);
}

// Pula modelos de fornecedores sem chave; nunca devolve lista vazia.
function usableModels(models) {
  const unique = [...new Set((models || []).filter(Boolean))];
  const usable = unique.filter(isProviderConfigured);
  return usable.length ? usable : unique;
}

function isModelUnavailable(error) {
  if (error?.fallbackable) return true;
  const status = Number(error?.status || error?.statusCode || error?.response?.status || 0);
  const message = String(error?.message || '').toLowerCase();
  return [404, 429, 500, 503].includes(status) || /model(?:s)?\/.+not found|model.+not found|not supported for generatecontent|unsupported model|resource exhausted|temporarily unavailable|overloaded/.test(message);
}

async function generateContentWithFallback(genAI, options, input, models = GENERAL_FLASH_MODELS, execute = (model, payload) => model.generateContent(payload)) {
  let lastError;
  const candidates = usableModels(models);
  for (let index = 0; index < candidates.length; index += 1) {
    const modelName = candidates[index];
    try {
      const model = getModelFor(genAI, options, modelName);
      return { result: await execute(model, input), modelName };
    } catch (error) {
      lastError = error;
      if (!isModelUnavailable(error) || index === candidates.length - 1) throw error;
      console.warn(`[IA] Modelo ${modelName} indisponível (${String(error?.message || '').slice(0, 160)}); tentando ${candidates[index + 1]}.`);
    }
  }
  throw lastError || new Error('Nenhum modelo Gemini Flash configurado.');
}

async function sendChatMessageWithFallback(genAI, options, history, message, models = GENERAL_FLASH_MODELS, execute = (chat, payload) => chat.sendMessage(payload)) {
  let lastError;
  const candidates = usableModels(models);
  for (let index = 0; index < candidates.length; index += 1) {
    const modelName = candidates[index];
    try {
      const model = getModelFor(genAI, options, modelName);
      const chat = model.startChat({ history });
      return { result: await execute(chat, message), modelName };
    } catch (error) {
      lastError = error;
      if (!isModelUnavailable(error) || index === candidates.length - 1) throw error;
      console.warn(`[IA] Modelo ${modelName} indisponível (${String(error?.message || '').slice(0, 160)}); tentando ${candidates[index + 1]}.`);
    }
  }
  throw lastError || new Error('Nenhum modelo Gemini Flash configurado.');
}

module.exports = { DEFAULT_CHAINS, modelChain, getModelFor, usableModels, providerFor, GENERAL_FLASH_MODELS, IMAGE_FLASH_MODELS, isModelUnavailable, generateContentWithFallback, sendChatMessageWithFallback };
