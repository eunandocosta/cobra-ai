'use strict';

// Questão com duas respostas certas. A revisão comum recebe o gabarito e tende a
// defendê-lo (no teste de 08/12/2026 deixou passar "hemocultura de baixo rendimento",
// que vale para celulite e erisipela). Aqui a checagem é CEGA: o modelo vê só o
// enunciado e as alternativas e diz quais satisfazem tudo o que o enunciado descreve.
// Mais de uma => a questão não separa as alternativas.
//
// Teste de 08/12/2026 (23 ambíguas conhecidas, 23 boas, 120 reais): Luna, Haiku e
// Flash-Lite pegaram 23/23 sem acusar nenhuma boa; nas reais o Luna acusou 2 a 3 em
// 120 (duas com defeito de verdade) e o Haiku 5, com mais alarmes falsos.

const BATCH_SIZE = 6;
const LETTERS = 'ABCDE';

const VERDICTS = Object.freeze({
  ok: 'ok',
  // O gabarito satisfaz o enunciado, e outra alternativa também.
  twoAnswers: 'duas_respostas',
  // O modelo não aceitou o gabarito e apontou outra alternativa; só vale com a
  // confirmação de um segundo modelo, porque é aqui que um modelo sozinho mais erra.
  doubtfulKey: 'gabarito_duvidoso'
});

function normalizeQuestion(question = {}, index = 0) {
  const options = (Array.isArray(question.alternativas) ? question.alternativas : [])
    .map(option => String(option == null ? '' : option).replace(/\s+/g, ' ').trim()).slice(0, LETTERS.length);
  const key = String(question.gabarito || '').trim().toUpperCase().slice(0, 1);
  return {
    indice: index,
    id: question.id == null ? '' : String(question.id),
    pergunta: String(question.pergunta || '').replace(/\s+/g, ' ').trim().slice(0, 1500),
    alternativas: options.map(option => option.slice(0, 300)),
    gabarito: LETTERS.slice(0, options.length).includes(key) ? key : ''
  };
}

function isCheckable(item) {
  return item.pergunta.length >= 12 && item.alternativas.length >= 3 && item.alternativas.every(Boolean) && !!item.gabarito;
}

function buildBlindPrompt(batch) {
  return `Você é médico e professor. Para cada questão abaixo, NÃO há gabarito: julgue só pelo conhecimento médico de livro-texto.
Para cada alternativa, diga se ela satisfaz TUDO o que o enunciado descreve. Seja literal: se a característica descrita também vale para a alternativa, ela satisfaz, mesmo que outra alternativa seja a mais típica.
${batch.map((item, position) => `[${position}] ${item.pergunta}\n    ${item.alternativas.map((option, index) => `${LETTERS[index]}) ${option}`).join(' | ')}`).join('\n')}
Retorne JSON: {"questoes":[{"indice":0,"satisfazem":["A","D"]}]}  (em "satisfazem", as letras de todas as alternativas que satisfazem o enunciado)`;
}

function parseBlindReply(text, batch) {
  const raw = String(text || '').replace(/```json|```/g, '').trim();
  let parsed;
  try { parsed = JSON.parse(raw); } catch (error) { parsed = JSON.parse(raw.replace(/,\s*([}\]])/g, '$1')); }
  const byPosition = new Map();
  for (const entry of Array.isArray(parsed?.questoes) ? parsed.questoes : []) {
    const item = batch[Number(entry?.indice)];
    if (!item || byPosition.has(item.indice)) continue;
    const valid = LETTERS.slice(0, item.alternativas.length);
    const letters = [...new Set((Array.isArray(entry?.satisfazem) ? entry.satisfazem : [])
      .map(letter => String(letter || '').trim().toUpperCase().slice(0, 1)).filter(letter => letter && valid.includes(letter)))].sort();
    byPosition.set(item.indice, letters);
  }
  return byPosition;
}

function usageOf(generated) {
  const meta = generated?.result?.response?.usageMetadata || {};
  return { model: generated?.modelName || '', promptTokens: meta.promptTokenCount || 0, outputTokens: meta.candidatesTokenCount || 0 };
}

