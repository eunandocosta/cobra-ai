'use strict';

// Banco de questões compartilhado, etapa 2 (2026-12-10).
//
// Antes de chamar a IA no Conceito por conceito, cada linha do plano procura no
// banco uma questão do mesmo conceito do catálogo, mesmo sentido, degrau e
// estilo, que o aluno nunca viu e que a aula DELE sustenta (âncoras). O que o
// banco cobre não vai para a IA; o resto é gerado. O aluno recebe sempre a
// quantidade de linhas do plano: o banco só decide de onde vem cada questão.
//
// Regras (proposta aprovada pelo Fernando):
//   - testada (5 alunos diferentes responderam, acerto entre 20% e 95%) vem
//     antes de candidata; candidata é no máximo 1 em cada 5 linhas do pedido;
//   - gêmeas: mesma resposta normalizada, mesmo degrau e 70% das palavras do
//     enunciado em comum (ou embedding 0,92+). Nunca se só uma tem NÃO/EXCETO.
//     Gêmea não é gravada de novo: entra no "já vi" do aluno;
//   - cota: até 8 grupos por chave; com a cota cheia, a questão nova não fica
//     no banco (mas o aluno recebe do mesmo jeito);
//   - pedido pessoal (instrução escrita, estilo do professor, artigos) não
//     entra no banco nem recebe do banco.
// Nada aqui chama IA além do embedding do enunciado das questões novas.

const crypto = require('crypto');
const { anchorsMatch, lessonIndex, words, STOPWORDS } = require('./anchors');
const { planAsMap, cosine } = require('./concept-catalog');

const BANK = 'banco_questoes_global';
const QUOTA = 8;
const CANDIDATE_SHARE = 5;
const TESTED_MIN_STUDENTS = 5;
const TESTED_MIN_RATE = 0.2;
const TESTED_MAX_RATE = 0.95;
const TWIN_WORDS = 0.7;
const TWIN_VECTOR = 0.92;
const MAX_SEEN = 5000;
const MAX_VOTERS = 300;
const MAX_ITEM_JSON = 20000;
const NEGATION = /\b(nao|exceto|incorreta|incorreto|falsa|falso|errada|errado)\b/;

// Campos que dependem do aluno ou da aula dele: nunca vão para o banco.
const PERSONAL_FIELDS = ['id', 'conceptMapId', 'conceptId', 'conceptName', 'conceptBlock', 'conceptPointId', 'conceptDimension',
  'medicalImage', 'medicalImages', 'imageOrigin', 'pagina_origem_pdf', 'requer_imagem', 'srs', 'quizStats', 'writtenAnswers',
  'userNote', 'userNoteUpdatedAt', 'sourceMaterialId', 'slideName', 'materialName', 'subject', 'topic', 'disease', 'doenca',
  'sourceQuestionText', 'sourceQuestionIndex', '__quizGenerationDiagnostics', 'bankId', 'bankStatus', 'bankStudents', 'bankServed'];

const hashUid = uid => crypto.createHash('sha256').update(`banco-questoes:${uid}`).digest('hex').slice(0, 20);
const plain = value => words(value).filter(word => !STOPWORDS.has(word));
const normalizedAnswer = value => words(value).join(' ');

function overlap(a = [], b = []) {
  const left = new Set(a); const right = new Set(b);
  if (!left.size || !right.size) return 0;
  let common = 0;
  left.forEach(word => { if (right.has(word)) common += 1; });
  return common / Math.min(left.size, right.size);
}

function styleOf(payload = {}) {
  return ['enare', 'enamed'].includes(payload.examStyle) ? 'enare' : 'padrao';
}

// Chave do banco: conceito do catálogo + sentido + tipo de ponto + degrau + estilo.
function bankKey(catalogId, { direction = '', pointType = '', step = 1 } = {}, style = 'padrao') {
  return catalogId ? `${catalogId}|${direction}|${direction === 'ponto' ? pointType || 'definicao' : ''}|s${Number(step) || 1}|${style}` : '';
}

function itemAnswer(item = {}) {
  return String(item.correctAnswerText || item.answer || item.resposta_correta || '');
}

function itemQuestion(item = {}) {
  return String(item.question || item.pergunta || '');
}

/** Gêmeas: quase o mesmo enunciado e a mesma resposta. */
function isTwin(a = {}, b = {}) {
  if (!a.normAnswer || a.normAnswer !== b.normAnswer) return false;
  if (Number(a.step) !== Number(b.step)) return false;
  if (Boolean(a.negated) !== Boolean(b.negated)) return false;
  if (overlap(a.stemWords, b.stemWords) >= TWIN_WORDS) return true;
  return Array.isArray(a.stemVector) && Array.isArray(b.stemVector) && a.stemVector.length && b.stemVector.length
    && cosine(a.stemVector, b.stemVector) >= TWIN_VECTOR;
}

