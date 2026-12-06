// Meus PDFs: biblioteca de PDFs guardados na nuvem, só para Premium e admin.
//
// Regra do Fernando (2026-12-06): quem não é Premium nem admin pode abrir,
// ler e marcar um PDF do aparelho, mas não guardar no app. O Premium é dado
// pelo admin (pagamento fica para depois) e mora em premium_access/{uid}, uma
// coleção que as regras do Firestore não deixam o aluno escrever (bloqueio
// padrão). O arquivo fica no Firebase Storage em pdfs_usuarios/{uid}/, que as
// regras do Storage também bloqueiam: só o servidor lê e grava.

const crypto = require('crypto');

const GIB = 1024 * 1024 * 1024;
const MIB = 1024 * 1024;

function quotaBytes() {
  const value = Number(process.env.PDF_QUOTA_BYTES || 0);
  return Number.isSafeInteger(value) && value > 0 ? value : 2 * GIB;
}

function maxFileBytes() {
  const value = Number(process.env.PDF_MAX_FILE_BYTES || 0);
  return Number.isSafeInteger(value) && value > 0 ? value : 100 * MIB;
}

// Guardar na nuvem só funciona com o Storage do Firebase ativo (plano Blaze).
// Até o Fernando decidir o plano, fica desligado e todos só abrem do aparelho.
function storageEnabled() {
  return String(process.env.PDF_STORAGE_ENABLED || '').trim().toLowerCase() === 'true';
}

function storageBucketName() {
  return String(process.env.FIREBASE_STORAGE_BUCKET || 'cobra-ai-6549d.firebasestorage.app').trim();
}

// Admin sempre pode; Premium precisa estar ativo e sem validade vencida.
function canStore({ role, premium } = {}, now = Date.now()) {
  if (role === 'admin') return true;
  if (!premium || premium.active !== true) return false;
  const expires = premium.expiresAtMs == null ? null : Number(premium.expiresAtMs);
  return expires == null || !Number.isFinite(expires) || expires > now;
}

function newPdfId() {
  return crypto.randomBytes(12).toString('hex');
}

function isValidPdfId(id) {
  return /^[a-f0-9]{24}$/.test(String(id || ''));
}

function storagePath(uid, id) {
  return `pdfs_usuarios/${uid}/${id}.pdf`;
}

// Nome mostrado na lista: sem caminho, sem caracteres de controle, até 160.
function cleanPdfName(raw) {
  let name = String(raw || '');
  try { name = decodeURIComponent(name); } catch (error) { /* usa como veio */ }
  name = name.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) name = 'Documento.pdf';
  return name.slice(0, 160);
}

function cleanSubject(raw) {
  return String(raw || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

// Decide se um envio cabe antes de gastar banda.
function checkUpload({ allowed, declaredBytes, usedBytes }) {
  if (!allowed) return { ok: false, status: 403, code: 'premium_required', error: 'Guardar PDFs no app é do Premium. Você ainda pode abrir e ler o PDF do aparelho.' };
  const size = Number(declaredBytes);
  if (!Number.isSafeInteger(size) || size <= 0) return { ok: false, status: 411, code: 'length_required', error: 'Não foi possível saber o tamanho do arquivo.' };
  if (size > maxFileBytes()) return { ok: false, status: 413, code: 'file_too_large', error: `O PDF passa de ${Math.round(maxFileBytes() / MIB)} MB.` };
  if (Number(usedBytes || 0) + size > quotaBytes()) return { ok: false, status: 413, code: 'quota_exceeded', error: 'Seu espaço de PDFs está cheio. Apague algum PDF para guardar outro.' };
  return { ok: true };
}

function serializePdf(id, data = {}) {
  const iso = value => {
    const date = value?.toDate?.() || (value ? new Date(value) : null);
    return date && Number.isFinite(date.getTime()) ? date.toISOString() : '';
  };
  return {
    id,
    name: String(data.name || 'Documento.pdf'),
    subject: String(data.subject || ''),
    size: Number(data.size || 0),
    pages: Number(data.pages || 0),
    lastPage: Number(data.lastPage || 0),
    createdAt: iso(data.createdAt),
    lastOpenedAt: iso(data.lastOpenedAt)
  };
}

module.exports = { GIB, MIB, storageEnabled, quotaBytes, maxFileBytes, storageBucketName, canStore, newPdfId, isValidPdfId, storagePath, cleanPdfName, cleanSubject, checkUpload, serializePdf };