async function askBlind(items, models, { genAI, generateWith }, usage) {
  const answers = new Map();
  for (let start = 0; start < items.length; start += BATCH_SIZE) {
    const batch = items.slice(start, start + BATCH_SIZE);
    try {
      const generated = await generateWith(genAI, { generationConfig: { temperature: 0, responseMimeType: 'application/json' } }, buildBlindPrompt(batch), models);
      usage.push(usageOf(generated));
      parseBlindReply(generated.result.response.text(), batch).forEach((letters, indice) => answers.set(indice, letters));
    } catch (error) {
      // Sem veredito, a questão segue como está: a checagem nunca derruba por falha.
      console.warn('[Quiz Engine] Checagem cega de duas respostas indisponível neste lote.', error?.message || error);
    }
  }
  return answers;
}

/**
 * @param {object[]} questions  cada uma com pergunta, alternativas[], gabarito (letra) e, opcional, id
 * @param {{genAI: object, generateWith: Function, models: string[]}} deps
 *   generateWith(genAI, options, prompt, models) => { result, modelName }
 *   models: cadeia já filtrada pelos fornecedores com chave; o 1º julga, o 2º confirma gabarito duvidoso
 * @returns {Promise<{results: {indice:number,id:string,verdict:string,alsoFits:string[],satisfy:string[],checked:boolean}[], usage: object[]}>}
 */
async function checkAmbiguity(questions, deps = {}) {
  const { genAI, generateWith, models = [] } = deps;
  const items = (Array.isArray(questions) ? questions : []).map(normalizeQuestion);
  const results = items.map(item => ({ indice: item.indice, id: item.id, verdict: VERDICTS.ok, alsoFits: [], satisfy: [], checked: false }));
  const usage = [];
  const checkable = items.filter(isCheckable);
  if (!checkable.length || !generateWith || !models.length) return { results, usage };

  const first = await askBlind(checkable, [models[0]], { genAI, generateWith }, usage);
  const doubtful = [];
  for (const item of checkable) {
    const letters = first.get(item.indice);
    if (!letters) continue;
    const result = results[item.indice];
    result.checked = true;
    result.satisfy = letters;
    const others = letters.filter(letter => letter !== item.gabarito);
    if (!others.length) continue;
    if (letters.includes(item.gabarito)) {
      result.verdict = VERDICTS.twoAnswers;
      result.alsoFits = others;
    } else {
      doubtful.push(item);
    }
  }
  // Gabarito recusado: só conta se um segundo modelo, de outro fornecedor, também recusar.
  if (doubtful.length && models[1]) {
    const second = await askBlind(doubtful, [models[1]], { genAI, generateWith }, usage);
    for (const item of doubtful) {
      const letters = second.get(item.indice);
      if (!letters || letters.includes(item.gabarito)) continue;
      const others = letters.filter(letter => results[item.indice].satisfy.includes(letter));
      if (!others.length) continue;
      results[item.indice].verdict = VERDICTS.doubtfulKey;
      results[item.indice].alsoFits = others;
    }
  }
  const flagged = results.filter(result => result.verdict !== VERDICTS.ok);
  console.info(`[Quiz Engine] Checagem cega: ${checkable.length} conferida(s), ${flagged.length} com duas respostas ou gabarito duvidoso.`);
  return { results, usage };
}

// Regra gratuita: o comentário de uma alternativa ERRADA que começa admitindo que ela
// também cabe ("Também tem hemocultura de baixo rendimento, mas...") denuncia a questão.
const ADMISSION = /^\s*(?:ela |ele |essa? |este |esta |isso )?(?:tamb[ée]m|igualmente)\s+(?:tem|t[êe]m|[ée]|s[ãa]o|pode|podem|apresenta|apresentam|cursa|cursam|ocorre|ocorrem|causa|causam|cabe|cabem|possui|possuem|est[áa]|mostra|mostram|leva|levam|faz|fazem|age|agem|atua|atuam|inibe|inibem|acomete|acometem)(?![\wÀ-ÿ])/i;

function commentAdmitsItFits(comment) {
  return ADMISSION.test(String(comment || ''));
}

/**
 * @param {string[]} comments  comentário de cada alternativa, na ordem das alternativas
 * @param {number} correctIndex
 * @returns {number[]} índices das alternativas erradas cujo comentário admite que cabem
 */
function admittedDistractors(comments, correctIndex) {
  return (Array.isArray(comments) ? comments : [])
    .map((comment, index) => (index !== correctIndex && commentAdmitsItFits(comment) ? index : -1))
    .filter(index => index >= 0);
}

module.exports = { VERDICTS, BATCH_SIZE, buildBlindPrompt, parseBlindReply, checkAmbiguity, commentAdmitsItFits, admittedDistractors };
