'use strict';

// Conceitos do mapa que a aula cita, mas sem texto que sustente uma questão.
// Com a confirmação do aluno, buscamos um artigo (Europe PMC / PubMed) para
// cada um, sempre no tema da aula, e traduzimos o resumo com fidelidade. O
// resumo traduzido entra como texto-fonte: a mesma validação de evidência da
// aula vale para ele, e a questão sai com o selo "Além da aula" e o crédito.
const { SchemaType } = require('@google/generative-ai');
const evidencias = require('../evidencias/evidencias.service');
const { buildComplement } = require('./explanation');

const MAX_CONCEPTS = 8;
const MIN_ABSTRACT_CHARS = 200;

const clean = (value, max = 1200) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);

function parseJson(text) {
  const raw = String(text || '').replace(/```json|```/g, '').trim();
  try {
    return JSON.parse(raw);
  } catch (error) {
    return JSON.parse(raw.replace(/,\s*([}\]])/g, '$1'));
  }
}

function conceptsFromPlan(plan) {
  const seen = new Map();
  (Array.isArray(plan) ? plan : []).forEach(entry => {
    if (!entry?.conceptId || entry.direction === 'contraste' || seen.has(entry.conceptId)) return;
    seen.set(entry.conceptId, { id: entry.conceptId, name: clean(entry.conceptName, 90), block: clean(entry.blockName, 120) });
  });
  return [...seen.values()].slice(0, MAX_CONCEPTS);
}

const querySchema = {
  type: SchemaType.ARRAY,
  items: {
    type: SchemaType.OBJECT,
    properties: { conceito_id: { type: SchemaType.STRING }, busca: { type: SchemaType.STRING } },
    required: ['conceito_id', 'busca']
  }
};

const translationSchema = {
  type: SchemaType.ARRAY,
  items: {
    type: SchemaType.OBJECT,
    properties: { conceito_id: { type: SchemaType.STRING }, texto: { type: SchemaType.STRING } },
    required: ['conceito_id', 'texto']
  }
};

function buildQueryPrompt(concepts, theme) {
  return `Tema da aula: ${theme || 'medicina'}.
Para cada conceito abaixo, escreva uma busca em inglês (3 a 6 palavras-chave do PubMed) que encontre artigos sobre o conceito DENTRO do tema da aula (ex.: conceito "Th17" no tema "imunologia da pele" → "Th17 cells skin inflammation").
${concepts.map(concept => `- ${concept.id}: ${concept.name} (grupo: ${concept.block})`).join('\n')}
Retorne JSON: [{"conceito_id":"...","busca":"..."}]`;
}

function buildTranslationPrompt(entries) {
  return `Traduza para o português do Brasil, com fidelidade, cada resumo de artigo abaixo. Não acrescente, não resuma e não interprete: só traduza. Mantenha siglas e números.
${entries.map(entry => `[${entry.conceptId}]\n${clean(entry.article.abstract, 2500)}`).join('\n\n')}
Retorne JSON: [{"conceito_id":"...","texto":"..."}]`;
}

/**
 * @returns {Promise<{block: string, instructions: string, byConcept: Map<string, {article: object, name: string}>}>}
 */
async function buildExternalConceptEvidence(plan, theme, deps = {}) {
  const { genAI, generateWithFallback, search = evidencias.searchEvidence } = deps;
  const empty = { block: '', instructions: '', byConcept: new Map() };
  const concepts = conceptsFromPlan(plan);
  if (!concepts.length || !genAI || !generateWithFallback) return empty;

  let queries = [];
  try {
    const generated = await generateWithFallback(genAI, {
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json', responseSchema: querySchema }
    }, buildQueryPrompt(concepts, theme));
    queries = parseJson(generated.result.response.text());
  } catch (error) {
    console.warn('[Busca externa] Não foi possível montar as buscas:', error?.message || error);
    return empty;
  }
  const queryById = new Map((Array.isArray(queries) ? queries : []).map(item => [String(item?.conceito_id || ''), clean(item?.busca, 120)]));

  const found = (await Promise.all(concepts.map(async concept => {
    const query = queryById.get(concept.id);
    if (!query) return null;
    try {
      const articles = await search(query, { maxResults: 3, timeoutMs: 8000 });
      const article = articles.find(item => clean(item.abstract).length >= MIN_ABSTRACT_CHARS);
      return article ? { conceptId: concept.id, name: concept.name, article } : null;
    } catch (error) {
      console.warn('[Busca externa] Europe PMC indisponível para', concept.name, error?.message || error);
      return null;
    }
  }))).filter(Boolean);
  if (!found.length) return empty;

  let translations = [];
  try {
    const generated = await generateWithFallback(genAI, {
      generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: translationSchema }
    }, buildTranslationPrompt(found));
    translations = parseJson(generated.result.response.text());
  } catch (error) {
    console.warn('[Busca externa] Tradução dos resumos indisponível:', error?.message || error);
    return empty;
  }
  const textById = new Map((Array.isArray(translations) ? translations : []).map(item => [String(item?.conceito_id || ''), clean(item?.texto, 3000)]));
  const usable = found.filter(entry => (textById.get(entry.conceptId) || '').length >= 120);
  if (!usable.length) return empty;

  const block = `

--- ARTIGOS CIENTÍFICOS (FORA DA AULA, BUSCADOS COM CONFIRMAÇÃO DO ALUNO) ---
${usable.map(entry => `[Artigo sobre ${entry.name} — ${evidencias.citeAuthors(entry.article).parenthetical}]
${textById.get(entry.conceptId)}`).join('\n\n')}
--- FIM DOS ARTIGOS ---`;
  const instructions = `A aula não tem texto suficiente sobre: ${usable.map(entry => `${entry.name} (${entry.conceptId})`).join(', ')}. Para as questões desses conceitos, use SOMENTE o trecho do artigo correspondente na seção ARTIGOS CIENTÍFICOS, sem sair do tema da aula${theme ? ` (${theme})` : ''}. Copie a evidencia_fonte do próprio artigo. Se o artigo não sustentar o par pedido no plano, faça a questão sobre outro fato do artigo a respeito do mesmo conceito.`;
  return { block, instructions, byConcept: new Map(usable.map(entry => [entry.conceptId, { article: entry.article, name: entry.name }])) };
}

// Questão feita a partir do artigo: selo "Além da aula" com a referência.
function creditExternalConceptItems(items, byConcept) {
  if (!byConcept || !byConcept.size) return items;
  (Array.isArray(items) ? items : []).forEach(item => {
    const source = item && byConcept.get(item.conceptId);
    if (!source) return;
    item.complement = buildComplement(`A aula não trazia texto suficiente sobre ${source.name}. Esta questão foi criada a partir do resumo deste artigo, com a sua confirmação.`, source.article);
    item.externalEvidence = true;
  });
  return items;
}

module.exports = { buildExternalConceptEvidence, creditExternalConceptItems, conceptsFromPlan, MAX_CONCEPTS };
