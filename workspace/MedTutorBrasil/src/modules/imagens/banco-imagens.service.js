// Banco de fotos clínicas compartilhado (teste de 08/12/2026).
//
// Quando a figura do material não serve à questão (slide de texto, outro
// assunto, outra alternativa, 👎 da turma), o app pede uma foto clínica para o
// assunto. O banco responde na hora se já tem uma (leitura no Firestore, sem
// IA). Se não tem, o servidor busca uma vez, em segundo plano e uma busca por
// vez (o Wikimedia limita pedidos):
//   1. o modelo barato (cadeia "figure") escreve buscas curtas em inglês;
//   2. Wikimedia Commons e Open-i (PubMed Central), só licenças que permitem
//      uso num app pago: domínio público, CC0, CC BY e CC BY-SA;
//   3. o mesmo modelo olha até 6 candidatas, dá nota e escreve as legendas
//      (antes de responder, sem o diagnóstico; depois, a descrição completa);
//   4. nota 8 ou mais: cópia no Storage do app e registro no banco.
// Uma busca sem resultado fica marcada por 30 dias para não gastar de novo.

const crypto = require('crypto');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { runWithAiLimit } = require('../../shared/ai-limiter');
const { generateContentWithFallback, modelChain } = require('../../shared/gemini-model-fallback');
const { getFirebaseApp, getFirebaseFirestore } = require('../../shared/firebase-admin');
const { formatCredit } = require('./ilustracoes.service');

const BANK = 'banco_imagens';
const ATTEMPTS = 'banco_imagens_buscas';
const MIN_SCORE = 8;
const RETRY_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
const USER_AGENT = 'MedTutorBrasil/1.0 (educational medical study app; clinical image search)';
const FREE_LICENSE = /^(public domain|domínio público|pd\b|pd-|cc0|cc[- ]?by(-sa)?(\s|$|-[0-9]))/i;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const plain = value => String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

