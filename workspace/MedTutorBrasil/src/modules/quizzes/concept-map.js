'use strict';

// Modo "Conceito por conceito": a IA lê a aula e monta um MAPA de conceitos irmãos
// (ex.: os 4 tipos de hipersensibilidade) com as mesmas perguntas para cada um
// (ex.: mecanismo imune, lesão na pele). O aluno confere o mapa, e o app monta um
// plano em que cada conceito ganha questões nos dois sentidos. Assim nenhum
// conceito irmão fica de fora, inclusive os que a aula só cita.

const { SchemaType } = require('@google/generative-ai');

const MAX_MAP_MATERIAL_CHARS = 60000;
const MAX_BLOCKS = 12;
const MAX_CONCEPTS_PER_BLOCK = 8;

const conceptSchema = {
  type: SchemaType.OBJECT,
  properties: {
    nome: { type: SchemaType.STRING },
    profundidade: { type: SchemaType.STRING, format: 'enum', enum: ['aprofundado', 'citado'], description: 'aprofundado = a aula explica; citado = só menciona' },
    valores: { type: SchemaType.ARRAY, description: 'Um valor curto (até 12 palavras) por dimensão do bloco, na mesma ordem, com o fato médico (nunca frases do professor como "aprofundaremos hoje"). Use "" quando a aula não trouxer.', items: { type: SchemaType.STRING } }
  },
  required: ['nome', 'profundidade', 'valores']
};

const mapSchema = {
  type: SchemaType.OBJECT,
  properties: {
    tema: { type: SchemaType.STRING, description: 'Tema amplo da aula, em poucas palavras' },
    blocos: {
      type: SchemaType.ARRAY,
      description: 'Cada bloco é uma tabela comparativa: um grupo de conceitos IRMÃOS que a aula ensina (ex.: os 4 tipos de hipersensibilidade; urticária × angioedema; tolerância central × periférica). Cubra a aula INTEIRA, do primeiro ao último trecho de conteúdo. Quando um conceito é aprofundado e tem subtipos ou fases, crie também um bloco para eles.',
      items: {
        type: SchemaType.OBJECT,
        properties: {
          nome: { type: SchemaType.STRING },
          dimensoes: { type: SchemaType.ARRAY, description: '2 a 4 perguntas MÉDICAS que a aula responde para os conceitos do bloco (colunas). Sempre que a aula ligar causa e consequência, inclua uma coluna de causa (ex.: "Mecanismo imune") e uma de consequência (ex.: "Lesão ou exemplo na pele"). Nunca use colunas como "ideia-chave" ou "observação".', items: { type: SchemaType.STRING } },
          conceitos: { type: SchemaType.ARRAY, description: '2 ou mais conceitos do mesmo nível. Se a aula classifica em tipos, cada tipo é um conceito, mesmo os só citados.', items: conceptSchema }
        },
        required: ['nome', 'dimensoes', 'conceitos']
      }
    },
    confusoes: {
      type: SchemaType.ARRAY,
      description: 'Pares de conceitos do mapa que o aluno costuma confundir, com o critério que os separa segundo a aula',
      items: { type: SchemaType.OBJECT, properties: { a: { type: SchemaType.STRING }, b: { type: SchemaType.STRING }, criterio: { type: SchemaType.STRING } }, required: ['a', 'b', 'criterio'] }
    }
  },
  required: ['tema', 'blocos', 'confusoes']
};

