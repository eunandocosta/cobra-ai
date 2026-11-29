'use strict';

const { hasVisualLocator, dependsOnMaterialImage } = require('./visual-reference.guard');

// Enunciado genérico ("Quais os neurotransmissores envolvidos?") não diz de qual
// estrutura, circuito ou processo fala. Em vez de descartar a pergunta, pedimos à
// IA uma versão autossuficiente, mantendo alternativas e gabarito.
// Termos genéricos que, sozinhos, não dizem de qual doença ou situação se fala
// ("Quanto tempo dura cada crise após a alimentação?"). Só contam quando não vêm
// qualificados logo em seguida ("a dor biliar", "a crise de asma").
const GENERIC_CLINICAL_REFERENT = /(?:^|[\s,(])(?:a|o|as|os|cada|essa|esse|essas|esses|nessa|nesse|dessa|desse|da|do|das|dos)\s+(?:crises?|dor(?:es)?|quadros?|doen[cç]as?|condi[cç](?:[aã]o|[oõ]es)|patologias?|les(?:[aã]o|[oõ]es)|epis[oó]dios?|sintomas?|pacientes?|achados?|altera[cç](?:[aã]o|[oõ]es)|enfermidades?|afec[cç](?:[aã]o|[oõ]es)|ataques?)(?=\s*[?,;]|\s+(?:ap[oó]s|antes|durante|quando|enquanto|e|ou|que|se|em|ao|aos|[aà]s?|para|por|pela|pelo|dura|duram|ocorre|ocorrem|costuma|costumam|[eé]|s[aã]o|tem|t[eê]m|pode|podem|apresenta|apresentam|surge|surgem|aparece|aparecem|inicia|come[cç]a|termina|melhora|piora|cede|irradia|exatamente)\b)/i;
// Indícios de que a doença/estrutura foi nomeada: sufixos nosológicos comuns,
// epônimos ("síndrome de", "sinal de"), um contexto de abertura ("Na cólica
// biliar, ...") ou uma população definida ("pacientes com angina").
const CLINICAL_ANCHORS = [
  /\p{L}{3,}(?:ites?|oses?|omas?|patias?|emias?|algias?|l[ií]tiase|ectomias?|plegias?|penias?|trofias?)(?![\p{L}])/iu,
  /\b(?:s[ií]ndrome|doen[cç]a|sinal|sinais|tr[ií]ade|manobra|teste|reflexo)\s+(?:de|do|da)\s+\p{L}/iu,
  /^(?:na|no|nas|nos|em|durante|entre)\s+[^,?]{4,},/iu,
  /\b(?:pacientes?|portador(?:es|as?)?|indiv[ií]duos?)\s+com\s+\p{L}{4,}/iu
];

function lacksClinicalAnchor(stem) {
  const clean = String(stem || '').replace(/\s+/g, ' ').trim();
  return GENERIC_CLINICAL_REFERENT.test(clean) && !CLINICAL_ANCHORS.some(anchor => anchor.test(clean));
}

function isVagueQuestionStem(stem) {
  const clean = String(stem || '').replace(/\s+/g, ' ').trim();
  const words = clean ? clean.split(' ').length : 0;
  if (words < 8) return true;
  if (lacksClinicalAnchor(clean)) return true;
  return words < 12 && /^(?:quais?|qual|o que|como|onde)\b[^?]{0,60}\b(?:envolvid|relacionad|associad|participa|atua)[oa]?s?\b[^?]*\?$/i.test(clean);
}

// Enunciado que cita figura/tabela/quadro também vai para a reescrita integral:
// a IA reformula a pergunta inteira sem a referência, em vez de o código cortar
// o trecho a partir de "no quadro..." (o que apagava a doença do enunciado).
function needsFullRewrite(stem) {
  return isVagueQuestionStem(stem) || hasVisualLocator(stem) || dependsOnMaterialImage(stem);
}

// Só aceita a reescrita se ela continuar válida, não ficar vaga, não voltar a
// depender de imagem e de fato mudar o enunciado.
function isAcceptableRewrite(original, rewritten, validators) {
  const clean = String(rewritten || '').replace(/\s+/g, ' ').trim();
  if (!clean || clean === String(original || '').trim()) return false;
  if (isVagueQuestionStem(clean)) return false;
  if (dependsOnMaterialImage(clean) || hasVisualLocator(clean)) return false;
  return validators.isValidStem(clean) && !validators.hasUnresolvedContext(clean);
}

// A resposta pode vir com cercas de markdown ou vírgula sobrando; trata os dois casos.
function parseRewriteJson(text) {
  const raw = String(text || '').replace(/```json\s*/gi, '').replace(/```\s*$/g, '').trim();
  try {
    return JSON.parse(raw);
  } catch (error) {
    return JSON.parse(raw.replace(/,\s*([}\]])/g, '$1'));
  }
}

