'use strict';

// Estilo "Como meu professor": o aluno envia uma prova da disciplina, o modelo
// descreve o PADRÃO de redação daquela prova (nunca o conteúdo) e esse perfil
// passa a guiar a geração. O teste de 06/12/2026 mostrou que só mandar o perfil
// como instrução do aluno não basta: a escala do Bloom e o limite de quatro
// alternativas continuavam valendo e a parecença ficava em 2,65 de 10. Por isso
// este estilo entra como examStyle próprio, igual ao ENARE, e substitui esses
// blocos.

const { SchemaType } = require('@google/generative-ai');

const MAX_PROFILE_CHARS = 2600;
const MAX_LIST_ITEMS = 8;

const PROFESSOR_STYLE_SYSTEM_OVERRIDE = `
15. ESTILO "COMO MEU PROFESSOR" — quando o pedido indicar este estilo, ele SUBSTITUI a regra 2 (escala pedagógica), a regra 7 e o número de alternativas da regra 11:
   - Toda questão começa por um PARÁGRAFO-BASE denso (4 a 10 linhas) que descreve um experimento, um modelo experimental, uma comparação entre condições ou um caso com dados; ele apresenta ACHADOS, não uma definição.
   - A pergunta final cobra INTERPRETAÇÃO dos achados e exige ligar pelo menos dois níveis (estrutura ou molécula → função → achado observado).
   - O número de alternativas é o da prova do professor (4 ou 5). Todas pertencem ao mesmo universo, têm extensão parecida e enunciam uma cadeia causal completa; a correta nunca é a mais longa.
   - Continuam valendo a regra 9 (enunciado autocontido), a regra 10 (a pergunta é aberta, sem "assinale a alternativa", para servir também de flashcard), a regra 10a (nada de figuras) e a ancoragem em evidencia_fonte literal.
`;

const PROFESSOR_STYLE_PROFILE_SCHEMA = {
  type: SchemaType.OBJECT,
  description: 'Padrão de redação das questões de uma prova, sem o conteúdo dela',
  properties: {
    resumo: { type: SchemaType.STRING, description: 'Duas a quatro frases descrevendo como esse professor escreve as questões' },
    numero_alternativas: { type: SchemaType.INTEGER, description: 'Quantas alternativas cada questão de múltipla escolha tem (4 ou 5)' },
    caracteres_enunciado: { type: SchemaType.INTEGER, description: 'Tamanho médio aproximado do enunciado, em caracteres' },
    caracteres_alternativa: { type: SchemaType.INTEGER, description: 'Tamanho médio aproximado de cada alternativa, em caracteres' },
    comandos: { type: SchemaType.ARRAY, description: 'Frases de comando mais usadas (ex.: "assinale a alternativa que interpreta corretamente os resultados")', items: { type: SchemaType.STRING } },
    tipos_de_distrator: { type: SchemaType.ARRAY, description: 'Armadilhas recorrentes nas alternativas erradas, descritas como padrão (ex.: absolutizar com "exclusivamente", trocar o alvo molecular, inverter a ordem causal)', items: { type: SchemaType.STRING } },
    formatos_especiais: { type: SchemaType.ARRAY, description: 'Formatos além da múltipla escolha simples (ex.: proposições I a V com combinações, questão discursiva em itens)', items: { type: SchemaType.STRING } },
    raciocinio_cobrado: { type: SchemaType.ARRAY, description: 'Tipos de raciocínio exigidos (ex.: interpretar resultado experimental, integrar mecanismo molecular e achado clínico)', items: { type: SchemaType.STRING } },
    temas: { type: SchemaType.ARRAY, description: 'Temas cobrados na prova, só para situar a disciplina', items: { type: SchemaType.STRING } },
    observacoes: { type: SchemaType.STRING, description: 'Qualquer traço marcante de linguagem ou estrutura que não caiba nos campos acima' }
  },
  required: ['resumo', 'numero_alternativas', 'comandos', 'tipos_de_distrator', 'raciocinio_cobrado']
};

const EXTRACTION_PROMPT = `Você analisa uma prova de um curso de medicina para descrever o ESTILO de quem a escreveu.

Objetivo: permitir que outro sistema gere questões novas, sobre outras aulas, com a mesma forma. Descreva apenas o PADRÃO de redação e de raciocínio.
É PROIBIDO copiar enunciados, alternativas, respostas ou fatos médicos da prova. Nada do conteúdo dela pode aparecer no resultado: só a forma. Em "temas", cite no máximo o nome geral dos assuntos (ex.: "imunoglobulinas", "patogênese viral").

Observe e relate: tamanho e função do enunciado (define, descreve um experimento, traz um caso com dados); a frase de comando; quantas alternativas há e quanto medem; se as alternativas trazem cadeias causais ou afirmações encadeadas; que armadilhas se repetem nas erradas; se há formatos especiais (proposições numeradas com combinações, questões discursivas em itens); que tipo de raciocínio é cobrado.
Responda somente o JSON do schema.`;