// Texto de aula vindo de HTML às vezes chega com acentos em código
// ("L&uacute;pus"); a IA copiava o código para o nome do conceito.
const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ordm: 'º', ordf: 'ª', deg: '°',
  ndash: '–', mdash: '—', laquo: '«', raquo: '»', middot: '·', hellip: '…', micro: 'µ',
  szlig: 'ß', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', bull: '•', plusmn: '±', times: '×'
};
const ACCENT_MARKS = { acute: '\u0301', grave: '\u0300', circ: '\u0302', tilde: '\u0303', uml: '\u0308', cedil: '\u0327', ring: '\u030A' };
function decodeHtmlEntities(value) {
  const text = String(value || '');
  if (!text.includes('&')) return text;
  // Duas voltas: "&amp;uacute;" (código escapado de novo) vira "ú".
  let out = text;
  for (let pass = 0; pass < 2; pass += 1) {
    out = out
      .replace(/&#(\d+);/g, (match, code) => { const n = Number(code); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match; })
      .replace(/&#x([\da-f]+);/gi, (match, code) => { const n = parseInt(code, 16); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match; })
      .replace(/&([a-zA-Z])(acute|grave|circ|tilde|uml|cedil|ring);/g, (match, letter, mark) => `${letter}${ACCENT_MARKS[mark]}`.normalize('NFC'))
      .replace(/&([a-zA-Z]+);/g, (match, name) => (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name.toLowerCase()) ? NAMED_ENTITIES[name.toLowerCase()] : match));
  }
  return out;
}

function clean(value, max = 200) {
  return decodeHtmlEntities(value).replace(/\s+/g, ' ').trim().slice(0, max);
}

function normalizeKey(value) {
  return clean(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// Colunas copiadas do slide ("Ideia-chave") e frases do professor não ensinam nada.
const NOISE_DIMENSION = /\b(ideia[- ]?chave|observa[cç][aã]o|observa[cç][oõ]es|coment[aá]rio|nota|destaque|resumo|outros?)\b/i;
const NOISE_VALUE = /aprofund|nesta aula|na aula|hoje|veremos|abordad|n[aã]o informad|n[aã]o (?:consta|est[aá]) na aula|^[-—?]+$/i;

function isFilledValue(value) {
  const text = clean(value, 300);
  return text.length > 0 && !NOISE_VALUE.test(text);
}

// "Minutos; aprofundaremos hoje" → "Minutos": tira só o pedaço de fala do professor.
function cleanValue(value) {
  const parts = clean(value, 300).split(/\s*[;·]\s*/).filter(part => isFilledValue(part));
  return parts.join('; ');
}

/**
 * Limpa o mapa devolvido pela IA: tira colunas e valores de ruído, blocos com
 * menos de 2 conceitos ou sem nenhuma coluna útil, e dá ids estáveis.
 */
function normalizeConceptMap(raw = {}) {
  const blocks = [];
  (Array.isArray(raw.blocos) ? raw.blocos : []).slice(0, MAX_BLOCKS).forEach(rawBlock => {
    const dimensions = (Array.isArray(rawBlock?.dimensoes) ? rawBlock.dimensoes : []).map(dimension => clean(dimension, 80));
    const keep = dimensions.map((dimension, index) => ({ dimension, index })).filter(({ dimension }) => dimension && !NOISE_DIMENSION.test(dimension));
    const seen = new Set();
    const concepts = (Array.isArray(rawBlock?.conceitos) ? rawBlock.conceitos : []).map(concept => {
      const name = clean(concept?.nome, 90);
      const key = normalizeKey(name);
      if (!name || seen.has(key)) return null;
      seen.add(key);
      const values = keep.map(({ index }) => {
        return cleanValue(concept?.valores?.[index]).slice(0, 200);
      });
      return { name, depth: concept?.profundidade === 'citado' ? 'citado' : 'aprofundado', values };
    }).filter(Boolean).slice(0, MAX_CONCEPTS_PER_BLOCK);
    // Uma coluna só serve se pelo menos dois conceitos a preenchem (senão não há distrator).
    const usefulColumns = keep.map((_, column) => concepts.filter(concept => concept.values[column]).length >= 2);
    if (concepts.length < 2 || !usefulColumns.some(Boolean)) return;
    const blockId = `b${blocks.length + 1}`;
    blocks.push({
      id: blockId,
      name: clean(rawBlock?.nome, 120) || `Bloco ${blocks.length + 1}`,
      dimensions: keep.map(({ dimension }) => dimension),
      concepts: concepts.map((concept, index) => ({ id: `${blockId}c${index + 1}`, ...concept }))
    });
  });
  const allConcepts = blocks.flatMap(block => block.concepts.map(concept => ({ ...concept, blockId: block.id })));
  const findConcept = name => allConcepts.find(concept => normalizeKey(concept.name) === normalizeKey(name))
    || allConcepts.find(concept => normalizeKey(name).includes(normalizeKey(concept.name)) || normalizeKey(concept.name).includes(normalizeKey(name)));
  const confusions = (Array.isArray(raw.confusoes) ? raw.confusoes : []).map(pair => {
    const a = findConcept(pair?.a);
    const b = findConcept(pair?.b);
    if (!a || !b || a.id === b.id) return null;
    return { a: a.id, b: b.id, criterion: clean(pair?.criterio, 300) };
  }).filter(Boolean).slice(0, 6);
  return { theme: clean(raw.tema, 140), blocks, confusions };
}

// Buscar com IA: o aluno pediu só alguns temas. O mapa cobre só os conceitos
// deles, e não a aula inteira (uma aula de microbiologia virava 55 conceitos
// e 61 questões com "1 por conceito").
const MAX_TOPICS_IN_MAP = 20;
const MAX_TOPIC_BLOCKS = 4;
const MAX_TOPIC_CONCEPTS = 6;

// Mesmo esquema, sem o "cubra a aula inteira" na descrição dos blocos.
const topicMapSchema = {
  ...mapSchema,
  properties: {
    ...mapSchema.properties,
    blocos: { ...mapSchema.properties.blocos, description: 'Cada bloco é uma tabela comparativa de conceitos IRMÃOS que pertencem aos temas pedidos pelo aluno. Nada fora desses temas.' }
  }
};

function cleanTopics(topics) {
  return (Array.isArray(topics) ? topics : []).map(topic => clean(topic, 200)).filter(Boolean).slice(0, MAX_TOPICS_IN_MAP);
}

function buildMapPrompt(materialText, topics = []) {
  const focus = cleanTopics(topics);
  const scope = focus.length
    ? `Objetivo: o aluno pediu SÓ estes temas da prova: ${focus.map(topic => `"${topic}"`).join('; ')}. Monte o mapa só com os conceitos que fazem parte desses temas; ignore todo o resto da aula, mesmo que esteja no texto. No máximo ${MAX_TOPIC_BLOCKS} blocos e ${MAX_TOPIC_CONCEPTS} conceitos por bloco; não crie blocos de subtipos fora dos temas.`
    : 'Objetivo: garantir que nenhum conceito fique de fora.';
  return `Leia a aula abaixo e monte o MAPA DE CONCEITOS para um aluno de medicina estudar conceito por conceito.
${scope} ${focus.length ? 'Agrupe os conceitos em BLOCOS de irmãos comparáveis.' : 'Agrupe os conceitos em BLOCOS de irmãos comparáveis e percorra a aula inteira, do primeiro ao último trecho, inclusive a parte final. Uma aula típica rende de 4 a 8 blocos.'}
- Se a aula classifica algo em tipos/categorias, cada tipo é um conceito, mesmo os que ela só cita.
- Para cada bloco, escolha colunas que liguem causa e consequência (ex.: mecanismo imune, tempo de início, lesão ou exemplo na pele).
- Cada coluna pede UMA coisa só, e todas as células dela respondem a essa mesma coisa com o mesmo tipo de resposta: numa coluna "Estrutura responsável" todas as células são estruturas (ex.: "terminações nervosas", "glândulas sudoríparas", "melanócitos"), nunca uma estrutura numa linha e uma função ("ajusta a temperatura") na outra. Não crie colunas do tipo "mecanismo ou estrutura"; se precisar das duas, faça duas colunas. Preencha cada célula com o que a aula diz em QUALQUER parte dela, não só na tabela do slide (ex.: se um slide posterior diz que o pênfigo vulgar é exemplo do tipo II, isso vai na coluna de exemplo do tipo II).
${focus.length ? '' : '- Quando um conceito é aprofundado e tem subtipos, fases ou manifestações (ex.: urticária, angioedema e anafilaxia no tipo I; dermatite de contato e granuloma no tipo IV; mediadores estocados e sintetizados), crie também um bloco para eles.\n'}Use só o que está na aula. Ignore capa, sumário, numeração de slides, nomes de professores e títulos de seção.

--- AULA ---
${String(materialText || '').slice(0, MAX_MAP_MATERIAL_CHARS)}
--- FIM ---`;
}

async function buildConceptMap(materialText, deps = {}, options = {}) {
  const topics = cleanTopics(options.topics);
  const text = decodeHtmlEntities(materialText).trim();
  if (text.length < 200) {
    const error = new Error('O texto da aula é curto demais para montar o mapa de conceitos.');
    error.statusCode = 422;
    throw error;
  }
  const { genAI, generateWithFallback } = deps;
  const generated = await generateWithFallback(genAI, {
    generationConfig: { temperature: 0.2, topP: 0.8, responseMimeType: 'application/json', responseSchema: topics.length ? topicMapSchema : mapSchema }
  }, buildMapPrompt(text, topics));
  const map = normalizeConceptMap(JSON.parse(generated.result.response.text()));
  // Trava de código, caso a IA passe do limite pedido para os temas.
  if (topics.length) {
    map.blocks = map.blocks.slice(0, MAX_TOPIC_BLOCKS).map(block => ({ ...block, concepts: block.concepts.slice(0, MAX_TOPIC_CONCEPTS) }));
    const ids = new Set(map.blocks.flatMap(block => block.concepts.map(concept => concept.id)));
    map.confusions = map.confusions.filter(pair => ids.has(pair.a) && ids.has(pair.b)).slice(0, 2);
  }
  if (!map.blocks.length) {
    const error = new Error('Não encontrei conceitos comparáveis nesta aula. Use outra estratégia de geração.');
    error.statusCode = 422;
    error.code = 'CONCEPT-MAP-EMPTY';
    throw error;
  }
  return map;
}

// ---------- Plano de questões (usado pelo servidor para montar o prompt) ----------

function sanitizePlanEntry(entry = {}) {
  const direction = ['causa_para_efeito', 'efeito_para_causa', 'contraste'].includes(entry.direction) ? entry.direction : '';
  if (!direction) return null;
  const result = {
    conceptId: clean(entry.conceptId, 40),
    conceptName: clean(entry.conceptName, 90),
    blockName: clean(entry.blockName, 120),
    direction,
    givenDimension: clean(entry.givenDimension, 80),
    givenValue: clean(entry.givenValue, 200),
    askDimension: clean(entry.askDimension, 80),
    answer: clean(entry.answer, 200),
    criterion: clean(entry.criterion, 300),
    distractors: (Array.isArray(entry.distractors) ? entry.distractors : []).map(value => clean(value, 200)).filter(Boolean).slice(0, 6)
  };
  return result.conceptId && result.answer ? result : null;
}

function describePlanEntry(entry, index) {
  const others = entry.distractors.length ? ` Distratores: ${entry.distractors.join(' | ')}.` : '';
  if (entry.direction === 'causa_para_efeito') {
    return `${index + 1}. [${entry.conceptId}, causa_para_efeito] Nomeie "${entry.conceptName}" e pergunte "${entry.askDimension}", só sobre o tipo de coisa que a resposta é (se a coluna diz "X ou Y", pergunte só o que a resposta for). Resposta: ${entry.answer}.${others}`;
  }
  if (entry.direction === 'efeito_para_causa') {
    return `${index + 1}. [${entry.conceptId}, efeito_para_causa] Dê "${entry.givenDimension}: ${entry.givenValue}" e pergunte de qual deles se trata, no grupo "${entry.blockName}" (pergunta natural, ex.: "Qual tipo de…", "Qual manifestação…"; nunca use a palavra "conceito"). Resposta: ${entry.answer}.${others} As alternativas são só os nomes (a resposta e os distratores), sem repetir nem descrever a característica dada: o aluno precisa saber qual é, não achar a frase igual.`;
  }
  return `${index + 1}. [${entry.conceptId}, contraste] Apresente um dado que separa os conceitos (${entry.criterion}) e pergunte qual deles é. Resposta: ${entry.answer}.${others} As alternativas são só os nomes (a resposta e os distratores), sem repetir nem descrever a característica dada: o aluno precisa saber qual é, não achar a frase igual.`;
}

// O estilo da prova (ENARE/ENAMED ou o do professor) muda COMO a questão é
// escrita; o plano continua decidindo O QUE ela cobra e qual é a resposta.
function conceptStyleRules(style, alternatives, stemChars = 400) {
  // O caso é sempre de um paciente com o conceito DA LINHA: sem isso a IA monta
  // o caso com os achados de um irmão e o gabarito fica errado.
  const caseRules = `O caso descreve um paciente com o conceito da linha, usando só os achados que a aula dá para ELE (nunca os de um conceito irmão). Nas linhas efeito_para_causa e contraste a resposta é o conceito: não escreva no caso o nome dele, o tipo, nem o mecanismo que o define; o aluno chega lá pelos achados. Nas linhas causa_para_efeito pode nomear o conceito, mas não escreva no caso a característica cobrada.`;
  if (style === 'enare' || style === 'enamed') {
    return `
ESTILO DA PROVA DENTRO DO MODO: cada linha do plano vira um caso clínico curto (idade, quadro, exame, tempo de evolução). A resposta continua sendo a da linha do plano, e os distratores continuam sendo os conceitos irmãos. ${caseRules} Quando a aula não traz achados clínicos do conceito, use o dado da coluna como achado do caso.`;
  }
  if (style === 'professor') {
    return `
ESTILO DA PROVA DENTRO DO MODO: escreva cada linha do plano no jeito da prova do professor descrito acima (parágrafo de achados, pergunta aberta, alternativas em cadeia causal). Todo enunciado tem o parágrafo de cerca de ${stemChars} caracteres (experimento, comparação ou caso com dados) antes da pergunta, inclusive nas linhas do plano que parecem pedir uma pergunta curta: a pergunta curta do plano vira a frase final, depois do parágrafo. A correta é a cadeia que leva à resposta da linha do plano; cada distrator é a cadeia de um conceito irmão do mesmo grupo. ${caseRules} Escreva exatamente ${alternatives} alternativas; se faltarem irmãos, use outro conceito do mesmo tipo citado na aula.`;
  }
  return '';
}

function buildConceptPlanInstructions(plan, theme = '', { style = 'bloom', alternatives = 4, stemChars = 400 } = {}) {
  const n = alternatives === 5 ? 5 : 4;
  return `MODO CONCEITO POR CONCEITO${theme ? ` — tema "${theme}"` : ''}:
Crie exatamente uma questão para cada linha do plano, na mesma ordem. Preencha conceito_id com o id entre colchetes e sentido com o sentido indicado.
${plan.map(describePlanEntry).join('\n')}
REGRAS DO MODO:
- Os distratores são os outros conceitos do mesmo grupo (ou os valores deles na mesma coluna): o aluno precisa separar um do outro. Use as alternativas indicadas quando forem do mesmo tipo da resposta; complete até ${n} com itens do mesmo tipo citados na aula.
- As ${n} alternativas são do mesmo tipo da resposta: se a resposta é uma estrutura, todas são estruturas; se é uma função, todas são funções. Troque o distrator indicado que for de outro tipo (ex.: resposta "terminações nervosas" e distrator "ajusta parâmetros térmicos" → troque por "glândulas sudoríparas"). Se só a correta for do tipo pedido, a questão se responde por eliminação.
- O enunciado traz um dado concreto da aula sobre o conceito (ex.: "Na pele, qual estrutura capta tato, pressão, dor e temperatura?"), não só o nome do conceito seguido de "qual mecanismo ou estrutura executa essa função".
- Escreva como pergunta natural de prova, nomeando o tema (ex.: "Na hipersensibilidade…"). Nunca escreva "qual conceito do bloco", "segundo a aula" nem "não informado".
- Para conceitos que a aula só cita, use só o que ela diz deles.
- Se o deck já tiver uma questão igual, mude o ângulo ou a redação, mas mantenha o conceito e o sentido do plano: neste modo o plano vale mais que a regra de pular conceitos já cobrados.${conceptStyleRules(style, n, Math.max(80, Math.min(2000, Number(stemChars) || 400)))}`;
}

function normalizeAnswer(value) {
  return normalizeKey(value).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Liga a questão gerada à linha do plano: pelo id que a IA devolveu e, se ela
// esquecer, pela resposta correta (o plano diz qual é a resposta de cada linha).
function matchPlanEntry(question = {}, plan = [], used = new Set()) {
  const id = String(question.conceito_id || '').trim();
  const direction = String(question.sentido || '').trim();
  const free = plan.map((entry, index) => ({ entry, index })).filter(({ index }) => !used.has(index));
  const byId = free.find(({ entry }) => entry.conceptId === id && (!direction || entry.direction === direction))
    || free.find(({ entry }) => entry.conceptId === id);
  if (byId) return byId;
  const answer = normalizeAnswer(question.texto_resposta_correta || question.answer || '');
  if (!answer) return null;
  return free.find(({ entry }) => normalizeAnswer(entry.answer) === answer)
    || free.find(({ entry }) => {
      const expected = normalizeAnswer(entry.answer);
      return expected.length >= 4 && (answer.includes(expected) || expected.includes(answer));
    }) || null;
}

module.exports = {
  buildMapPrompt,
  decodeHtmlEntities,
  MAX_TOPIC_BLOCKS,
  MAX_TOPIC_CONCEPTS,
  matchPlanEntry,
  mapSchema,
  normalizeConceptMap,
  buildConceptMap,
  sanitizePlanEntry,
  buildConceptPlanInstructions,
  isFilledValue,
  MAX_MAP_MATERIAL_CHARS
};
