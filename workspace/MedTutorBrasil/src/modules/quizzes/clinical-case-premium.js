'use strict';

// Geração do ENARE/ENAMED avançado no Gemini 4 Hydrogen, mais barata:
// 1. modo "flex" do Google (metade do preço; pode demorar minutos e recusar
//    com 503/429 quando o Google está cheio, então repetimos por um tempo);
// 2. se o flex não sair, uma tentativa no modo normal;
// 3. se o Hydrogen falhar, o Flash-Lite gera com casos do Hydrogen como exemplo.
//    No teste (aula de Hemostasia, juiz Gemini 3.8 Flash), o Flash-Lite puro teve
//    0 de 5 questões exigindo decisão (nota 2,0); com 3 exemplos, 4 de 5 (nota 3,6).

const PREMIUM_MODEL = 'gemini-4-hydrogen';
const DEFAULT_FLEX_BUDGET_MS = 4 * 60 * 1000;
const FLEX_REQUEST_TIMEOUT_MS = 10 * 60 * 1000;

function flexEnabled() {
  return String(process.env.ENARE_FLEX || '1').trim() !== '0';
}

function flexBudgetMs() {
  const value = Number(process.env.ENARE_FLEX_BUDGET_MS);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_FLEX_BUDGET_MS;
}

function errorStatus(error) {
  return Number(error?.status || error?.statusCode || error?.response?.status || 0);
}

// 503 (Google cheio) e 429 (limite) são as recusas normais do flex: vale esperar e repetir.
function isFlexRetryable(error) {
  const status = errorStatus(error);
  return status === 503 || status === 429 || /high demand|overloaded|resource exhausted|unavailable/i.test(String(error?.message || ''));
}

function asRequest(prompt, extra = {}) {
  if (prompt && typeof prompt === 'object' && Array.isArray(prompt.contents)) return { ...prompt, ...extra };
  const parts = Array.isArray(prompt) ? prompt.map(part => (typeof part === 'string' ? { text: part } : part)) : [{ text: String(prompt || '') }];
  return { contents: [{ role: 'user', parts }], ...extra };
}

/**
 * @param {object} deps
 *   genAI, options (opções do modelo), prompt (do Hydrogen), fallbackPrompt (com exemplos),
 *   run (embrulho de limite de IA), fallback(prompt) → { result, modelName } no Flash-Lite,
 *   sleep, now (injeção para testes).
 * @returns {{ result, modelName, tier }}
 */
async function generatePremiumClinicalCase({
  genAI,
  options = {},
  prompt,
  fallbackPrompt = prompt,
  run = task => task(),
  fallback,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  now = () => Date.now(),
  log = console
} = {}) {
  const model = (requestOptions) => genAI.getGenerativeModel({ ...options, model: PREMIUM_MODEL }, requestOptions);

  if (flexEnabled()) {
    const deadline = now() + flexBudgetMs();
    let attempt = 0;
    while (true) {
      attempt += 1;
      try {
        // Fora do limitador de concorrência: uma chamada flex pode ficar minutos
        // na fila do Google e não deve segurar a vez das outras chamadas de IA.
        const result = await model({ timeout: FLEX_REQUEST_TIMEOUT_MS }).generateContent(asRequest(prompt, { serviceTier: 'flex' }));
        return { result, modelName: PREMIUM_MODEL, tier: 'flex' };
      } catch (error) {
        const wait = Math.min(30_000, 10_000 * attempt);
        if (!isFlexRetryable(error) || now() + wait > deadline) {
          log.warn?.(`[ENARE] Hydrogen flex não saiu (tentativa ${attempt}, HTTP ${errorStatus(error) || '?'}); tentando o modo normal.`);
          break;
        }
        await sleep(wait);
      }
    }
  }

  try {
    const result = await run(() => model().generateContent(asRequest(prompt)));
    return { result, modelName: PREMIUM_MODEL, tier: 'standard' };
  } catch (error) {
    log.warn?.(`[ENARE] Hydrogen indisponível (HTTP ${errorStatus(error) || '?'}); gerando no Flash-Lite com casos de exemplo.`);
  }
  const generated = await fallback(fallbackPrompt);
  return { ...generated, tier: 'fallback' };
}

module.exports = { PREMIUM_MODEL, generatePremiumClinicalCase, isFlexRetryable, flexEnabled };
