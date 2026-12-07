'use strict';

// Chat tutor: responde dúvidas do aluno usando só os trechos certos da aula dele.
// A aula é dividida em trechos e indexada com embeddings (uma vez por aparelho,
// o índice fica no navegador). A cada pergunta o app manda só os 4 trechos mais
// parecidos, em vez da aula inteira (~1 mil tokens em vez de ~10 mil). Quando a
// aula não cobre a pergunta, o tutor busca artigos no PubMed (Europe PMC) e
// responde com o selo "Além da aula" e o crédito aos autores.
const { GoogleGenerativeAI, SchemaType: T } = require('@google/generative-ai');
const { generateContentWithFallback, modelChain } = require('../../shared/gemini-model-fallback');
const { runWithAiLimit } = require('../../shared/ai-limiter');
const evidencias = require('../evidencias/evidencias.service');

const EMBED_MODEL = 'gemini-embedding-001';
const EMBED_DIMS = 768;
const CHUNK_CHARS = 900;
const MAX_MATERIAL_CHARS = 200_000;
const MAX_CHUNKS_PER_ANSWER = 5;
const MAX_QUESTION_CHARS = 1_200;
const MAX_ARTICLES = 2;

const clean = (value, max = 4000) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);

// Tira da aula o que não é texto: figuras em markdown/HTML e links (com token de acesso).
// Não vale nada para a busca, gasta tokens e não pode aparecer para o aluno.
function stripNonText(value) {
  return String(value || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/<img\b[^>]*>/gi, ' ')
    .replace(/\[([^\]]*)\]\((?:https?:|data:)[^)]*\)/g, '$1')
    .replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[ \t]{2,}/g, ' ');
}

function badRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function getGenAI() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY não configurada no ambiente.');
  return new GoogleGenerativeAI(apiKey);
}

function flashGenerate(genAI, options, prompt) {
  return generateContentWithFallback(genAI, options, prompt, modelChain('tutor'), (model, request) => runWithAiLimit(() => model.generateContent(request)));
}

function parseJson(text) {
  const raw = String(text || '').replace(/```json|```/g, '').trim();
  try {
    return JSON.parse(raw);
  } catch (error) {
    return JSON.parse(raw.replace(/,\s*([}\]])/g, '$1'));
  }
}

function usageOf(result, modelName) {
  const meta = result?.response?.usageMetadata || {};
  return { model: modelName, promptTokens: meta.promptTokenCount || 0, outputTokens: meta.candidatesTokenCount || 0 };
}

