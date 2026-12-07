'use strict';

// Explicação didática das questões (público com TDAH: aprende fazendo exercício e
// precisa do PORQUÊ, não de "está certo segundo o material").
//
// Cada questão traz: a ideia em 1 frase, o raciocínio que leva à resposta, por que
// cada alternativa errada não é, e um gancho para lembrar. Quando a aula é curta
// demais para o aluno entender, a IA pode propor um complemento "além da aula".
// Esse complemento só aparece se um artigo real das bases indexadas (Europe PMC,
// que reúne o PubMed) sustentar o que ele diz; o texto é reescrito a partir do
// resumo do artigo e leva o crédito aos autores. Sem artigo, o complemento cai.

const { SchemaType } = require('@google/generative-ai');
const evidencias = require('../evidencias/evidencias.service');

// Campos que entram no schema da geração (questionsSchema) e no da explicação avulsa.
const EXPLANATION_SCHEMA_PROPERTIES = {
  ideia_central: {
    type: SchemaType.STRING,
    description: 'O conceito cobrado em UMA frase curta e afirmativa, para o aluno fixar (ex.: "O angioedema acontece na derme profunda e no subcutâneo").'
  },
  justificativa: {
    type: SchemaType.STRING,
    description: 'Explicação didática de 3 a 5 frases curtas que ENSINA o porquê. A 1ª frase já diz por que a resposta certa é a certa (o mecanismo que a liga ao caso ou à pergunta), porque ela aparece sozinha embaixo da alternativa: nunca abra repetindo o caso ou o enunciado. Depois, o raciocínio passo a passo (mecanismo → consequência, estrutura → função) que leva à resposta correta. Não repita o enunciado nem a alternativa. Proibido justificar com "segundo o material", "conforme a aula", "o texto diz", "o texto destaca", "a fonte aponta" ou "está correto porque": explique a medicina.'
  },
  perola_clinica: {
    type: SchemaType.STRING,
    description: 'Gancho curto para lembrar: um contraste, associação ou imagem mental (ex.: "Superficial coça (urticária); profundo incha (angioedema)"). Sem fatos novos.'
  },
  complemento_fora_da_aula: {
    type: SchemaType.STRING,
    description: 'Opcional. Só quando a aula é curta demais para o aluno entender o porquê (ex.: a aula só cita o tipo III de hipersensibilidade, sem exemplo): 1 a 2 frases com conhecimento consolidado de livro-texto. Vazio na maioria das questões.'
  },
  busca_complemento: {
    type: SchemaType.STRING,
    description: 'Se houver complemento: 2 a 5 palavras-chave EM INGLÊS para achar um artigo no PubMed que sustente o complemento (ex.: "type III hypersensitivity immune complex"). Vazio se não houver complemento.'
  }
};

const MAX_COMPLEMENTS_PER_BATCH = 6;

function clean(value, max = 1200) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function parseJson(text) {
  const raw = String(text || '').replace(/```json|```/g, '').trim();
  try {
    return JSON.parse(raw);
  } catch (error) {
    return JSON.parse(raw.replace(/,\s*([}\]])/g, '$1'));
  }
}

const complementVerificationSchema = {
  type: SchemaType.ARRAY,
  items: {
    type: SchemaType.OBJECT,
    properties: {
      indice: { type: SchemaType.INTEGER },
      artigo: { type: SchemaType.INTEGER, description: 'Número do artigo cujo RESUMO sustenta o complemento; 0 se nenhum sustenta' },
      texto: { type: SchemaType.STRING, description: '1 a 2 frases em português, reescritas só com o que o resumo do artigo escolhido diz' }
    },
    required: ['indice', 'artigo', 'texto']
  }
};

function buildVerificationPrompt(entries) {
  return `Você confere complementos de explicações de questões de medicina. Para cada item, leia o complemento proposto e os RESUMOS dos artigos encontrados no PubMed/Europe PMC.
Escolha o artigo cujo resumo sustenta o complemento e reescreva o complemento em 1 a 2 frases curtas, em português, usando SÓ o que esse resumo diz e mantendo o foco da questão. Não cite o artigo no texto: o crédito é anexado depois.
Se nenhum resumo sustentar, use artigo = 0 e texto vazio. Na dúvida, use 0.

${entries.map(entry => `ITEM ${entry.indice}
Questão: ${entry.question}
Complemento proposto: ${entry.claim}
${entry.articles.map((article, index) => `  Artigo ${index + 1}: ${article.title} (${article.journal}, ${article.year})\n  Resumo: ${clean(article.abstract, 1400)}`).join('\n')}`).join('\n\n')}`;
}

