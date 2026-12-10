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

module.exports = { postAnswers, cleanEvent, cleanBatch, MAX_EVENTS };
