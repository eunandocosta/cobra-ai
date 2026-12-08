// Votos 👍/👎 dos alunos nas figuras das questões, juntos para a turma.
//
// Cada figura de cada questão vira um documento em figura_votos/{chave}. A
// chave vem do navegador (texto da pergunta + resposta + endereço da figura),
// então a mesma questão compartilhada (curadoria, turma) cai no mesmo
// documento. O aluno entra só por um resumo do uid (anônimo para o painel).
//
// Consenso: 3 ou mais votos e pelo menos 70% do peso num lado. Voto de quem já
// respondeu pesa 1; antes de responder, 0,5 (o aluno ainda não sabe se a figura
// entrega a resposta). O consenso libera ou esconde a figura para todos; o voto
// do próprio aluno continua valendo acima dele.

const crypto = require('crypto');
const { getFirebaseFirestore } = require('../../shared/firebase-admin');

const COLLECTION = 'figura_votos';
const MIN_VOTES = 3;
const MIN_SHARE = 0.7;
const CHECK_HIDDEN_ROLES = ['mostra_outra_alternativa', 'sem_relacao', 'nao_ajuda', 'sem_foto_clinica'];

function voterId(uid) {
  return crypto.createHash('sha256').update(`figura-voto:${uid}`).digest('hex').slice(0, 20);
}

function cleanKey(value) {
  const key = String(value || '').trim();
  return /^fv1-[a-z0-9]{1,16}$/.test(key) ? key : '';
}

function text(value, max) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function computeConsensus(votes = {}) {
  let up = 0, down = 0, upWeight = 0, downWeight = 0;
  Object.values(votes || {}).forEach(entry => {
    if (!entry || (entry.v !== 'up' && entry.v !== 'down')) return;
    const weight = entry.answered ? 1 : 0.5;
    if (entry.v === 'up') { up += 1; upWeight += weight; } else { down += 1; downWeight += weight; }
  });
  const total = up + down;
  const weight = upWeight + downWeight;
  let consensus = null;
  if (total >= MIN_VOTES && weight > 0) {
    if (upWeight / weight >= MIN_SHARE) consensus = 'up';
    else if (downWeight / weight >= MIN_SHARE) consensus = 'down';
  }
  return { up, down, consensus };
}

function cleanMeta(meta = {}) {
  const role = text(meta.checkRole, 40);
  return {
    questionId: text(meta.questionId, 80),
    question: text(meta.question, 240),
    answer: text(meta.answer, 160),
    discipline: text(meta.discipline, 160),
    lesson: text(meta.lesson, 200),
    page: Number(meta.page) || null,
    imageUrl: /^https?:\/\//i.test(String(meta.imageUrl || '')) ? String(meta.imageUrl).slice(0, 1000) : '',
    checkRole: role,
    // A checagem escondeu a figura? Só conta como "escondeu" o papel explícito.
    checkHidden: CHECK_HIDDEN_ROLES.includes(role),
    checkChecked: Boolean(role)
  };
}

async function recordVote({ uid, key, vote, answered, meta }, { db = getFirebaseFirestore() } = {}) {
  const docKey = cleanKey(key);
  if (!uid) { const error = new Error('Entre na sua conta para votar.'); error.statusCode = 401; throw error; }
  if (!docKey) { const error = new Error('Figura sem identificação.'); error.statusCode = 400; throw error; }
  const direction = vote === 'up' || vote === 'down' ? vote : null;
  const ref = db.collection(COLLECTION).doc(docKey);
  const voter = voterId(uid);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const data = snap.exists ? (snap.data() || {}) : {};
    const votes = { ...(data.votes || {}) };
    if (direction) votes[voter] = { v: direction, answered: answered === true, at: new Date().toISOString() };
    else delete votes[voter];
    const summary = computeConsensus(votes);
    const cleaned = cleanMeta(meta);
    // Guarda o que já se sabia se este voto veio sem algum dado (ex.: checagem
    // ainda não feita neste aparelho).
    const previous = data.meta || {};
    const merged = { ...previous };
    Object.entries(cleaned).forEach(([field, value]) => {
      if (value && !['checkRole', 'checkHidden', 'checkChecked'].includes(field)) merged[field] = value;
    });
    if (cleaned.checkChecked) { merged.checkRole = cleaned.checkRole; merged.checkHidden = cleaned.checkHidden; merged.checkChecked = true; }
    // Documento inteiro, nunca mapa vazio com merge (o Firestore apagaria o campo).
    tx.set(ref, { votes, ...summary, meta: merged, updatedAt: new Date().toISOString() });
    return { key: docKey, ...summary };
  });
}

