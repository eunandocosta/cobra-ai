'use strict';

// Modelos de outros fornecedores (OpenAI e Anthropic) com a mesma "cara" de um
// modelo do SDK do Gemini: generateContent(payload) e startChat({ history }).
// Assim as cadeias de modelos do app podem misturar fornecedores sem mudar quem chama.

const OPENAI_MODEL_PREFIXES = ['gpt-', 'o1', 'o3', 'o4'];
const ANTHROPIC_MODEL_PREFIX = 'claude-';

const DEFAULT_MAX_OUTPUT_TOKENS = 16000;

function providerFor(modelName = '') {
  const name = String(modelName).toLowerCase();
  if (name.startsWith(ANTHROPIC_MODEL_PREFIX)) return 'anthropic';
  if (OPENAI_MODEL_PREFIXES.some(prefix => name.startsWith(prefix))) return 'openai';
  return 'gemini';
}

// No Claude Code o nome ANTHROPIC_API_KEY é removido do ambiente; HAIKU_API_KEY serve de alternativa.
function anthropicKey() {
  return process.env.ANTHROPIC_API_KEY || process.env.HAIKU_API_KEY || '';
}

function isProviderConfigured(modelName) {
  const provider = providerFor(modelName);
  if (provider === 'openai') return Boolean(process.env.OPENAI_API_KEY);
  if (provider === 'anthropic') return Boolean(anthropicKey());
  return Boolean(process.env.GEMINI_API_KEY);
}

function providerError(message, status, provider) {
  const error = new Error(message);
  error.status = status;
  error.provider = provider;
  // Qualquer falha de outro fornecedor deixa a cadeia seguir para o próximo modelo.
  error.fallbackable = true;
  return error;
}

function textOfInstruction(instruction) {
  if (!instruction) return '';
  if (typeof instruction === 'string') return instruction;
  if (Array.isArray(instruction.parts)) return instruction.parts.map(part => part.text || '').join('\n');
  return String(instruction.text || '');
}

function partsOf(payload) {
  if (typeof payload === 'string') return [{ text: payload }];
  if (Array.isArray(payload)) return payload.map(part => (typeof part === 'string' ? { text: part } : part));
  if (payload && Array.isArray(payload.contents)) return payload.contents.flatMap(content => content.parts || []);
  if (payload && Array.isArray(payload.parts)) return payload.parts;
  if (payload && typeof payload.text === 'string') return [{ text: payload.text }];
  return [{ text: JSON.stringify(payload ?? '') }];
}

// Schema do SDK do Gemini (type: "OBJECT" / SchemaType) → JSON Schema.
function toJsonSchema(schema) {
  if (!schema || typeof schema !== 'object') return schema;
  const out = {};
  if (schema.type) out.type = String(schema.type).toLowerCase();
  if (schema.description) out.description = schema.description;
  if (Array.isArray(schema.enum)) out.enum = schema.enum;
  if (schema.properties) {
    out.properties = {};
    Object.keys(schema.properties).forEach(key => { out.properties[key] = toJsonSchema(schema.properties[key]); });
  }
  if (schema.items) out.items = toJsonSchema(schema.items);
  if (Array.isArray(schema.required)) out.required = schema.required;
  if (schema.nullable && out.type) out.type = [out.type, 'null'];
  return out;
}

function responseFormat(generationConfig = {}) {
  const schema = generationConfig.responseSchema ? toJsonSchema(generationConfig.responseSchema) : null;
  const wantsJson = Boolean(schema) || generationConfig.responseMimeType === 'application/json';
  // As duas APIs exigem um objeto na raiz; listas viram { resultado: [...] }.
  const wrapped = schema && schema.type !== 'object';
  const rootSchema = schema ? (wrapped ? { type: 'object', properties: { resultado: schema }, required: ['resultado'] } : schema) : null;
  return { wantsJson, rootSchema, wrapped };
}

function unwrap(text, wrapped) {
  if (!wrapped) return text;
  try { return JSON.stringify(JSON.parse(text).resultado ?? []); } catch { return text; }
}

