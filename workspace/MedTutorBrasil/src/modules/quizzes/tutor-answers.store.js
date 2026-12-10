// Registro de respostas do Tutor por ponto: users/{uid}/respostas_tutor/{lote}.
// Só guarda. Nenhuma regra do app lê isto para mudar questão ou intervalo: a
// análise é feita depois, com IA, a pedido (Fernando, 2026-12-10: "prefiro que
// os dados sejam armazenados e a gente resolva através de IA").
// Um documento por lote de respostas, para não gastar uma gravação por clique.
const { getFirebaseAuth, getFirebaseFirestore } = require('../../shared/firebase-admin');
const { validMapId } = require('./concept-maps.store');

const SUBCOLLECTION = 'respostas_tutor';
const MAX_EVENTS = 60;
const CHANGES = ['', 'climbed', 'dropped', 'firm', 'mastered', 'capped', 'lost', 'needfree', 'stuck'];
const STATUSES = ['todo', 'seen', 'rising', 'firm', 'mastered'];

function text(value, max) {
  return String(value == null ? '' : value).slice(0, max);
}
function integer(value, min, max) {
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : min;
}

// Só entram os campos conhecidos, com tamanho limitado. Nada de texto de
// enunciado nem de resposta escrita: o registro é sobre o ponto e o degrau.
function cleanEvent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = text(raw.id, 40);
  const key = text(raw.key, 80);
  const at = text(raw.at, 30);
  if (!/^[a-z0-9_]{6,40}$/i.test(id) || !/^[cp]:.{1,78}$/.test(key) || !validMapId(raw.mapId) || Number.isNaN(Date.parse(at))) return null;
  return {
    id,
    at,
    mapId: text(raw.mapId, 60),
    key,
    name: text(raw.name, 160),
    subject: text(raw.subject, 160),
    lesson: text(raw.lesson, 300),
    questionId: text(raw.questionId, 120),
    kind: raw.kind === 'flashcard' ? 'flashcard' : 'quiz',
    direction: text(raw.direction, 30),
    pointType: text(raw.pointType, 30),
    model: text(raw.model, 80),
    correct: raw.correct === true,
    // Resposta sem alternativas na frente (flashcard).
    free: raw.free === true,
    step: integer(raw.step, 1, 4),
    maxStep: integer(raw.maxStep, 1, 4),
    stepAfter: integer(raw.stepAfter, 0, 4),
    change: CHANGES.includes(raw.change) ? raw.change : '',
    status: STATUSES.includes(raw.status) ? raw.status : 'seen',
    attempts: integer(raw.attempts, 0, 100000),
    todayCorrect: integer(raw.todayCorrect, 0, 99),
    due: text(raw.due, 10),
    // Dias até a prova quando o modo prova está ligado; -1 = sem prova perto.
    examDaysLeft: raw.examDaysLeft == null ? -1 : integer(raw.examDaysLeft, -1, 6)
  };
}

function cleanBatch(body = {}) {
  const events = (Array.isArray(body.events) ? body.events : []).slice(0, MAX_EVENTS).map(cleanEvent).filter(Boolean);
  if (!events.length) return null;
  const times = events.map(event => event.at).sort();
  return { id: events[0].id, count: events.length, firstAt: times[0], lastAt: times[times.length - 1], events };
}

async function authenticatedUid(req) {
  const token = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
  if (!token) {
    const error = new Error('Entre na sua conta para guardar as respostas.');
    error.statusCode = 401;
    throw error;
  }
  return (await getFirebaseAuth().verifyIdToken(token)).uid;
}

async function postAnswers(req, res) {
  try {
    const uid = await authenticatedUid(req);
    const batch = cleanBatch(req.body);
    if (!batch) return res.status(400).json({ error: 'Nenhuma resposta válida no lote.', code: 'tutor_answers_empty' });
    // O id do lote é o da 1ª resposta: reenviar o mesmo lote (ou ele crescido) regrava o mesmo documento.
    await getFirebaseFirestore().collection('users').doc(uid).collection(SUBCOLLECTION).doc(batch.id)
      .set({ count: batch.count, firstAt: batch.firstAt, lastAt: batch.lastAt, savedAt: new Date().toISOString(), events: batch.events });
    return res.json({ saved: batch.events.map(event => event.id) });
  } catch (error) {
    const status = error.statusCode || (error.code === 'firebase_admin_credentials_missing' ? 503 : 401);
    return res.status(status).json({ error: error.statusCode ? error.message : 'Não foi possível guardar as respostas agora.', code: error.code || 'tutor_answers_failed' });
  }
}

