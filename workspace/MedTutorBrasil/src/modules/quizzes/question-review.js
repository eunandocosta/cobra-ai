'use strict';

// Revisão das questões pela IA, depois da validação por regras. As regras pegam
// padrões conhecidos ("qual a disciplina", "no caso 2"); a revisão pega o que
// nenhuma regra prevê: pergunta que não ensina medicina, resposta que não decorre
// do enunciado, mais de uma alternativa defensável. Só descarta; nunca reescreve.
// Falha fechada: se nenhum modelo da cadeia devolver vereditos que dê para ler, as
// questões não são entregues (motivo nao_revisada). Antes elas seguiam sem revisão,
// e foi assim que passou a "lâmina basal" com gabarito de outro tipo (10/12/2026).

const REVIEW_REASONS = {
  sobre_material: 'pergunta sobre o documento, a aula, a disciplina, o curso ou o exercício',
  dado_de_paciente: 'pede um dado de um paciente específico do material em vez de um conceito',
  sem_objetivo_medico: 'não verifica nenhum conhecimento médico útil',
  mais_de_uma_correta: 'mais de uma alternativa é defensável: a característica que o enunciado usa para decidir também vale para outra alternativa',
  gabarito_errado: 'a alternativa marcada como correta está errada',
  enunciado_incompleto: 'o enunciado não diz de que doença, estrutura ou situação fala',
  resposta_no_enunciado: 'o enunciado entrega a resposta: a alternativa correta repete ou parafraseia palavras do próprio enunciado',
  alternativas_fora_da_pergunta: 'as alternativas não são todas do tipo que a pergunta pede (ex.: pergunta "qual camada" e as alternativas são funções; pergunta "qual estrutura" e só a correta é estrutura, as outras são funções; ou o inverso: pergunta "qual camada", as erradas são camadas e a correta é uma função), de modo que a resposta sai por eliminação ou não responde à pergunta'
};

// Não é motivo que o modelo escolhe: marca a questão que ficou sem revisão.
const NOT_REVIEWED = 'nao_revisada';

// Estilo ENARE/ENAMED: o caso clínico tem de ser necessário e o avançado tem de
// pedir uma decisão. São motivos "brandos": se descartariam o lote inteiro, as
// questões voltam, para não trocar uma questão fraca por um erro de geração.
const CLINICAL_CASE_REVIEW_REASONS = {
  caso_decorativo: 'a vinheta clínica é decorativa: dá para responder lendo só a frase da pergunta, ou a vinheta descreve a própria resposta (ex.: descreve a manobra e pergunta o nome dela)',
  avancado_sem_decisao: 'questão de nível avancado cuja resposta não é uma decisão (diagnóstico, achado esperado em exame, exame indicado ou conduta), e sim um mecanismo, uma definição ou o nome de um sinal descrito'
};

function reviewReasonsFor(clinicalCaseStyle) {
  return clinicalCaseStyle ? { ...REVIEW_REASONS, ...CLINICAL_CASE_REVIEW_REASONS } : REVIEW_REASONS;
}

