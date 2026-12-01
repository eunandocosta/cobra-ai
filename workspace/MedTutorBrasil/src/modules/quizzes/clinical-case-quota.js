'use strict';

// Cota semanal de questões ENARE/ENAMED avançadas geradas com o modelo caro
// (Gemini 4 Hydrogen). Esgotada a cota, o avançado continua sendo gerado, mas
// no Flash-Lite. Sem usuário autenticado (portão de acesso desligado, em
// desenvolvimento) não há cota. Se o Firestore falhar, a cota fecha: o risco
// de gastar sem controle é maior que o de gerar um lote no modelo padrão.

const DEFAULT_WEEKLY_QUOTA = 100;
const COLLECTION = 'quiz_premium_usage';

function weeklyQuota() {
  const value = Number(process.env.ENARE_ADVANCED_WEEKLY_QUOTA);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : DEFAULT_WEEKLY_QUOTA;
}

// Semana ISO (segunda a domingo, UTC), ex.: "2026-W49".
function weekKey(now = new Date()) {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date - yearStart) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function usageRef(db, uid, now) {
  return db.collection(COLLECTION).doc(`${uid}_${weekKey(now)}`);
}

async function getQuotaStatus(uid, { getDb, now = new Date() } = {}) {
  const limit = weeklyQuota();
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
      week: weekKey(now),
      enareAdvancedQuestions: FieldValue.increment(amount),
      updatedAtMs: now.getTime()
    }, { merge: true });
  } catch (error) {
    console.warn('[Quiz Quota] Não foi possível registrar o uso da cota.', error?.message || error);
  }
}

module.exports = { DEFAULT_WEEKLY_QUOTA, weeklyQuota, weekKey, getQuotaStatus, recordPremiumQuestions };
