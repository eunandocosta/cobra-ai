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
  doubtfulKey: 'gabarito_duvidoso',
  // Nenhuma alternativa responde ao enunciado (ex.: pergunta "qual camada" com o
  // gabarito sendo uma função). Mesma confirmação do gabarito recusado.
  noAnswer: 'nenhuma_responde'
});

function normalizeQuestion(question = {}, index = 0) {
  const options = (Array.isArray(question.alternativas) ? question.alternativas : [])
    .map(option => String(option == null ? '' : option).replace(/\s+/g, ' ').trim()).slice(0, LETTERS.length);
  const key = String(question.gabarito || '').trim().toUpperCase().slice(0, 1);
  return {
    indice: index,
    id: question.id == null ? '' : String(question.id),
    pergunta: String(question.pergunta || '').replace(/\s+/g, ' ').trim().slice(0, 2500),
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

// O Flash-Lite às vezes devolve a lista solta ([{...}]) em vez de {"questoes":[...]}.
// Antes isso virava "nenhum veredito" sem aviso; agora os dois formatos valem.
function entriesOf(parsed, key) {
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.[key])) return parsed[key];
  const list = parsed && typeof parsed === 'object' ? Object.values(parsed).find(value => Array.isArray(value)) : null;
  return Array.isArray(list) ? list : [];
}

function parseBlindReply(text, batch) {
  const raw = String(text || '').replace(/```json|```/g, '').trim();
  let parsed;
  try { parsed = JSON.parse(raw); } catch (error) { parsed = JSON.parse(raw.replace(/,\s*([}\]])/g, '$1')); }
  const byPosition = new Map();
  for (const entry of entriesOf(parsed, 'questoes')) {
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
  const batches = [];
  for (let start = 0; start < items.length; start += BATCH_SIZE) batches.push(items.slice(start, start + BATCH_SIZE));
  await Promise.all(batches.map(async batch => {
    try {
      const generated = await generateWith(genAI, { generationConfig: { temperature: 0, responseMimeType: 'application/json' } }, buildBlindPrompt(batch), models);
      usage.push(usageOf(generated));
      parseBlindReply(generated.result.response.text(), batch).forEach((letters, indice) => answers.set(indice, letters));
    } catch (error) {
      // Sem resposta, o lote fica SEM veredito deste modelo: quem chama decide (a geração
      // não entrega questão sem os vereditos exigidos; as salvas tentam de novo depois).
      console.warn(`[Quiz Engine] Checagem cega de duas respostas indisponível neste lote (${models.join(', ')}).`, error?.message || error);
    }
  }));
  return answers;
}

// Quantos modelos diferentes julgam cada questão. 1 = o custo de sempre (o 2º modelo só
// confirma gabarito recusado); 2 = barreira dupla (AMBIGUITY_JUDGES=2), ~4x o custo.
const DEFAULT_JUDGES = 1;
// Segunda barreira: fração sorteada das questões que o juiz aprovou e que um SEGUNDO
// modelo confere de novo (AMBIGUITY_SECOND_SAMPLE, 0 a 1). Pega parte do que o primeiro
// deixou passar e mede, nos logs, quanto ele deixa passar.
const DEFAULT_SECOND_SAMPLE = 0.25;

/**
 * `judges` modelos diferentes julgam às cegas (1 por padrão). Basta UM apontar outra
 * alternativa junto com o gabarito para a questão ser acusada (duas_respostas).
 * Gabarito recusado: com 1 juiz, outro modelo confirma e só vale se os dois recusarem;
 * com 2 juízes no modo estrito (geração), basta um recusar.
 * Modelo que falha é substituído pelo próximo da cadeia; questão que não juntou os
 * vereditos exigidos sai com checked=false (falha fechada: quem gera não entrega).
 *
 * @param {object[]} questions  cada uma com pergunta, alternativas[], gabarito (letra) e, opcional, id
 * @param {{genAI: object, generateWith: Function, models: string[], strict?: boolean, judges?: number}} deps
 *   generateWith(genAI, options, prompt, models) => { result, modelName }
 *   models: cadeia já filtrada pelos fornecedores com chave
 * @returns {Promise<{results: {indice:number,id:string,verdict:string,alsoFits:string[],satisfy:string[],checkable:boolean,checked:boolean,judges:number}[], usage: object[]}>}
 */