function buildReviewPrompt(items, { clinicalCaseStyle = false } = {}) {
  return `Você revisa questões de medicina para estudantes de graduação. Para cada questão, decida "manter" ou "descartar".
${clinicalCaseStyle ? '\nEstas questões seguem o padrão ENARE: toda questão parte de um caso clínico, e o nível muda o raciocínio (iniciante reconhece, intermediario explica, avancado decide).\n' : ''}
Descarte SOMENTE se houver um destes problemas, e diga qual:
${Object.entries(reviewReasonsFor(clinicalCaseStyle)).map(([code, text]) => `- ${code}: ${text}`).join('\n')}

Na dúvida, mantenha. Uma questão simples, mas correta e sobre medicina, deve ser mantida.
Exceção: faça sempre o teste da troca. Leia o enunciado com cada alternativa errada no lugar da resposta; se a frase continuar verdadeira para alguma delas, descarte com mais_de_uma_correta e escreva em "tambem_cabe" qual alternativa também cabe. Exemplo que deve ser DESCARTADO: "Qual doença dermatológica de interesse em saúde pública é associada a protocolos e diretrizes de tratamento no SUS?" com A) Melanoma B) Hanseníase C) Psoríase D) Dermatite de contato (hanseníase e psoríase também têm protocolo no SUS). Exemplo que deve ser MANTIDO: "Qual doença dermatológica é de notificação compulsória?" com as mesmas alternativas (só a hanseníase é).
Exceção: confira sempre se as 4 alternativas são do mesmo tipo (todas estruturas, todas funções, todas camadas, todas doenças...). Se a correta é a única do tipo pedido, ou se a correta é a única de OUTRO tipo (não responde ao que a pergunta pede), descarte com alternativas_fora_da_pergunta, mesmo que o resto da questão esteja bom.
Exemplos que devem ser DESCARTADOS: "Qual é a disciplina associada ao roteiro de anamnese?" (sobre_material); "Qual é a profissão da paciente Maria Helena?" (dado_de_paciente); "Para onde o paciente relata que a dor irradia?" (dado_de_paciente); "Na recepção sensorial da pele, qual mecanismo ou estrutura executa essa função?" com A) Ajusta parâmetros térmicos B) Terminações nervosas e receptores C) Atua contra agentes externos D) Atividade glandular (alternativas_fora_da_pergunta: só B é estrutura); "Na membrana basal cutânea, qual é a camada correspondente à lâmina basal?" com A) Camada mais profunda voltada ao conjuntivo B) Camada intermediária C) Filtro molecular e suporte do epitélio D) Camada adjacente à membrana celular, correta C (alternativas_fora_da_pergunta: a pergunta pede camada e a correta é uma função).
Exemplos que devem ser MANTIDOS: "Um paciente descreve a dor torácica como 'em aperto'. Qual atributo semiológico essa descrição caracteriza?"; "Por que a dor visceral da cólica biliar é percebida no epigástrio?".

QUESTÕES:
${items.map(item => `[${item.indice}]${clinicalCaseStyle && item.nivel ? ` (nível: ${item.nivel})` : ''} ${item.pergunta}
    alternativas: ${item.alternativas.map((option, index) => `${'ABCDE'[index]}) ${option}`).join(' | ')}
    correta: ${item.gabarito}${item.objetivo ? `\n    objetivo declarado: ${item.objetivo}` : ''}`).join('\n')}

Em "motivo" escreva SOMENTE o código do problema (ex.: mais_de_uma_correta), sem explicação.
Retorne JSON: {"revisoes":[{"indice":0,"veredito":"manter","motivo":"","tambem_cabe":""}]}`;
}

function reviewReasonCode(raw, reasons) {
  const text = String(raw || '').trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(reasons, text)) return text;
  const first = (text.match(/^[\s"'`*\[(]*([a-z_]+)/) || [])[1] || '';
  return Object.prototype.hasOwnProperty.call(reasons, first) ? first : '';
}

function parseReview(text) {
  const raw = String(text || '').replace(/```json|```/g, '').trim();
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    parsed = JSON.parse(raw.replace(/,\s*([}\]])/g, '$1'));
  }
  // O Flash-Lite às vezes devolve a lista solta ([{...}]) em vez de {"revisoes":[...]}.
  // Antes isso era lido como "nenhum veredito" e o lote passava inteiro sem revisão.
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.revisoes)) return parsed.revisoes;
  const list = parsed && typeof parsed === 'object' ? Object.values(parsed).find(value => Array.isArray(value)) : null;
  return Array.isArray(list) ? list : [];
}

/**
 * @returns {Promise<{kept: object[], dropped: {question: object, reason: string}[]}>}
 */