/**
 * Troca a proposta de complemento de cada questão por um complemento sustentado
 * por um artigo real, com crédito. Questões sem artigo perdem o complemento.
 * Muta e devolve a lista. Nunca lança: na falha, os complementos caem.
 */
async function attachVerifiedComplements(questions, deps = {}) {
  const list = Array.isArray(questions) ? questions : [];
  const { genAI, generateWithFallback, search = evidencias.searchEvidence, modelOptions = {} } = deps;
  const pending = list
    .map((question, index) => ({ question, index }))
    .filter(({ question }) => question && clean(question.complement?.proposal) && clean(question.complement?.query));
  const drop = entry => { delete entry.question.complement; };
  if (!pending.length) return list;
  if (!genAI || !generateWithFallback) {
    pending.forEach(drop);
    return list;
  }
  const chosen = pending.slice(0, MAX_COMPLEMENTS_PER_BATCH);
  pending.slice(MAX_COMPLEMENTS_PER_BATCH).forEach(drop);

  const searched = await Promise.all(chosen.map(async entry => {
    try {
      const articles = (await search(clean(entry.question.complement.query, 120), { maxResults: 3, timeoutMs: 7000 }))
        .filter(article => clean(article.abstract).length >= 120);
      return { ...entry, articles };
    } catch (error) {
      console.warn('[Explicação] Busca de artigo indisponível:', error?.message || error);
      return { ...entry, articles: [] };
    }
  }));
  const withArticles = searched.filter(entry => entry.articles.length);
  searched.filter(entry => !entry.articles.length).forEach(drop);
  if (!withArticles.length) return list;

  let verdicts = [];
  try {
    const prompt = buildVerificationPrompt(withArticles.map(entry => ({
      indice: entry.index,
      question: clean(entry.question.question || entry.question.pergunta, 400),
      claim: clean(entry.question.complement.proposal, 500),
      articles: entry.articles
    })));
    const generated = await generateWithFallback(genAI, {
      ...modelOptions,
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json', responseSchema: complementVerificationSchema }
    }, prompt);
    verdicts = parseJson(generated.result.response.text());
    if (!Array.isArray(verdicts)) verdicts = [];
  } catch (error) {
    console.warn('[Explicação] Conferência dos complementos indisponível; complementos removidos.', error?.message || error);
  }

  withArticles.forEach(entry => {
    const verdict = verdicts.find(item => Number(item?.indice) === entry.index);
    const article = verdict ? entry.articles[Number(verdict.artigo) - 1] : null;
    const text = clean(verdict?.texto, 600);
    if (!article || !text) return drop(entry);
    entry.question.complement = buildComplement(text, article);
  });
  return list;
}

function buildComplement(text, article) {
  const cite = evidencias.citeAuthors(article);
  return {
    text,
    cite: cite.parenthetical,
    reference: evidencias.formatReference(article),
    url: article.url || '',
    pmid: article.pmid || '',
    doi: article.doi || '',
    source: 'Europe PMC / PubMed'
  };
}

// Converte os campos da IA para os campos do item salvo no app.
function explanationFieldsFromModel(raw = {}) {
  const fields = {
    keyIdea: clean(raw.ideia_central, 300),
    justificativa: clean(raw.justificativa, 1500),
    perola_clinica: clean(raw.perola_clinica, 300)
  };
  const proposal = clean(raw.complemento_fora_da_aula, 500);
  const query = clean(raw.busca_complemento, 120);
  if (proposal && query) fields.complement = { proposal, query };
  return fields;
}

const singleExplanationSchema = {
  type: SchemaType.OBJECT,
  properties: {
    ...EXPLANATION_SCHEMA_PROPERTIES,
    analise_distratores: {
      type: SchemaType.ARRAY,
      description: 'Uma entrada para CADA alternativa errada: o que ela realmente é e por que não responde a pergunta (1 a 2 frases).',
      items: {
        type: SchemaType.OBJECT,
        properties: {
          letra: { type: SchemaType.STRING, format: 'enum', enum: ['A', 'B', 'C', 'D'] },
          explicacao: { type: SchemaType.STRING }
        },
        required: ['letra', 'explicacao']
      }
    }
  },
  required: ['ideia_central', 'justificativa', 'perola_clinica', 'analise_distratores', 'complemento_fora_da_aula', 'busca_complemento']
};

