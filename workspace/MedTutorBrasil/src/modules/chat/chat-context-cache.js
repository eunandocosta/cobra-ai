'use strict';

// Cache de contexto do Gemini para o chat: as instruções e a aula ficam
// guardadas no Google e, a cada mensagem, são cobradas com ~90% de desconto.
// No teste (aula de Hemostasia, 5 perguntas seguidas, Gemini 3.8 Flash):
// ~US$ 0,037 com cache e janela de 3 trocas, contra ~US$ 0,13 antes, com a
// mesma nota do juiz. O cache expira sozinho; se não puder ser criado (aula
// curta demais para o mínimo do Google, ou erro), o chat segue sem ele.

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const CACHE_TTL_SECONDS = 30 * 60;
// Renova antes de expirar para não mandar um pedido com cache vencido.
const RENEW_MARGIN_MS = 3 * 60 * 1000;
const MIN_MATERIAL_CHARS = 4000;

function materialTurns(materialContent) {
  return [
    { role: 'user', parts: [{ text: `<<<MATERIAL_DE_ESTUDO_ANEXADO>>>\n${materialContent}\n<<<FIM_DO_MATERIAL>>>\n\nEste é o material de estudo do aluno. Responda às dúvidas a seguir com base nele.` }] },
    { role: 'model', parts: [{ text: 'Material recebido. Pode perguntar.' }] }
  ];
}

async function createCache({ model, systemInstruction, materialContent, apiKey = process.env.GEMINI_API_KEY, fetchImpl = fetch, now = Date.now() }) {
  const response = await fetchImpl(`${API_BASE}/cachedContents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      model: `models/${model}`,
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: materialTurns(materialContent),
      ttl: `${CACHE_TTL_SECONDS}s`
    }),
    signal: AbortSignal.timeout(20_000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.name) throw new Error(`cachedContents HTTP ${response.status}: ${String(payload?.error?.message || '').slice(0, 200)}`);
  return { name: payload.name, model, systemInstruction, expiresAt: now + CACHE_TTL_SECONDS * 1000, tokens: payload.usageMetadata?.totalTokenCount || 0 };
}

// Devolve o cache válido da sessão (criando ou renovando) ou null para seguir sem cache.
async function ensureSessionCache(session, { model, systemInstruction, materialContent, create = createCache, now = Date.now(), log = console } = {}) {
  if (!materialContent || materialContent.trim().length < MIN_MATERIAL_CHARS) return null;
  const current = session.contextCache;
  if (current && current.model === model && current.systemInstruction === systemInstruction && current.expiresAt - RENEW_MARGIN_MS > now) return current;
  if (session.contextCacheDisabled) return null;
  try {
    session.contextCache = await create({ model, systemInstruction, materialContent, now });
    return session.contextCache;
  } catch (error) {
    // Uma falha não deve repetir a cada mensagem da mesma conversa.
    session.contextCacheDisabled = true;
    log.warn?.('[ChatService] Cache de contexto indisponível; seguindo sem ele.', error?.message || error);
    return null;
  }
}

module.exports = { ensureSessionCache, createCache, materialTurns, CACHE_TTL_SECONDS, MIN_MATERIAL_CHARS };
