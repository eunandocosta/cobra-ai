'use strict';

// Flashcard com pergunta aberta. A frente do flashcard é o enunciado da múltipla
// escolha SEM as alternativas, então uma pergunta que separava bem as opções pode
// aceitar outra resposta quando vira pergunta aberta (08/12/2026: "Qual forma de
// dermatofitose, comum em homens adultos, com placas pruriginosas?" aceita tinea
// pedis, mas o gabarito era tinea cruris).
//
// O corretor lia o detalhe do gabarito ("virilha") como se estivesse na pergunta e
// dava 0% (4 de 4 no teste). Agora ele precisa copiar o TRECHO da pergunta que torna
// a resposta errada, e o código confere se esse trecho existe. Sem trecho, uma
// checagem sem gabarito decide. Teste de 08/12/2026 (Luna, 22 casos em 2 rodadas):
// 22/22 certos, inclusive tinea pedis aceita e tinea capitis, doxiciclina na sífilis
// e radiografia para confirmar tuberculose continuando erradas.
//
// Quando outra resposta é aceita porque a pergunta não a exclui, a frente é
// reescrita com o detalhe que separa as duas (o card se conserta sozinho).

function normalizeText(value) {
  return String(value == null ? '' : value)
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// O trecho citado precisa existir na pergunta visível. Reticências separam pedaços:
// cada pedaço precisa estar lá. Trecho curto demais ("a", "de") não prova nada.
function excerptInQuestion(question, excerpt) {
  const text = normalizeText(question);
  const parts = String(excerpt || '').split(/\.{3}|…/).map(normalizeText).filter(Boolean);
  if (!text || !parts.length) return false;
  if (parts.join(' ').replace(/\s/g, '').length < 4) return false;
  return parts.every(part => ` ${text} `.includes(` ${part} `));
}

function parseJson(text) {
  const raw = String(text || '').replace(/```json|```/g, '').trim();
  try { return JSON.parse(raw); } catch (error) {
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try { return JSON.parse(match[0].replace(/,\s*([}\]])/g, '$1')); } catch (error2) { return null; }
  }
}

function usageOf(generated) {
  const meta = generated?.result?.response?.usageMetadata || {};
  return { model: generated?.modelName || '', promptTokens: meta.promptTokenCount || 0, outputTokens: meta.candidatesTokenCount || 0 };
}

function buildBlindFitPrompt(question, studentAnswer) {
  return `Você é médico e professor. Pergunta de um flashcard médico, SEM alternativas e SEM gabarito:
"${question}"
Resposta do aluno: "${studentAnswer}"
Separe a pergunta em cada exigência que ela faz (o tipo de coisa pedida e cada característica citada, incluindo palavras como "mais comum", "primeira linha", "confirma", "típica"). Para cada exigência, diga se ela VALE para a resposta do aluno pelo conhecimento de livro-texto. Seja literal: não compare com outras respostas possíveis e não decida qual seria a mais típica; julgue só se a característica escrita vale para a resposta do aluno. Não invente exigências que não estão escritas.
Retorne JSON: {"exigencias":[{"trecho":"trecho da pergunta","vale":"sim" ou "nao"}]}`;
}

async function askFits(question, studentAnswer, model, { genAI, generateWith }) {
  const generated = await generateWith(genAI, { generationConfig: { temperature: 0, responseMimeType: 'application/json' } }, buildBlindFitPrompt(question, studentAnswer), [model]);
  const parsed = parseJson(generated?.result?.response?.text());
  const items = (Array.isArray(parsed?.exigencias) ? parsed.exigencias : []).filter(entry => entry && entry.trecho);
  if (!items.length) return null;
  const failed = items.filter(entry => !normalizeText(entry.vale).startsWith('sim')).map(entry => String(entry.trecho).trim());
  return { fits: failed.length === 0, failed, model: generated?.modelName || model, usage: usageOf(generated) };
}

// Checagem cega, exigência por exigência: só a pergunta e a resposta do aluno, sem
// gabarito. Perguntar "cabe ou não?" de uma vez não serve: o modelo responde qual é a
// mais típica (8/9 vezes recusou tinea pedis "porque o típico é cruris"). Por partes,
// o Luna acertou 23/24 e o Haiku 24/24 (08/12/2026). Se o 1º modelo recusa, o 2º
// confere; basta um ver todas as exigências valendo. Nos 18 casos errados de
// verdade, nenhum dos dois aceitou nenhuma vez.
// checked=false quando nenhum modelo respondeu (quem chama mantém a nota original).
async function confirmFitsBlind({ question, studentAnswer }, deps) {
  const models = (Array.isArray(deps.models) ? deps.models : []).slice(0, 2);
  let checked = false;
  let failed = [];
  for (const model of models) {
    try {
      const verdict = await askFits(question, studentAnswer, model, deps);
      if (!verdict) continue;
      checked = true;
      if (verdict.fits) return { checked: true, fits: true, failed: [], model: verdict.model };
      if (!failed.length) failed = verdict.failed;
    } catch (error) {
      console.warn(`⚠️ [Flashcard] Checagem cega da resposta falhou em ${model}:`, error.message);
    }
  }
  return { checked, fits: false, failed };
}

