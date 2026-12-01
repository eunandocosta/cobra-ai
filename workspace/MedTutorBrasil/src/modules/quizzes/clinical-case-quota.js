'use strict';

// Cota mensal de questões ENARE/ENAMED avançadas geradas com o modelo caro
// (Gemini 4 Hydrogen). Esgotada a cota, o avançado continua sendo gerado, mas
// no Flash-Lite. Sem usuário autenticado (portão de acesso desligado, em
// desenvolvimento) não há cota. Se o Firestore falhar, a cota fecha: o risco
// de gastar sem controle é maior que o de gerar um lote no modelo padrão.

const DEFAULT_MONTHLY_QUOTA = 100;
const COLLECTION = 'quiz_premium_usage';

function monthlyQuota() {
  const value = Number(process.env.ENARE_ADVANCED_MONTHLY_QUOTA);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : DEFAULT_MONTHLY_QUOTA;
}

function monthKey(now = new Date()) {
  return now.toISOString().slice(0, 7);
}

function usageRef(db, uid, now) {
  return db.collection(COLLECTION).doc(`${uid}_${monthKey(now)}`);
}

async function getQuotaStatus(uid, { getDb, now = new Date() } = {}) {
  const limit = monthlyQuota();
  if (!uid) return { limited: false, limit, used: 0, remaining: Infinity };
  try {
    const snapshot = await usageRef(getDb(), uid, now).get();
    const used = Math.max(0, Number(snapshot.exists ? snapshot.data().enareAdvancedQuestions : 0) || 0);
    return { limited: true, limit, used, remaining: Math.max(0, limit - used) };
  } catch (error) {
    console.warn('[Quiz Quota] Não foi possível ler a cota; usando o modelo padrão.', error?.message || error);
    return { limited: true, limit, used: limit, remaining: 0, unavailable: true };
  }
}

async function recordPremiumQuestions(uid, count, { getDb, now = new Date() } = {}) {
  const amount = Math.max(0, Math.floor(Number(count) || 0));
  if (!uid || !amount) return;
  try {
    const { FieldValue } = require('firebase-admin/firestore');
    await usageRef(getDb(), uid, now).set({
      uid,
      month: monthKey(now),
      enareAdvancedQuestions: FieldValue.increment(amount),
      updatedAtMs: now.getTime()
    }, { merge: true });
  } catch (error) {
    console.warn('[Quiz Quota] Não foi possível registrar o uso da cota.', error?.message || error);
  }
}

module.exports = { DEFAULT_MONTHLY_QUOTA, monthlyQuota, monthKey, getQuotaStatus, recordPremiumQuestions };
