'use strict';

// Revisão das questões pela IA, depois da validação por regras. As regras pegam
// padrões conhecidos ("qual a disciplina", "no caso 2"); a revisão pega o que
// nenhuma regra prevê: pergunta que não ensina medicina, resposta que não decorre
// do enunciado, mais de uma alternativa defensável. Só descarta; nunca reescreve.
// Se a chamada falhar, as questões seguem como estão.

const REVIEW_REASONS = {
  sobre_material: 'pergunta sobre o documento, a aula, a disciplina, o curso ou o exercício',
  dado_de_paciente: 'pede um dado de um paciente específico do material em vez de um conceito',
  sem_objetivo_medico: 'não verifica nenhum conhecimento médico útil',
  mais_de_uma_correta: 'mais de uma alternativa é defensável',
  gabarito_errado: 'a alternativa marcada como correta está errada',
  enunciado_incompleto: 'o enunciado não diz de que doença, estrutura ou situação fala'
};

function buildReviewPrompt(items) {
  return `Você revisa questões de medicina para estudantes de graduação. Para cada questão, decida "manter" ou "descartar".

Descarte SOMENTE se houver um destes problemas, e diga qual:
${Object.entries(REVIEW_REASONS).map(([code, text]) => `- ${code}: ${text}`).join('\n')}

Na dúvida, mantenha. Uma questão simples, mas correta e sobre medicina, deve ser mantida.
Exemplos que devem ser DESCARTADOS: "Qual é a disciplina associada ao roteiro de anamnese?" (sobre_material); "Qual é a profissão da paciente Maria Helena?" (dado_de_paciente); "Para onde o paciente relata que a dor irradia?" (dado_de_paciente).
Exemplos que devem ser MANTIDOS: "Um paciente descreve a dor torácica como 'em aperto'. Qual atributo semiológico essa descrição caracteriza?"; "Por que a dor visceral da cólica biliar é percebida no epigástrio?".

QUESTÕES:
${items.map(item => `[${item.indice}] ${item.pergunta}
    alternativas: ${item.alternativas.map((option, index) => `${'ABCD'[index]}) ${option}`).join(' | ')}
    correta: ${item.gabarito}${item.objetivo ? `\n    objetivo declarado: ${item.objetivo}` : ''}`).join('\n')}

Retorne JSON: {"revisoes":[{"indice":0,"veredito":"manter","motivo":""}]}`;
}

function parseReview(text) {
  const raw = String(text || '').replace(/```json|```/g, '').trim();
  try {
    return JSON.parse(raw);
  } catch (error) {
    return JSON.parse(raw.replace(/,\s*([}\]])/g, '$1'));
  }
}

/**
 * @returns {Promise<{kept: object[], dropped: {question: object, reason: string}[]}>}
 */
async function reviewGeneratedQuestions(questions, deps) {
  const { genAI, modelOptions, generateWithFallback, shouldReview = () => true } = deps || {};
  const list = Array.isArray(questions) ? questions : [];
  const items = list
    .map((question, index) => ({
      indice: index,
      pergunta: String(question?.pergunta || ''),
      alternativas: Array.isArray(question?.alternativas) ? question.alternativas.map(String) : [],
      gabarito: String(question?.gabarito || ''),
      objetivo: String(question?.objetivo_aprendizagem || '').slice(0, 200)
    }))
    .filter(item => item.pergunta && shouldReview(list[item.indice]));
  if (!items.length || !genAI || !generateWithFallback) return { kept: list, dropped: [] };

  let verdicts;
  try {
    const generated = await generateWithFallback(genAI, modelOptions, buildReviewPrompt(items));
    const parsed = parseReview(generated.result.response.text());
    verdicts = Array.isArray(parsed?.revisoes) ? parsed.revisoes : [];
  } catch (error) {
    console.warn('[Quiz Engine] Revisão das questões pela IA indisponível; questões seguem como estão.', error?.message || error);
    return { kept: list, dropped: [] };
  }

  const dropReasons = new Map();
  verdicts.forEach(verdict => {
    const index = Number(verdict?.indice);
    const reason = String(verdict?.motivo || '').trim();
    if (String(verdict?.veredito || '').toLowerCase() !== 'descartar') return;
    if (!items.some(item => item.indice === index)) return;
    // Motivo fora da lista não basta para descartar: "na dúvida, mantenha".
    if (!Object.prototype.hasOwnProperty.call(REVIEW_REASONS, reason)) return;
    dropReasons.set(index, reason);
  });
  const kept = [];
  const dropped = [];
  list.forEach((question, index) => {
    if (dropReasons.has(index)) dropped.push({ question, reason: dropReasons.get(index) });
    else kept.push(question);
  });
  console.info(`[Quiz Engine] Revisão pela IA: ${items.length} revisada(s), ${dropped.length} descartada(s).`, dropped.map(entry => entry.reason));
  return { kept, dropped };
}

module.exports = { REVIEW_REASONS, buildReviewPrompt, reviewGeneratedQuestions };
