'use strict';

// Âncoras da questão (banco de questões compartilhado, etapa 1, 2026-12-10).
//
// Uma questão do banco só pode chegar a um aluno se a aula DELE sustenta a
// resposta. Cada questão guarda poucas âncoras, tiradas pelo código (sem IA):
//   - números da resposta certa (dose, porcentagem, prazo): todos precisam
//     aparecer na aula do aluno;
//   - termos da resposta certa e termos centrais do enunciado (até 3): pelo menos 2
//     em cada 3 precisam aparecer.
// A conferência é comparação de texto, também sem IA. Se o aluno editou a
// aula, cortou o trecho ou tem outra versão com outro valor, a questão não é
// entregue a ele.

const MAX_ANSWER_TERMS = 3;
const MAX_STEM_TERMS = 3;
const MIN_TERM_SHARE = 2 / 3;
const PREFIX = 6;

// Palavras que não dizem nada sobre o conteúdo (enunciado de prova e conectivos).
const STOPWORDS = new Set(`
a o as os um uma uns umas de do da dos das em no na nos nas por pelo pela pelos pelas para com sem sob sobre entre ate
e ou mas que se nao sim mais menos muito pouco ja como quando onde qual quais quanto quantos quantas cujo cuja
ao aos esse essa esses essas este esta estes estas isso isto aquele aquela seu sua seus suas ele ela eles elas
ser sao foi era sera esta estao tem ter pode podem deve devem caso tipo tipos forma formas parte
alternativa alternativas correta corretas incorreta incorretas verdadeira falsa afirmativa afirmativas assinale
seguinte seguintes abaixo acima respeito relacao principal principais mais provavel provavelmente
paciente pacientes anos ano dias dia meses mes horas hora apresenta apresentou apresentando quadro relata refere
caso clinico clinica exame exames achado achados resultado resultados mostra mostrou observado observada
indique explique descreva cite considere sabendo diante conduta adequada aula professor questao
`.split(/\s+/).filter(Boolean));

function normalize(value) {
  return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function words(value) {
  return normalize(value).replace(/(\d),(\d)/g, '$1.$2').split(/[^a-z0-9.]+/)
    .map(word => word.replace(/^\.+|\.+$/g, '')).filter(Boolean);
}

function numbersIn(value) {
  return [...new Set(words(value).filter(word => /^\d+(\.\d+)?$/.test(word)))];
}

// Raiz curta para aceitar plural e flexão ("mucosas" e "mucosa", "secretora" e "secretoras").
function stemOf(word) {
  return word.length > PREFIX ? word.slice(0, PREFIX) : word;
}

function contentTerms(value, minLength) {
  const seen = new Set();
  return words(value).filter(word => {
    if (/^\d/.test(word) || word.length < minLength || STOPWORDS.has(word)) return false;
    const stem = stemOf(word);
    if (seen.has(stem)) return false;
    seen.add(stem);
    return true;
  });
}

/**
 * Âncoras de uma questão: { numbers, terms }. Os termos são raízes curtas, sem acento.
 * A resposta vem primeiro (siglas como "IgA" entram com 3 letras); o enunciado
 * completa com as palavras mais longas, que são as que carregam o assunto.
 */
function extractAnchors({ question = '', answer = '', lessonText = '' } = {}) {
  // Com a aula de quem gerou, só vale o que está nela: palavra que a IA
  // acrescentou ("Na imunologia humana, …") não pode barrar a aula do colega.
  const source = String(lessonText || '').trim() ? lessonIndex(lessonText) : null;
  const inSource = word => !source || source.stems.has(stemOf(word));
  const numbers = numbersIn(answer).filter(number => !source || source.numbers.has(number)).slice(0, 4);
  const answerTerms = contentTerms(answer, 3).filter(inSource).slice(0, MAX_ANSWER_TERMS);
  const taken = new Set(answerTerms.map(stemOf));
  const stemTerms = contentTerms(question, 5)
    .filter(word => !taken.has(stemOf(word)) && inSource(word))
    .sort((a, b) => b.length - a.length)
    .slice(0, MAX_STEM_TERMS);
  return { numbers, terms: [...answerTerms, ...stemTerms].map(stemOf) };
}

// Índice da aula feito uma vez por pedido: números inteiros e raízes das palavras.
function lessonIndex(lessonText = '') {
  const all = words(lessonText);
  return {
    numbers: new Set(all.filter(word => /^\d+(\.\d+)?$/.test(word))),
    stems: new Set(all.filter(word => !/^\d/.test(word)).map(stemOf))
  };
}

/**
 * A aula do aluno sustenta a questão? Todos os números e pelo menos 2 em 3 termos.
 * Questão sem âncora nenhuma não pode ser conferida e não é entregue.
 */
function anchorsMatch(anchors = {}, lesson) {
  const index = lesson && lesson.stems ? lesson : lessonIndex(lesson);
  const numbers = Array.isArray(anchors.numbers) ? anchors.numbers : [];
  const terms = Array.isArray(anchors.terms) ? anchors.terms : [];
  if (!numbers.length && !terms.length) return false;
  if (numbers.some(number => !index.numbers.has(String(number)))) return false;
  if (!terms.length) return true;
  const found = terms.filter(term => index.stems.has(String(term))).length;
  return found >= Math.ceil(terms.length * MIN_TERM_SHARE);
}

module.exports = { extractAnchors, anchorsMatch, lessonIndex, normalize, words, STOPWORDS };
