// Mapas do modo "Conceito por conceito" na nuvem: users/{uid}/mapas_conceitos/{mapId}.
// A barra de cobertura e o troféu do conceito dependem do mapa, então ele não
// pode ficar só no aparelho (regra: o que dá prêmio ou progressão fica na nuvem).
// A gravação passa pelo servidor (Admin SDK), como as marcações de leitura,
// para não depender de publicar regras novas do Firestore.
const { getFirebaseAuth, getFirebaseFirestore } = require('../../shared/firebase-admin');

const SUBCOLLECTION = 'mapas_conceitos';
const MAX_JSON_CHARS = 200000;
const MAX_LIST = 150;

function validMapId(id) {
  return /^cmap_[a-z0-9_]{4,48}$/i.test(String(id || ''));
}

// Guarda o registro como texto: o mapa tem listas dentro de listas, e o texto
// evita qualquer limite de formato do Firestore.
function serializeRecord(record = {}, id = '') {
  if (!record || typeof record !== 'object' || !record.map || !Array.isArray(record.map.blocks)) return null;
  const clean = { ...record, id };
  const json = JSON.stringify(clean);
  if (json.length > MAX_JSON_CHARS) return null;
  return { json, updatedAt: String(record.updatedAt || new Date().toISOString()).slice(0, 40), materialName: String(record.materialName || '').slice(0, 300) };
}

function parseStored(data = {}) {
  try {
    const record = JSON.parse(String(data.json || ''));
    return record && record.map && Array.isArray(record.map.blocks) ? record : null;
  } catch (error) {
    return null;
  }
}

// Estado do tutor por ponto (record.tutor): dois aparelhos podem responder
// pontos diferentes do mesmo mapa. Por ponto, vale o mexido por último, seja
// qual for a versão do mapa que ficar.
function mergeTutorPoints(a, b) {
  const merged = { ...(a && typeof a === 'object' && !Array.isArray(a) ? a : {}) };
  Object.entries(b && typeof b === 'object' && !Array.isArray(b) ? b : {}).forEach(([key, point]) => {
    if (!point || typeof point !== 'object') return;
    if (!merged[key] || String(point.updatedAt || '') >= String(merged[key].updatedAt || '')) merged[key] = point;
  });
  return merged;
}

async function authenticatedUid(req) {
  const token = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
  if (!token) {
    const error = new Error('Entre na sua conta para guardar os mapas.');
    error.statusCode = 401;
    throw error;
  }
  return (await getFirebaseAuth().verifyIdToken(token)).uid;
}

function respondError(res, error) {
  const status = error.statusCode || (error.code === 'firebase_admin_credentials_missing' ? 503 : 401);
  res.status(status).json({ error: error.statusCode ? error.message : 'Não foi possível acessar os mapas agora.', code: error.code || 'concept_maps_failed' });
}

async function listMaps(req, res) {
  try {
    const uid = await authenticatedUid(req);
    const snapshot = await getFirebaseFirestore().collection('users').doc(uid).collection(SUBCOLLECTION)
      .orderBy('updatedAt', 'desc').limit(MAX_LIST).get();
    const maps = snapshot.docs.map(doc => parseStored(doc.data())).filter(Boolean);
    return res.json({ maps });
  } catch (error) { return respondError(res, error); }
}

async function putMap(req, res) {
  try {
    const uid = await authenticatedUid(req);
    const id = String(req.params.mapId || '');
    if (!validMapId(id)) {
      const error = new Error('Mapa inválido.');
      error.statusCode = 400;
      throw error;
    }
    const stored = serializeRecord(req.body?.record, id);
    if (!stored) {
      const error = new Error('Mapa inválido ou grande demais.');
      error.statusCode = 400;
      throw error;
    }
    const ref = getFirebaseFirestore().collection('users').doc(uid).collection(SUBCOLLECTION).doc(id);
    // Vale a versão mais nova: um aparelho atrasado não desfaz a rodada do outro.
    const saved = await getFirebaseFirestore().runTransaction(async tx => {
      const current = await tx.get(ref);
      const incoming = JSON.parse(stored.json);
      const existing = current.exists ? parseStored(current.data()) : null;
      const keepExisting = Boolean(existing) && String(current.get('updatedAt') || '') > stored.updatedAt;
      const winner = keepExisting ? existing : incoming;
      const loser = keepExisting ? incoming : existing;
      if (!winner.tutor && !loser?.tutor) {
        if (!keepExisting) tx.set(ref, stored);
        return winner;
      }
      const tutor = mergeTutorPoints(loser?.tutor, winner.tutor);
      const merged = { ...winner, tutor };
      // Mapa mais novo já guardado e nada novo do tutor: não regrava.
      if (keepExisting && JSON.stringify(tutor) === JSON.stringify(existing.tutor || {})) return existing;
      const mergedStored = serializeRecord(merged, id);
      if (!mergedStored) {
        if (!keepExisting) tx.set(ref, stored);
        return winner;
      }
      tx.set(ref, keepExisting ? { ...mergedStored, updatedAt: String(current.get('updatedAt') || mergedStored.updatedAt) } : mergedStored);
      return merged;
    });
    return res.json({ record: saved });
  } catch (error) { return respondError(res, error); }
}

module.exports = { listMaps, putMap, validMapId, serializeRecord, parseStored, mergeTutorPoints };
