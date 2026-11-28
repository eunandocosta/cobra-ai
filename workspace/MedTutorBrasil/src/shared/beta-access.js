// Acesso às funções beta (validação em bases científicas). Papéis com acesso: desenvolvedor e admin.
const { getFirebaseAuth, getFirebaseFirestore } = require('./firebase-admin');

const BETA_ROLES = Object.freeze(['developer', 'admin']);

// Não lança erro: sem sessão válida, o usuário simplesmente não tem acesso beta.
async function resolveBetaAccess(req) {
  const token = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
  if (!token) return { uid: '', role: 'user', isDeveloper: false };
  try {
    const decoded = await getFirebaseAuth().verifyIdToken(token);
    const snapshot = await getFirebaseFirestore().collection('users').doc(decoded.uid).get();
    const role = snapshot.exists ? String(snapshot.data()?.role || 'user') : 'user';
    return { uid: decoded.uid, role, isDeveloper: BETA_ROLES.includes(role) };
  } catch (error) {
    return { uid: '', role: 'user', isDeveloper: false };
  }
}

module.exports = { resolveBetaAccess, BETA_ROLES };