const EXPLAINER_VOICE = 'Você é um professor de medicina explicando para um aluno com TDAH, que aprende fazendo exercícios e precisa entender o PORQUÊ. Frases curtas, linguagem direta, sem enrolação. Ensine o raciocínio; nunca justifique só com "está no material".';

/**
 * "Explicar melhor": refaz a explicação de uma questão já salva.
 */
async function explainQuestion(payload = {}, deps = {}) {
  const question = clean(payload.question, 1200);
  const options = Array.isArray(payload.options) ? payload.options.map(option => clean(option, 400)).slice(0, 4) : [];
  const correctIndex = Number(payload.correctIndex);
  if (!question || options.length < 2 || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) {
    const error = new Error('Questão incompleta para explicar.');
    error.statusCode = 400;
    throw error;
  }
  const { genAI, generateWithFallback } = deps;
  const evidence = clean(payload.sourceEvidence, 1500);
  const prompt = `${EXPLAINER_VOICE}

Explique a questão abaixo. Base: o trecho da aula (quando houver) e a explicação antiga. Use complemento_fora_da_aula só se a base for curta demais para o aluno entender.

QUESTÃO: ${question}
${options.map((option, index) => `${'ABCDE'[index]}) ${option}${index === correctIndex ? '  ← correta' : ''}`).join('\n')}
${evidence ? `\nTRECHO DA AULA: ${evidence}` : ''}
${payload.previousExplanation ? `\nEXPLICAÇÃO ANTIGA (curta demais): ${clean(payload.previousExplanation, 800)}` : ''}`;
  const generated = await generateWithFallback(genAI, {
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: singleExplanationSchema }
  }, prompt);
  const raw = parseJson(generated.result.response.text());
  const fields = explanationFieldsFromModel(raw);
  const distractorAnalysis = {};
  (Array.isArray(raw.analise_distratores) ? raw.analise_distratores : []).forEach(entry => {
    const index = 'ABCDE'.indexOf(String(entry?.letra || '').toUpperCase());
    const text = clean(entry?.explicacao, 500);
    if (index >= 0 && index < options.length && index !== correctIndex && text) distractorAnalysis['ABCDE'[index]] = text;
  });
  const item = { question, ...fields };
  await attachVerifiedComplements([item], deps);
  return {
    keyIdea: item.keyIdea,
    justificativa: item.justificativa,
    perola_clinica: item.perola_clinica,
    distractorAnalysis,
    complement: item.complement || null
  };
}

const writtenCheckSchema = {
  type: SchemaType.OBJECT,
  properties: {
    absorvido: { type: SchemaType.BOOLEAN, description: 'true se a escrita mostra que o aluno entendeu o conceito central, mesmo com outras palavras' },
    retorno: { type: SchemaType.STRING, description: '1 a 3 frases curtas: o que o aluno acertou e, se faltou algo importante, o que completar. Tom encorajador, sem nota.' }
  },
  required: ['absorvido', 'retorno']
};

/**
 * "Fixe com suas palavras" → "Conferir": retorno curto, sem nota.
 */
async function checkWrittenAnswer(payload = {}, deps = {}) {
  const question = clean(payload.question, 1200);
  const answer = clean(payload.referenceAnswer, 800);
  const written = clean(payload.studentText, 2000);
  if (!question || !answer || written.length < 3) {
    const error = new Error('Escreva sua resposta antes de conferir.');
    error.statusCode = 400;
    throw error;
  }
  const { genAI, generateWithFallback } = deps;
  const generated = await generateWithFallback(genAI, {
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: writtenCheckSchema }
  }, `${EXPLAINER_VOICE}
O aluno escreveu com as próprias palavras o que aprendeu nesta questão, só para fixar (não vale nota). Diga se o conceito foi absorvido e o que completar.

QUESTÃO: ${question}
RESPOSTA CORRETA: ${answer}
${payload.keyIdea ? `IDEIA CENTRAL: ${clean(payload.keyIdea, 300)}\n` : ''}${payload.explanation ? `EXPLICAÇÃO: ${clean(payload.explanation, 1200)}\n` : ''}
ESCRITA DO ALUNO: ${written}`);
  const raw = parseJson(generated.result.response.text());
  return { absorbed: raw?.absorvido === true, feedback: clean(raw?.retorno, 600) };
}

module.exports = {
  EXPLANATION_SCHEMA_PROPERTIES,
  attachVerifiedComplements,
  explanationFieldsFromModel,
  explainQuestion,
  checkWrittenAnswer,
  buildComplement
};
