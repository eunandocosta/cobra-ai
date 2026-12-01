'use strict';

const { GoogleGenerativeAI } = require('@google/generative-ai');
const OpenAI = require('openai');
const { runWithAiLimit } = require('../../shared/ai-limiter');
const { withTransientAiRetry } = require('./revision-pipeline');
const { GENERAL_FLASH_MODELS } = require('../../shared/gemini-model-fallback');

function provider() {
  const configured = String(process.env.REPORT_AI_PROVIDER || '').trim().toLowerCase();
  return configured || (process.env.OPENAI_API_KEY ? 'openai' : 'gemini');
}

function modelUnavailable(error) {
  const status = Number(error?.status || error?.statusCode || 0);
  return status === 404 || /model.+not found|not supported for generatecontent|unsupported model/i.test(String(error?.message || ''));
}

/**
 * Gerador de texto compartilhado pela revisão e pelo relatório por tema:
 * OpenAI quando configurada (com Gemini de contingência) ou Gemini Flash,
 * com repetição de falhas transitórias e contabilidade de tokens/modelos.
 */
function createTextGenerator({ logPrefix = '[Relatórios MedTutor]', stepLabel = 'etapa' } = {}) {
  const requestedProvider = provider();
  if (!['openai', 'gemini'].includes(requestedProvider)) throw new Error(`REPORT_AI_PROVIDER inválido: ${requestedProvider}`);
  const usage = { inputTokens: 0, outputTokens: 0 };
  const enginesUsed = new Set();
  const modelsUsed = new Set();
  let openAiUnavailable = false;

  const logAiRetry = ({ label, attempt, delay, error }) => {
    console.warn(`${logPrefix} Falha transitória; repetindo etapa`, {
      etapa: label,
      tentativa: attempt,
      esperaMs: delay,
      status: error?.status || error?.statusCode || error?.response?.status || null,
      code: error?.code || null
    });
  };

  const generateGemini = async (system, prompt) => {
    if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY não configurada no ambiente.');
    const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    let lastError;
    const candidates = [...GENERAL_FLASH_MODELS];
    for (let index = 0; index < candidates.length; index += 1) {
      const selectedModel = candidates[index];
      try {
        const model = client.getGenerativeModel({
          model: selectedModel,
          systemInstruction: system,
          // Etapas que reescrevem o documento inteiro (auditoria) precisam do
          // mesmo teto do gerador de relatórios; 16.384 cortava trechos longos.
          generationConfig: { temperature: 0.15, maxOutputTokens: 65536 }
        });
        const result = await withTransientAiRetry(
          () => runWithAiLimit(() => model.generateContent(prompt)),
          { label: `Gemini ${selectedModel}`, onRetry: logAiRetry }
        );
        const candidate = result.response.candidates?.[0];
        if (candidate?.finishReason === 'MAX_TOKENS') throw new Error(`O modelo ${selectedModel} atingiu o limite de saída; a etapa não será considerada completa.`);
        const text = String(result.response.text() || '').trim();
        const tokenUsage = result.response.usageMetadata || {};
        usage.inputTokens += Number(tokenUsage.promptTokenCount) || 0;
        usage.outputTokens += Number(tokenUsage.candidatesTokenCount) || 0;
        enginesUsed.add('gemini');
        modelsUsed.add(selectedModel);
        if (!text) throw new Error(`O modelo ${selectedModel} retornou um trecho vazio.`);
        return text;
      } catch (error) {
        lastError = error;
        if (!modelUnavailable(error) || index === candidates.length - 1) throw error;
      }
    }
    throw lastError || new Error('Nenhum modelo Gemini disponível.');
  };

  const generateText = async (system, prompt) => {
    if (requestedProvider === 'openai' && !openAiUnavailable) {
      const modelName = process.env.OPENAI_REPORT_MODEL || 'gpt-5';
      try {
        if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY não configurada no ambiente.');
        const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
        const result = await withTransientAiRetry(
          () => runWithAiLimit(() => client.responses.create({
            model: modelName,
            instructions: system,
            input: prompt,
            max_output_tokens: 16000,
            store: false
          })),
          { label: `OpenAI ${modelName}`, onRetry: logAiRetry }
        );
        if (result.status === 'incomplete' || result.incomplete_details?.reason) {
          throw new Error(`A ${stepLabel} foi interrompida pelo limite de saída (${result.incomplete_details?.reason || 'incomplete'}).`);
        }
        const text = String(result.output_text || '').trim();
        usage.inputTokens += Number(result.usage?.input_tokens) || 0;
        usage.outputTokens += Number(result.usage?.output_tokens) || 0;
        enginesUsed.add('openai');
        modelsUsed.add(result.model || modelName);
        if (!text) throw new Error(`A OpenAI não retornou conteúdo para uma ${stepLabel}.`);
        return text;
      } catch (openAiError) {
        if (!process.env.GEMINI_API_KEY) throw openAiError;
        openAiUnavailable = true;
        console.warn(`${logPrefix} OpenAI indisponível nesta etapa; usando Gemini de contingência:`, openAiError.message);
        enginesUsed.add('gemini-fallback');
        return generateGemini(system, prompt);
      }
    }
    if (requestedProvider === 'openai') enginesUsed.add('gemini-fallback');
    return generateGemini(system, prompt);
  };

  const engineLabel = () => (enginesUsed.has('gemini-fallback') ? 'gemini-fallback' : [...enginesUsed].join('+') || requestedProvider);

  return { generateText, usage, enginesUsed, modelsUsed, requestedProvider, engineLabel };
}

module.exports = { createTextGenerator, provider, modelUnavailable };