function bankRecord(item, { key, catalogId, style, authorHash, now }) {
  const clean = { ...item };
  PERSONAL_FIELDS.forEach(field => { delete clean[field]; });
  const json = JSON.stringify(clean);
  if (json.length > MAX_ITEM_JSON) return null;
  const question = itemQuestion(item);
  return {
    key,
    catalogId,
    style,
    step: Number(item.conceptStep) || 1,
    direction: String(item.conceptDirection || ''),
    status: 'candidata',
    item: json,
    anchors: item.bankAnchors,
    normAnswer: normalizedAnswer(itemAnswer(item)),
    stemWords: [...new Set(plain(question))].slice(0, 60),
    negated: NEGATION.test(words(question).join(' ')),
    students: 0,
    correct: 0,
    answeredBy: {},
    authorHash,
    createdAt: new Date(now()).toISOString()
  };
}

function createQuestionBank(deps = {}) {
  const { getDb, catalog, embed, now = () => Date.now(), log = console } = deps;

  function seenRef(uid) {
    return getDb().collection('users').doc(uid).collection('banco').doc('vistas');
  }

  async function loadSeen(uid) {
    const snapshot = await seenRef(uid).get();
    const groups = snapshot.exists && Array.isArray(snapshot.get('groups')) ? snapshot.get('groups') : [];
    return new Set(groups.map(String));
  }

  async function addSeen(uid, groups) {
    const list = [...new Set(groups.filter(Boolean).map(String))];
    if (!list.length) return;
    const ref = seenRef(uid);
    const snapshot = await ref.get();
    const current = snapshot.exists && Array.isArray(snapshot.get('groups')) ? snapshot.get('groups') : [];
    const merged = [...new Set([...current, ...list])].slice(-MAX_SEEN);
    await ref.set({ groups: merged, updatedAt: new Date(now()).toISOString() });
  }

  /**
   * Quem pode usar o banco: Conceito por conceito, sem pedido pessoal.
   */
  function eligible(payload = {}, uid = '') {
    if (process.env.QUESTION_BANK_DISABLED === '1' || !uid) return false;
    if (payload.generationMode !== 'concepts') return false;
    if (payload.examStyle === 'professor' || payload.conceptExternalEvidence === true) return false;
    if (String(payload.customInstructions || '').trim()) return false;
    return Array.isArray(payload.conceptPlan) && payload.conceptPlan.length > 0;
  }

  /**
   * Procura no banco as linhas do plano. Devolve { served: [{ index, item }], remaining, context }.
   * plan já vem limpo (sanitizePlanEntry). fieldsFor(entry) devolve os campos do
   * conceito do PRÓPRIO aluno, para a questão entrar no mapa e no Tutor dele.
   */
  async function prepare(payload, uid, plan, { materialText = '', fieldsFor = () => ({}) } = {}) {
    const style = styleOf(payload);
    const { map, keyOf } = planAsMap(plan, payload.conceptTheme || '');
    const { links } = await catalog.linkMap(map, { subject: payload.targetSubject || payload.subject || '' });
    const keys = plan.map(entry => bankKey(links[keyOf(entry)], { direction: entry.direction, pointType: entry.pointType, step: entry.step }, style));
    const distinct = [...new Set(keys.filter(Boolean))];
    const db = getDb();
    const [seen, ...snapshots] = await Promise.all([
      loadSeen(uid),
      ...distinct.map(key => db.collection(BANK).where('key', '==', key).limit(60).get())
    ]);
    const docsByKey = new Map(distinct.map((key, i) => [key, snapshots[i].docs.map(doc => ({ id: doc.id, ...doc.data() }))]));
    const lesson = lessonIndex(materialText);
    const maxCandidates = Math.floor(plan.length / CANDIDATE_SHARE);
    let candidates = 0;
    const taken = new Set();
    const served = [];
    plan.forEach((entry, index) => {
      const key = keys[index];
      if (!key) return;
      const usable = (docsByKey.get(key) || []).filter(doc => {
        const group = String(doc.groupId || doc.id);
        return ['testada', 'candidata'].includes(doc.status) && !seen.has(group) && !taken.has(group) && anchorsMatch(doc.anchors, lesson);
      });
      const pick = usable.find(doc => doc.status === 'testada')
        || (candidates < maxCandidates ? usable.find(doc => doc.status === 'candidata') : null);
      if (!pick) return;
      let stored;
      try { stored = JSON.parse(pick.item); } catch (error) { return; }
      if (pick.status === 'candidata') candidates += 1;
      const group = String(pick.groupId || pick.id);
      taken.add(group);
      served.push({
        index,
        item: {
          ...stored,
          ...fieldsFor(entry),
          id: `qb_${pick.id}`,
          bankId: pick.id,
          bankServed: true,
          bankStatus: pick.status,
          bankStudents: Number(pick.students) || 0
        }
      });
    });
    const servedIndexes = new Set(served.map(entry => entry.index));
    return {
      served,
      remaining: plan.filter((_, index) => !servedIndexes.has(index)),
      context: { uid, style, links, keyOf, docsByKey, servedGroups: [...taken] }
    };
  }

  /** Dá a cada questão gerada o id que ela terá no banco (antes de responder ao aluno). */
  function assignIds(items = []) {
    items.forEach(item => {
      if (item && typeof item === 'object' && !item.bankId && item.bankAnchors) item.bankId = getDb().collection(BANK).doc().id;
    });
    return items;
  }

  /**
   * Guarda as questões geradas (em segundo plano). Gêmea e chave cheia não
   * entram; tudo o que o aluno recebeu vai para o "já vi" dele.
   */
  async function storeGenerated(items = [], context = {}) {
    const { uid, style, links = {}, docsByKey = new Map(), servedGroups = [] } = context;
    const seenGroups = [...servedGroups];
    const db = getDb();
    const authorHash = hashUid(uid);
    const fresh = [];
    items.forEach(item => {
      if (!item?.bankId || !item.bankAnchors || item.conceptDirection === 'diferenca') return;
      const linkKey = item.conceptPointId ? `p:${item.conceptPointId}` : `c:${item.conceptId || ''}`;
      const key = bankKey(links[linkKey], { direction: item.conceptDirection, pointType: item.conceptPointType, step: item.conceptStep }, style);
      if (!key) return;
      const record = bankRecord(item, { key, catalogId: links[linkKey], style, authorHash, now });
      if (record) fresh.push({ id: item.bankId, record });
    });
    if (fresh.length && typeof embed === 'function') {
      try {
        const vectors = await embed(fresh.map(entry => itemQuestion(JSON.parse(entry.record.item))));
        fresh.forEach((entry, i) => { if (Array.isArray(vectors[i]) && vectors[i].length) entry.record.stemVector = vectors[i]; });
      } catch (error) {
        log.warn?.('[Banco] Embedding do enunciado indisponível; gêmeas só pelas palavras.', String(error?.message || error).slice(0, 200));
      }
    }
    const batch = db.batch();
    let writes = 0;
    const stats = { stored: 0, twins: 0, full: 0 };
    fresh.forEach(({ id, record }) => {
      const existing = docsByKey.get(record.key) || [];
      const twin = existing.find(doc => isTwin(record, doc));
      if (twin) {
        stats.twins += 1;
        seenGroups.push(String(twin.groupId || twin.id));
        return;
      }
      const groups = new Set(existing.map(doc => String(doc.groupId || doc.id)));
      seenGroups.push(id);
      if (groups.size >= QUOTA) { stats.full += 1; return; }
      const stored = { ...record, groupId: id };
      batch.set(db.collection(BANK).doc(id), stored);
      writes += 1;
      stats.stored += 1;
      docsByKey.set(record.key, [...existing, { id, ...stored }]);
    });
    if (writes) await batch.commit();
    await addSeen(uid, seenGroups);
    return stats;
  }

  /**
   * Resposta de um aluno a uma questão do banco. Cada aluno conta uma vez;
   * resposta em menos de 3 segundos não conta. Com 5 alunos, a candidata vira
   * testada (acerto entre 20% e 95%) ou sai da fila para revisão.
   */
  async function recordAnswer(uid, bankId, { correct = false, fast = false } = {}) {
    if (!uid || !/^[A-Za-z0-9]{10,40}$/.test(String(bankId || '')) || fast) return { counted: false };
    const db = getDb();
    const ref = db.collection(BANK).doc(String(bankId));
    const voter = hashUid(uid);
    return db.runTransaction(async tx => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists) return { counted: false };
      const data = snapshot.data() || {};
      const answeredBy = data.answeredBy && typeof data.answeredBy === 'object' ? data.answeredBy : {};
      if (Object.prototype.hasOwnProperty.call(answeredBy, voter)) return { counted: false };
      const students = (Number(data.students) || 0) + 1;
      const right = (Number(data.correct) || 0) + (correct ? 1 : 0);
      const update = { students, correct: right };
      if (Object.keys(answeredBy).length < MAX_VOTERS) update[`answeredBy.${voter}`] = correct ? 1 : 0;
      if (data.status === 'candidata' && students >= TESTED_MIN_STUDENTS) {
        const rate = right / students;
        update.status = rate >= TESTED_MIN_RATE && rate <= TESTED_MAX_RATE ? 'testada' : 'revisar';
      }
      tx.update(ref, update);
      return { counted: true, status: update.status || data.status, students };
    });
  }

  return { eligible, prepare, assignIds, storeGenerated, recordAnswer, loadSeen };
}

module.exports = { createQuestionBank, bankKey, isTwin, bankRecord, hashUid, overlap, BANK, QUOTA, PERSONAL_FIELDS };