// ---------------------------------------------------------------------------
// Painel do admin: resumo das respostas de todos os alunos, para análise com IA.
// Só lê e conta. Nada aqui muda questão, regra ou intervalo.
const crypto = require('crypto');
const PANEL_MAX_BATCHES = 800;
const MIN_SAMPLE = 5;

function rate(correct, attempts) {
  return attempts ? Math.round((correct / attempts) * 100) : null;
}
function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}
function normalizeLabel(value) {
  return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// batches = [{ uid, events }]. Devolve só contagens; o aluno vira "Aluno N".
function buildSummary(batches = [], { since = '' } = {}) {
  const tally = () => ({ attempts: 0, correct: 0 });
  const add = (entry, event) => { entry.attempts += 1; if (event.correct) entry.correct += 1; };
  const totals = tally();
  const steps = new Map();
  const models = new Map();
  const kinds = new Map();
  const points = new Map();
  const questions = new Map();
  const students = new Map();
  const lessons = new Set();
  const probe = tally();
  let first = '';
  let last = '';
  batches.forEach(batch => {
    (Array.isArray(batch?.events) ? batch.events : []).forEach(event => {
      if (!event || (since && String(event.at) < since)) return;
      const uid = String(batch.uid || '');
      if (!first || event.at < first) first = event.at;
      if (!last || event.at > last) last = event.at;
      if (!students.has(uid)) students.set(uid, { ...tally(), days: new Set() });
      const student = students.get(uid);
      add(student, event);
      student.days.add(String(event.at).slice(0, 10));
      lessons.add(`${uid}|${event.mapId}`);
      // A sondagem é palpite antes de estudar: conta à parte, para não puxar a taxa de acerto.
      if (event.direction === 'sondagem') { add(probe, event); return; }
      add(totals, event);
      const bump = (map, key, extra) => { if (!map.has(key)) map.set(key, { ...tally(), ...extra }); add(map.get(key), event); return map.get(key); };
      bump(steps, Number(event.step) || 1, {});
      bump(models, event.model || 'sem modelo', {});
      bump(kinds, event.free ? 'sem pista (flashcard)' : 'com alternativas (quiz)', {});
      const pointKey = `${normalizeLabel(event.subject)}|${normalizeLabel(event.name)}`;
      const point = bump(points, pointKey, { name: event.name, subject: event.subject, students: new Set(), stumbles: 0, mastered: 0, firm: 0 });
      point.students.add(uid);
      if (['dropped', 'lost', 'stuck'].includes(event.change)) point.stumbles += 1;
      if (event.change === 'mastered') point.mastered += 1;
      if (event.change === 'firm') point.firm += 1;
      if (event.questionId) {
        const question = bump(questions, `${uid}|${event.questionId}`, { name: event.name, subject: event.subject, model: event.model, step: Number(event.step) || 1 });
        question.last = event.at;
      }
    });
  });
  const list = (map, shape) => [...map.entries()].map(([key, entry]) => shape(key, entry));
  const pointRows = list(points, (key, entry) => ({ name: entry.name, subject: entry.subject, attempts: entry.attempts, accuracy: rate(entry.correct, entry.attempts), students: entry.students.size, stumbles: entry.stumbles, firm: entry.firm, mastered: entry.mastered }));
  const studentRows = [...students.values()].map(entry => ({ attempts: entry.attempts, accuracy: rate(entry.correct, entry.attempts), days: entry.days.size }));
  const medianAttempts = median(studentRows.map(row => row.attempts));
  const medianAccuracy = median(studentRows.filter(row => row.attempts >= MIN_SAMPLE).map(row => row.accuracy));
  // Casos fora da curva: mostrados à parte, com o motivo, sem identificar o aluno.
  const outliers = [...students.entries()].map(([uid, entry], index) => {
    const accuracy = rate(entry.correct, entry.attempts);
    const reasons = [];
    if (medianAttempts >= MIN_SAMPLE && entry.attempts > medianAttempts * 4) reasons.push('respondeu mais de 4 vezes a mediana');
    if (entry.attempts >= 20 && accuracy === 100) reasons.push('100% de acerto em 20 respostas ou mais');
    if (entry.attempts >= 20 && accuracy <= 25) reasons.push('acerto igual ou abaixo do acaso');
    return reasons.length ? { student: `Aluno ${crypto.createHash('sha256').update(uid).digest('hex').slice(0, 6)}`, attempts: entry.attempts, accuracy, days: entry.days.size, reasons } : null;
  }).filter(Boolean);
  const questionRows = list(questions, (key, entry) => ({ name: entry.name, subject: entry.subject, model: entry.model || 'sem modelo', step: entry.step, attempts: entry.attempts, accuracy: rate(entry.correct, entry.attempts) }));
  return {
    generatedAt: new Date().toISOString(),
    period: { first, last },
    sampleNote: totals.attempts < 200 ? 'Amostra pequena: trate os números como pista, não como conclusão.' : '',
    totals: { answers: totals.attempts, accuracy: rate(totals.correct, totals.attempts), students: students.size, lessons: lessons.size, medianAnswersPerStudent: medianAttempts, medianAccuracyPerStudent: medianAccuracy },
    probe: { answers: probe.attempts, accuracy: rate(probe.correct, probe.attempts) },
    bySteps: list(steps, (key, entry) => ({ step: key, attempts: entry.attempts, accuracy: rate(entry.correct, entry.attempts) })).sort((a, b) => a.step - b.step),
    byModel: list(models, (key, entry) => ({ model: key, attempts: entry.attempts, accuracy: rate(entry.correct, entry.attempts) })).sort((a, b) => b.attempts - a.attempts),
    byKind: list(kinds, (key, entry) => ({ kind: key, attempts: entry.attempts, accuracy: rate(entry.correct, entry.attempts) })),
    // Pontos que mais derrubam: só com amostra mínima e mais de um aluno quando houver.
    hardestPoints: pointRows.filter(row => row.attempts >= MIN_SAMPLE).sort((a, b) => a.accuracy - b.accuracy || b.attempts - a.attempts).slice(0, 20),
    stumblePoints: pointRows.filter(row => row.stumbles > 0).sort((a, b) => b.stumbles - a.stumbles).slice(0, 20),
    // Questão suspeita: muito errada ou sempre certa pelo mesmo aluno, com amostra mínima.
    suspectQuestions: questionRows.filter(row => row.attempts >= MIN_SAMPLE && (row.accuracy <= 20 || row.accuracy === 100)).sort((a, b) => a.accuracy - b.accuracy).slice(0, 20),
    outliers
  };
}

async function getSummary(req, res) {
  try {
    const uid = await authenticatedUid(req);
    const db = getFirebaseFirestore();
    const profile = await db.collection('users').doc(uid).get();
    if (!profile.exists || profile.get('role') !== 'admin') return res.status(403).json({ error: 'Acesso restrito à administração.', code: 'tutor_answers_forbidden' });
    const days = Math.max(1, Math.min(90, Math.round(Number(req.query?.days) || 30)));
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const snapshot = await db.collectionGroup(SUBCOLLECTION).limit(PANEL_MAX_BATCHES).get();
    const batches = snapshot.docs.map(doc => ({ uid: doc.ref.parent.parent?.id || '', events: doc.get('events') }));
    return res.json({ days, batches: batches.length, truncated: batches.length >= PANEL_MAX_BATCHES, ...buildSummary(batches, { since }) });
  } catch (error) {
    const status = error.statusCode || 500;
    if (status >= 500) console.error('❌ [Tutor] Erro no painel de respostas:', error);
    return res.status(status).json({ error: status >= 500 ? 'Erro ao montar o painel.' : error.message, code: error.code || 'tutor_answers_panel_failed' });
  }
}

module.exports = { postAnswers, getSummary, buildSummary, cleanEvent, cleanBatch, MAX_EVENTS };
