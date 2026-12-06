const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { getFirebaseApp, getFirebaseAuth, getFirebaseFirestore } = require('../../shared/firebase-admin');
const service = require('./pdfs.service');

const LIBRARY = 'pdf_library';
const PREMIUM = 'premium_access';

function httpError(status, message, code) {
  return Object.assign(new Error(message), { statusCode: status, code });
}

async function authenticatedUid(req) {
  const token = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
  if (!token) throw httpError(401, 'Entre na sua conta para continuar.', 'authentication_required');
  return (await getFirebaseAuth().verifyIdToken(token)).uid;
}

function bucket() {
  const { getStorage } = require('firebase-admin/storage');
  return getStorage(getFirebaseApp()).bucket(service.storageBucketName());
}

async function accountState(db, uid) {
  const [profile, premium, library] = await db.getAll(
    db.collection('users').doc(uid),
    db.collection(PREMIUM).doc(uid),
    db.collection(LIBRARY).doc(uid)
  );
  const role = profile.exists ? profile.get('role') : '';
  const premiumData = premium.exists ? premium.data() : null;
  return {
    role,
    isAdmin: role === 'admin',
    premium: service.canStore({ premium: premiumData }),
    storageEnabled: service.storageEnabled(),
    canStore: service.storageEnabled() && service.canStore({ role, premium: premiumData }),
    usedBytes: Math.max(0, Number(library.exists ? library.get('usedBytes') || 0 : 0))
  };
}

function respondError(res, error) {
  const status = error.statusCode || (error.code === 'firebase_admin_credentials_missing' ? 503 : 500);
  if (status === 500) console.error('[Meus PDFs]', error);
  if (!res.headersSent) res.status(status).json({ error: status === 500 ? 'Não foi possível concluir a operação com seus PDFs.' : error.message, code: error.code || 'pdf_request_failed' });
}

async function list(req, res) {
  try {
    const uid = await authenticatedUid(req);
    const db = getFirebaseFirestore();
    const state = await accountState(db, uid);
    const snapshot = await db.collection(LIBRARY).doc(uid).collection('arquivos').orderBy('createdAt', 'desc').limit(500).get();
    res.json({
      canStore: state.canStore,
      storageEnabled: state.storageEnabled,
      isAdmin: state.isAdmin,
      premium: state.premium,
      usedBytes: state.usedBytes,
      quotaBytes: service.quotaBytes(),
      maxFileBytes: service.maxFileBytes(),
      files: snapshot.docs.map(doc => service.serializePdf(doc.id, doc.data()))
    });
  } catch (error) { respondError(res, error); }
}

// Conta os bytes e confere a assinatura %PDF- enquanto o arquivo passa.
function pdfGuard(limit) {
  let seen = 0;
  let head = Buffer.alloc(0);
  return new Transform({
    transform(chunk, encoding, callback) {
      seen += chunk.length;
      if (seen > limit) return callback(httpError(413, 'O arquivo é maior do que o tamanho informado.', 'file_too_large'));
      if (head.length < 5) {
        head = Buffer.concat([head, chunk.subarray(0, 5 - head.length)]);
        if (head.length >= 5 && head.toString('latin1') !== '%PDF-') return callback(httpError(415, 'Este arquivo não é um PDF.', 'not_a_pdf'));
      }
      callback(null, chunk);
    },
    flush(callback) {
      if (head.length < 5) return callback(httpError(415, 'Este arquivo não é um PDF.', 'not_a_pdf'));
      callback();
    }
  }).on('finish', function () { this.bytes = seen; });
}

