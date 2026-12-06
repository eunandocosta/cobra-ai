const { getFirebaseAuth, getFirebaseFirestore } = require('../../shared/firebase-admin');
const { mergeMarks, validDocId } = require('./leitura.marks');

// As marcações ficam em users/{uid}/marcacoes_leitura/{docId}. A gravação passa
// pelo servidor (Admin SDK) para valer em qualquer aparelho sem depender de
// publicar regras novas do Firestore.
const SUBCOLLECTION = 'marcacoes_leitura';

async function authenticatedUid(req) {
  const token = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
  if (!token) {
    const error = new Error('Entre na sua conta para salvar as marcações.');
    error.statusCode = 401;
    throw error;
  }
  return (await getFirebaseAuth().verifyIdToken(token)).uid;
}

function docRef(uid, docId) {
  if (!validDocId(docId)) {
    const error = new Error('Documento de leitura inválido.');
    error.statusCode = 400;
    throw error;
  }
  return getFirebaseFirestore().collection('users').doc(uid).collection(SUBCOLLECTION).doc(docId);
}

function respondError(res, error) {
  const status = error.statusCode || (error.code === 'firebase_admin_credentials_missing' ? 503 : 401);
  res.status(status).json({ error: error.statusCode ? error.message : 'Não foi possível acessar as marcações agora.', code: error.code || 'reader_marks_failed' });
}

async function getMarks(req, res) {
  try {
    const uid = await authenticatedUid(req);
    const snapshot = await docRef(uid, req.params.docId).get();
    return res.json({ marks: snapshot.exists ? mergeMarks(snapshot.get('marks') || [], []) : [] });
  } catch (error) { return respondError(res, error); }
}

async function putMarks(req, res) {
  try {
    const uid = await authenticatedUid(req);
    const ref = docRef(uid, req.params.docId);
    const incoming = Array.isArray(req.body?.marks) ? req.body.marks : [];
    const title = String(req.body?.title || '').slice(0, 200);
    const merged = await getFirebaseFirestore().runTransaction(async tx => {
      const snapshot = await tx.get(ref);
      const next = mergeMarks(snapshot.exists ? (snapshot.get('marks') || []) : [], incoming);
      tx.set(ref, { marks: next, title, updatedAt: Date.now() }, { merge: true });
      return next;
    });
    return res.json({ marks: merged });
  } catch (error) { return respondError(res, error); }
}

module.exports = { getMarks, putMarks };
