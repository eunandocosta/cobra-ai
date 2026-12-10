'use strict';

// Liga o catálogo único de conceitos ao Firestore e à IA de verdade.
// Chamado em segundo plano depois de montar o mapa da aula: o aluno não espera
// por ele, e uma falha só deixa o mapa sem ligação (fica para a próxima vez).
// CATALOG_DISABLED=1 desliga tudo.

const { GoogleGenerativeAI, SchemaType: T } = require('@google/generative-ai');
const { runWithAiLimit } = require('../../shared/ai-limiter');
const { generateContentWithFallback, modelChain, usableModels } = require('../../shared/gemini-model-fallback');
const { getFirebaseFirestore } = require('../../shared/firebase-admin');
const { createCatalog, EMBED_MODEL, EMBED_DIMS } = require('./concept-catalog');
const { createQuestionBank } = require('./question-bank');

let catalog = null;
let questionBank = null;
let genAI = null;

function getGenAI() {
  if (!genAI) genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');
  return genAI;
}

async function embed(texts) {
  const model = getGenAI().getGenerativeModel({ model: EMBED_MODEL });
  const vectors = [];
  for (let i = 0; i < texts.length; i += 100) {
    const batch = texts.slice(i, i + 100);
    const response = await runWithAiLimit(() => model.batchEmbedContents({
      requests: batch.map(text => ({ content: { role: 'user', parts: [{ text }] }, taskType: 'SEMANTIC_SIMILARITY', outputDimensionality: EMBED_DIMS }))
    }));
    vectors.push(...(response.embeddings || []).map(item => (item.values || []).map(value => Math.round(value * 1e5) / 1e5)));
  }
  return vectors;
}

const LEVEL_LABEL = { conceito: 'tema', subconceito: 'conceito', ponto: 'fato' };

async function judge(items) {
  const prompt = `Você organiza um catálogo de conceitos de medicina usado por alunos de várias faculdades.
Para cada item, diga qual candidato é o MESMO item do catálogo (mesmo assunto, só escrito de outro jeito ou em outro contexto de aula), ou 0 se nenhum é.
Parecido não é o mesmo: "IgA" e "IgM" são diferentes; "Erisipela" e "Celulite" são diferentes; "Hipersensibilidade tipo I" e "Diabetes tipo 1" são diferentes; um fato com outro número ("a cada 21 dias" e "a cada 28 dias") é diferente. "IgA (Imunoglobulinas)" e "Imunoglobulina A (Imunidade humoral)" são o mesmo; "Tinea pedis" e "Pé de atleta" são o mesmo.
${items.map((item, index) => `${index + 1}. [${LEVEL_LABEL[item.level] || item.level}] "${item.text}"\n${item.candidates.map((name, k) => `   ${k + 1}) "${name}"`).join('\n')}`).join('\n')}
Devolva uma lista com ${items.length} números, na mesma ordem.`;
  const generated = await generateContentWithFallback(getGenAI(), {
    generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: { type: T.ARRAY, items: { type: T.INTEGER } } }
  }, prompt, usableModels(modelChain('figure')), (model, request) => runWithAiLimit(() => model.generateContent(request)));
  const answers = JSON.parse(generated.result.response.text());
  return Array.isArray(answers) ? answers : [];
}

function getCatalog() {
  if (!catalog) {
    const { FieldValue } = require('firebase-admin/firestore');
    catalog = createCatalog({ getDb: getFirebaseFirestore, embed, judge, arrayUnion: value => FieldValue.arrayUnion(value) });
  }
  return catalog;
}

function getQuestionBank() {
  if (!questionBank) questionBank = createQuestionBank({ getDb: getFirebaseFirestore, catalog: getCatalog(), embed });
  return questionBank;
}

// Não espera e nunca lança: o mapa do aluno já foi devolvido.
function linkMapInBackground(map, { subject = '' } = {}) {
  if (process.env.CATALOG_DISABLED === '1' || !process.env.GEMINI_API_KEY || !map) return null;
  return getCatalog().linkMap(map, { subject })
    .then(result => {
      console.log(`[Catálogo] Mapa ligado: ${Object.keys(result.links).length} partes (texto igual ${result.stats.exact}, ligado a um já existente ${result.stats.embedded}, conferido pelo modelo ${result.stats.judged}, novo ${result.stats.created}).`);
      return result;
    })
    .catch(error => {
      console.warn('[Catálogo] Não foi possível ligar o mapa agora:', String(error?.message || error).slice(0, 200));
      return null;
    });
}

module.exports = { linkMapInBackground, getCatalog, getQuestionBank, embed, judge };