function bankKey(value) {
  return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

function isFreeLicense(license) {
  const text = String(license || '').trim();
  return FREE_LICENSE.test(text) && !/\b(nc|nd)\b|noncommercial|no derivatives/i.test(text);
}

function bankImageFromDoc(id, data = {}) {
  return {
    id: `banco-${id}`,
    bankId: id,
    origin: 'banco_imagens',
    imageUrl: data.imageUrl,
    thumbnailUrl: data.imageUrl,
    title: data.title || '',
    source: data.source || 'Wikimedia Commons',
    author: data.author || '',
    license: data.license || '',
    licenseUrl: data.licenseUrl || '',
    credit: formatCredit({ author: data.author, license: data.license }),
    sourceUrl: data.sourceUrl || '',
    caption: data.verso || '',
    frontCaption: data.frente || ''
  };
}

// A melhor imagem do banco para o assunto: maior nota, sem bloqueio da turma.
function pickBest(docs) {
  return docs.filter(doc => doc.data && doc.data.blocked !== true && Number(doc.data.nota) >= MIN_SCORE && doc.data.imageUrl)
    .sort((a, b) => (Number(b.data.nota) || 0) - (Number(a.data.nota) || 0) || String(a.data.createdAt).localeCompare(String(b.data.createdAt)))[0] || null;
}

class BancoImagensService {
  constructor() {
    this.queue = [];
    this.pending = new Set();
    this.running = false;
  }

  db() { return getFirebaseFirestore(); }

  async lookup(key) {
    const snap = await this.db().collection(BANK).where('key', '==', key).limit(20).get();
    const best = pickBest(snap.docs.map(doc => ({ id: doc.id, data: doc.data() || {} })));
    return best ? bankImageFromDoc(best.id, best.data) : null;
  }

  // Resposta imediata para o app: imagem pronta, busca em andamento ou nada.
  async request({ key: rawKey, question, answer, discipline }) {
    const key = bankKey(rawKey);
    if (key.length < 3) { const error = new Error('Assunto da questão ausente.'); error.statusCode = 400; throw error; }
    const image = await this.lookup(key);
    if (image) return { status: 'pronta', key, image };
    if (this.pending.has(key)) return { status: 'buscando', key };
    const attempt = await this.db().collection(ATTEMPTS).doc(key).get();
    const triedAt = Date.parse(attempt.exists ? attempt.get('triedAt') : '') || 0;
    if (attempt.exists && attempt.get('status') === 'sem_imagem' && Date.now() - triedAt < RETRY_AFTER_MS) return { status: 'sem_imagem', key };
    this.pending.add(key);
    this.queue.push({ key, topic: plain(rawKey).slice(0, 160), question: plain(question).slice(0, 800), answer: plain(answer).slice(0, 300), discipline: plain(discipline).slice(0, 160) });
    this.runQueue();
    return { status: 'buscando', key };
  }

  async runQueue() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        const job = this.queue.shift();
        try {
          await this.searchAndStore(job);
        } catch (error) {
          console.warn(`[Banco de imagens] Busca de "${job.key}" falhou:`, error?.message || error);
        } finally {
          this.pending.delete(job.key);
        }
      }
    } finally {
      this.running = false;
    }
  }

  async http(url, { binary = false } = {}) {
    for (let attempt = 0; attempt < 3; attempt++) {
      let response;
      try {
        response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(20000) });
      } catch (error) {
        if (attempt === 2) throw error;
        await sleep(3000);
        continue;
      }
      if (response.status === 429) {
        await sleep(Math.min(30, Number(response.headers.get('retry-after')) || 10) * 1000 + 500);
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (!binary) return response.json();
      return { mimeType: String(response.headers.get('content-type') || '').split(';')[0], data: Buffer.from(await response.arrayBuffer()) };
    }
    throw new Error('Limite de pedidos da fonte de imagens.');
  }

  async searchCommons(term) {
    const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(`${term} filetype:bitmap`)}&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=960&iiextmetadatafilter=LicenseShortName|LicenseUrl|Artist|ImageDescription&format=json`;
    const data = await this.http(url);
    return Object.values(data?.query?.pages || {}).map(page => {
      const info = page.imageinfo?.[0] || {};
      const meta = info.extmetadata || {};
      return {
        title: String(page.title || '').replace(/^File:/i, '').replace(/_/g, ' ').replace(/\.[a-z0-9]+$/i, ''),
        thumbUrl: info.thumburl || info.url,
        sourceUrl: info.descriptionurl || '',
        source: 'Wikimedia Commons',
        license: plain(meta.LicenseShortName?.value).slice(0, 60),
        licenseUrl: plain(meta.LicenseUrl?.value).slice(0, 200),
        author: plain(meta.Artist?.value).slice(0, 160),
        description: plain(meta.ImageDescription?.value).slice(0, 200)
      };
    }).filter(candidate => candidate.thumbUrl && isFreeLicense(candidate.license));
  }

  async searchOpenI(term) {
    const data = await this.http(`https://openi.nlm.nih.gov/api/search?query=${encodeURIComponent(term)}&m=1&n=6&it=ph`);
    const out = [];
    for (const item of data?.list || []) {
      if (!item.pmcid || !item.imgLarge) continue;
      let license = '';
      try {
        const europe = await this.http(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=PMCID:${encodeURIComponent(item.pmcid)}&resultType=core&format=json`);
        license = String(europe?.resultList?.result?.[0]?.license || '');
      } catch (_) { /* sem licença conhecida, fica de fora */ }
      if (!/^(cc0|cc[- ]by(-sa)?)$/i.test(license)) continue;
      out.push({
        title: plain(item.title).slice(0, 200),
        thumbUrl: `https://openi.nlm.nih.gov${item.imgLarge}`,
        sourceUrl: `https://www.ncbi.nlm.nih.gov/pmc/articles/${item.pmcid}/`,
        source: `${plain(item.journal_title) || 'PubMed Central'} (PubMed Central)`,
        license: license.toUpperCase(),
        licenseUrl: '',
        author: plain(item.authors).slice(0, 160),
        description: plain(item.image?.caption).slice(0, 200)
      });
    }
    return out;
  }

  async ask(parts, maxOutputTokens) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY não configurada no servidor.');
    const generated = await generateContentWithFallback(new GoogleGenerativeAI(apiKey),
      { generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens } },
      parts, modelChain('figure'), (model, payload) => runWithAiLimit(() => model.generateContent(payload)));
    const usage = generated.result.response.usageMetadata || {};
    console.log(`[Banco de imagens] ${generated.modelName}: ${usage.promptTokenCount || 0} in / ${(usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0)} out`);
    return JSON.parse(generated.result.response.text().replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim());
  }

  async searchAndStore(job) {
    const markAttempt = status => this.db().collection(ATTEMPTS).doc(job.key)
      .set({ key: job.key, topic: job.topic, status, triedAt: new Date().toISOString() });
    const plan = await this.ask([{ text: `Questão de medicina: ${job.question}
Resposta: ${job.answer}
Assunto: ${job.topic}${job.discipline ? ` (${job.discipline})` : ''}
Queremos uma FOTO CLÍNICA que ajude o aluno a raciocinar sobre este assunto, de banco aberto (Wikimedia Commons, PubMed Central). Só peça microscopia ou exame de imagem se a pergunta for sobre esse exame.
Dê 2 buscas curtas em inglês (2 a 4 palavras, como em títulos de arquivos médicos), "termo_simples" (o nome da doença ou estrutura em inglês, 1 a 3 palavras) e, em português, o achado que a foto deve mostrar.
JSON: {"buscas":["...","..."],"termo_simples":"...","achado":"..."}` }], 300);
    const terms = [...(Array.isArray(plan?.buscas) ? plan.buscas.slice(0, 2) : []), plan?.termo_simples]
      .map(term => plain(term).slice(0, 60)).filter(Boolean);
    let candidates = [];
    for (const term of terms) {
      try { candidates.push(...await this.searchCommons(term)); } catch (error) { console.warn('[Banco de imagens] Commons:', error.message); }
      await sleep(1500);
      if (candidates.length >= 8) break;
    }
    try { candidates.push(...await this.searchOpenI(terms[0] || job.topic)); } catch (error) { console.warn('[Banco de imagens] Open-i:', error.message); }
    const seen = new Set();
    candidates = candidates.filter(candidate => !seen.has(candidate.thumbUrl) && seen.add(candidate.thumbUrl)).slice(0, 8);
    const downloaded = [];
    for (const candidate of candidates) {
      if (downloaded.length >= 6) break;
      try {
        const file = await this.http(candidate.thumbUrl, { binary: true });
        if (/^image\/(jpeg|png|webp)$/.test(file.mimeType) && file.data.length < 1_500_000) downloaded.push({ candidate, file });
      } catch (_) { /* candidata indisponível */ }
      await sleep(400);
    }
    if (!downloaded.length) { await markAttempt('sem_imagem'); return null; }
    const parts = [{ text: `Questão: ${job.question}
Resposta correta: ${job.answer}
Achado procurado: ${plain(plan?.achado).slice(0, 300)}
Abaixo há ${downloaded.length} imagens candidatas, numeradas de 0 a ${downloaded.length - 1} na ordem. Escolha a que MELHOR mostra o achado de forma clara e típica, como num atlas. Para pergunta clínica, prefira foto clínica a lâmina. Recuse imagens com texto ou rótulo que diga a resposta, montagens confusas, gráficos, esquemas de texto ou de outro assunto.
Escreva duas legendas em português: "frente" (antes de responder: o que observar, SEM dizer o diagnóstico nem a resposta, até 25 palavras) e "verso" (depois: descrição completa dos achados e por que são típicos, até 50 palavras).
JSON: {"escolhida": número ou null, "nota": 0 a 10, "frente":"...","verso":"...","motivo":"..."}` }];
    downloaded.forEach((entry, index) => {
      parts.push({ text: `Imagem ${index}:` });
      parts.push({ inlineData: { mimeType: entry.file.mimeType, data: entry.file.data.toString('base64') } });
    });
    const verdict = await this.ask(parts, 900);
    const chosen = Number.isInteger(verdict?.escolhida) ? downloaded[verdict.escolhida] : null;
    const score = Number(verdict?.nota) || 0;
    if (!chosen || score < MIN_SCORE) { await markAttempt('sem_imagem'); return null; }
    const id = `${job.key}--${crypto.createHash('sha1').update(chosen.candidate.thumbUrl).digest('hex').slice(0, 10)}`;
    const imageUrl = await this.storeCopy(id, chosen.file).catch(error => {
      console.warn('[Banco de imagens] Cópia no Storage falhou; fica o link da fonte:', error.message);
      return chosen.candidate.thumbUrl;
    });
    const doc = {
      key: job.key,
      topic: job.topic,
      discipline: job.discipline,
      imageUrl,
      originalUrl: chosen.candidate.thumbUrl,
      title: chosen.candidate.title,
      source: chosen.candidate.source,
      sourceUrl: chosen.candidate.sourceUrl,
      author: chosen.candidate.author,
      license: chosen.candidate.license,
      licenseUrl: chosen.candidate.licenseUrl,
      frente: plain(verdict.frente).slice(0, 300),
      verso: plain(verdict.verso).slice(0, 600),
      nota: score,
      achado: plain(plan?.achado).slice(0, 300),
      blocked: false,
      createdAt: new Date().toISOString()
    };
    await this.db().collection(BANK).doc(id).set(doc);
    await markAttempt('ok');
    return bankImageFromDoc(id, doc);
  }

  // Cópia no Storage com link permanente (token de download do Firebase), para
  // a foto não sumir se a fonte mudar.
  async storeCopy(id, file) {
    const { getStorage } = require('firebase-admin/storage');
    const bucketName = String(process.env.FIREBASE_STORAGE_BUCKET || 'cobra-ai-6549d.firebasestorage.app').trim();
    const extension = file.mimeType === 'image/png' ? 'png' : (file.mimeType === 'image/webp' ? 'webp' : 'jpg');
    const path = `banco_imagens/${id}.${extension}`;
    const token = crypto.randomUUID();
    await getStorage(getFirebaseApp()).bucket(bucketName).file(path).save(file.data, {
      contentType: file.mimeType,
      metadata: { cacheControl: 'public, max-age=31536000', metadata: { firebaseStorageDownloadTokens: token } }
    });
    return `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
  }

  // 👎 da turma numa foto do banco: ela deixa de ser usada para o assunto.
  async block(bankId) {
    const id = String(bankId || '').trim();
    if (!/^[a-z0-9-]{3,120}$/.test(id)) return false;
    await this.db().collection(BANK).doc(id).set({ blocked: true, blockedAt: new Date().toISOString() }, { merge: true });
    return true;
  }
}

const instance = new BancoImagensService();
module.exports = instance;
module.exports.BancoImagensService = BancoImagensService;
module.exports.bankKey = bankKey;
module.exports.isFreeLicense = isFreeLicense;
module.exports.pickBest = pickBest;
module.exports.bankImageFromDoc = bankImageFromDoc;
module.exports.MIN_SCORE = MIN_SCORE;
