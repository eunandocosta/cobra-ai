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
  const correctIndex = ['A', 'B', 'C', 'D', 'E'].indexOf(String(question?.gabarito || '').toUpperCase());
  const correct = correctIndex >= 0 ? options[correctIndex] : String(question?.texto_resposta_correta || '');
  const stemWords = new Set(contentWords(question?.pergunta).map(stem));
  const answer = overlapRatio(correct, stemWords);
  const distractors = options.filter((_, index) => index !== correctIndex);
  if (answer.words >= 3 && answer.ratio >= 0.75) {
    // Se as erradas também repetem o enunciado, a repetição não aponta a correta.
    const others = distractors.map(option => overlapRatio(option, stemWords).ratio);
    if (!others.length || Math.max(...others) <= answer.ratio - 0.4) return true;
  }
  return sharesDistinctiveTerms(correct, distractors, stemWords);
}

// "...médico opta por congelar as lesões... qual procedimento utiliza nitrogênio
// líquido?" com a correta "Crioterapia com nitrogênio líquido": o enunciado traz
// duas palavras que só a correta tem. Termos que as erradas também usam
// ("tipo", "hipersensibilidade") não contam.
function sharesDistinctiveTerms(correct, distractors, stemWords) {
  // O que vai entre parênteses só situa a resposta ("7 a 14 dias (doença do soro)").
  const core = String(correct || '').replace(/\([^)]*\)/g, ' ');
  const answerWords = [...new Set(contentWords(core).filter(word => word.length >= 4).map(stem))];
  // Resposta de uma palavra só que o enunciado já diz e nenhuma errada usa:
  // "qual família recebe o nome de receptores de quimiocinas?" → "Quimiocinas".
  if (answerWords.length === 1) {
    const distractorWords = new Set(distractors.flatMap(option => contentWords(option).map(stem)));
    return stemWords.has(answerWords[0]) && !distractorWords.has(answerWords[0]);
  }
  if (answerWords.length < 2) return false;
  const distractorWords = new Set(distractors.flatMap(option => contentWords(option).map(stem)));
  const shared = answerWords.filter(word => stemWords.has(word) && !distractorWords.has(word));
  return shared.length >= 2 && shared.length / answerWords.length > 0.5;
}

// "Eliminação imediata", "depuração completa", "falência total" nas erradas e
// nada disso na correta: o aluno acerta pela palavra, sem saber o conteúdo.
// Recusa quando ao menos 2 erradas, e todas menos uma, usam absolutos.
const ABSOLUTE_RE = /(?:^|[^a-z])(complet[ao]s?|completamente|tota(?:l|is)|totalmente|imediat[ao]s?|imediatamente|sempre|nunca|exclusivamente|definitiv[ao]s?|definitivamente|irrestrit[ao]s?|absolut[ao]s?|nenhum[a]?|qualquer)(?![a-z])/;
const hasAbsolute = value => ABSOLUTE_RE.test(String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());

function onlyDistractorsAreAbsolute(question) {
  const options = Array.isArray(question?.alternativas) ? question.alternativas.map(String) : [];
  const correctIndex = ['A', 'B', 'C', 'D', 'E'].indexOf(String(question?.gabarito || '').toUpperCase());
  if (correctIndex < 0 || correctIndex >= options.length || hasAbsolute(options[correctIndex])) return false;
  const wrong = options.filter((_, index) => index !== correctIndex);
  const absolute = wrong.filter(hasAbsolute).length;
  return absolute >= 2 && absolute >= wrong.length - 1;
}

// Caso em dois passos: o caso descreve o paciente e a pergunta pede um dado que
// depende do diagnóstico. Se o caso já traz esse dado ("IgG reduzida, IgA e IgM
// em queda... qual o perfil laboratorial?"), não há segundo passo. Aqui basta
// a maior parte das palavras da correta estar no enunciado, mesmo que as
// erradas repitam algumas (todas falam das mesmas imunoglobulinas).
function caseStatesAskedAnswer(question) {
  if (String(question?.sentido || '') !== 'caso_dado') return false;
  const options = Array.isArray(question?.alternativas) ? question.alternativas.map(String) : [];
  const correctIndex = ['A', 'B', 'C', 'D', 'E'].indexOf(String(question?.gabarito || '').toUpperCase());
  const correct = correctIndex >= 0 ? options[correctIndex] : String(question?.texto_resposta_correta || '');
  const stemWords = new Set(contentWords(question?.pergunta).map(stem));
  const answer = overlapRatio(correct, stemWords);
  return answer.words >= 3 && answer.ratio >= 0.6;
}

module.exports = { caseStatesAskedAnswer, correctAnswerEchoesStem, onlyDistractorsAreAbsolute, hasAbsolute, contentWords };
