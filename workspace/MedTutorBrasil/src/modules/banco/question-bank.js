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
// Regra do Fernando (2026-12-10): toda questão única vem para o banco (é do app);
// só a repetida (gêmea) fica apenas com o aluno. Sem cota por assunto: o teto
// abaixo só garante que a comparação de gêmeas veja todas as da chave.
const QUOTA = 300;
const KEY_READ_LIMIT = 300;
const CANDIDATE_SHARE = 5;
const TESTED_MIN_STUDENTS = 5;
const TESTED_MIN_RATE = 0.2;
const TESTED_MAX_RATE = 0.95;
const TWIN_WORDS = 0.7;
const TWIN_VECTOR = 0.92;
const MAX_SEEN = 5000;
const MAX_VOTERS = 300;
const MAX_ITEM_JSON = 20000;
 // Etapa 3: avisos de problema e painel.
const FLAG_REASONS = ['duas_respostas', 'contestada'];
const KEPT_FLAGS_TO_HIDE = 3; // questão que você manteve só sai de novo com 3 avisos novos
const PANEL_LIMIT = 80;
// "Essa questão ajudou?": motivos do 👎; 3 alunos dizendo "resposta errada" tiram da fila.
const RATING_REASONS = ['confusa', 'resposta_errada', 'facil_demais', 'fora_da_aula'];
const WRONG_ANSWER_TO_HIDE = 3;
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
      ...distinct.map(key => db.collection(BANK).where('key', '==', key).limit(KEY_READ_LIMIT).get())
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
      // Retirada não ocupa a cota: a chave volta a aceitar uma questão nova.
      const groups = new Set(existing.filter(doc => doc.status !== 'retirada').map(doc => String(doc.groupId || doc.id)));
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
  async function recordAnswer(uid, bankId, { correct = false, fast = false, choice = '' } = {}) {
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
      // Quantas vezes cada alternativa foi escolhida (pela ordem guardada no banco).
      const picked = choiceIndex(data.item, choice);
      if (picked >= 0) update[`picks.${picked}`] = (Number(data.picks?.[picked]) || 0) + 1;
      if (data.status === 'candidata' && students >= TESTED_MIN_STUDENTS) {
        const rate = right / students;
        update.status = rate >= TESTED_MIN_RATE && rate <= TESTED_MAX_RATE ? 'testada' : 'revisar';
      }
      tx.update(ref, update);
      return { counted: true, status: update.status || data.status, students };
    });
  }

  /**
   * "Essa questão ajudou?" Cada aluno avalia uma vez por questão (pode trocar o
   * motivo depois). 3 alunos com "resposta errada" tiram a questão da fila até
   * você decidir no painel, como um aviso.
   */
  async function rate(uid, bankId, { helpful = null, reason = '' } = {}) {
    if (!uid || !/^[A-Za-z0-9]{10,40}$/.test(String(bankId || '')) || typeof helpful !== 'boolean') return { rated: false };
    const why = !helpful && RATING_REASONS.includes(reason) ? reason : '';
    const db = getDb();
    const ref = db.collection(BANK).doc(String(bankId));
    const voter = hashUid(uid);
    return db.runTransaction(async tx => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists) return { rated: false };
      const data = snapshot.data() || {};
      const ratings = data.ratings && typeof data.ratings === 'object' ? data.ratings : {};
      const before = Object.prototype.hasOwnProperty.call(ratings, voter) ? String(ratings[voter]) : null;
      const after = helpful ? 'sim' : (why || 'nao');
      if (before === after) return { rated: false };
      if (!before && Object.keys(ratings).length >= MAX_VOTERS) return { rated: false };
      const count = (value, field) => (Number(data[field]) || 0) + value;
      const update = { [`ratings.${voter}`]: after };
      const wasHelpful = before === 'sim';
      if (before === null) {
        update[helpful ? 'helpful' : 'notHelpful'] = count(1, helpful ? 'helpful' : 'notHelpful');
      } else if (wasHelpful !== helpful) {
        update.helpful = count(helpful ? 1 : -1, 'helpful');
        update.notHelpful = count(helpful ? -1 : 1, 'notHelpful');
      }
      const reasons = { ...(data.ratingReasons || {}) };
      if (before && before !== 'sim' && before !== 'nao') reasons[before] = Math.max(0, (Number(reasons[before]) || 0) - 1);
      if (why) reasons[why] = (Number(reasons[why]) || 0) + 1;
      update.ratingReasons = reasons;
      const wrong = Number(reasons.resposta_errada) || 0;
      const sinceKept = wrong - (Number(data.keptAtWrong) || 0);
      if (why === 'resposta_errada' && ['testada', 'candidata'].includes(data.status) && sinceKept >= WRONG_ANSWER_TO_HIDE) {
        update.status = 'aviso';
        update.statusBefore = data.status;
        update.flaggedAt = new Date(now()).toISOString();
      }
      tx.update(ref, update);
      return { rated: true, status: update.status || data.status };
    });
  }

  /**
   * Aviso de problema vindo do app (duas respostas confirmadas pela checagem ou
   * pelo Tutor, ou flashcard contestado com razão). A questão sai da fila de
   * todos na hora e espera a sua decisão no painel. Cada aluno avisa uma vez.
   */
  async function flag(uid, bankId, reason = '') {
    if (!uid || !/^[A-Za-z0-9]{10,40}$/.test(String(bankId || '')) || !FLAG_REASONS.includes(reason)) return { flagged: false };
    const db = getDb();
    const ref = db.collection(BANK).doc(String(bankId));
    const voter = hashUid(uid);
    return db.runTransaction(async tx => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists) return { flagged: false };
      const data = snapshot.data() || {};
      const flags = data.flags && typeof data.flags === 'object' ? data.flags : {};
      if (Object.prototype.hasOwnProperty.call(flags, voter) || data.status === 'retirada') return { flagged: false, status: data.status };
      const count = (Number(data.flagCount) || 0) + 1;
      const update = { flagCount: count, [`flagReasons.${reason}`]: (Number(data.flagReasons?.[reason]) || 0) + 1, flaggedAt: new Date(now()).toISOString() };
      if (Object.keys(flags).length < MAX_VOTERS) update[`flags.${voter}`] = reason;
      const sinceKept = count - (Number(data.keptAtFlags) || 0);
      if (data.status !== 'aviso' && (!data.adminKept || sinceKept >= KEPT_FLAGS_TO_HIDE)) {
        update.status = 'aviso';
        update.statusBefore = data.status || 'candidata';
      }
      tx.update(ref, update);
      return { flagged: true, status: update.status || data.status };
    });
  }

  /** Sua decisão no painel: manter (volta para a fila) ou retirar de vez. */
  async function decide(bankId, action) {
    if (!/^[A-Za-z0-9]{10,40}$/.test(String(bankId || '')) || !['manter', 'retirar'].includes(action)) {
      const error = new Error('Decisão inválida.'); error.statusCode = 400; throw error;
    }
    const db = getDb();
    const ref = db.collection(BANK).doc(String(bankId));
    return db.runTransaction(async tx => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists) { const error = new Error('Questão não encontrada no banco.'); error.statusCode = 404; throw error; }
      const data = snapshot.data() || {};
      const at = new Date(now()).toISOString();
      const update = action === 'retirar'
        ? { status: 'retirada', decidedAt: at }
        : { status: (Number(data.students) || 0) >= TESTED_MIN_STUDENTS ? 'testada' : 'candidata', adminKept: true, keptAtFlags: Number(data.flagCount) || 0, keptAtWrong: Number(data.ratingReasons?.resposta_errada) || 0, decidedAt: at };
      tx.update(ref, update);
      return { status: update.status };
    });
  }

  /** Painel: quantas há em cada situação e as que esperam decisão. */
  async function panel() {
    const db = getDb();
    const statuses = ['candidata', 'testada', 'revisar', 'aviso', 'retirada'];
    const lists = await Promise.all(statuses.map(status => db.collection(BANK).where('status', '==', status).limit(status === 'aviso' || status === 'revisar' ? PANEL_LIMIT : 1000).get()));
    const counts = {};
    let students = 0;
    let helpful = 0;
    let notHelpful = 0;
    statuses.forEach((status, i) => {
      counts[status] = lists[i].docs.length;
      lists[i].docs.forEach(doc => {
        const data = doc.data();
        students += Number(data.students) || 0;
        helpful += Number(data.helpful) || 0;
        notHelpful += Number(data.notHelpful) || 0;
      });
    });
    const row = doc => panelRow(doc.id, doc.data());
    const waiting = [...lists[3].docs.map(row), ...lists[2].docs.map(row)];
    // Na fila, mas mal avaliadas: 3+ "não ajudou" e menos da metade de "ajudou".
    const leastHelpful = [...lists[0].docs, ...lists[1].docs].map(row)
      .filter(entry => entry.notHelpful >= 3 && entry.helpful < entry.notHelpful)
      .sort((a, b) => (a.helpful / (a.helpful + a.notHelpful)) - (b.helpful / (b.helpful + b.notHelpful)))
      .slice(0, 20);
    return { counts, answers: students, helpful, notHelpful, waiting, leastHelpful, limit: PANEL_LIMIT };
  }

  return { eligible, prepare, assignIds, storeGenerated, recordAnswer, loadSeen, flag, decide, panel, rate };
}