async function getConsensus(keys, { db = getFirebaseFirestore() } = {}) {
  const clean = [...new Set((Array.isArray(keys) ? keys : []).map(cleanKey).filter(Boolean))].slice(0, 30);
  if (!clean.length) return {};
  const snaps = await db.getAll(...clean.map(key => db.collection(COLLECTION).doc(key)));
  const result = {};
  snaps.forEach(snap => {
    if (!snap.exists) return;
    const data = snap.data() || {};
    result[snap.id] = { up: Number(data.up) || 0, down: Number(data.down) || 0, consensus: data.consensus === 'up' || data.consensus === 'down' ? data.consensus : null };
  });
  return result;
}

// Painel do admin: quanto a checagem automática concorda com a turma.
function summarizePanel(docs) {
  const totals = { figures: 0, votes: 0, up: 0, down: 0, withConsensus: 0, compared: 0, agree: 0 };
  const byDiscipline = {};
  const byRole = {};
  const disagreements = [];
  docs.forEach(({ id, data }) => {
    const up = Number(data.up) || 0;
    const down = Number(data.down) || 0;
    if (!up && !down) return;
    const meta = data.meta || {};
    totals.figures += 1; totals.votes += up + down; totals.up += up; totals.down += down;
    const discipline = meta.discipline || 'Sem disciplina';
    const disc = byDiscipline[discipline] || (byDiscipline[discipline] = { figures: 0, votes: 0, compared: 0, agree: 0 });
    disc.figures += 1; disc.votes += up + down;
    if (!data.consensus) return;
    totals.withConsensus += 1;
    if (!meta.checkChecked) return;
    const role = meta.checkRole || 'sem_papel';
    const bucket = byRole[role] || (byRole[role] = { compared: 0, agree: 0 });
    const checkSaysShow = !meta.checkHidden;
    const agree = (data.consensus === 'up') === checkSaysShow;
    totals.compared += 1; disc.compared += 1; bucket.compared += 1;
    if (agree) { totals.agree += 1; disc.agree += 1; bucket.agree += 1; return; }
    disagreements.push({
      key: id, question: meta.question || '', answer: meta.answer || '', discipline, lesson: meta.lesson || '', page: meta.page || null,
      imageUrl: meta.imageUrl || '', checkRole: role, checkSaysShow, consensus: data.consensus, up, down, updatedAt: data.updatedAt || ''
    });
  });
  disagreements.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return {
    totals,
    byDiscipline: Object.entries(byDiscipline).map(([name, value]) => ({ name, ...value })).sort((a, b) => b.votes - a.votes),
    byRole: Object.entries(byRole).map(([role, value]) => ({ role, ...value })).sort((a, b) => b.compared - a.compared),
    disagreements: disagreements.slice(0, 40),
    rule: { minVotes: MIN_VOTES, minShare: MIN_SHARE }
  };
}

async function panel({ db = getFirebaseFirestore() } = {}) {
  const snap = await db.collection(COLLECTION).orderBy('updatedAt', 'desc').limit(3000).get();
  return summarizePanel(snap.docs.map(doc => ({ id: doc.id, data: doc.data() || {} })));
}

module.exports = { recordVote, getConsensus, panel, computeConsensus, summarizePanel, cleanKey, voterId, MIN_VOTES, MIN_SHARE };
