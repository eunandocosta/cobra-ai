'use strict';

// Chat tutor: responde dúvidas do aluno usando só os trechos certos da aula dele.
// A aula é dividida em trechos e indexada com embeddings (uma vez por aparelho,
// o índice fica no navegador). A cada pergunta o app manda só os 4 trechos mais
// parecidos, em vez da aula inteira (~1 mil tokens em vez de ~10 mil). Quando a
// aula não cobre a pergunta, o tutor busca artigos no PubMed (Europe PMC) e
// responde com o selo "Além da aula" e o crédito aos autores.
const { GoogleGenerativeAI, SchemaType: T } = require('@google/generative-ai');
const { generateContentWithFallback, modelChain, usableModels } = require('../../shared/gemini-model-fallback');
const ambiguityCheck = require('../quizzes/ambiguity-check');
const { runWithAiLimit } = require('../../shared/ai-limiter');
const evidencias = require('../evidencias/evidencias.service');

const EMBED_MODEL = 'gemini-embedding-001';
const EMBED_DIMS = 768;
const CHUNK_CHARS = 900;
const MAX_MATERIAL_CHARS = 200_000;
const MAX_CHUNKS_PER_ANSWER = 5;
const MAX_QUESTION_CHARS = 1_200;
const MAX_ARTICLES = 3;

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

async function embedQuestion({ text, contexto } = {}, deps = {}) {
  const question = clean(text, MAX_QUESTION_CHARS);
  if (!question) throw badRequest('Escreva a sua dúvida.');
  // Segundo vetor: a dúvida junto do enunciado e das alternativas. Uma dúvida curta
  // ("por que não cabe roséola?") sozinha não acha o trecho da alternativa que o aluno marcou.
  const extra = clean(contexto, MAX_QUESTION_CHARS);
  const texts = extra ? [question, clean(`${question} ${extra}`, MAX_QUESTION_CHARS * 2)] : [question];
  const vectors = await embedTexts(texts, 'RETRIEVAL_QUERY', deps);
  return {
    vec: quantize(vectors[0] || []),
    ...(extra ? { vecContexto: quantize(vectors[1] || []) } : {}),
    usage: { model: EMBED_MODEL, embedTokens: approxTokens(texts) }
  };
}

const RULES = `Você é o tutor do MedTutor Brasil. Seus alunos são estudantes de medicina que aprendem fazendo exercícios; muitos têm TDAH.
Responda em português do Brasil, direto, preciso e didático. Responda EXATAMENTE o que o aluno perguntou, não um resumo do tema.

Primeiro identifique o tipo de pergunta:
- alternativa ("por que não cabe X", "por que não é a B", "por que errei", "por que a A está certa"): a dúvida é sobre as alternativas da questão.
- definicao ("o que é X", "o que significa").
- porque (mecanismo, causa, "como funciona", "por que isso acontece").
- clinica ("como aparece no paciente", conduta, diagnóstico).
- comparacao ("diferença entre X e Y", "com o que confundir").

"resposta" (2 a 4 frases): a resposta direta. Em pergunta do tipo alternativa, comece pelo dado do ENUNCIADO que decide a dúvida: diga o que nele exclui a alternativa perguntada e o que aponta para a certa. Em "por que", dê a razão de verdade (a causa), nunca a própria afirmação com outras palavras.
"seu_erro": só quando o contexto diz que o aluno ERROU a questão: 1 a 2 frases que começam por "Você marcou ..." e dizem por que essa alternativa não cabe e qual foi a provável confusão. Não comente a pergunta dele nem estas regras.
"comparar": nos tipos alternativa e comparacao, uma tabela curta. "colunas": 2 ou 3 critérios, cada um com até 3 palavras, que separam os itens (ex.: "Como é", "Onde", "Quando"; ou "Mecanismo", "Uso"). O nome do item NÃO é uma coluna: ele vai em "nome". "linhas": os itens envolvidos (a alternativa perguntada, a certa e a que o aluno marcou; no máximo 3). Se o aluno pede a diferença "para as outras" ou entre todas, inclua as alternativas da questão, até 4, e diga em cada linha o que define aquela forma, cada um com "nome" (só o nome, sem letra nem parênteses) e "valores" na ordem das colunas, em poucas palavras. Nos outros tipos, colunas e linhas vazias.
Blocos opcionais (mecanismo, consequencia, no_paciente, para_nao_confundir): preencha no máximo DOIS, e só quando trazem algo que ainda não foi dito; senão deixe a string vazia. Nos tipos alternativa e comparacao deixe os quatro vazios, porque a tabela já compara.
"alem_da_aula": use quando as fontes afirmam o fato mas não trazem o motivo que o aluno pediu. Nesse caso "resposta" fica em 1 frase honesta ("A aula só afirma que ..., sem dizer o motivo.") e aqui (2 a 4 frases) vêm os motivos ESPECÍFICOS do caso perguntado, com conhecimento médico consolidado de livro-texto: por que justamente essa doença, esse fármaco ou esse achado, e não a definição geral do termo. Sem números ou datas de que você não tenha certeza. Se as fontes já trazem o motivo, deixe "".

"coberto": ausência não é resposta. Se as fontes não afirmam nem negam explicitamente o que o aluno perguntou (você só consegue dizer "a aula não diz" ou concluir pelo silêncio dela), marque coberto=false: o app vai buscar artigos para completar.

Regras de precisão:
- Cada característica (tamanho, cor, relevo, local, tempo, dose) pertence a UMA lesão, doença ou fármaco: escreva sempre de quem ela é. Nunca junte numa frase o atributo de um com o nome de outro.
- Não repita a mesma informação em dois campos.
- Não use frases genéricas ("é importante lembrar", "deve levar à suspeita", "é uma prioridade").
- Nunca copie frases do professor como "veremos hoje". Não revele a alternativa correta de uma questão que o aluno ainda não respondeu.
Termine com um teste rápido curto sobre a distinção que o aluno confundiu ou perguntou, para ele responder escrevendo.`;