async function reviewGeneratedQuestions(questions, deps) {
  const { genAI, modelOptions, generateWithFallback, shouldReview = () => true, clinicalCaseStyle = false } = deps || {};
  const reasons = reviewReasonsFor(clinicalCaseStyle);
  const list = Array.isArray(questions) ? questions : [];
  const items = list
    .map((question, index) => ({
      indice: index,
      pergunta: String(question?.pergunta || ''),
      alternativas: Array.isArray(question?.alternativas) ? question.alternativas.map(String) : [],
      gabarito: String(question?.gabarito || ''),
      objetivo: String(question?.objetivo_aprendizagem || '').slice(0, 200),
      nivel: String(question?.nivel_dificuldade || '')
    }))
    .filter(item => item.pergunta && shouldReview(list[item.indice]));
  if (!items.length || !genAI || !generateWithFallback) return { kept: list, dropped: [] };

  // Resposta sem vereditos legíveis: tenta o próximo modelo da cadeia (quem chama pode
  // receber a lista de modelos a evitar). Sem nenhum, as questões revisáveis não saem.
  const prompt = buildReviewPrompt(items, { clinicalCaseStyle });
  const tried = [];
  let verdicts = [];
  for (let attempt = 0; attempt < 3 && !verdicts.length; attempt += 1) {
    let generated;
    try {
      generated = await generateWithFallback(genAI, modelOptions, prompt, { exclude: [...tried] });
    } catch (error) {
      console.warn('[Quiz Engine] Revisão das questões pela IA indisponível.', error?.message || error);
      break;
    }
    if (generated?.modelName) {
      if (tried.includes(generated.modelName)) break;
      tried.push(generated.modelName);
    }
    try {
      verdicts = parseReview(generated.result.response.text()).filter(verdict => items.some(item => item.indice === Number(verdict?.indice)));
    } catch (error) {
      verdicts = [];
    }
    if (!verdicts.length) console.warn(`[Quiz Engine] Revisão pela IA sem vereditos legíveis (${generated?.modelName || 'modelo'}).`);
    if (!generated?.modelName) break;
  }
  if (!verdicts.length) {
    console.warn('[Quiz Engine] Revisão pela IA não pôde ser feita; as questões revisáveis não serão entregues.');
    const reviewable = new Set(items.map(item => item.indice));
    const kept = list.filter((question, index) => !reviewable.has(index));
    const dropped = list.map((question, index) => ({ question, index })).filter(entry => reviewable.has(entry.index)).map(entry => ({ question: entry.question, reason: NOT_REVIEWED }));
    return { kept, dropped };
  }

  const dropReasons = new Map();
  verdicts.forEach(verdict => {
    const index = Number(verdict?.indice);
    // O modelo às vezes escreve "mais_de_uma_correta: hanseníase também tem protocolo".
    // Vale o código que estiver no começo; antes, o descarte era ignorado.
    const reason = reviewReasonCode(verdict?.motivo, reasons);
    if (String(verdict?.veredito || '').toLowerCase() !== 'descartar') return;
    if (!items.some(item => item.indice === index)) return;
    // Motivo fora da lista não basta para descartar: "na dúvida, mantenha".
    if (!reason) return;
    dropReasons.set(index, reason);
  });
  if (list.every((question, index) => dropReasons.has(index))) {
    dropReasons.forEach((reason, index) => {
      if (Object.prototype.hasOwnProperty.call(CLINICAL_CASE_REVIEW_REASONS, reason)) dropReasons.delete(index);
    });
  }
  const kept = [];
  const dropped = [];
  list.forEach((question, index) => {
    if (dropReasons.has(index)) dropped.push({ question, reason: dropReasons.get(index) });
    else kept.push(question);
  });
  console.info(`[Quiz Engine] Revisão pela IA: ${items.length} revisada(s), ${dropped.length} descartada(s).`, dropped.map(entry => entry.reason));
  return { kept, dropped };
}

module.exports = { NOT_REVIEWED, parseReview, reviewReasonCode, REVIEW_REASONS, CLINICAL_CASE_REVIEW_REASONS, buildReviewPrompt, reviewGeneratedQuestions };