// Palavras que identificam o gabarito (primeira linha, antes do "Ponto-chave").
// A frente nova não pode trazer nenhuma delas, senão entrega a resposta.
function answerSignature(referenceAnswer) {
  const head = String(referenceAnswer || '').split(/\n|💡|ponto-chave/i)[0];
  const stop = new Set(['tinea', 'tinha', 'forma', 'doenca', 'sindrome', 'tipo', 'clinica', 'agente', 'causada', 'para', 'como', 'pela', 'pelo', 'mais', 'com', 'sem', 'dose', 'unica', 'via']);
  return [...new Set(normalizeText(head).split(' ').filter(word => word.length >= 5 && !stop.has(word)))];
}

function buildRewritePrompt({ question, referenceAnswer, alsoAccepted }) {
  return `Você revisa flashcards médicos. A pergunta abaixo ficou ABERTA: além do gabarito, outra resposta também satisfaz tudo o que ela diz.
Pergunta atual: ${question}
Gabarito: ${referenceAnswer}
Outra resposta que também cabe hoje: ${alsoAccepted}
Reescreva a pergunta acrescentando o detalhe clínico que separa o gabarito da outra resposta (por exemplo, a localização, a idade, o exame ou o achado típico que está no gabarito).
Regras: mantenha o estilo e o assunto; uma pergunta só, terminando em "?"; NÃO escreva a resposta nem o nome do gabarito na pergunta; depois da mudança, "${alsoAccepted}" precisa ficar errada por causa de um trecho da pergunta.
Retorne JSON: {"pergunta":"nova pergunta","trecho_que_exclui":"trecho literal da nova pergunta que torna '${alsoAccepted}' errada"}`;
}

// Reescreve a frente com o detalhe que separa as respostas. Devolve null quando a
// reescrita não serve (entrega a resposta, não exclui a outra, igual à antiga).
async function rewriteOpenFront({ question, referenceAnswer, alsoAccepted }, { genAI, generateWith, models }) {
  if (!question || !referenceAnswer || !alsoAccepted) return null;
  try {
    const generated = await generateWith(genAI, { generationConfig: { temperature: 0.2, responseMimeType: 'application/json' } }, buildRewritePrompt({ question, referenceAnswer, alsoAccepted }), models);
    const parsed = parseJson(generated?.result?.response?.text());
    const front = String(parsed?.pergunta || '').replace(/\s+/g, ' ').trim();
    if (front.length < 20 || front.length > 700 || !front.endsWith('?')) return null;
    if (normalizeText(front) === normalizeText(question)) return null;
    const words = ` ${normalizeText(front)} `;
    if (answerSignature(referenceAnswer).some(word => words.includes(` ${word} `))) return null;
    if (!excerptInQuestion(front, parsed?.trecho_que_exclui)) return null;
    return { front, excludedBy: String(parsed.trecho_que_exclui).trim(), usage: usageOf(generated) };
  } catch (error) {
    console.warn('⚠️ [Flashcard] Reescrita da pergunta aberta falhou:', error.message);
    return null;
  }
}

/**
 * Decide a nota final a partir do que o corretor devolveu.
 * - Nota baixa sem trecho da pergunta que exclua a resposta → checagem cega; se a
 *   resposta cabe, crédito integral e a pergunta é marcada como aberta.
 * - contest (botão "Não concordo"): a checagem cega roda sempre que a nota não foi cheia.
 * - Nota alta com resposta diferente do gabarito e sem trecho que a exclua → aberta.
 */
async function reviewGrade({ question, studentAnswer, accuracy, excerpt, differentAnswer, contest = false }, deps) {
  const quoted = excerptInQuestion(question, excerpt);
  const result = { accuracy, openQuestion: false, excludedBy: quoted ? String(excerpt).trim() : '', blind: null };
  if (accuracy > 80) {
    result.openQuestion = Boolean(differentAnswer) && !quoted;
    return result;
  }
  // O trecho citado pode existir e mesmo assim não excluir nada ("comum em homens
  // adultos" vale para tinea pedis também). Por isso, quando o aluno respondeu OUTRA
  // coisa, a checagem por exigência roda mesmo com trecho.
  if (contest || (accuracy <= 50 && (differentAnswer || !quoted))) {
    const blind = await confirmFitsBlind({ question, studentAnswer }, deps);
    result.blind = blind;
    if (blind.checked && blind.fits) {
      result.accuracy = 100;
      result.openQuestion = true;
      result.excludedBy = '';
    } else if (blind.checked && blind.failed.length) {
      const failedInQuestion = blind.failed.find(part => excerptInQuestion(question, part));
      if (failedInQuestion) result.excludedBy = failedInQuestion;
    }
  }
  return result;
}

module.exports = {
  normalizeText,
  excerptInQuestion,
  answerSignature,
  confirmFitsBlind,
  rewriteOpenFront,
  reviewGrade,
  buildBlindFitPrompt,
  buildRewritePrompt
};
