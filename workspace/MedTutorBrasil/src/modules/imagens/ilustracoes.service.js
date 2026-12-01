// src/modules/imagens/ilustracoes.service.js
// Ilustrações anatômicas automáticas para textos sem figura.
//
// 1. O Gemini Flash-Lite lê o trecho e diz quais figuras ajudariam (no máximo
//    3 por chamada), quais estruturas cada uma precisa mostrar e como buscá-la.
// 2. O servidor busca no Wikimedia Commons (inclui as pranchas do Gray's
//    Anatomy, em domínio público) e guarda autor e licença de cada arquivo.
// 3. O Gemini Flash OLHA as candidatas (não só o nome do arquivo), dá nota a
//    cada uma e, para a melhor, escreve a legenda e traduz os rótulos.
// Sem candidata com nota suficiente, a figura não entra: imagem errada é pior
// do que nenhuma.

const https = require('https');
const crypto = require('crypto');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { runWithAiLimit } = require('../../shared/ai-limiter');
const { GENERAL_FLASH_MODELS, IMAGE_FLASH_MODELS, generateContentWithFallback } = require('../../shared/gemini-model-fallback');

const USER_AGENT = 'MedTutorBrasil/2.0 (educacao medica; ilustracoes anatomicas)';
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const THUMB_WIDTH = 960; // tamanho padrão de miniatura do Wikimedia (outros tamanhos podem ser recusados)
const DEFAULT_FIGURES = 3;
const MAX_FIGURES = 6;
const MAX_CANDIDATES = 6;
const MIN_SCORE = 7;
const MAX_IMAGE_BYTES = 3_000_000;
const TEXT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FIGURE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

function getGenAI() {
  const apiKey = process.env.GEMINI_API_KEY;
  return apiKey ? new GoogleGenerativeAI(apiKey) : null;
}

const decodeEntities = value => String(value || '')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#0?39;/g, "'");