const answerSchema = {
  type: T.OBJECT,
  properties: {
    tipo: { type: T.STRING, enum: ['alternativa', 'definicao', 'porque', 'clinica', 'comparacao', 'outro'], description: 'tipo da pergunta do aluno' },
    coberto: { type: T.BOOLEAN, description: 'true se as fontes dadas bastam para responder' },
    resposta: { type: T.STRING, description: '2 a 4 frases que respondem diretamente a pergunta' },
    seu_erro: { type: T.STRING, description: 'Por que a alternativa que o aluno marcou não cabe; "" se ele acertou ou se a dúvida já é sobre ela' },
    comparar: {
      type: T.OBJECT,
      properties: {
        colunas: { type: T.ARRAY, items: { type: T.STRING }, description: '2 ou 3 critérios; vazio se não for comparação' },
        linhas: { type: T.ARRAY, items: { type: T.OBJECT, properties: { nome: { type: T.STRING }, valores: { type: T.ARRAY, items: { type: T.STRING } } }, required: ['nome', 'valores'] } }
      },
      required: ['colunas', 'linhas']
    },
    mecanismo: { type: T.STRING, description: '1 a 2 frases: como funciona; "" se não acrescentar' },
    consequencia: { type: T.STRING, description: '1 a 2 frases: o que isso causa; "" se não acrescentar' },
    no_paciente: { type: T.STRING, description: '1 frase com um exemplo clínico concreto; "" se não acrescentar' },
    para_nao_confundir: { type: T.STRING, description: '1 frase com a confusão mais comum; "" se não houver' },
    alem_da_aula: { type: T.STRING, description: 'Complemento de conhecimento geral quando a aula não explica o porquê; "" se a aula basta' },
    fontes: { type: T.ARRAY, items: { type: T.STRING }, description: 'ids das fontes usadas (t3, a1...)' },
    teste_rapido: { type: T.STRING, description: 'Pergunta curta para o aluno responder escrevendo' }
  },
  required: ['tipo', 'coberto', 'resposta', 'seu_erro', 'comparar', 'mecanismo', 'consequencia', 'no_paciente', 'para_nao_confundir', 'alem_da_aula', 'fontes', 'teste_rapido']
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

// Segunda etapa: a aula não bastou, então os artigos completam a resposta.
const complementSchema = {
  type: T.OBJECT,
  properties: {
    responde: { type: T.BOOLEAN, description: 'true se algum artigo fala do tema da dúvida, mesmo sem resolvê-la por completo' },
    alem_da_aula: { type: T.STRING, description: '2 a 4 frases com o que os artigos dizem sobre a dúvida, citando (Autor et al., ano)' },
    fontes: { type: T.ARRAY, items: { type: T.STRING }, description: 'ids dos artigos usados (a1, a2...)' }
  },
  required: ['responde', 'alem_da_aula', 'fontes']
};

// Teste da troca, em chamada própria e curta: junto da resposta o modelo tende a defender o gabarito.
const swapSchema = {
  type: T.OBJECT,
  properties: {
    defensavel: { type: T.BOOLEAN, description: 'true se o enunciado continua verdadeiro com a alternativa do aluno no lugar da certa' },
    motivo: { type: T.STRING, description: '1 frase: por que a alternativa do aluno também satisfaz o enunciado; "" se não satisfaz' },
    o_que_faltou: { type: T.STRING, description: '1 frase: o dado que o enunciado deveria trazer para apontar só para a certa; "" se não se aplica' }
  },
  required: ['defensavel', 'motivo', 'o_que_faltou']
};

const generalSchema = {
  type: T.OBJECT,
  properties: { alem_da_aula: { type: T.STRING, description: '2 a 4 frases que respondem a dúvida com conhecimento de livro-texto' } },
  required: ['alem_da_aula']
};

const querySchema = {
  type: T.OBJECT,
  properties: {
    busca: { type: T.STRING, description: '3 a 6 palavras-chave em inglês para o PubMed, sobre a dúvida' },
    busca_ampla: { type: T.STRING, description: '2 a 3 palavras-chave em inglês: só a doença ou o tema, para o caso de a primeira não achar nada' },
    busca_pt: { type: T.STRING, description: '2 a 4 palavras-chave em português, com os termos que um artigo brasileiro usaria no título' }
  },
  required: ['busca', 'busca_ampla', 'busca_pt']
};

function normalizeExcerpts(trechos) {
  return (Array.isArray(trechos) ? trechos : []).slice(0, MAX_CHUNKS_PER_ANSWER)
    .map((item, index) => ({ id: clean(item?.id, 12) || `t${index + 1}`, text: clean(stripNonText(item?.text), 2000) }))
    .filter(item => item.text);
}

// Tabela "Lado a lado": 2 a 3 colunas, até 4 linhas (as 4 alternativas), cada célula curta.
function normalizeComparison(raw) {
  const columns = (Array.isArray(raw?.colunas) ? raw.colunas : []).map(column => field(column, 30)).filter(Boolean).slice(0, 3);
  const rows = (Array.isArray(raw?.linhas) ? raw.linhas : []).slice(0, 4).map(row => ({
    // Sem "(C)" ou "(A, certa)": a tela marca sozinha qual é a certa e qual o aluno marcou.
    nome: field(String(row?.nome || '').replace(/\s*\([^)]{0,30}\)\s*$/, ''), 80),
    valores: columns.map((_, index) => field(Array.isArray(row?.valores) ? row.valores[index] : '', 160))
  })).filter(row => row.nome && row.valores.some(Boolean));
  // Modelo que contou o nome como coluna: a última célula fica vazia em todas as linhas.
  if (columns.length === 3 && rows.length && rows.every(row => !row.valores[2] && row.valores[0] && row.valores[1])) {
    columns.shift();
    rows.forEach(row => row.valores.pop());
  }
  return columns.length >= 2 && rows.length >= 2 ? { colunas: columns, linhas: rows } : null;
}