// A prova é de múltipla escolha, mas no app a pergunta precisa servir também de
// flashcard. Guardamos a INTENÇÃO do comando ("interpretar corretamente os
// resultados"), nunca o "assinale a alternativa" que a validação recusa.
function openQuestionIntent(command) {
  return String(command || '')
    .replace(/^\s*(?:assinale|marque|indique|aponte|selecione)\s+(?:a|as|o|os)?\s*(?:[uú]nica\s+)?(?:alternativa|op[cç][aã]o|afirmativa)s?\s*(?:correta|incorreta|verdadeira|falsa)?\s*(?:que\s+)?/i, '')
    .replace(/^\s*qual\s+(?:alternativa|op[cç][aã]o)\s+(?:apresenta|traz|descreve|indica|cont[eé]m|explica|interpreta)\s*/i, '')
    .replace(/\b(?:alternativa|op[cç][aã]o)s?\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function limitList(value, maxItems = MAX_LIST_ITEMS, maxChars = 220) {
  return (Array.isArray(value) ? value : [])
    .map(item => String(item || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, maxItems)
    .map(item => item.slice(0, maxChars));
}

function clampNumber(value, min, max, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function normalizeProfessorStyleProfile(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const profile = {
    resumo: String(raw.resumo || '').replace(/\s+/g, ' ').trim().slice(0, 900),
    numero_alternativas: clampNumber(raw.numero_alternativas, 4, 5, 4),
    caracteres_enunciado: clampNumber(raw.caracteres_enunciado, 80, 2000, 400),
    caracteres_alternativa: clampNumber(raw.caracteres_alternativa, 30, 600, 120),
    comandos: limitList((Array.isArray(raw.comandos) ? raw.comandos : []).map(openQuestionIntent), 6),
    tipos_de_distrator: limitList(raw.tipos_de_distrator),
    formatos_especiais: limitList(raw.formatos_especiais, 5),
    raciocinio_cobrado: limitList(raw.raciocinio_cobrado, 6),
    temas: limitList(raw.temas, 12, 80),
    observacoes: String(raw.observacoes || '').replace(/\s+/g, ' ').trim().slice(0, 500)
  };
  if (!profile.resumo && !profile.comandos.length && !profile.tipos_de_distrator.length) return null;
  return profile;
}

// O perfil pode chegar como objeto (extraído da prova) ou como texto livre que o
// aluno escreveu; nos dois casos vira um bloco de instruções do mesmo tamanho.
function coerceProfessorStyleProfile(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    const text = value.replace(/\s+/g, ' ').trim();
    if (text.length < 40) return null;
    return { resumo: text.slice(0, MAX_PROFILE_CHARS), numero_alternativas: 4, caracteres_enunciado: 400, caracteres_alternativa: 120, comandos: [], tipos_de_distrator: [], formatos_especiais: [], raciocinio_cobrado: [], temas: [], observacoes: '' };
  }
  return normalizeProfessorStyleProfile(value);
}

function professorAlternativeCount(profile) {
  return profile?.numero_alternativas === 5 ? 5 : 4;
}

function buildProfessorStyleInstructions(profile) {
  if (!profile) return '';
  const alternativas = professorAlternativeCount(profile);
  const enunciado = clampNumber(profile.caracteres_enunciado, 80, 2000, 400);
  const alternativa = clampNumber(profile.caracteres_alternativa, 30, 600, 120);
  const bloco = (titulo, itens) => (itens.length ? `${titulo}\n${itens.map(item => `   - ${item}`).join('\n')}\n` : '');
  return `
ESTILO DA PROVA: COMO O PROFESSOR DESTA DISCIPLINA ESCREVE — ESTE BLOCO SUBSTITUI a escala pedagógica (iniciante/intermediário/avançado), a regra 7 e o limite de quatro alternativas. Ele descreve a FORMA das questões; os fatos continuam vindo só do conteúdo enviado.

${profile.resumo ? `Como esse professor escreve: ${profile.resumo}\n` : ''}
1. ENUNCIADO. Escreva um parágrafo-base de cerca de ${enunciado} caracteres que apresente achados: um experimento, um modelo experimental, uma comparação entre duas condições ou um caso com dados numéricos coerentes com o conteúdo. O parágrafo não pode trazer a resposta nem o nome do mecanismo cobrado.
   O cenário é sempre biomédico e sai do conteúdo da aula. É PROIBIDO montar o parágrafo a partir de cabeçalho, rodapé, endereço, data de emissão, nome do estudante, nome da plataforma ou do documento: nada disso é conteúdo.
   Use nas alternativas e na resposta os mesmos termos técnicos do conteúdo enviado, para que a resposta continue reconhecível no texto.
2. PERGUNTA. Termine com uma frase interrogativa aberta que cobre a interpretação dos achados (mecanismo que os explica, sequência que os produz, interpretação que integra todos). Mantenha-a sem "assinale", "alternativa" ou "opção": as opções ficam só no campo alternativas.
${bloco('   O que a pergunta final cobra nesta prova (escreva na forma interrogativa aberta, começando por "Qual", "Que" ou "Por que"):', profile.comandos)}   PROIBIDO na pergunta: "assinale", "alternativa", "opção", "marque". Em vez de "Assinale a alternativa que interpreta corretamente os resultados", escreva "Qual interpretação é consistente com os resultados observados?".
3. INTEGRAÇÃO. A resposta tem de exigir ligar pelo menos dois níveis (molécula ou estrutura → função → achado observado). Questão que se resolve lembrando um fato isolado está fora deste estilo.
${bloco('   Raciocínios que esta prova cobra:', profile.raciocinio_cobrado)}4. ALTERNATIVAS. Exatamente ${alternativas} alternativas de cerca de ${alternativa} caracteres cada, todas no mesmo formato, cada uma enunciando uma cadeia causal completa. Várias podem encadear duas afirmações, de modo que só acerte quem validar as duas metades. A correta não pode ser a mais longa nem a mais detalhada.
5. DISTRATORES. Use as armadilhas desta prova, uma por alternativa errada, e explique em analise_distratores qual delas cada uma contém:
${(profile.tipos_de_distrator.length ? profile.tipos_de_distrator : ['absolutizar indevidamente ("exclusivamente", "obrigatoriamente", "impede", "necessariamente")', 'trocar o alvo: atribuir a uma molécula ou etapa o papel de outra', 'inverter a ordem causal ou a direção do efeito', 'explicar o conjunto dos achados por uma causa isolada que não dá conta de todos']).map(item => `   - ${item}`).join('\n')}
${profile.formatos_especiais.length ? `6. FORMATOS ESPECIAIS desta prova, em no máximo uma questão a cada quatro:\n${profile.formatos_especiais.map(item => `   - ${item}`).join('\n')}\n   Se usar proposições numeradas (I, II, III...), escreva-as dentro do próprio enunciado e termine perguntando quais delas os achados sustentam; as alternativas passam a ser as combinações.\n` : ''}${profile.observacoes ? `7. Outros traços: ${profile.observacoes}\n` : ''}
LINGUAGEM técnica, impessoal e precisa. Nunca cite o material ("segundo o texto", "de acordo com a aula").
O nível de dificuldade deixa de ser a escala do Bloom: registre "avancado" em nivel_dificuldade para todas as questões deste estilo.
`;
}

// Uma chamada só por prova enviada. O resultado é guardado por disciplina, então
// o custo não se repete a cada geração.
async function extractProfessorStyleProfile({ genAI, subject, examText, images, generateWithFallback, modelNames }) {
  const safeSubject = String(subject || '').slice(0, 180);
  const cleanText = String(examText || '').replace(/\u0000/g, '').trim();
  const safeImages = (Array.isArray(images) ? images : [])
    .map(image => ({
      mimeType: String(image?.mimeType || 'image/jpeg'),
      data: String(image?.data || '').replace(/^data:[^;]+;base64,/, '')
    }))
    .filter(image => /^image\/(?:jpeg|jpg|png|webp)$/i.test(image.mimeType) && image.data && image.data.length <= 1_700_000)
    .slice(0, 12);

  if (cleanText.length < 400 && !safeImages.length) {
    const error = new Error('Envie a prova em PDF com texto ou como imagens legíveis: não foi possível ler o conteúdo.');
    error.statusCode = 400;
    throw error;
  }

  const header = `Disciplina: ${safeSubject || 'não informada'}.`;
  const parts = [{ text: `${EXTRACTION_PROMPT}\n\n${header}` }];
  if (cleanText.length >= 400) parts.push({ text: `--- PROVA (texto) ---\n${cleanText.slice(0, 60000)}\n--- FIM DA PROVA ---` });
  safeImages.forEach(image => parts.push({ inlineData: image }));

  const modelOptions = {
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: PROFESSOR_STYLE_PROFILE_SCHEMA,
      maxOutputTokens: 2048
    }
  };
  const generated = await generateWithFallback(genAI, modelOptions, parts, modelNames);
  const raw = generated.result.response.text().replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  let parsed;
  try { parsed = JSON.parse(raw); } catch (_) {
    const error = new Error('A leitura da prova não voltou em formato válido. Tente de novo.');
    error.statusCode = 502;
    throw error;
  }
  const profile = normalizeProfessorStyleProfile(parsed);
  if (!profile) {
    const error = new Error('Não deu para descrever o estilo desta prova. Confira se o arquivo é mesmo uma prova com questões.');
    error.statusCode = 422;
    throw error;
  }
  return {
    profile: { ...profile, disciplina: safeSubject, atualizadoEm: new Date().toISOString(), modelo: generated.modelName },
    model: generated.modelName
  };
}

module.exports = {
  PROFESSOR_STYLE_SYSTEM_OVERRIDE,
  PROFESSOR_STYLE_PROFILE_SCHEMA,
  buildProfessorStyleInstructions,
  coerceProfessorStyleProfile,
  normalizeProfessorStyleProfile,
  professorAlternativeCount,
  extractProfessorStyleProfile
};
