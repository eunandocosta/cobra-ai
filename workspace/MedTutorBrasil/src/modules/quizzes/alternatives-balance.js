'use strict';

// Quando a alternativa correta é bem mais longa e detalhada que as outras, o aluno
// acerta pela aparência. No teste com o material M007 isso ocorreu em 70% das
// questões. Aqui pedimos à IA distratores novos, do mesmo tamanho e nível de
// detalhe, sem tocar no enunciado nem na alternativa correta.
const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const wordCount = value => String(value || '').trim().split(/\s+/).filter(Boolean).length;

function correctIndexOf(question) {
  const index = LETTERS.indexOf(String(question?.gabarito || '').toUpperCase());
  return index >= 0 ? index : -1;
}

// A correta "salta aos olhos" quando é a mais longa e tem pelo menos 40% mais
// palavras que a média dos distratores (e mais de 4 palavras, para não mexer em
// respostas curtas como "Fibras C").
function hasLengthCue(question) {
  const options = Array.isArray(question?.alternativas) ? question.alternativas.map(String) : [];
  const correct = correctIndexOf(question);
  if (options.length < 4 || options.length > 5 || correct < 0 || correct >= options.length) return false;
  const correctWords = wordCount(options[correct]);
  const others = options.filter((_, index) => index !== correct).map(wordCount);
  const mean = others.reduce((sum, value) => sum + value, 0) / others.length;
  return correctWords > 4 && correctWords > Math.max(...others) && correctWords >= mean * 1.4;
}

function isAcceptableBalance(question, distractors) {
  // 3 erradas em questão de 4 alternativas; 4 erradas no estilo do professor com 5.
  const expected = (Array.isArray(question?.alternativas) ? question.alternativas.length : 4) - 1;
  if (!Array.isArray(distractors) || distractors.length !== expected) return false;
  const correct = String(question.alternativas[correctIndexOf(question)] || '').trim();
  const clean = distractors.map(item => String(item?.alternativa || '').replace(/\s+/g, ' ').trim());
  if (clean.some(text => text.length < 2 || text.toLowerCase() === correct.toLowerCase())) return false;
  if (new Set(clean.map(text => text.toLowerCase())).size !== expected) return false;
  const next = { ...question, alternativas: question.alternativas.map((option, index) => index === correctIndexOf(question) ? option : '') };
  let cursor = 0;
  next.alternativas = next.alternativas.map(option => option || clean[cursor++]);
  return !hasLengthCue(next);
}

async function balanceAlternativeLengths(questions, deps) {
  const { genAI, modelOptions, generateWithFallback } = deps;
  const list = Array.isArray(questions) ? questions : [];
  const targets = list.map((question, index) => ({ index, question })).filter(target => hasLengthCue(target.question));
  if (!targets.length || !genAI) return list;

  const prompt = `Nas questões abaixo a alternativa correta é visivelmente mais longa e detalhada que as erradas, e o aluno acerta pela aparência.
Para cada questão, reescreva SOMENTE as alternativas erradas (todas as que a questão tiver): mesmo número aproximado de palavras da correta, mesmo nível de detalhe (mecanismo, número, termo técnico), mesmo universo clínico, plausíveis e inequivocamente erradas segundo o conceito cobrado. Não altere o enunciado nem a alternativa correta. Não use "todas as anteriores" ou "nenhuma das anteriores".

${targets.map(target => {
    const correct = correctIndexOf(target.question);
    return `[${target.index}] Enunciado: ${target.question.pergunta}
    Correta: ${target.question.alternativas[correct]}
    Erradas atuais: ${target.question.alternativas.filter((_, index) => index !== correct).join(' | ')}`;
  }).join('\n\n')}

Retorne JSON: {"questoes":[{"indice":0,"distratores":[{"alternativa":"texto","explicacao":"por que está errada, em uma frase"}]}]}`;

  try {
    const generated = await generateWithFallback(genAI, modelOptions, prompt);
    const raw = String(generated.result.response.text() || '').replace(/```json\s*/gi, '').replace(/```\s*$/g, '').trim();
    const parsed = JSON.parse(raw);
    const next = list.slice();
    let accepted = 0;
    (Array.isArray(parsed?.questoes) ? parsed.questoes : []).forEach(item => {
      const index = Number(item?.indice);
      const target = targets.find(entry => entry.index === index);
      if (!target || !isAcceptableBalance(target.question, item.distratores)) return;
      const correct = correctIndexOf(target.question);
      const distractors = item.distratores.map(entry => String(entry.alternativa).replace(/\s+/g, ' ').trim());
      let cursor = 0;
      const alternativas = target.question.alternativas.map((option, optionIndex) => optionIndex === correct ? option : distractors[cursor++]);
      next[index] = {
        ...target.question,
        alternativas,
        analise_distratores: item.distratores.map(entry => ({
          alternativa: String(entry.alternativa).replace(/\s+/g, ' ').trim(),
          explicacao: String(entry.explicacao || '').trim()
        }))
      };
      accepted++;
    });
    console.info(`[Quiz Engine] Alternativas com pista de tamanho: ${targets.length} identificada(s), ${accepted} equilibrada(s).`);
    return next;
  } catch (error) {
    console.warn('[Quiz Engine] Equilíbrio de alternativas indisponível; mantidas como estão.', error?.message || error);
    return list;
  }
}

module.exports = { hasLengthCue, isAcceptableBalance, balanceAlternativeLengths };
