'use strict';

// Casos ENARE/ENAMED avançados aprovados que o Hydrogen gerou, guardados por
// aula e por disciplina. Quando o avançado precisa sair no Flash-Lite (cota
// semanal esgotada ou Hydrogen fora do ar), eles entram no pedido como exemplo
// do nível de raciocínio esperado. Falhas no Firestore nunca bloqueiam a geração.

const crypto = require('crypto');

const COLLECTION = 'enare_case_examples';
const MAX_STORED = 6;
const MAX_IN_PROMPT = 3;

const sha = value => crypto.createHash('sha1').update(String(value || '')).digest('hex').slice(0, 24);
const normalize = value => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const clip = (value, max) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);

function exampleKeys({ materialId = '', materialText = '', subject = '' } = {}) {
  const keys = [];
  const material = materialId ? `id:${materialId}` : (materialText ? `txt:${String(materialText).slice(0, 20000)}` : '');
  if (material) keys.push(`m_${sha(material)}`);
  if (normalize(subject)) keys.push(`s_${sha(normalize(subject))}`);
  return keys;
}

function compactExample(item = {}) {
  const options = item.quizOptions || item.alternativas || item.options || [];
  const correctIndex = Number.isInteger(item.correctIndex) ? item.correctIndex : -1;
  const correct = item.correctAnswerText || item.resposta_correta || (correctIndex >= 0 ? options[correctIndex] : '') || item.answer || '';
  const example = {
    caso: clip(item.vignette, 900),
    pergunta: clip(item.question || item.pergunta, 900),
    alternativas: (Array.isArray(options) ? options : []).map(option => clip(option, 240)).slice(0, 5),
    correta: clip(correct, 240)
  };
  return example.pergunta && example.correta && example.alternativas.length >= 4 ? example : null;
}

function buildExamplesBlock(examples = []) {
  const list = (Array.isArray(examples) ? examples : []).filter(Boolean).slice(0, MAX_IN_PROMPT);
  if (!list.length) return '';
  return `--- EXEMPLOS DE QUESTÕES AVANÇADAS NO PADRÃO ESPERADO ---
Imite o NÍVEL DE RACIOCÍNIO destes exemplos: o caso clínico exige DECIDIR diagnóstico, exame ou conduta, e não apenas lembrar mecanismo ou definição. Não copie os casos, os temas nem as alternativas; o conteúdo vem só do material abaixo.
${list.map((example, index) => `${index + 1}. ${JSON.stringify(example)}`).join('\n')}
--- FIM DOS EXEMPLOS ---

`;
}

async function loadExamples(context, { getDb } = {}) {
  try {
    const db = getDb();
    const found = [];
    for (const key of exampleKeys(context)) {
      const snapshot = await db.collection(COLLECTION).doc(key).get();
      const items = snapshot.exists ? snapshot.data().examples : [];
      for (const example of Array.isArray(items) ? items : []) {
        if (found.length >= MAX_IN_PROMPT) break;
        if (!found.some(existing => existing.pergunta === example.pergunta)) found.push(example);
      }
      if (found.length >= MAX_IN_PROMPT) break;
    }
    return found;
  } catch (error) {
    console.warn('[ENARE] Não foi possível ler os casos de exemplo:', error?.message || error);
    return [];
  }
}

// Guarda os mais recentes primeiro; cada documento tem no máximo 6 casos (~6 KB).
async function saveExamples(context, items = [], { getDb } = {}) {
  const fresh = (Array.isArray(items) ? items : []).map(compactExample).filter(Boolean);
  if (!fresh.length) return 0;
  try {
    const db = getDb();
    await Promise.all(exampleKeys(context).map(async key => {
      const ref = db.collection(COLLECTION).doc(key);
      const snapshot = await ref.get();
      const previous = snapshot.exists && Array.isArray(snapshot.data().examples) ? snapshot.data().examples : [];
      const merged = [...fresh, ...previous.filter(old => !fresh.some(item => item.pergunta === old.pergunta))].slice(0, MAX_STORED);
      await ref.set({ examples: merged, updatedAt: new Date().toISOString() });
    }));
    return fresh.length;
  } catch (error) {
    console.warn('[ENARE] Não foi possível guardar os casos de exemplo:', error?.message || error);
    return 0;
  }
}

module.exports = { COLLECTION, exampleKeys, compactExample, buildExamplesBlock, loadExamples, saveExamples };
