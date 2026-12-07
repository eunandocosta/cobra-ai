'use strict';

// A IA devolve a letra do gabarito e o texto da resposta correta. Às vezes a
// letra aponta para outra alternativa (visto: "Crioterapia com nitrogênio
// líquido" como resposta e gabarito D = "Imiquimod creme a 5%", com a
// explicação falando do nitrogênio). Quando o texto da resposta é exatamente
// uma das alternativas, ele vale mais que a letra.
const LETTERS = ['A', 'B', 'C', 'D', 'E'];

function normalizeOption(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^\s*[a-e]\s*[).:-]\s+/, '')
    .replace(/[^a-z0-9]/g, '');
}

// Índice da alternativa igual ao texto, só quando há exatamente uma.
function indexOfAnswerText(options, answerText) {
  const target = normalizeOption(answerText);
  if (!target) return -1;
  const hits = (Array.isArray(options) ? options : []).map((option, index) => (normalizeOption(option) === target ? index : -1)).filter(index => index >= 0);
  return hits.length === 1 ? hits[0] : -1;
}

function alignAnswerKey(question) {
  if (!question || !Array.isArray(question.alternativas)) return question;
  const current = LETTERS.indexOf(String(question.gabarito || '').trim().toUpperCase());
  const byText = indexOfAnswerText(question.alternativas, question.texto_resposta_correta);
  if (byText < 0 || byText === current) return question;
  return { ...question, gabarito: LETTERS[byText], __answerKeyRealigned: true };
}

function alignAnswerKeys(questions) {
  if (!Array.isArray(questions)) return questions;
  const aligned = questions.map(alignAnswerKey);
  const fixed = aligned.filter(question => question?.__answerKeyRealigned).length;
  if (fixed) console.warn(`[Quiz Engine] Gabarito realinhado pelo texto da resposta em ${fixed} questão(ões).`);
  return aligned;
}

module.exports = { normalizeOption, indexOfAnswerText, alignAnswerKey, alignAnswerKeys };
