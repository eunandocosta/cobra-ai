'use strict';

// Catálogo único de conceitos (banco de questões compartilhado, etapa 1, 2026-12-10).
//
// Conceito vale em qualquer faculdade: "Imunoglobulinas" é o mesmo conceito em
// todas, e "IgA" é um subconceito dele. O catálogo tem os três níveis que o mapa
// da aula já usa:
//   conceito    = bloco do quadro ("Imunoglobulinas")
//   subconceito = linha do quadro ("IgA")
//   ponto       = fato da aula ("IgA secretora predomina nas mucosas")
// A disciplina é só uma etiqueta. Cada aluno continua com o próprio mapa; o que
// muda é que cada parte do mapa ganha o id do catálogo, para que as questões de
// colegas sobre o mesmo assunto caiam na mesma chave do banco.
//
// Como liga, do mais barato ao mais caro:
//   1. texto igual a um já ligado: leitura de catalogo_ligacoes, sem IA;
//   2. embedding (gemini-embedding-001, 256 dimensões) acha no catálogo os até 3
//      candidatos mais parecidos (0,90 ou mais); sem candidato, vira entrada nova;
//   3. o modelo barato (cadeia "figure": Luna ou Flash-Lite) escolhe entre os
//      candidatos ou diz que é outro, em poucos pedidos por mapa.
// O embedding sozinho não basta para ligar: no teste de 10/12/2026, IgA × IgM
// deram 0,945 e erisipela × celulite 0,947, acima de pares que são o mesmo
// conceito (0,943). O modelo barato acertou os 13 pares, inclusive "a cada 21
// dias" × "a cada 28 dias" (0,984 no embedding).
// Falhas nunca atrapalham o aluno: o mapa dele segue igual, só sem ligação.

const crypto = require('crypto');

const CATALOG = 'catalogo_conceitos';
const LINKS = 'catalogo_ligacoes';
const LEVELS = ['conceito', 'subconceito', 'ponto'];
const EMBED_MODEL = 'gemini-embedding-001';
const EMBED_DIMS = 256;
const LOW = Number(process.env.CATALOG_LINK_LOW) || 0.90;
const MAX_CANDIDATES = 3;
const CACHE_MS = 10 * 60 * 1000;
const JUDGE_CHUNK = 30;