async function upload(req, res) {
  let file = null;
  try {
    const uid = await authenticatedUid(req);
    const db = getFirebaseFirestore();
    const state = await accountState(db, uid);
    if (!state.storageEnabled) {
      req.resume();
      return res.status(503).json({ error: 'Guardar PDFs na nuvem ainda não está ligado. Você pode abrir e ler o PDF do aparelho.', code: 'storage_disabled' });
    }
    const declaredBytes = Number(req.headers['content-length']);
    const verdict = service.checkUpload({ allowed: state.canStore, declaredBytes, usedBytes: state.usedBytes });
    if (!verdict.ok) {
      req.resume();
      return res.status(verdict.status).json({ error: verdict.error, code: verdict.code });
    }
    const id = service.newPdfId();
    const name = service.cleanPdfName(req.headers['x-pdf-name']);
    const subject = service.cleanSubject(decodeURIComponentSafe(req.headers['x-pdf-subject']));
    const pages = Math.max(0, Math.min(100000, Number.parseInt(req.headers['x-pdf-pages'] || '0', 10) || 0));
    file = bucket().file(service.storagePath(uid, id));
    const guard = pdfGuard(declaredBytes);
    await pipeline(req, guard, file.createWriteStream({ resumable: false, contentType: 'application/pdf', metadata: { cacheControl: 'private, max-age=0' } }));
    const size = guard.bytes || declaredBytes;

    const { FieldValue } = require('firebase-admin/firestore');
    const libraryRef = db.collection(LIBRARY).doc(uid);
    const fileRef = libraryRef.collection('arquivos').doc(id);
    await db.runTransaction(async transaction => {
      const library = await transaction.get(libraryRef);
      const used = Number(library.exists ? library.get('usedBytes') || 0 : 0);
      if (used + size > service.quotaBytes()) throw httpError(413, 'Seu espaço de PDFs está cheio. Apague algum PDF para guardar outro.', 'quota_exceeded');
      transaction.set(libraryRef, { usedBytes: used + size, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      transaction.set(fileRef, { name, subject, size, pages, lastPage: 0, createdAt: FieldValue.serverTimestamp(), path: service.storagePath(uid, id) });
    });
    file = null;
    const saved = await fileRef.get();
    res.status(201).json({ file: service.serializePdf(id, saved.data()), usedBytes: state.usedBytes + size });
  } catch (error) {
    if (file) await file.delete({ ignoreNotFound: true }).catch(() => {});
    respondError(res, error);
  }
}

function decodeURIComponentSafe(value) {
  try { return decodeURIComponent(String(value || '')); } catch (error) { return String(value || ''); }
}

async function ownedFile(req) {
  const uid = await authenticatedUid(req);
  const id = String(req.params.id || '');
  if (!service.isValidPdfId(id)) throw httpError(404, 'PDF não encontrado.', 'pdf_not_found');
  const db = getFirebaseFirestore();
  const ref = db.collection(LIBRARY).doc(uid).collection('arquivos').doc(id);
  const doc = await ref.get();
  if (!doc.exists) throw httpError(404, 'PDF não encontrado.', 'pdf_not_found');
  return { uid, id, db, ref, doc };
}

// Quem perdeu o Premium continua abrindo e apagando o que já guardou.
async function download(req, res) {
  try {
    const { uid, id, ref, doc } = await ownedFile(req);
    const file = bucket().file(service.storagePath(uid, id));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'private, no-store');
    if (doc.get('size')) res.setHeader('Content-Length', String(doc.get('size')));
    const { FieldValue } = require('firebase-admin/firestore');
    ref.update({ lastOpenedAt: FieldValue.serverTimestamp() }).catch(() => {});
    await pipeline(file.createReadStream(), res);
  } catch (error) {
    if (error?.code === 404) error = httpError(404, 'O arquivo deste PDF não foi encontrado.', 'pdf_file_missing');
    respondError(res, error);
  }
}

async function update(req, res) {
  try {
    const { ref } = await ownedFile(req);
    const patch = {};
    if (typeof req.body?.name === 'string') patch.name = service.cleanPdfName(req.body.name);
    if (typeof req.body?.subject === 'string') patch.subject = service.cleanSubject(req.body.subject);
    if (req.body?.lastPage != null) {
      const page = Number.parseInt(req.body.lastPage, 10);
      if (Number.isSafeInteger(page) && page >= 0 && page <= 100000) patch.lastPage = page;
    }
    if (!Object.keys(patch).length) return res.status(400).json({ error: 'Nada para atualizar.' });
    await ref.update(patch);
    res.json({ ok: true, ...patch });
  } catch (error) { respondError(res, error); }
}

async function remove(req, res) {
  try {
    const { uid, id, db, ref } = await ownedFile(req);
    await bucket().file(service.storagePath(uid, id)).delete({ ignoreNotFound: true });
    const libraryRef = db.collection(LIBRARY).doc(uid);
    let usedBytes = 0;
    await db.runTransaction(async transaction => {
      const [library, current] = await Promise.all([transaction.get(libraryRef), transaction.get(ref)]);
      if (!current.exists) return;
      usedBytes = Math.max(0, Number(library.exists ? library.get('usedBytes') || 0 : 0) - Number(current.get('size') || 0));
      transaction.set(libraryRef, { usedBytes }, { merge: true });
      transaction.delete(ref);
    });
    res.json({ ok: true, usedBytes });
  } catch (error) { respondError(res, error); }
}

module.exports = { list, upload, download, update, remove, pdfGuard, accountState, PREMIUM };