// Trechos de ~900 caracteres, cortados em fim de parágrafo ou de frase.
function chunkText(text, size = CHUNK_CHARS) {
  const paragraphs = String(text || '').replace(/\r/g, '')
    .split(/\n\s*\n|\n(?=[A-ZÀ-Ú0-9•#\-*])/)
    .map(part => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const pieces = [];
  paragraphs.forEach(paragraph => {
    if (paragraph.length <= size * 1.5) { pieces.push(paragraph); return; }
    // Parágrafo enorme: quebra por frase.
    let current = '';
    paragraph.split(/(?<=[.!?;])\s+/).forEach(sentence => {
      if ((current + ' ' + sentence).length > size && current) { pieces.push(current); current = ''; }
      current = current ? `${current} ${sentence}` : sentence;
    });
    if (current) pieces.push(current);
  });
  const chunks = [];
  let current = '';
  pieces.forEach(piece => {
    if ((current + ' ' + piece).length > size && current) { chunks.push(current); current = ''; }
    current = current ? `${current} ${piece}` : piece;
  });
  if (current) chunks.push(current);
  return chunks.map((chunk, index) => ({ id: `t${index + 1}`, text: chunk.slice(0, size * 2) }));
}

// Vetor em int8 (base64): 768 bytes por trecho. O cosseno não muda com a escala.
function quantize(values) {
  const max = values.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  const bytes = Buffer.alloc(values.length);
  values.forEach((v, i) => { bytes.writeInt8(Math.max(-127, Math.min(127, Math.round((v / max) * 127))), i); });
  return bytes.toString('base64');
}

function dequantize(base64) {
  const bytes = Buffer.from(String(base64 || ''), 'base64');
  const out = new Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) out[i] = bytes.readInt8(i);
  return out;
}

function cosine(a, b) {
  let dot = 0; let x = 0; let y = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) { dot += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return x && y ? dot / Math.sqrt(x * y) : 0;
}

async function embedTexts(texts, taskType, { genAI = getGenAI() } = {}) {
  const model = genAI.getGenerativeModel({ model: EMBED_MODEL });
  const vectors = [];
  for (let i = 0; i < texts.length; i += 100) {
    const batch = texts.slice(i, i + 100);
    const response = await runWithAiLimit(() => model.batchEmbedContents({
      requests: batch.map(text => ({ content: { role: 'user', parts: [{ text }] }, taskType, outputDimensionality: EMBED_DIMS }))
    }));
    vectors.push(...(response.embeddings || []).map(item => item.values || []));
  }
  return vectors;
}

// Tokens aproximados (4 caracteres por token) só para o registro de custo.
const approxTokens = texts => Math.ceil(texts.reduce((sum, text) => sum + String(text || '').length, 0) / 4);

async function indexMaterial({ text } = {}, deps = {}) {
  const material = stripNonText(text).slice(0, MAX_MATERIAL_CHARS);
  if (material.trim().length < 200) throw badRequest('A aula não tem texto suficiente para o tutor.');
  const chunks = chunkText(material);
  const vectors = await embedTexts(chunks.map(chunk => chunk.text), 'RETRIEVAL_DOCUMENT', deps);
  return {
    model: EMBED_MODEL,
    dims: EMBED_DIMS,
    chunks: chunks.map((chunk, index) => ({ ...chunk, vec: quantize(vectors[index] || []) })),
    usage: { model: EMBED_MODEL, embedTokens: approxTokens(chunks.map(chunk => chunk.text)) }
  };
}

async function embedQuestion({ text } = {}, deps = {}) {
  const question = clean(text, MAX_QUESTION_CHARS);
  if (!question) throw badRequest('Escreva a sua dúvida.');
  const [vector] = await embedTexts([question], 'RETRIEVAL_QUERY', deps);
  return { vec: quantize(vector || []), usage: { model: EMBED_MODEL, embedTokens: approxTokens([question]) } };
}

const RULES = `Você é o tutor do MedTutor Brasil. Seus alunos são estudantes de medicina que aprendem fazendo exercícios; muitos têm TDAH.
Responda em português do Brasil, curto e didático. Primeiro identifique o tipo de pergunta e responda a ela de forma direta em "resposta" (1 a 2 frases, sem rodeio):
- definicao ("o que é X", "o que significa"): diga o que é, em linguagem simples. Os blocos ficam vazios, salvo uma confusão comum real em para_nao_confundir.
- porque ("por que", "por que errei", "como funciona"): explique em mecanismo e consequencia.
- clinica ("como aparece no paciente", conduta, diagnóstico): use no_paciente; mecanismo só se ajudar.
- comparacao ("diferença entre", "confundir"): use para_nao_confundir com o ponto que separa os dois.
Preencha um bloco só quando ele acrescenta algo à resposta; senão deixe "". Não repita a resposta nos blocos.
Nunca copie frases do professor como "veremos hoje". Não revele a alternativa correta de uma questão que o aluno ainda não respondeu.
Termine com um teste rápido curto sobre o mesmo ponto, para o aluno responder escrevendo.`;

const answerSchema = {
  type: T.OBJECT,
  properties: {
    tipo: { type: T.STRING, enum: ['definicao', 'porque', 'clinica', 'comparacao', 'outro'], description: 'tipo da pergunta do aluno' },
    coberto: { type: T.BOOLEAN, description: 'true se as fontes dadas bastam para responder' },
    resposta: { type: T.STRING, description: '1 a 2 frases que respondem diretamente a pergunta' },
    mecanismo: { type: T.STRING, description: '1 a 2 frases: como funciona; "" se não acrescentar' },
    consequencia: { type: T.STRING, description: '1 a 2 frases: o que isso causa; "" se não acrescentar' },
    no_paciente: { type: T.STRING, description: '1 frase com um exemplo clínico concreto; "" se não acrescentar ou se as fontes não trouxerem' },
    para_nao_confundir: { type: T.STRING, description: '1 frase com a confusão mais comum; "" se não houver' },
    fontes: { type: T.ARRAY, items: { type: T.STRING }, description: 'ids das fontes usadas (t3, a1...)' },
    teste_rapido: { type: T.STRING, description: 'Pergunta curta para o aluno responder escrevendo' }
  },
  required: ['tipo', 'coberto', 'resposta', 'mecanismo', 'consequencia', 'no_paciente', 'para_nao_confundir', 'fontes', 'teste_rapido']
};

const checkSchema = {
  type: T.OBJECT,
  properties: {
    acertou: { type: T.BOOLEAN },
    retorno: { type: T.STRING, description: '1 a 2 frases: o que está certo e o que corrigir' },
    para_lembrar: { type: T.STRING, description: 'Um gancho curto de memória' },
    ponto_que_errou: { type: T.STRING, description: 'Se errou, o ponto exato em 1 frase; "" se acertou' }
  },
  required: ['acertou', 'retorno', 'para_lembrar', 'ponto_que_errou']
};

const querySchema = {
  type: T.OBJECT,
  properties: { busca: { type: T.STRING, description: '3 a 6 palavras-chave em inglês para o PubMed' } },
  required: ['busca']
};

function normalizeExcerpts(trechos) {
  return (Array.isArray(trechos) ? trechos : []).slice(0, MAX_CHUNKS_PER_ANSWER)
    .map((item, index) => ({ id: clean(item?.id, 12) || `t${index + 1}`, text: clean(stripNonText(item?.text), 2000) }))
    .filter(item => item.text);
}

function contextBlock(context = {}) {
  const lines = [];
  if (context.materialName) lines.push(`Aula: ${clean(context.materialName, 160)}`);
  if (context.stem) lines.push(`Questão que o aluno está estudando: ${clean(context.stem, 1500)}`);
  const options = Array.isArray(context.options) ? context.options.slice(0, 6) : [];
  if (options.length) lines.push(`Alternativas: ${options.map((opt, i) => `${String.fromCharCode(65 + i)}) ${clean(opt, 200)}`).join(' | ')}`);
  if (context.answered) {
    if (context.studentAnswer) lines.push(`O aluno respondeu: ${clean(context.studentAnswer, 400)}`);
    if (context.correctAnswer) lines.push(`Resposta certa: ${clean(context.correctAnswer, 400)}`);
  } else if (context.stem) {
    lines.push('O aluno AINDA NÃO RESPONDEU esta questão. Não diga qual alternativa está certa, não elimine alternativas pela letra e não escreva o gabarito, nem se ele pedir. Explique o conceito e dê pistas para ele raciocinar e responder sozinho.');
  }
  if (context.summary) lines.push(`Conversa até aqui: ${clean(context.summary, 600)}`);
  return lines.join('\n');
}

// Aula não cobre: busca 2 artigos no tema e responde só com os resumos deles.
async function findArticles(question, theme, { genAI, generate = flashGenerate, search = evidencias.searchEvidence }) {
  let query = '';
  let usage = null;
  try {
    const generated = await generate(genAI, { generationConfig: { temperature: 0.1, responseMimeType: 'application/json', responseSchema: querySchema } },
      `Tema da aula: ${clean(theme, 160) || 'medicina'}.\nDúvida do aluno: ${clean(question, 600)}\nEscreva uma busca em inglês (3 a 6 palavras-chave do PubMed) que encontre artigos de revisão sobre essa dúvida.`);
    query = clean(parseJson(generated.result.response.text())?.busca, 120);
    usage = usageOf(generated.result, generated.modelName);
  } catch (error) {
    console.warn('[Tutor] Não foi possível montar a busca:', error?.message || error);
    return { articles: [], usage };
  }
  if (!query) return { articles: [], usage };
  try {
    const found = await search(query, { maxResults: 5, timeoutMs: 8000 });
    const articles = found.filter(article => clean(article.abstract).length >= 200).slice(0, MAX_ARTICLES)
      .map((article, index) => ({ ...article, sourceId: `a${index + 1}` }));
    return { articles, usage, query };
  } catch (error) {
    console.warn('[Tutor] Europe PMC indisponível:', error?.message || error);
    return { articles: [], usage, query };
  }
}

function publicArticle(article) {
  return {
    id: article.sourceId,
    cite: evidencias.citeAuthors(article).parenthetical,
    title: article.title,
    journal: article.journal,
    year: article.year,
    pmid: article.pmid || '',
    url: article.url || '',
    reference: evidencias.formatReference(article)
  };
}

async function answer(payload = {}, deps = {}) {
  const question = clean(payload.question, MAX_QUESTION_CHARS);
  if (!question) throw badRequest('Escreva a sua dúvida.');
  const genAI = deps.genAI || getGenAI();
  const generate = deps.generate || flashGenerate;
  const excerpts = normalizeExcerpts(payload.trechos);
  const usage = [];

  let articles = [];
  if (payload.foraDaAula || !excerpts.length) {
    const found = await findArticles(question, payload.context?.materialName || payload.context?.subject, { genAI, generate, search: deps.search });
    if (found.usage) usage.push(found.usage);
    articles = found.articles;
  }

  const sources = [
    ...(payload.foraDaAula ? [] : excerpts.map(item => `[${item.id}] (aula) ${item.text}`)),
    ...articles.map(article => `[${article.sourceId}] (artigo ${evidencias.citeAuthors(article).parenthetical}: ${clean(article.title, 200)}) ${clean(article.abstract, 2500)}`)
  ];
  if (!sources.length) {
    return {
      coberto: false,
      semFonte: true,
      mensagem: 'A sua aula não fala disso e não achei um artigo confiável agora. Tente perguntar de outro jeito ou com o nome do conceito.',
      fontes: [], artigos: [], usage
    };
  }
  const prompt = `${contextBlock(payload.context)}

Fontes (use SOMENTE estas; os artigos estão em inglês, responda em português):
${sources.join('\n')}

Dúvida do aluno: ${question}

Se as fontes não bastarem, marque coberto=false e responda só o que elas sustentam, sem inventar.${articles.length ? ' Ao usar um artigo, cite o id dele (a1, a2) em fontes.' : ''}`;
  const generated = await generate(genAI, {
    systemInstruction: RULES,
    generationConfig: { temperature: 0.3, responseMimeType: 'application/json', responseSchema: answerSchema }
  }, prompt);
  usage.push(usageOf(generated.result, generated.modelName));
  const data = parseJson(generated.result.response.text()) || {};
  const knownIds = new Set([...excerpts.map(item => item.id), ...articles.map(article => article.sourceId)]);
  const usedIds = (Array.isArray(data.fontes) ? data.fontes : []).map(id => clean(id, 12)).filter(id => knownIds.has(id));
  const usedArticles = articles.filter(article => usedIds.includes(article.sourceId));
  return {
    coberto: data.coberto !== false,
    tipo: ['definicao', 'porque', 'clinica', 'comparacao'].includes(data.tipo) ? data.tipo : 'outro',
    resposta: clean(data.resposta, 500),
    mecanismo: clean(data.mecanismo, 600),
    consequencia: clean(data.consequencia, 600),
    no_paciente: clean(data.no_paciente, 400),
    para_nao_confundir: clean(data.para_nao_confundir, 400),
    teste_rapido: clean(data.teste_rapido, 300),
    fontes: usedIds,
    // Artigos só entram quando a resposta os usou: o selo "Além da aula" tem de ser verdadeiro.
    artigos: (usedArticles.length ? usedArticles : (payload.foraDaAula ? articles : [])).map(publicArticle),
    usage
  };
}

async function checkQuickTest(payload = {}, deps = {}) {
  const test = clean(payload.teste, 400);
  const studentAnswer = clean(payload.resposta, 1200);
  if (!test || studentAnswer.length < 2) throw badRequest('Escreva a sua resposta ao teste rápido.');
  const genAI = deps.genAI || getGenAI();
  const generate = deps.generate || flashGenerate;
  const excerpts = normalizeExcerpts(payload.trechos);
  const reference = clean(payload.referencia, 1500);
  const prompt = `${excerpts.length ? `Trechos da aula:\n${excerpts.map(item => `[${item.id}] ${item.text}`).join('\n')}\n\n` : ''}${reference ? `Explicação que o tutor deu: ${reference}\n\n` : ''}Teste rápido: ${test}
Resposta do aluno: "${studentAnswer}"
Confira a resposta com base nas fontes. Seja gentil e direto. Escrever com as próprias palavras vale: aceite sinônimos.`;
  const generated = await generate(genAI, {
    systemInstruction: RULES,
    generationConfig: { temperature: 0.1, responseMimeType: 'application/json', responseSchema: checkSchema }
  }, prompt);
  const data = parseJson(generated.result.response.text()) || {};
  return {
    acertou: data.acertou === true,
    retorno: clean(data.retorno, 500),
    para_lembrar: clean(data.para_lembrar, 300),
    ponto_que_errou: data.acertou === true ? '' : clean(data.ponto_que_errou, 300),
    usage: [usageOf(generated.result, generated.modelName)]
  };
}

module.exports = {
  chunkText, stripNonText, quantize, dequantize, cosine, indexMaterial, embedQuestion, answer, checkQuickTest,
  EMBED_MODEL, EMBED_DIMS, MAX_MATERIAL_CHARS
};