async function rewriteVagueQuestionStems(questions, deps) {
  const { genAI, materialText, subject, modelOptions, generateWithFallback, validators } = deps;
  const list = Array.isArray(questions) ? questions : [];
  const targets = list
    .map((question, index) => ({
      index,
      question: String(question?.pergunta || ''),
      answer: String(question?.texto_resposta_correta || '').slice(0, 300),
      evidence: String(question?.evidencia_fonte || '').slice(0, 500)
    }))
    .filter(target => target.question && needsFullRewrite(target.question));
  if (!targets.length || !genAI) return list;

  const prompt = `Reescreva SOMENTE os enunciados abaixo para que fiquem autossuficientes: cada um deve nomear explicitamente a doença, síndrome ou condição clínica, a estrutura, o circuito ou o processo a que se refere, com base no texto-base e na evidência de cada item. Um estudante que veja só o enunciado, sem título nem material, precisa saber do que se trata (por exemplo, "Na cólica biliar, quanto tempo dura cada crise de dor após a alimentação?" em vez de "Quanto tempo dura cada crise após a alimentação?").
Mantenha a mesma pergunta (mesmo conceito e mesma resposta correta). Não altere alternativas nem gabarito. Não cite figura, imagem, slide, tabela, quadro, página ou representação: se o enunciado citar algum desses, reescreva a frase inteira cobrando o mesmo conceito pelo texto, sem perder a doença, a estrutura ou o contexto.
Disciplina: ${String(subject || '').slice(0, 200)}

ENUNCIADOS A REESCREVER:
${targets.map(target => `[${target.index}] ${target.question}${target.answer ? `\n    resposta correta: ${target.answer}` : ''}${target.evidence ? `\n    evidência no texto-base: ${target.evidence}` : ''}`).join('\n')}

TEXTO-BASE (trecho):
${String(materialText || '').slice(0, 12000)}

Retorne JSON: {"reescritas":[{"indice":0,"pergunta":"enunciado completo terminado em ?"}]}`;

  try {
    const generated = await generateWithFallback(genAI, modelOptions, prompt);
    const parsed = parseRewriteJson(generated.result.response.text());
    const next = list.slice();
    let accepted = 0;
    const rejected = [];
    const items = Array.isArray(parsed?.reescritas) ? parsed.reescritas : [];
    items.forEach(item => {
      const index = Number(item?.indice);
      const target = targets.find(entry => entry.index === index);
      const rewritten = String(item?.pergunta || '').replace(/\s+/g, ' ').trim();
      if (target && isAcceptableRewrite(target.question, rewritten, validators)) {
        next[index] = { ...next[index], pergunta: rewritten };
        accepted++;
      } else {
        rejected.push({ indice: item?.indice, motivo: target ? 'reescrita_nao_aceita' : 'indice_desconhecido' });
      }
    });
    console.info(`[Quiz Engine] Enunciados genéricos: ${targets.length} identificado(s), ${accepted} reescrito(s).`, rejected.length ? rejected : '');
    if (!items.length) console.warn('[Quiz Engine] A IA não devolveu reescritas para os enunciados genéricos.');
    return next;
  } catch (error) {
    console.warn('[Quiz Engine] Reescrita de enunciados genéricos indisponível; mantidos como estão.', error?.message || error);
    return list;
  }
}

module.exports = { needsFullRewrite, isVagueQuestionStem, lacksClinicalAnchor, isAcceptableRewrite, parseRewriteJson, rewriteVagueQuestionStems };