// Campo "vazio" que o modelo devolveu como aspas, traço ou "nenhum".
function field(value, max) {
  // Marcação do modelo nunca chega ao aluno: corta no primeiro campo vazado e tira tags soltas.
  const text = clean(String(value || '').split(/<parameter\s+name=/i)[0].replace(/<\/?[a-z_]{3,30}>/gi, ' '), max);
  return /^(?:["'“”‘’`\s.\-–—]*|n\/a|nenhum[ao]?|vazio|null|none)$/i.test(text) ? '' : text;
}

function contextBlock(context = {}) {
  const lines = [];
  if (context.materialName) lines.push(`Aula: ${clean(context.materialName, 160)}`);
  if (context.stem) lines.push(`Questão que o aluno está estudando: ${clean(context.stem, 1500)}`);
  const options = Array.isArray(context.options) ? context.options.slice(0, 6) : [];
  if (options.length) lines.push(`Alternativas: ${options.map((opt, i) => `${String.fromCharCode(65 + i)}) ${clean(opt, 200)}`).join(' | ')}`);
  if (context.answered) {
    if (context.studentAnswer) lines.push(`O aluno respondeu: ${clean(context.studentAnswer, 400)}${context.wrong ? ' (ERROU a questão)' : (context.correctAnswer ? ' (acertou)' : '')}`);
    if (context.correctAnswer) lines.push(`Resposta certa: ${clean(context.correctAnswer, 400)}`);
    if (context.explanation) lines.push(`Explicação da questão: ${clean(context.explanation, 900)}`);
    const notes = (Array.isArray(context.optionNotes) ? context.optionNotes : []).slice(0, 6)
      .map(note => ({ letter: clean(note?.letter, 2), text: clean(note?.text, 300) })).filter(note => note.letter && note.text);
    if (notes.length) lines.push(`Comentário de cada alternativa errada: ${notes.map(note => `${note.letter}) ${note.text}`).join(' | ')}`);
  } else if (context.stem) {
    lines.push('O aluno AINDA NÃO RESPONDEU esta questão. Não diga qual alternativa está certa, não elimine alternativas pela letra e não escreva o gabarito, nem se ele pedir. Explique o conceito e dê pistas para ele raciocinar e responder sozinho.');
  }
  if (context.summary) lines.push(`Conversa até aqui: ${clean(context.summary, 600)}`);
  return lines.join('\n');
}