function storedOptions(itemJson) {
  try {
    const item = typeof itemJson === 'string' ? JSON.parse(itemJson) : (itemJson || {});
    const options = Array.isArray(item.quizOptions) ? item.quizOptions : (Array.isArray(item.alternativas) ? item.alternativas : []);
    return { item, options: options.map(option => String(typeof option === 'object' && option ? option.text || option.texto || '' : option || '')) };
  } catch (error) {
    return { item: {}, options: [] };
  }
}

function choiceIndex(itemJson, choice) {
  const wanted = normalizedAnswer(choice);
  if (!wanted) return -1;
  return storedOptions(itemJson).options.findIndex(option => normalizedAnswer(option) === wanted);
}

function panelRow(id, data = {}) {
  const { item, options } = storedOptions(data.item);
  const students = Number(data.students) || 0;
  const picks = data.picks && typeof data.picks === 'object' ? data.picks : {};
  return {
    id,
    status: data.status,
    question: itemQuestion(item).slice(0, 600),
    answer: itemAnswer(item).slice(0, 200),
    options: options.map((text, index) => ({ text: text.slice(0, 200), picks: Number(picks[index]) || 0 })),
    explanation: String(item.explanation || item.explicacao || '').slice(0, 800),
    step: Number(data.step) || 1,
    direction: data.direction || '',
    model: String(item.generatorModel || ''),
    students,
    correct: Number(data.correct) || 0,
    rate: students ? Math.round(((Number(data.correct) || 0) / students) * 100) : null,
    flagCount: Number(data.flagCount) || 0,
    flagReasons: data.flagReasons && typeof data.flagReasons === 'object' ? data.flagReasons : {},
    helpful: Number(data.helpful) || 0,
    notHelpful: Number(data.notHelpful) || 0,
    ratingReasons: data.ratingReasons && typeof data.ratingReasons === 'object' ? data.ratingReasons : {},
    adminKept: data.adminKept === true,
    createdAt: data.createdAt || ''
  };
}

module.exports = { RATING_REASONS, createQuestionBank, bankKey, isTwin, bankRecord, hashUid, overlap, choiceIndex, panelRow, BANK, QUOTA, PERSONAL_FIELDS, FLAG_REASONS };