const clean = (value, max = 400) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
const normalize = value => clean(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();
const sha = value => crypto.createHash('sha1').update(String(value)).digest('hex').slice(0, 24);

function cosine(a, b) {
  let dot = 0; let x = 0; let y = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) { dot += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return x && y ? dot / Math.sqrt(x * y) : 0;
}

/**
 * Lista o que ligar de um mapa: blocos, linhas do quadro e pontos.
 * key é a chave do próprio mapa ("b:b1", "c:b1c2", "p:p3"), a mesma que o Tutor usa
 * para conceitos e pontos; parentKey diz a quem a parte pertence.
 */
function mapEntries(map = {}) {
  const theme = clean(map.theme, 140);
  const entries = [];
  const conceptBlock = new Map();
  (Array.isArray(map.blocks) ? map.blocks : []).forEach(block => {
    const blockName = clean(block?.name, 120);
    if (!block?.id || !blockName) return;
    entries.push({ key: `b:${block.id}`, level: 'conceito', name: blockName, text: theme ? `${blockName} (${theme})` : blockName });
    (Array.isArray(block.concepts) ? block.concepts : []).forEach(concept => {
      const name = clean(concept?.name, 120);
      if (!concept?.id || !name) return;
      conceptBlock.set(concept.id, blockName);
      entries.push({ key: `c:${concept.id}`, level: 'subconceito', name, text: `${name} (${blockName})`, parentKey: `b:${block.id}` });
    });
  });
  (Array.isArray(map.points) ? map.points : []).forEach(point => {
    const statement = clean(point?.statement, 400);
    if (!point?.id || statement.length < 25) return;
    entries.push({ key: `p:${point.id}`, level: 'ponto', name: statement, text: statement, parentKey: point.conceptId ? `c:${point.conceptId}` : '' });
  });
  return entries;
}

// Id do documento de ligação: o mesmo texto (com o tema da aula, para blocos de
// nome genérico como "Classificação"), no mesmo nível e com o mesmo pai, cai
// sempre no mesmo id.
function linkDocId(entry, parentId = '') {
  return `${entry.level}_${sha(`${normalize(entry.text)}|${parentId}`)}`;
}

/**
 * Plano da rodada (linhas do Conceito por conceito) no formato de mapa, para
 * ligar ao catálogo na hora de gerar. Devolve { map, keyOf(entry) }.
 */
function planAsMap(plan = [], theme = '') {
  const blocks = new Map();
  const points = [];
  plan.forEach(entry => {
    const blockName = clean(entry?.blockName, 120);
    const isPoint = entry?.direction === 'ponto' && entry.pointId;
    const hasConcept = entry?.conceptId && !(isPoint && entry.conceptId === entry.pointId) && clean(entry.conceptName, 120);
    if (hasConcept && blockName) {
      const blockId = `pb${sha(normalize(blockName)).slice(0, 8)}`;
      if (!blocks.has(blockId)) blocks.set(blockId, { id: blockId, name: blockName, concepts: [] });
      const block = blocks.get(blockId);
      if (!block.concepts.some(concept => concept.id === entry.conceptId)) block.concepts.push({ id: entry.conceptId, name: clean(entry.conceptName, 120) });
    }
    if (isPoint && !points.some(point => point.id === entry.pointId)) {
      points.push({ id: entry.pointId, statement: clean(entry.statement, 400), conceptId: hasConcept && blockName ? entry.conceptId : '' });
    }
  });
  const keyOf = entry => (entry?.direction === 'ponto' && entry.pointId ? `p:${entry.pointId}` : `c:${entry?.conceptId || ''}`);
  return { map: { theme: clean(theme, 140), blocks: [...blocks.values()], points }, keyOf };
}

function createCatalog(deps = {}) {
  const { getDb, embed, judge, now = () => Date.now(), log = console } = deps;
  const indexes = new Map(); // nível → { at, entries: [{ id, parentId, vector, name }] }

  async function loadIndex(level) {
    const cached = indexes.get(level);
    if (cached && now() - cached.at < CACHE_MS) return cached.entries;
    const snapshot = await getDb().collection(CATALOG).where('level', '==', level).get();
    const entries = snapshot.docs.map(doc => {
      const data = doc.data() || {};
      return { id: doc.id, parentId: data.parentId || '', name: data.text || data.name || '', vector: Array.isArray(data.vector) ? data.vector : [] };
    }).filter(entry => entry.vector.length);
    indexes.set(level, { at: now(), entries });
    return entries;
  }

  // Ponto com subconceito se compara só com os pontos dele; ponto solto, com todos.
  // O índice fica na memória do servidor (256 números por entrada). Com dezenas
  // de milhares de pontos, trocar pela busca vetorial do Firestore (findNearest).
  function candidatesFor(entry, parentId, index) {
    return entry.level === 'ponto' && parentId ? index.filter(candidate => candidate.parentId === parentId) : index;
  }

  // Para cada item, o modelo escolhe um dos candidatos (1 a 3) ou 0 (é outro).
  // Se a conferência falhar, nada é ligado por semelhança: vira entrada nova,
  // porque ligar errado (IgA com IgM) é pior que duplicar.
  async function judgeItems(items) {
    const choices = [];
    for (let i = 0; i < items.length; i += JUDGE_CHUNK) {
      const chunk = items.slice(i, i + JUDGE_CHUNK);
      let answers = [];
      try {
        answers = typeof judge === 'function'
          ? await judge(chunk.map(item => ({ level: item.entry.level, text: item.entry.text, candidates: item.candidates.map(candidate => candidate.name) })))
          : [];
      } catch (error) {
        log.warn?.('[Catálogo] Conferência indisponível; as partes viram entradas novas.', String(error?.message || error).slice(0, 200));
      }
      chunk.forEach((item, k) => {
        const choice = Number(answers?.[k]);
        choices.push(Number.isInteger(choice) && choice >= 1 && choice <= item.candidates.length ? item.candidates[choice - 1] : null);
      });
    }
    return choices;
  }

  /**
   * Liga as partes de um mapa ao catálogo. Devolve { links: { "b:b1": id, ... }, stats }.
   * subject (opcional) vira etiqueta de disciplina nas entradas.
   */
  async function linkMap(map = {}, { subject = '' } = {}) {
    const db = getDb();
    const entries = mapEntries(map);
    const links = {};
    const stats = { exact: 0, embedded: 0, judged: 0, created: 0 };
    const discipline = clean(subject, 120);
    for (const level of LEVELS) {
      const levelEntries = entries.filter(entry => entry.level === level);
      if (!levelEntries.length) continue;
      const parentOf = entry => (entry.parentKey ? links[entry.parentKey] || '' : '');
      // 1. Texto já ligado antes.
      const linkRefs = levelEntries.map(entry => db.collection(LINKS).doc(linkDocId(entry, parentOf(entry))));
      const linkDocs = await db.getAll(...linkRefs);
      const pending = [];
      levelEntries.forEach((entry, index) => {
        const id = linkDocs[index]?.exists ? linkDocs[index].get('catalogId') : '';
        if (id) { links[entry.key] = id; stats.exact += 1; } else pending.push({ entry, ref: linkRefs[index] });
      });
      if (!pending.length) continue;
      // 2. Embedding contra o catálogo do nível.
      const vectors = await embed(pending.map(item => item.entry.text));
      const index = await loadIndex(level);
      const toJudge = [];
      const decided = [];
      pending.forEach((item, i) => {
        const vector = vectors[i] || [];
        const parentId = parentOf(item.entry);
        const candidates = candidatesFor(item.entry, parentId, index)
          .map(candidate => ({ ...candidate, similarity: cosine(vector, candidate.vector) }))
          .filter(candidate => candidate.similarity >= LOW)
          .sort((a, b) => b.similarity - a.similarity)
          .slice(0, MAX_CANDIDATES);
        const pair = { ...item, vector, parentId, candidates };
        if (candidates.length) toJudge.push(pair); else decided.push({ ...pair, match: null });
      });
      // 3. O modelo barato escolhe entre os candidatos.
      const choices = await judgeItems(toJudge);
      toJudge.forEach((pair, i) => { decided.push({ ...pair, match: choices[i] }); stats.judged += 1; });
      const batch = db.batch();
      decided.forEach(pair => {
        let catalogId;
        if (pair.match) {
          catalogId = pair.match.id;
          stats.embedded += 1;
          if (discipline) batch.set(db.collection(CATALOG).doc(catalogId), { disciplines: deps.arrayUnion ? deps.arrayUnion(discipline) : [discipline] }, { merge: true });
        } else {
          const ref = db.collection(CATALOG).doc();
          catalogId = ref.id;
          stats.created += 1;
          const record = { level, name: pair.entry.name, text: pair.entry.text, normName: normalize(pair.entry.name), parentId: pair.parentId || '', vector: pair.vector, disciplines: discipline ? [discipline] : [], createdAt: new Date(now()).toISOString() };
          batch.set(ref, record);
          index.push({ id: catalogId, parentId: record.parentId, name: record.text, vector: record.vector });
        }
        links[pair.entry.key] = catalogId;
        batch.set(pair.ref, { catalogId, level, text: clean(pair.entry.text, 400), parentId: pair.parentId || '' });
      });
      await batch.commit();
    }
    return { links, stats };
  }

  // Uma ligação por vez no servidor: o mapa recém-montado (em segundo plano) e
  // a primeira rodada logo em seguida não criam o mesmo conceito duas vezes.
  let queue = Promise.resolve();
  function linkMapQueued(map, options) {
    const run = queue.then(() => linkMap(map, options));
    queue = run.catch(() => {});
    return run;
  }

  return { linkMap: linkMapQueued, loadIndex, _indexes: indexes };
}

module.exports = { createCatalog, mapEntries, planAsMap, linkDocId, cosine, normalize, CATALOG, LINKS, EMBED_MODEL, EMBED_DIMS, LOW };