// Aula não cobre: busca artigos no tema. A busca específica costuma voltar vazia (a base
// exige todas as palavras), então há uma segunda, mais ampla, só com a doença ou o tema.
// A busca internacional vai ao PubMed direto com a Europe PMC de reserva; em paralelo, a
// SciELO traz um artigo em português ou de autores brasileiros quando houver.
async function findArticles(question, theme, { genAI, generate = flashGenerate, search, searchPt }) {
  // Busca injetada (testes): a SciELO só entra se também for injetada.
  const searchScielo = searchPt !== undefined ? searchPt : (search ? null : evidencias.searchScielo);
  const searchMain = search || ((query, options) => evidencias.searchEvidenceWithFallback(query, { ...options, focused: true }));
  let queries = [];
  let queryPt = '';
  let usage = null;
  try {
    const generated = await generate(genAI, { generationConfig: { temperature: 0.1, responseMimeType: 'application/json', responseSchema: querySchema } },
      `Tema da aula: ${clean(theme, 160) || 'medicina'}.\nDúvida do aluno: ${clean(question, 600)}\nEscreva em "busca" uma busca em inglês (3 a 6 palavras-chave do PubMed) que encontre artigos de revisão sobre a DÚVIDA (a questão entre parênteses, se houver, só dá o contexto). Em "busca_ampla", 2 a 3 palavras-chave só com a doença ou o tema, para o caso de a primeira não achar nada. Em "busca_pt", 2 a 4 palavras-chave em português para achar artigos brasileiros: primeiro o nome da doença, depois o ponto da dúvida.`);
    const parsed = parseJson(generated.result.response.text()) || {};
    queries = [...new Set([clean(parsed.busca, 120), clean(parsed.busca_ampla, 80)].filter(Boolean))];
    queryPt = clean(parsed.busca_pt, 100);
    usage = usageOf(generated.result, generated.modelName);
  } catch (error) {
    console.warn('[Tutor] Não foi possível montar a busca:', error?.message || error);
    return { articles: [], usage };
  }
  // Só artigo com resumo serve de fonte; revisões vêm primeiro.
  const withAbstract = found => (Array.isArray(found) ? found : []).filter(article => clean(article.abstract).length >= 200)
    .sort((a, b) => Number(Boolean(b.review)) - Number(Boolean(a.review)));
  const international = (async () => {
    let lastQuery = '';
    for (const query of queries) {
      lastQuery = query;
      try {
        const found = await searchMain(query, { maxResults: 8, timeoutMs: 8000 });
        const articles = withAbstract(found);
        console.info(`[Tutor] Busca de artigos "${query}": ${(found || []).length} resultado(s), ${articles.length} com resumo.`);
        if (articles.length) return { articles, query };
      } catch (error) {
        console.warn(`[Tutor] Bases internacionais indisponíveis na busca "${query}":`, error?.message || error);
      }
    }
    return { articles: [], query: lastQuery };
  })();
  const brazilian = (async () => {
    if (!searchScielo || !queryPt) return [];
    try {
      const found = await searchScielo(queryPt, { maxResults: 6, timeoutMs: 8000 });
      const articles = withAbstract(found);
      console.info(`[Tutor] Busca na SciELO "${queryPt}": ${(found || []).length} resultado(s), ${articles.length} com resumo.`);
      return articles;
    } catch (error) {
      console.warn(`[Tutor] SciELO indisponível na busca "${queryPt}":`, error?.message || error);
      return [];
    }
  })();
  const [main, local] = await Promise.all([international, brazilian]);
  // Até 3 resumos: uma vaga fica para a SciELO quando ela achou algo; sem repetir o mesmo DOI.
  const seen = new Set();
  const unique = list => list.filter(article => {
    const key = String(article.doi || article.pmid || article.title || '').toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const mainUnique = unique(main.articles);
  const localUnique = unique(local);
  const mainTake = mainUnique.slice(0, localUnique.length ? MAX_ARTICLES - 1 : MAX_ARTICLES);
  const articles = [...mainTake, ...localUnique.slice(0, MAX_ARTICLES - mainTake.length)]
    .map((article, index) => ({ ...article, sourceId: `a${index + 1}` }));
  return { articles, usage, query: main.query, queryPt };
}

// O aluno errou: a alternativa dele também satisfaz o enunciado? (questão mal formulada)
const normalizeOption = value => clean(value, 300).replace(/^[A-Ea-e][).:\-]\s*/, '').toLowerCase();

// A alternativa do aluno também satisfaz o enunciado, julgada às cegas por um modelo?
async function confirmBlind(context, options, { genAI, blindCheck = defaultBlindCheck }) {
  const letters = 'ABCDE';
  const keyIndex = options.findIndex(option => normalizeOption(option) === normalizeOption(context.correctAnswer));
  const studentIndex = options.findIndex(option => normalizeOption(option) === normalizeOption(context.studentAnswer));
  if (keyIndex < 0 || studentIndex < 0 || keyIndex === studentIndex || options.length > letters.length) return { ok: false, usage: [] };
  try {
    const { results, usage } = await blindCheck([{ pergunta: context.stem, alternativas: options, gabarito: letters[keyIndex] }], genAI);
    const result = results[0] || {};
    return { ok: result.checked === true && (result.satisfy || []).includes(letters[studentIndex]), usage: (usage || []).map(entry => ({ model: entry.model, promptTokens: entry.promptTokens, outputTokens: entry.outputTokens })) };
  } catch (error) {
    console.warn('[Tutor] Conferência cega do "defensável" falhou:', error?.message || error);
    return { ok: false, usage: [] };
  }
}

function defaultBlindCheck(questions, genAI) {
  return ambiguityCheck.checkAmbiguity(questions, {
    genAI,
    models: usableModels(modelChain('ambiguity')),
    generateWith: (ai, options, prompt, models) => generateContentWithFallback(ai, options, prompt, models, (model, request) => runWithAiLimit(() => model.generateContent(request)))
  });
}

async function swapTest(context = {}, { genAI, generate = flashGenerate, blindCheck }) {
  const options = Array.isArray(context.options) ? context.options.slice(0, 6) : [];
  if (!context.answered || !context.wrong || !context.stem || !context.studentAnswer || !context.correctAnswer || options.length < 2) return null;
  try {
    const generated = await generate(genAI, { generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: swapSchema } },
      `Você revisa uma questão de medicina. Ignore qual alternativa o gabarito marca e julgue só o enunciado.
Enunciado: ${clean(context.stem, 1500)}
Alternativas: ${options.map((opt, i) => `${String.fromCharCode(65 + i)}) ${clean(opt, 200)}`).join(' | ')}
Gabarito: ${clean(context.correctAnswer, 300)}
Alternativa que o aluno marcou: ${clean(context.studentAnswer, 300)}

Teste da troca: leia o enunciado com a alternativa do aluno como resposta. Pelo conhecimento médico consolidado, a afirmação do enunciado também é verdadeira para ela? Só marque defensavel=true se a característica que o enunciado usa para decidir realmente vale para a alternativa do aluno, como regra e não como exceção: um livro-texto a descreveria assim. Se só vale em casos raros ou em uma forma incomum (ex.: o enunciado pede "inflamação granulomatosa com necrose central" e a doença do aluno só raramente forma granuloma), marque false (ex.: o enunciado pede "doença com protocolo de tratamento no SUS" e a alternativa dele também tem protocolo no SUS). Se o enunciado traz um dado que só a certa tem, marque false.`);
    const out = parseJson(generated.result.response.text()) || {};
    const verdict = { defensavel: out.defensavel === true, motivo: field(out.motivo, 300), oQueFaltou: field(out.o_que_faltou, 300), usage: usageOf(generated.result, generated.modelName) };
    if (!verdict.defensavel) return verdict;
    // "Defensável" só vale com a confirmação da conferência cega (sem gabarito e sem saber
    // o que o aluno marcou): quem sabe a resposta do aluno tende a ser condescendente.
    // Sem confirmação, o Tutor explica o erro em vez de dizer que a questão é ambígua.
    const confirmed = await confirmBlind(context, options, { genAI, blindCheck });
    if (confirmed.usage.length) verdict.usageExtra = confirmed.usage;
    if (!confirmed.ok) return { ...verdict, defensavel: false, motivo: '', naoConfirmada: true };
    return { ...verdict, confirmada: true };
  } catch (error) {
    console.warn('[Tutor] Teste da troca falhou:', error?.message || error);
    return null;
  }
}

