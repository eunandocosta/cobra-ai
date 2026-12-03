'use strict';

// A alternativa correta que repete as palavras do enunciado entrega a resposta:
// "qual camada é responsável pelo alojamento de células imunes e suporte
// vascular?" com a correta "Alojamento de células imunes e suporte vascular".
// Regra sem custo: descarta quando quase todas as palavras de conteúdo da
// correta (pelo menos 3) já estão no enunciado e as erradas repetem bem menos.
const STOPWORDS = new Set(('a o as os um uma uns umas de da do das dos e ou em na no nas nos por pela pelo pelas pelos para com sem que qual quais se sua seu suas seus ao aos à às é são ser foi como mais menos muito pouco entre sobre sob este esta esse essa isso isto ele ela eles elas lhe ' +
  'cada todo toda todos todas outro outra outros outras mesmo mesma mesmos mesmas também apenas sempre nunca').split(/\s+/));

function contentWords(value) {
  return String(value || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(word => word.length >= 3 && !STOPWORDS.has(word));
}

// Plural e singular contam como a mesma palavra ("imunes" = "imune").
const stem = word => word.replace(/(?:oes|aes|es|s)$/, '');

function overlapRatio(option, stemWords) {
  const words = [...new Set(contentWords(option).map(stem))];
  if (!words.length) return { words: 0, ratio: 0 };
  const hits = words.filter(word => stemWords.has(word)).length;
  return { words: words.length, ratio: hits / words.length };
}

function correctAnswerEchoesStem(question) {
  const options = Array.isArray(question?.alternativas) ? question.alternativas.map(String) : [];
  const correctIndex = ['A', 'B', 'C', 'D'].indexOf(String(question?.gabarito || '').toUpperCase());
  const correct = correctIndex >= 0 ? options[correctIndex] : String(question?.texto_resposta_correta || '');
  const stemWords = new Set(contentWords(question?.pergunta).map(stem));
  const answer = overlapRatio(correct, stemWords);
  if (answer.words < 3 || answer.ratio < 0.75) return false;
  // Se as erradas também repetem o enunciado, a repetição não aponta a correta.
  const others = options.filter((_, index) => index !== correctIndex).map(option => overlapRatio(option, stemWords).ratio);
  return !others.length || Math.max(...others) <= answer.ratio - 0.4;
}

module.exports = { correctAnswerEchoesStem, contentWords };