// Texto puro de um campo do extmetadata (vem em HTML).
function plainMeta(value, max = 200) {
  return decodeEntities(String(value || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, max);
}

// Licenças que permitem exibir a imagem num app com crédito. O Commons não
// aceita NC/ND, mas a checagem protege contra metadados inesperados.
function isUsableLicense(license) {
  const value = String(license || '').toLowerCase();
  if (!value) return false;
  if (/\b(nc|nd)\b|non-?commercial|no ?deriv/.test(value)) return false;
  return /public domain|domínio público|\bpd\b|cc0|cc[- ]by|attribution|gfdl|no restrictions|free art/.test(value);
}

function normalizeKey(value) {
  return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function hashText(value) {
  return crypto.createHash('sha1').update(String(value || '')).digest('hex');
}

// Crédito pronto para exibir: autor, licença e fonte.
function formatCredit({ author, license, source = 'Wikimedia Commons' }) {
  return [author ? `Imagem: ${author}` : 'Imagem', license, source].filter(Boolean).join(' · ');
}

function parseJsonResponse(text) {
  const raw = String(text || '').replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  return JSON.parse(raw);
}

class IlustracoesService {
  constructor({ httpGet, genAIFactory } = {}) {
    this.httpGet = httpGet || ((url, options) => this.defaultHttpGet(url, options));
    this.genAIFactory = genAIFactory || getGenAI;
    this.cache = new Map();
  }

  getCached(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) { this.cache.delete(key); return null; }
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry.value;
  }

  setCached(key, value, ttl) {
    this.cache.delete(key);
    this.cache.set(key, { value, expiresAt: Date.now() + ttl });
    while (this.cache.size > MAX_CACHE_ENTRIES) this.cache.delete(this.cache.keys().next().value);
    return value;
  }

  // GET com limite de tamanho, redirecionamento e tempo máximo. Devolve
  // { status, contentType, body: Buffer } ou null em falha de rede.
  defaultHttpGet(url, { timeoutMs = 8000, maxBytes = MAX_IMAGE_BYTES, redirects = 3 } = {}) {
    return new Promise(resolve => {
      const req = https.get(url, { headers: { 'User-Agent': USER_AGENT, Accept: '*/*' }, timeout: timeoutMs }, res => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
          res.resume();
          resolve(this.defaultHttpGet(new URL(res.headers.location, url).toString(), { timeoutMs, maxBytes, redirects: redirects - 1 }));
          return;
        }
        const chunks = [];
        let size = 0;
        res.on('data', chunk => {
          size += chunk.length;
          if (size > maxBytes) { req.destroy(); resolve(null); return; }
          chunks.push(chunk);
        });
        res.on('end', () => resolve({ status: res.statusCode, contentType: String(res.headers['content-type'] || ''), body: Buffer.concat(chunks) }));
      });
      req.on('error', () => resolve(null));
      req.on('timeout', () => { req.destroy(); resolve(null); });
    });
  }

  async getJson(url) {
    const res = await this.httpGet(url, { timeoutMs: 7000, maxBytes: 2_000_000 });
    if (!res || res.status < 200 || res.status >= 300) return null;
    try { return JSON.parse(res.body.toString('utf8')); } catch (_) { return null; }
  }

  /**
   * Passo 1: decide quais figuras ajudariam a visualizar o trecho.
   */
  async planFigures(text, { subject = '', maxFigures = DEFAULT_FIGURES, existingFigures = [] } = {}) {
    const genAI = this.genAIFactory();
    if (!genAI) throw new Error('GEMINI_API_KEY não configurada no servidor.');
    const limit = Math.max(1, Math.min(MAX_FIGURES, Number(maxFigures) || DEFAULT_FIGURES));
    const existing = (Array.isArray(existingFigures) ? existingFigures : []).map(item => plainMeta(item, 160)).filter(Boolean).slice(0, 12);
    const prompt = `Você é anatomista e prepara ilustrações para um material de estudo de medicina em português.
Leia o trecho abaixo (disciplina: ${plainMeta(subject, 120) || 'Medicina'}) e decida quais figuras anatômicas mais ajudariam o aluno a VISUALIZAR o conteúdo. No máximo ${limit}.
Regras:
- Só proponha figura quando o trecho descreve estruturas anatômicas visíveis (peças, cortes, vias, relações). Para conteúdo só clínico, farmacológico ou conceitual, devolva lista vazia.
- Não repita figuras parecidas.${existing.length ? `\n- O material já tem estas figuras; não proponha nada que elas já mostrem: ${existing.join(' | ')}` : ''}
Para cada figura:
- "titulo": título curto em português
- "vista": a vista necessária (ex.: lateral, medial, corte coronal)
- "estruturas": estruturas que a figura PRECISA mostrar (português, no máximo 8)
- "buscas": 4 buscas em inglês para o Wikimedia Commons, cada uma com 2 a 5 palavras (a busca exige todas as palavras, então seja simples). Inclua uma que descreva a figura como numa legenda de atlas (ex.: "insula exposed removing opercula"). Se souber o número de uma prancha do Gray's Anatomy que sirva, inclua só "GrayNNN" como uma das buscas.
- "ancora": copie LITERALMENTE uma frase curta do trecho (até 120 caracteres) depois da qual a figura deve aparecer
Responda só JSON: {"figuras":[...]}

TRECHO:
${String(text || '').slice(0, 60000)}`;
    const generated = await generateContentWithFallback(genAI, {
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json', maxOutputTokens: 4096 }
    }, prompt, GENERAL_FLASH_MODELS, (model, payload) => runWithAiLimit(() => model.generateContent(payload)));
    const response = generated.result.response;
    let parsed;
    try { parsed = parseJsonResponse(response.text()); } catch (_) { parsed = { figuras: [] }; }
    const figures = (Array.isArray(parsed.figuras) ? parsed.figuras : []).slice(0, limit).map(item => ({
      title: plainMeta(item.titulo, 120),
      view: plainMeta(item.vista, 80),
      structures: (Array.isArray(item.estruturas) ? item.estruturas : []).map(value => plainMeta(value, 80)).filter(Boolean).slice(0, 8),
      queries: (Array.isArray(item.buscas) ? item.buscas : []).map(value => plainMeta(value, 80)).filter(Boolean).slice(0, 5),
      anchor: plainMeta(item.ancora, 200)
    })).filter(item => item.title && item.structures.length && item.queries.length);
    return { figures, model: generated.modelName, usage: response.usageMetadata || {} };
  }

  /**
   * Passo 2: candidatas no Commons, com autor e licença de cada arquivo.
   */
  async searchCommons(query, limit = 4) {
    const params = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrsearch: `${query} filetype:bitmap|drawing`,
      gsrnamespace: '6',
      gsrlimit: String(limit),
      prop: 'imageinfo',
      iiprop: 'url|extmetadata|mime',
      iiurlwidth: String(THUMB_WIDTH),
      format: 'json'
    });
    const data = await this.getJson(`${COMMONS_API}?${params}`);
    const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
    return pages.map(page => {
      const info = page.imageinfo?.[0];
      if (!info?.url) return null;
      if (!/^image\/(png|jpeg|svg\+xml|webp)$/i.test(info.mime || '')) return null; // sem GIF animado, PDF ou TIFF
      const meta = info.extmetadata || {};
      const license = plainMeta(meta.LicenseShortName?.value, 60);
      if (!isUsableLicense(license)) return null;
      const author = plainMeta(meta.Artist?.value, 160) || plainMeta(meta.Credit?.value, 160);
      const imageUrl = String(info.thumburl || info.url).split('?')[0];
      return {
        id: `wiki-${page.pageid}`,
        fileTitle: String(page.title || '').replace(/^File:/i, ''),
        description: plainMeta(meta.ImageDescription?.value, 300),
        imageUrl,
        thumbnailUrl: imageUrl,
        sourceUrl: info.descriptionurl || info.descriptionshorturl || info.url,
        author,
        license,
        licenseUrl: plainMeta(meta.LicenseUrl?.value, 200),
        attributionRequired: String(meta.AttributionRequired?.value || '') === 'true',
        query
      };
    }).filter(Boolean);
  }

  /**
   * Segunda rodada: quando nenhuma candidata serviu, o Flash-Lite vê o que foi
   * buscado e por que as imagens foram recusadas e propõe buscas novas.
   */
  async refineQueries(figure, rejected = []) {
    const genAI = this.genAIFactory();
    if (!genAI) throw new Error('GEMINI_API_KEY não configurada no servidor.');
    const prompt = `Você busca ilustrações anatômicas no Wikimedia Commons.
Figura desejada: "${figure.title}"${figure.view ? ` (vista ${figure.view})` : ''}. Precisa mostrar: ${figure.structures.join(', ')}.
Buscas já feitas, que não trouxeram imagem boa: ${figure.queries.join(' | ')}
Por que as candidatas foram recusadas: ${rejected.join(' | ') || 'sem detalhes'}
Proponha 4 buscas NOVAS em inglês, de 2 a 5 palavras cada (a busca exige todas as palavras). Prefira termos que aparecem em títulos e legendas de figuras COM RÓTULOS escritos, como "labeled", "diagram", nomes em latim das estruturas, ou "Gray's Anatomy" com o assunto. Se souber o número de outra prancha do Gray's Anatomy que sirva, inclua só "GrayNNN".
Responda só JSON: {"buscas":[...]}`;
    const generated = await generateContentWithFallback(genAI, {
      generationConfig: { temperature: 0.3, responseMimeType: 'application/json', maxOutputTokens: 1024 }
    }, prompt, GENERAL_FLASH_MODELS, (model, payload) => runWithAiLimit(() => model.generateContent(payload)));
    const response = generated.result.response;
    let parsed;
    try { parsed = parseJsonResponse(response.text()); } catch (_) { parsed = { buscas: [] }; }
    const tried = new Set(figure.queries.map(normalizeKey));
    const queries = (Array.isArray(parsed.buscas) ? parsed.buscas : [])
      .map(value => plainMeta(value, 80))
      .filter(value => value && !tried.has(normalizeKey(value)))
      .slice(0, 4);
    return { queries, usage: response.usageMetadata || {} };
  }

  async collectCandidates(figure, { exclude = new Set() } = {}) {
    const seen = new Set(exclude);
    const candidates = [];
    const results = await Promise.all(figure.queries.map(query => this.searchCommons(query, 4).catch(() => [])));
    // Intercala os resultados das buscas para não encher a lista com a primeira.
    for (let rank = 0; rank < 4; rank++) {
      for (const list of results) {
        const item = list[rank];
        if (item && !seen.has(item.imageUrl)) { seen.add(item.imageUrl); candidates.push(item); }
      }
    }
    return candidates.slice(0, MAX_CANDIDATES);
  }

  async downloadForVision(candidate) {
    const res = await this.httpGet(candidate.imageUrl, { timeoutMs: 8000, maxBytes: MAX_IMAGE_BYTES });
    if (!res || res.status !== 200) return null;
    const mimeType = res.contentType.split(';')[0].trim().toLowerCase();
    if (!/^image\/(png|jpeg|webp)$/.test(mimeType)) return null;
    return { mimeType, data: res.body.toString('base64') };
  }

  /**
   * Passo 3: o Gemini olha as candidatas, escolhe e escreve legenda e rótulos.
   */
  async judgeCandidates(figure, candidates, { contextText = '' } = {}) {
    const genAI = this.genAIFactory();
    if (!genAI) throw new Error('GEMINI_API_KEY não configurada no servidor.');
    const downloaded = await Promise.all(candidates.map(async candidate => ({ candidate, image: await this.downloadForVision(candidate) })));
    const usable = downloaded.filter(item => item.image);
    if (!usable.length) return { chosen: null, usage: {} };
    const parts = [{ text: `Você é anatomista e escolhe a ilustração de um material de estudo de medicina em português.
Figura desejada: "${figure.title}"${figure.view ? ` (vista ${figure.view})` : ''}. Precisa mostrar: ${figure.structures.join(', ')}.
Trecho que a figura ilustra: "${plainMeta(contextText, 1500)}"
Seguem ${usable.length} imagens candidatas numeradas de 0 a ${usable.length - 1}. Olhe a IMAGEM, não presuma pelo nome do arquivo.
Para cada uma dê "i", "estruturas_visiveis" (das pedidas, as que aparecem de fato), "rotulos" ("nenhum", "numeros_sem_legenda" ou o idioma dos rótulos escritos), "problemas" (curto) e "nota" de 0 a 10:
- 0 se não for anatomia humana, se for gráfico/diagrama funcional ou vista errada;
- no máximo 5 se os rótulos forem só números ou caixas sem legenda;
- 10 se mostra todas as estruturas com clareza.
Depois escolha a melhor ("escolha": número, ou -1 se nenhuma tiver nota >= ${MIN_SCORE}) e, para ela:
- "titulo": título curto em português
- "legenda": 1 ou 2 frases em português ligando a figura ao trecho, só com o que aparece na imagem
- "rotulos_pt": [{"original": "rótulo que você consegue LER na imagem", "pt": "termo da Terminologia Anatômica em português"}] (só os relevantes, no máximo 10; lista vazia se não houver rótulos legíveis)
Responda só JSON: {"avaliacoes":[...],"escolha":n,"titulo":"...","legenda":"...","rotulos_pt":[...]}` }];
    usable.forEach((item, index) => {
      parts.push({ text: `Imagem ${index}:` });
      // fileUri: imagem que o próprio Gemini busca pela URL (usado em testes).
      parts.push(item.image.fileUri ? { fileData: { mimeType: item.image.mimeType, fileUri: item.image.fileUri } } : { inlineData: item.image });
    });
    const generated = await generateContentWithFallback(genAI, {
      generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 8192 }
    }, parts, IMAGE_FLASH_MODELS, (model, payload) => runWithAiLimit(() => model.generateContent(payload)));
    const response = generated.result.response;
    let parsed;
    try { parsed = parseJsonResponse(response.text()); } catch (_) { return { chosen: null, rejected: [], usage: response.usageMetadata || {}, model: generated.modelName }; }
    const index = Number(parsed.escolha);
    const reviews = (Array.isArray(parsed.avaliacoes) ? parsed.avaliacoes : []);
    const review = reviews.find(item => Number(item.i) === index);
    if (!Number.isInteger(index) || index < 0 || index >= usable.length || Number(review?.nota) < MIN_SCORE) {
      // Resumo do que faltou em cada candidata, para a segunda rodada de busca.
      const rejected = reviews.map(item => {
        const candidate = usable[Number(item?.i)]?.candidate;
        return candidate ? `${candidate.fileTitle}: nota ${Number(item.nota) || 0}, ${plainMeta(item.problemas, 140)}` : '';
      }).filter(Boolean).slice(0, MAX_CANDIDATES);
      return { chosen: null, rejected, usage: response.usageMetadata || {}, model: generated.modelName };
    }
    const candidate = usable[index].candidate;
    return {
      chosen: {
        ...candidate,
        title: plainMeta(parsed.titulo, 120) || figure.title,
        caption: plainMeta(parsed.legenda, 400),
        labels: (Array.isArray(parsed.rotulos_pt) ? parsed.rotulos_pt : [])
          .map(item => ({ original: plainMeta(item?.original, 60), pt: plainMeta(item?.pt, 80) }))
          .filter(item => item.original && item.pt)
          .slice(0, 10),
        score: Number(review.nota) || MIN_SCORE
      },
      usage: response.usageMetadata || {},
      model: generated.modelName
    };
  }

  /**
   * Ponto de entrada: devolve as figuras escolhidas para o trecho, cada uma com
   * a frase do texto onde deve entrar e o crédito do autor.
   */
  async illustrateText(text, { subject = '', maxFigures = DEFAULT_FIGURES, existingFigures = [] } = {}) {
    const cleanText = String(text || '').trim();
    if (cleanText.length < 80) return { figures: [], usage: { inputTokens: 0, outputTokens: 0 } };
    const textKey = `text:${hashText(`${normalizeKey(subject)}|${maxFigures}|${cleanText}`)}`;
    const cached = this.getCached(textKey);
    if (cached) return cached;

    const usage = { inputTokens: 0, outputTokens: 0 };
    const addUsage = meta => {
      usage.inputTokens += Number(meta?.promptTokenCount) || 0;
      usage.outputTokens += (Number(meta?.candidatesTokenCount) || 0) + (Number(meta?.thoughtsTokenCount) || 0);
    };

    const plan = await this.planFigures(cleanText, { subject, maxFigures, existingFigures });
    addUsage(plan.usage);
    // As figuras são julgadas em paralelo (o limitador de IA controla a fila).
    const chosenList = await Promise.all(plan.figures.map(async figure => {
      // A mesma figura (mesmas estruturas e vista) serve para qualquer texto:
      // o cache evita buscar e julgar de novo.
      const figureKey = `fig:${normalizeKey(`${figure.view}|${[...figure.structures].sort().join('|')}`)}`;
      const cachedFigure = this.getCached(figureKey);
      if (cachedFigure !== null) return { figure, chosen: cachedFigure };
      try {
        const candidates = await this.collectCandidates(figure);
        if (!candidates.length) return { figure, chosen: false };
        const anchorIndex = figure.anchor ? cleanText.indexOf(figure.anchor) : -1;
        const contextText = anchorIndex >= 0 ? cleanText.slice(Math.max(0, anchorIndex - 600), anchorIndex + 600) : cleanText.slice(0, 1200);
        let judged = await this.judgeCandidates(figure, candidates, { contextText });
        addUsage(judged.usage);
        if (!judged.chosen) {
          const refined = await this.refineQueries(figure, judged.rejected || []);
          addUsage(refined.usage);
          if (refined.queries.length) {
            const exclude = new Set(candidates.map(item => item.imageUrl));
            const more = await this.collectCandidates({ ...figure, queries: refined.queries }, { exclude });
            if (more.length) {
              judged = await this.judgeCandidates(figure, more, { contextText });
              addUsage(judged.usage);
            }
          }
        }
        return { figure, chosen: this.setCached(figureKey, judged.chosen || false, FIGURE_CACHE_TTL_MS) };
      } catch (error) {
        console.warn('[Ilustrações] Figura ignorada:', figure.title, error?.message || error);
        return { figure, chosen: false };
      }
    }));
    const usedUrls = new Set();
    const figures = [];
    for (const { figure, chosen } of chosenList) {
      if (!chosen || usedUrls.has(chosen.imageUrl)) continue;
      usedUrls.add(chosen.imageUrl);
      figures.push({
        ...chosen,
        anchor: figure.anchor,
        structures: figure.structures,
        sectionKeywords: [figure.title, ...figure.structures],
        modality: 'Ilustração anatômica',
        source: 'Wikimedia Commons',
        credit: formatCredit(chosen),
        origin: 'atlas_aberto'
      });
    }
    return this.setCached(textKey, { figures, usage }, TEXT_CACHE_TTL_MS);
  }
}

const ilustracoesService = new IlustracoesService();
module.exports = ilustracoesService;
module.exports.IlustracoesService = IlustracoesService;
module.exports.isUsableLicense = isUsableLicense;
module.exports.formatCredit = formatCredit;
module.exports.plainMeta = plainMeta;