// A aula não bastou: monta a busca com a dúvida e o enunciado, lê até 3 resumos e
// escreve o complemento citando autor e ano. Sem artigo que responda, devolve vazio.
async function complementWithArticles({ question, context = {}, data = {} }, { genAI, generate = flashGenerate, search, searchPt }) {
  const usage = [];
  const empty = { articles: [], text: '', usage };
  const stem = context.answered || !context.stem ? clean(context.stem, 300) : '';
  let found;
  try {
    found = await findArticles(`${question}${stem ? ` (questão: ${stem})` : ''}`, context.materialName || context.subject, { genAI, generate, search, searchPt });
  } catch (error) {
    console.warn('[Tutor] Busca de artigos falhou:', error?.message || error);
    return empty;
  }
  if (found.usage) usage.push(found.usage);
  if (!found.articles.length) return empty;
  try {
    const prompt = `Dúvida do aluno: ${question}
${stem ? `Questão que ele está estudando: ${stem}\n` : ''}O que a aula dele já respondeu: ${field(data.resposta, 600) || '(nada)'}

Artigos (resumos em inglês ou português):
${found.articles.map(article => `[${article.sourceId}] ${evidencias.citeAuthors(article).parenthetical}: ${clean(article.title, 200)}. ${clean(article.abstract, 2500)}`).join('\n')}

A aula não bastou para esta dúvida. Escreva "alem_da_aula" em português (2 a 4 frases): o que estes artigos dizem que responde ou esclarece a dúvida, citando no texto a referência entre parênteses, exatamente como dada acima. Use só o que está nos resumos; não repita o que a aula já respondeu. Se os artigos falam do tema mas não afirmam exatamente o que foi perguntado, conte o que eles descrevem e diga com clareza que não afirmam isso: ainda é responde=true. Marque responde=false e deixe alem_da_aula vazio só se os artigos forem de outro assunto. Em "fontes", os ids dos artigos que você usou.${context.stem && !context.answered ? ' O aluno ainda não respondeu a questão: não diga qual alternativa está certa.' : ''}`;
    const generated = await generate(genAI, { generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: complementSchema } }, prompt);
    usage.push(usageOf(generated.result, generated.modelName));
    const out = parseJson(generated.result.response.text()) || {};
    const text = field(out.alem_da_aula, 900);
    if (out.responde === false || !text) return empty;
    const ids = (Array.isArray(out.fontes) ? out.fontes : []).map(id => (String(id || '').match(/a\d/i) || [''])[0].toLowerCase());
    // Vale o id devolvido ou a citação que aparece no texto; sem nenhum dos dois, todos os lidos.
    const used = found.articles.filter(article => ids.includes(article.sourceId) || text.includes(evidencias.citeAuthors(article).parenthetical.replace(/[()]/g, '').split(',')[0]));
    return { articles: used.length ? used : found.articles, text, usage };
  } catch (error) {
    console.warn('[Tutor] Complemento com artigos falhou:', error?.message || error);
    return empty;
  }
}