function extractJson(text) {
  const clean = String(text || '').replace(/```(?:json)?/gi, '').trim();
  const start = clean.search(/[[{]/);
  if (start < 0) return clean;
  const end = Math.max(clean.lastIndexOf('}'), clean.lastIndexOf(']'));
  return end > start ? clean.slice(start, end + 1) : clean;
}

// O Claude às vezes fecha um campo de texto e escreve os campos seguintes dentro dele, como
// marcação: "...a D.</resposta>\n<parameter name="seu_erro">Você marcou...". O aluno via a
// marcação crua e os outros campos chegavam vazios. Aqui cada trecho volta para o seu campo.
const LEAKED_FIELD = /(?:<\/[\w-]+>\s*)?<parameter\s+name="([^"]+)"\s*>/;
function repairLeakedFields(input, schema) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !schema?.properties) return input;
  const out = { ...input };
  const isEmpty = value => value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);
  Object.keys(input).forEach(key => {
    const value = input[key];
    if (typeof value !== 'string' || !LEAKED_FIELD.test(value)) return;
    const pieces = value.split(new RegExp(LEAKED_FIELD.source, 'g'));
    const tidy = text => String(text || '').replace(/<\/(?:parameter|[\w-]+)>\s*$/, '').trim();
    out[key] = tidy(pieces[0]);
    for (let index = 1; index < pieces.length; index += 2) {
      const name = pieces[index];
      const raw = tidy(pieces[index + 1]);
      const property = schema.properties[name];
      if (!property || !isEmpty(out[name]) && name !== key) continue;
      const type = Array.isArray(property.type) ? property.type[0] : property.type;
      if (type === 'string') { out[name] = raw; continue; }
      try { out[name] = JSON.parse(raw); } catch { /* campo perdido: segue vazio */ }
    }
  });
  return out;
}

function geminiLikeResponse(text, usage = {}, finishReason = 'STOP') {
  return {
    response: {
      text: () => text,
      usageMetadata: {
        promptTokenCount: usage.input || 0,
        candidatesTokenCount: usage.output || 0,
        thoughtsTokenCount: usage.reasoning || 0,
        cachedContentTokenCount: usage.cached || 0,
        totalTokenCount: (usage.input || 0) + (usage.output || 0)
      },
      candidates: [{ finishReason, content: { role: 'model', parts: [{ text }] } }]
    }
  };
}

let openAiClient = null;
function getOpenAI() {
  if (!openAiClient) {
    const OpenAI = require('openai');
    openAiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return openAiClient;
}

function openAiContent(parts) {
  return parts.map(part => {
    if (part.inlineData) {
      const { mimeType = 'image/png', data = '' } = part.inlineData;
      const url = `data:${mimeType};base64,${data}`;
      return mimeType === 'application/pdf'
        ? { type: 'input_file', filename: 'material.pdf', file_data: url }
        : { type: 'input_image', image_url: url };
    }
    return { type: 'input_text', text: String(part.text ?? '') };
  }).filter(part => part.type !== 'input_text' || part.text);
}

async function callOpenAI(modelName, options, messages) {
  if (!process.env.OPENAI_API_KEY) throw providerError('OPENAI_API_KEY não configurada.', 401, 'openai');
  const config = options.generationConfig || {};
  const { wantsJson, rootSchema, wrapped } = responseFormat(config);
  const system = textOfInstruction(options.systemInstruction);
  const input = messages.map(message => ({ role: message.role, content: message.role === 'assistant' ? message.text : openAiContent(message.parts) }));
  if (wantsJson && !rootSchema) {
    // json_object exige a palavra "JSON" na entrada.
    const last = input[input.length - 1];
    if (Array.isArray(last.content)) last.content.push({ type: 'input_text', text: 'Responda somente em JSON.' });
  }
  const request = {
    model: modelName,
    input,
    store: false,
    max_output_tokens: config.maxOutputTokens || DEFAULT_MAX_OUTPUT_TOKENS,
    reasoning: { effort: process.env.OPENAI_REASONING_EFFORT || 'low' }
  };
  if (system) request.instructions = system;
  if (rootSchema) request.text = { format: { type: 'json_schema', name: 'saida', schema: rootSchema, strict: false } };
  else if (wantsJson) request.text = { format: { type: 'json_object' } };
  let result;
  try {
    result = await getOpenAI().responses.create(request);
  } catch (error) {
    throw providerError(`OpenAI ${modelName}: ${error.message}`, error.status || 500, 'openai');
  }
  if (result.status === 'incomplete') throw providerError(`OpenAI ${modelName}: resposta incompleta (${result.incomplete_details?.reason || 'limite'}).`, 500, 'openai');
  let text = String(result.output_text || '');
  if (wantsJson) text = unwrap(extractJson(text), wrapped);
  return geminiLikeResponse(text, {
    input: result.usage?.input_tokens,
    output: result.usage?.output_tokens,
    reasoning: result.usage?.output_tokens_details?.reasoning_tokens,
    cached: result.usage?.input_tokens_details?.cached_tokens
  });
}

function anthropicContent(parts) {
  return parts.map(part => {
    if (part.inlineData) {
      const { mimeType = 'image/png', data = '' } = part.inlineData;
      return mimeType === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: mimeType, data } }
        : { type: 'image', source: { type: 'base64', media_type: mimeType, data } };
    }
    return { type: 'text', text: String(part.text ?? '') };
  }).filter(part => part.type !== 'text' || part.text);
}

async function callAnthropic(modelName, options, messages) {
  const key = anthropicKey();
  if (!key) throw providerError('ANTHROPIC_API_KEY não configurada.', 401, 'anthropic');
  const config = options.generationConfig || {};
  const { wantsJson, rootSchema, wrapped } = responseFormat(config);
  const system = textOfInstruction(options.systemInstruction);
  const body = {
    model: modelName,
    max_tokens: config.maxOutputTokens || DEFAULT_MAX_OUTPUT_TOKENS,
    messages: messages.map(message => ({ role: message.role, content: message.role === 'assistant' ? message.text : anthropicContent(message.parts) }))
  };
  if (system) body.system = system;
  // Os modelos Claude atuais recusam `temperature`; o padrão do modelo é usado.
  if (rootSchema) {
    body.tools = [{ name: 'saida', description: 'Devolva a resposta neste formato.', input_schema: rootSchema }];
    body.tool_choice = { type: 'tool', name: 'saida' };
  } else if (wantsJson) {
    body.messages[body.messages.length - 1].content.push({ type: 'text', text: 'Responda somente com JSON válido, sem texto fora do JSON.' });
  }
  let response;
  let data;
  try {
    response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    data = await response.json();
  } catch (error) {
    throw providerError(`Anthropic ${modelName}: ${error.message}`, 503, 'anthropic');
  }
  if (!response.ok) throw providerError(`Anthropic ${modelName}: ${data?.error?.message || response.status}`, response.status, 'anthropic');
  if (data.stop_reason === 'max_tokens') throw providerError(`Anthropic ${modelName}: resposta cortada pelo limite de saída.`, 500, 'anthropic');
  let text;
  if (rootSchema) {
    const tool = (data.content || []).find(block => block.type === 'tool_use');
    text = unwrap(JSON.stringify(repairLeakedFields(tool?.input ?? {}, rootSchema)), wrapped);
  } else {
    text = (data.content || []).filter(block => block.type === 'text').map(block => block.text).join('');
    if (wantsJson) text = extractJson(text);
  }
  return geminiLikeResponse(text, {
    input: (data.usage?.input_tokens || 0) + (data.usage?.cache_read_input_tokens || 0),
    output: data.usage?.output_tokens,
    cached: data.usage?.cache_read_input_tokens
  });
}

function callProvider(modelName, options, messages) {
  return providerFor(modelName) === 'openai'
    ? callOpenAI(modelName, options, messages)
    : callAnthropic(modelName, options, messages);
}

function historyToMessages(history = []) {
  return history.map(entry => {
    const parts = partsOf(entry);
    return entry.role === 'model'
      ? { role: 'assistant', text: parts.map(part => part.text || '').join('\n') }
      : { role: 'user', parts };
  });
}

// Objeto com a mesma interface de genAI.getGenerativeModel(...) para gpt-* e claude-*.
function getExternalModel(modelName, options = {}) {
  return {
    model: modelName,
    generateContent: payload => {
      const merged = payload && typeof payload === 'object' && !Array.isArray(payload) && payload.generationConfig
        ? { ...options, generationConfig: { ...(options.generationConfig || {}), ...payload.generationConfig } }
        : options;
      return callProvider(modelName, merged, [{ role: 'user', parts: partsOf(payload) }]);
    },
    startChat: ({ history = [] } = {}) => {
      const messages = historyToMessages(history);
      return {
        sendMessage: async payload => {
          messages.push({ role: 'user', parts: partsOf(payload) });
          const result = await callProvider(modelName, options, messages);
          messages.push({ role: 'assistant', text: result.response.text() });
          return result;
        }
      };
    }
  };
}

module.exports = {
  providerFor,
  isProviderConfigured,
  getExternalModel,
  toJsonSchema,
  repairLeakedFields,
  partsOf
};