async function checkAmbiguity(questions, deps = {}) {
  const { genAI, generateWith, models = [], strict = false, judges = DEFAULT_JUDGES, secondSample = 0, random = Math.random } = deps;
  const items = (Array.isArray(questions) ? questions : []).map(normalizeQuestion);
  const results = items.map(item => ({ indice: item.indice, id: item.id, verdict: VERDICTS.ok, alsoFits: [], satisfy: [], checkable: isCheckable(item), checked: false, judges: 0 }));
  const usage = [];
  const checkable = items.filter(isCheckable);
  if (!checkable.length || !generateWith || !models.length) return { results, usage };

  const required = Math.max(1, Math.min(Number(judges) || DEFAULT_JUDGES, 2, models.length));
  const verdicts = new Map(checkable.map(item => [item.indice, []]));
  const judgedBy = new Map(checkable.map(item => [item.indice, []]));
  const ask = async (list, model) => (await askBlind(list, [model], { genAI, generateWith }, usage)).forEach((letters, indice) => { verdicts.get(indice)?.push(letters); judgedBy.get(indice)?.push(model); });
  // Os juízes julgam em paralelo; os demais modelos só entram para cobrir quem falhou.
  await Promise.all(models.slice(0, required).map(model => ask(checkable, model)));
  for (const model of models.slice(required)) {
    const missing = checkable.filter(item => verdicts.get(item.indice).length < required);
    if (!missing.length) break;
    await ask(missing, model);
  }
  // Com um juiz só, gabarito recusado (outra letra ou nenhuma) pede a confirmação de
  // outro modelo (é onde um modelo sozinho mais erra). Só as recusadas vão, então o
  // custo quase não muda. Na geração (strict), recusa sem confirmação = não conferida.
  if (required === 1) {
    for (const model of models) {
      const doubtful = checkable.filter(item => {
        const judged = verdicts.get(item.indice);
        return judged.length === 1 && !judged[0].includes(item.gabarito) && !judgedBy.get(item.indice).includes(model);
      });
      if (doubtful.length) await ask(doubtful, model);
    }
  }

  // Sorteio da segunda barreira: só entre as que o juiz aprovou (só o gabarito satisfaz).
  const sampled = new Set();
  const rate = Math.max(0, Math.min(Number(secondSample) || 0, 1));
  if (required === 1 && rate > 0) {
    const approved = checkable.filter(item => {
      const judged = verdicts.get(item.indice);
      return judged.length === 1 && judged[0].length === 1 && judged[0][0] === item.gabarito && random() < rate;
    });
    const second = approved.length ? models.find(model => approved.some(item => !judgedBy.get(item.indice).includes(model))) : null;
    if (second) {
      const list = approved.filter(item => !judgedBy.get(item.indice).includes(second));
      list.forEach(item => sampled.add(item.indice));
      await ask(list, second);
    }
  }

  for (const item of checkable) {
    const result = results[item.indice];
    const judged = verdicts.get(item.indice);
    result.sampled = sampled.has(item.indice) && judged.length > 1;
    result.judges = judged.length;
    result.checked = judged.length >= required;
    result.satisfy = [...new Set(judged.flat())].sort();
    const accepting = judged.filter(letters => letters.includes(item.gabarito));
    const twoAnswers = [...new Set(accepting.flatMap(letters => letters.filter(letter => letter !== item.gabarito)))].sort();
    const refusing = judged.filter(letters => !letters.includes(item.gabarito));
    if (twoAnswers.length) {
      result.verdict = VERDICTS.twoAnswers;
      result.alsoFits = twoAnswers;
    } else if (refusing.length && ((strict && required >= 2) || (refusing.length >= 2 && refusing.length === judged.length))) {
      const pointed = [...new Set(refusing.flat())].sort();
      result.verdict = pointed.length ? VERDICTS.doubtfulKey : VERDICTS.noAnswer;
      result.alsoFits = pointed;
    } else if (strict && required === 1 && judged.length === 1 && refusing.length === 1) {
      // Só um modelo recusou e nenhum outro pôde confirmar: na geração não passa.
      result.checked = false;
    }
  }
  const flagged = results.filter(result => result.verdict !== VERDICTS.ok);
  const unchecked = results.filter(result => result.checkable && !result.checked);
  const resampled = results.filter(result => result.sampled);
  if (resampled.length) console.info(`[Quiz Engine] Segunda barreira (sorteio de ${Math.round(rate * 100)}%): ${resampled.length} reconferida(s), ${resampled.filter(result => result.verdict !== VERDICTS.ok).length} que o primeiro modelo tinha aprovado foram barradas.`);
  console.info(`[Quiz Engine] Checagem cega (${required} modelo(s)): ${checkable.length} questão(ões), ${flagged.length} com duas respostas ou gabarito duvidoso, ${unchecked.length} sem os vereditos exigidos.`);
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

module.exports = { VERDICTS, BATCH_SIZE, DEFAULT_JUDGES, DEFAULT_SECOND_SAMPLE, buildBlindPrompt, parseBlindReply, checkAmbiguity, commentAdmitsItFits, admittedDistractors };