// Nem a aula nem os artigos responderam: o aluno não fica sem resposta. Conhecimento de
// livro-texto, em chamada curta, e a tela marca "sem referência".
async function generalComplement({ question, context = {}, data = {} }, { genAI, generate = flashGenerate }) {
  try {
    const stem = context.answered || !context.stem ? clean(context.stem, 300) : '';
    const generated = await generate(genAI, { generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: generalSchema } },
      `Você é tutor de estudantes de medicina. A aula do aluno não respondeu a dúvida abaixo e a busca de artigos não trouxe nada útil.
Dúvida do aluno: ${question}
${stem ? `Questão que ele está estudando: ${stem}\n` : ''}O que a aula já disse: ${field(data.resposta, 600) || '(nada)'}

Responda a dúvida em "alem_da_aula" (2 a 4 frases, português do Brasil) com conhecimento médico consolidado de livro-texto. Responda de verdade o que foi perguntado; se depende do caso ou não há consenso, diga do que depende. Sem números ou datas de que você não tenha certeza. Não repita o que a aula já disse.${context.stem && !context.answered ? ' O aluno ainda não respondeu a questão: não diga qual alternativa está certa.' : ''}`);
    return { text: field((parseJson(generated.result.response.text()) || {}).alem_da_aula, 900), usage: [usageOf(generated.result, generated.modelName)] };
  } catch (error) {
    console.warn('[Tutor] Complemento de conhecimento geral falhou:', error?.message || error);
    return { text: '', usage: [] };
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
    doi: article.doi || '',
    base: article.base || (article.pmid ? 'PubMed' : ''),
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
    const found = await findArticles(question, payload.context?.materialName || payload.context?.subject, { genAI, generate, search: deps.search, searchPt: deps.searchPt });
    if (found.usage) usage.push(found.usage);
    articles = found.articles;
  }

  const sources = [
    ...(payload.foraDaAula ? [] : excerpts.map(item => `[${item.id}] (aula) ${item.text}`)),
    ...articles.map(article => `[${article.sourceId}] (artigo ${evidencias.citeAuthors(article).parenthetical}: ${clean(article.title, 200)}) ${clean(article.abstract, 2500)}`)
  ];
  if (!sources.length) {
    // Fora da aula e sem artigo: responde com conhecimento geral, marcado sem referência.
    const general = await generalComplement({ question, context: payload.context, data: {} }, { genAI, generate });
    usage.push(...general.usage);
    if (general.text) {
      return {
        coberto: false, tipo: 'outro', resposta: 'A sua aula não fala disso e a busca de artigos não trouxe nada sobre o tema.',
        seu_erro: '', defensavel: false, troca: null, comparar: null, mecanismo: '', consequencia: '', no_paciente: '', para_nao_confundir: '', teste_rapido: '',
        alem_da_aula: general.text, semReferencia: true, buscouArtigos: true,
        modelo: general.usage[0]?.model || '', fontes: [], artigos: [], usage
      };
    }
    return {
      coberto: false,
      semFonte: true,
      mensagem: 'A sua aula não fala disso e não achei um artigo confiável agora. Tente perguntar de outro jeito ou com o nome do conceito.',
      fontes: [], artigos: [], usage
    };
  }
  // Veredito guardado pelo app para esta questão evita repetir a chamada a cada pergunta.
  const cached = payload.context?.troca && typeof payload.context.troca.defensavel === 'boolean' ? payload.context.troca : null;
  const swap = cached
    ? { defensavel: cached.defensavel, confirmada: cached.confirmada === true, motivo: field(cached.motivo, 300), oQueFaltou: field(cached.oQueFaltou, 300) }
    : await swapTest(payload.context, { genAI, generate, blindCheck: deps.blindCheck });
  if (swap?.usage) usage.push(swap.usage);
  if (swap?.usageExtra) usage.push(...swap.usageExtra);
  const swapNote = swap?.defensavel
    ? `\nRevisão independente desta questão: a alternativa que o aluno marcou TAMBÉM satisfaz o enunciado${swap.motivo ? ` (${swap.motivo})` : ''}. O enunciado está mal formulado. Não defenda o gabarito: em "resposta" diga com franqueza que o enunciado não separa as duas e qual é a diferença real entre elas; em "seu_erro" diga que o raciocínio dele cabia${swap.oQueFaltou ? ` e o que faltou no enunciado (${swap.oQueFaltou})` : ''}.`
    : '';
  const prompt = `${contextBlock(payload.context)}${swapNote}

Fontes (a questão acima e estas fontes são a base de todos os campos, menos de alem_da_aula; os artigos podem estar em inglês, responda em português):
${sources.join('\n')}

Dúvida do aluno: ${question}

Se as fontes não bastarem, marque coberto=false; fora de alem_da_aula, escreva só o que elas sustentam, sem inventar.${articles.length ? ' Ao usar um artigo, cite o id dele (a1, a2) em fontes.' : ''}`;
  const generated = await generate(genAI, {
    systemInstruction: RULES,
    generationConfig: { temperature: 0.3, responseMimeType: 'application/json', responseSchema: answerSchema }
  }, prompt);
  usage.push(usageOf(generated.result, generated.modelName));
  const data = parseJson(generated.result.response.text()) || {};
  // A aula cobre só em parte (ou o modelo precisou de conhecimento geral): busca artigos
  // e reescreve o "Além da aula" com referência. É o que o aluno não acha sozinho na aula.
  let complement = null;
  // "A aula não diz..." com coberto=true: o modelo respondeu pelo silêncio da aula. Conta como insuficiente.
  const silent = /\b(?:aula|fontes?|material|trechos?)\b[^.]{0,60}\bn[aã]o\s+(?:diz|dizem|afirma|afirmam|menciona|mencionam|traz|trazem|descreve|descrevem|explica|explicam|detalha|detalham|fala|falam|informa|informam)\b/i.test(String(data.resposta || ''));
  if (silent) data.coberto = false;
  if (!articles.length && (data.coberto === false || field(data.alem_da_aula, 700))) {
    complement = await complementWithArticles({ question, context: payload.context, data }, { genAI, generate, search: deps.search, searchPt: deps.searchPt });
    usage.push(...complement.usage);
    if (complement.articles.length) {
      articles = complement.articles;
      data.alem_da_aula = complement.text;
      data.fontes = [...(Array.isArray(data.fontes) ? data.fontes : []), ...complement.articles.map(article => article.sourceId)];
    }
    if (!articles.length && !field(data.alem_da_aula, 900)) {
      const general = await generalComplement({ question, context: payload.context, data }, { genAI, generate });
      usage.push(...general.usage);
      data.alem_da_aula = general.text;
    }
  }
  const knownIds = new Set([...excerpts.map(item => item.id), ...articles.map(article => article.sourceId)]);
  // Os modelos às vezes devolvem "[t12]" ou "[t12] Sífilis": fica só o id.
  const usedIds = [...new Set((Array.isArray(data.fontes) ? data.fontes : [])
    .map(id => (String(id || '').match(/[a-z]\d{1,4}/i) || [''])[0].toLowerCase()).filter(id => knownIds.has(id)))];
  const usedArticles = articles.filter(article => usedIds.includes(article.sourceId));
  return {
    coberto: data.coberto !== false,
    tipo: ['alternativa', 'definicao', 'porque', 'clinica', 'comparacao'].includes(data.tipo) ? data.tipo : 'outro',
    resposta: field(data.resposta, 900),
    // Só fala do erro de quem errou, e nunca antes de o aluno responder.
    seu_erro: payload.context?.answered && payload.context?.wrong ? field(data.seu_erro, 500) : '',
    defensavel: Boolean(swap?.defensavel),
    // confirmada = a conferência cega concordou: o app anula o erro e tira a questão de cena.
    troca: swap ? { defensavel: swap.defensavel, confirmada: swap.defensavel && (swap.confirmada === true), motivo: swap.motivo, oQueFaltou: swap.oQueFaltou } : null,
    comparar: normalizeComparison(data.comparar),
    alem_da_aula: field(data.alem_da_aula, 900),
    // Buscou artigos e nenhum respondeu: o complemento é conhecimento geral, e a tela avisa.
    semReferencia: Boolean(field(data.alem_da_aula, 900)) && !articles.length,
    buscouArtigos: Boolean(complement) || Boolean(payload.foraDaAula),
    modelo: generated.modelName || '',
    mecanismo: field(data.mecanismo, 600),
    consequencia: field(data.consequencia, 600),
    no_paciente: field(data.no_paciente, 400),
    para_nao_confundir: field(data.para_nao_confundir, 400),
    teste_rapido: field(data.teste_rapido, 300),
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
    modelo: generated.modelName || '',
    usage: [usageOf(generated.result, generated.modelName)]
  };
}

module.exports = {
  chunkText, stripNonText, normalizeComparison, quantize, dequantize, cosine, indexMaterial, embedQuestion, answer, checkQuickTest, swapTest,
  EMBED_MODEL, EMBED_DIMS, MAX_MATERIAL_CHARS
};
