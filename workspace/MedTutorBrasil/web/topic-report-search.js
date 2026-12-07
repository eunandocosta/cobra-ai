(function attachTopicReportSearch(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TopicReportSearch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createTopicReportSearch() {
  'use strict';

  // Busca do "Relatório por tema": a pergunta do estudante vira conceitos
  // (cada um com sinônimos/siglas), cada matéria vira trechos, e só os trechos
  // que cobrem a pergunta seguem para a IA. Roda no navegador e no Node.

  // Mesmo limite validado pela rota /api/relatorios/consulta.
  const MAX_TOTAL_CHARS = 400000;

  const STOP_WORDS = new Set((
    'a ao aos aquela aquelas aquele aqueles aquilo as ate com como da das de dela delas dele deles depois do dos e ela elas ele eles em entre era essa essas esse esses esta estas este estes eu foi foram ha isso isto ja lhe lhes mais mas mesmo minha muito na nas nem no nos nossa nossas nosso nossos num numa o os ou para pela pelas pelo pelos por porque qual quais quando que quem se sem ser seu seus sua suas tambem te tem ter teu teus toda todas todo todos tua tuas um uma umas uns voce voces ' +
    'sobre preciso quero saber explique explicar fale falar resumo resuma relatorio tudo coisa coisas assunto tema materia materias aula aulas fazer feito feita realizar realiza usar usado usada'
  ).split(/\s+/));

  function stripAccents(value) {
    return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

  function normalizeText(value) {
    return stripAccents(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  // Une singular/plural e flexões próximas sem dicionário: "cardíaca" e
  // "cardíacas" viram "cardiac"; palavras curtas só perdem o "s" final.
  function stemWord(word) {
    const w = String(word || '');
    if (w.length >= 8) return w.slice(0, 7);
    return w.length > 4 ? w.replace(/s$/, '') : w;
  }

  // Siglas (IC, HAS, DPOC, DM2) são comuns nas aulas e curtas demais para o
  // filtro de palavras; reconhecemos pela grafia em maiúsculas.
  function isAcronym(rawToken) {
    return /^[A-Z][A-Z0-9]{1,6}$/.test(rawToken) && /[A-Z].*[A-Z0-9]/.test(rawToken);
  }

  function wordTerm(word) {
    return { kind: 'word', key: stemWord(word), display: word };
  }

  function acronymTerm(raw) {
    const key = stripAccents(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
    return { kind: 'acronym', key, display: key };
  }

  // Uma alternativa de conceito: sigla isolada, ou sequência de palavras
  // significativas que precisam aparecer todas no trecho.
  function parseAlternative(value) {
    const raw = String(value || '').trim();
    if (!raw) return null;
    const rawTokens = stripAccents(raw).split(/[^A-Za-z0-9]+/).filter(Boolean);
    if (rawTokens.length === 1 && isAcronym(rawTokens[0])) return [acronymTerm(rawTokens[0])];
    const words = normalizeText(raw).split(' ')
      .filter(word => word.length >= 4 && !STOP_WORDS.has(word) && !/^\d+$/.test(word));
    const acronyms = rawTokens.filter(isAcronym).map(acronymTerm);
    const terms = [...acronyms, ...words.map(wordTerm)];
    return terms.length ? terms : null;
  }

  /**
   * Monta os conceitos da pergunta. `expansions` (opcional, vindo da IA) é uma
   * lista de { label, terms: [...] }; palavras da pergunta não cobertas por
   * nenhum conceito expandido viram conceitos próprios, para que a busca nunca
   * dependa só da IA.
   */
  function buildConcepts(query, expansions = []) {
    const concepts = [];
    const seenKeys = new Set();
    const alternativeKey = terms => terms.map(term => `${term.kind}:${term.key}`).sort().join('+');
    const addConcept = (label, alternatives) => {
      const unique = [];
      for (const terms of alternatives) {
        if (!terms) continue;
        const key = alternativeKey(terms);
        if (unique.some(existing => alternativeKey(existing) === key)) continue;
        unique.push(terms);
      }
      if (!unique.length) return;
      unique.forEach(terms => terms.forEach(term => seenKeys.add(`${term.kind}:${term.key}`)));
      concepts.push({ label: String(label || unique[0].map(term => term.display).join(' ')), alternatives: unique });
    };

    for (const item of Array.isArray(expansions) ? expansions.slice(0, 8) : []) {
      const values = [item?.label, ...(Array.isArray(item?.terms) ? item.terms.slice(0, 12) : [])];
      addConcept(item?.label, values.map(parseAlternative));
    }

    const rawTokens = stripAccents(query).split(/[^A-Za-z0-9]+/).filter(Boolean);
    for (const token of rawTokens) {
      const terms = isAcronym(token) ? [acronymTerm(token)] : parseAlternative(token);
      if (!terms) continue;
      const key = `${terms[0].kind}:${terms[0].key}`;
      if (seenKeys.has(key)) continue;
      addConcept(token, [terms]);
    }
    return concepts;
  }

  // Trechos de ~1.200 caracteres, respeitando parágrafos e títulos, para que
  // o relatório receba contexto suficiente sem mandar a matéria inteira.
  function splitPassages(text, { target = 1200, max = 2400 } = {}) {
    const source = String(text || '').replace(/\r\n?/g, '\n');
    const blocks = [];
    const regex = /[^\n]+(?:\n(?!\s*\n)[^\n]*)*/g;
    let match;
    while ((match = regex.exec(source))) {
      const content = match[0].trim();
      if (!content) continue;
      if (content.length <= max) { blocks.push({ start: match.index, content }); continue; }
      // Parágrafo enorme (PDF sem quebras): corta em frases.
      let offset = 0;
      const sentences = content.split(/(?<=[.!?;])\s+/);
      let buffer = '';
      let bufferStart = 0;
      for (const sentence of sentences) {
        if (buffer && buffer.length + sentence.length + 1 > target) {
          blocks.push({ start: match.index + bufferStart, content: buffer });
          bufferStart = offset;
          buffer = '';
        }
        buffer = buffer ? `${buffer} ${sentence}` : sentence;
        offset += sentence.length + 1;
      }
      if (buffer) blocks.push({ start: match.index + bufferStart, content: buffer.slice(0, max * 2) });
    }
    const passages = [];
    let current = null;
    for (const block of blocks) {
      const isHeading = /^#{1,6}\s/.test(block.content);
      if (current && (isHeading || current.text.length + block.content.length + 2 > target)) {
        passages.push(current);
        current = null;
      }
      if (!current) current = { start: block.start, text: block.content };
      else current.text += `\n\n${block.content}`;
    }
    if (current) passages.push(current);
    return passages.map((passage, index) => ({ ...passage, index }));
  }

  function passageSignature(text) {
    const raw = stripAccents(text);
    const words = new Set(normalizeText(raw).split(' ').filter(word => word.length >= 4).map(stemWord));
    const acronyms = new Set(raw.split(/[^A-Za-z0-9]+/).filter(isAcronym).map(token => token.toUpperCase()));
    return { words, acronyms };
  }

  function alternativeMatches(terms, signature) {
    return terms.every(term => (term.kind === 'acronym' ? signature.acronyms.has(term.key) : signature.words.has(term.key)));
  }

  // Prévia mostrada ao estudante: o parágrafo do trecho que mais cobre a
  // pergunta, e não o começo do trecho.
  function bestSnippet(text, concepts) {
    const paragraphs = String(text || '').split(/\n{2,}/).map(part => part.trim()).filter(Boolean);
    let best = paragraphs[0] || '';
    let bestHits = -1;
    for (const paragraph of paragraphs) {
      const signature = passageSignature(paragraph);
      const hits = concepts.filter(concept => concept.alternatives.some(terms => alternativeMatches(terms, signature))).length;
      if (hits > bestHits) { best = paragraph; bestHits = hits; }
    }
    return best.replace(/^#{1,6}\s+/, '');
  }

  /**
   * Classifica as matérias da disciplina para a pergunta.
   * materials: [{ id, name, text }]. Retorna cada matéria com os trechos
   * pertinentes (já com um trecho vizinho de contexto) e se ela deve vir
   * marcada para o relatório.
   */
  function rankMaterials(query, materials = [], {
    expansions = [],
    maxCharsPerMaterial = 14000,
    maxTotalChars = MAX_TOTAL_CHARS,
    neighborContext = true
  } = {}) {
    const concepts = buildConcepts(query, expansions);
    const list = (Array.isArray(materials) ? materials : []).filter(material => String(material?.text || '').trim());
    const prepared = list.map(material => {
      const passages = splitPassages(material.text);
      passages.forEach(passage => {
        const signature = passageSignature(`${passage.text}`);
        passage.matched = concepts.map(concept => concept.alternatives.some(terms => alternativeMatches(terms, signature)));
      });
      const titleSignature = passageSignature(material.name || '');
      const titleMatched = concepts.map(concept => concept.alternatives.some(terms => alternativeMatches(terms, titleSignature)));
      return { material, passages, titleMatched };
    });

    // Peso de cada conceito pela raridade na disciplina: "tratamento" aparece
    // em quase tudo e pesa pouco; "fração de ejeção" pesa muito.
    const totalPassages = Math.max(1, prepared.reduce((sum, item) => sum + item.passages.length, 0));
    const weights = concepts.map((_, index) => {
      const df = prepared.reduce((sum, item) => sum + item.passages.filter(passage => passage.matched[index]).length, 0);
      return Math.log(1 + totalPassages / (1 + df));
    });
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || 1;
    const requiredConcepts = Math.min(2, concepts.length);
    // Perguntas longas têm muitos conceitos; exigir quase todos num só trecho
    // excluiria aulas pertinentes.
    const requiredScore = concepts.length <= 3 ? 0.45 : 0.35;

    prepared.forEach(({ passages, titleMatched }) => {
      passages.forEach(passage => {
        // O título da matéria vale como contexto do trecho: numa aula chamada
        // "Insuficiência cardíaca", um parágrafo sobre "betabloqueadores" é pertinente.
        const effective = passage.matched.map((hit, index) => hit || titleMatched[index]);
        const ownHits = passage.matched.filter(Boolean).length;
        passage.conceptHits = effective.filter(Boolean).length;
        passage.score = effective.reduce((sum, hit, index) => sum + (hit ? weights[index] : 0), 0) / totalWeight;
        passage.relevant = concepts.length > 0 && ownHits >= 1 &&
          passage.conceptHits >= requiredConcepts && passage.score >= requiredScore;
      });
    });
    // Com muitas matérias pertinentes, cada uma cede espaço para o conjunto
    // caber no limite da rota de geração.
    const relevantCount = prepared.filter(item => item.passages.some(passage => passage.relevant)).length;
    const perMaterialBudget = Math.max(2500, Math.min(maxCharsPerMaterial, Math.floor(maxTotalChars / Math.max(1, relevantCount))));

    const results = prepared.map(({ material, passages }) => {
      const relevantIndexes = passages.filter(passage => passage.relevant)
        .sort((a, b) => b.score - a.score)
        .map(passage => passage.index);
      const chosen = new Set();
      let chars = 0;
      for (const index of relevantIndexes) {
        const group = neighborContext ? [index, index + 1] : [index];
        for (const candidate of group) {
          const passage = passages[candidate];
          if (!passage || chosen.has(candidate)) continue;
          if (chars + passage.text.length > perMaterialBudget && chosen.size) break;
          chosen.add(candidate);
          chars += passage.text.length;
        }
        if (chars >= perMaterialBudget) break;
      }
      const selected = [...chosen].sort((a, b) => a - b).map(index => passages[index]);
      const top = passages.filter(passage => passage.relevant).sort((a, b) => b.score - a.score);
      const score = top.slice(0, 3).reduce((sum, passage) => sum + passage.score, 0);
      return {
        id: material.id || '',
        name: material.name || 'Matéria sem título',
        relevant: top.length > 0,
        score,
        matchingPassages: top.length,
        totalPassages: passages.length,
        truncated: top.some(passage => !chosen.has(passage.index)),
        preview: top[0] ? bestSnippet(top[0].text, concepts).slice(0, 280) : '',
        passages: selected.map(passage => passage.text),
        chars
      };
    }).sort((a, b) => (Number(b.relevant) - Number(a.relevant)) || (b.score - a.score) || a.name.localeCompare(b.name));

    return {
      concepts: concepts.map(concept => ({
        label: concept.label,
        terms: concept.alternatives.map(terms => terms.map(term => term.display).join(' '))
      })),
      materials: results
    };
  }

  // ---------------------------------------------------------------------
  // "Buscar com IA": lista de temas (ex.: 13 patologias). Cada linha é um
  // tema independente (OU), e cada matéria recebe os temas que trata, como
  // "principal" (a aula é sobre isso) ou "citada" (aparece de passagem).
  // ---------------------------------------------------------------------

  const MAX_TOPICS = 60;
  const MAX_TOPIC_CHARS = 300;
  const OBJECTIVE_MIN_WORDS = 6;

  // Sinônimos que também são palavras comuns do português e casariam com
  // qualquer aula: "tinha" (tinea) é o verbo ter; "lepra" fica, "sarna" fica.
  const COMMON_WORDS = new Set((
    'tinha tinham tinhas ter tem cancro mal males sinal sinais lesao lesoes doenca doencas infeccao infeccoes pele ' +
    'ferida feridas mancha manchas placa placas rash febre dor dores agudo aguda cronico cronica tipo tipos forma formas ' +
    'caso casos virus fungo fungos bacteria bacterias micose micoses piolho piolhos coceira prurido'
  ).split(/\s+/));
  // Termos que só valem quando não estão sozinhos (são vagos demais).
  const VAGUE_ALONE = new Set(['micose', 'micoses', 'piolho', 'piolhos', 'coceira', 'prurido', 'virus', 'fungo', 'fungos']);

  function escapeRegex(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // "*Título*" (negrito) não é marcador; "* item" e "- item" são.
  const BULLET = /^\s*(?:[•·▪◦>]|[-–—*](?=\s))\s*/;
  const NUMBERED = /^\s*\d{1,3}\s*[.)-]\s*/;

  /**
   * Lista colada → itens { label, section }. Se o texto tem marcadores (•, -),
   * as linhas sem marcador são títulos de seção ("2. HIV e AIDS"): não viram
   * item, mas dão contexto aos objetivos abaixo delas.
   */
  function parseTopicItems(value) {
    const seen = new Set();
    const items = [];
    const lines = String(value || '').replace(/\s[•·]\s/g, '\n• ').split(/\n/);
    const structured = lines.filter(line => BULLET.test(line) && line.replace(BULLET, '').trim()).length >= 2
      && lines.some(line => line.trim() && !BULLET.test(line));
    let section = '';
    const add = raw => {
      const label = String(raw || '').replace(BULLET, '').replace(NUMBERED, '').replace(/\s+/g, ' ').trim().replace(/[.:;]+$/, '');
      const key = normalizeText(label);
      if (key.length < 3 || seen.has(key)) return;
      seen.add(key);
      items.push({ label: label.slice(0, MAX_TOPIC_CHARS), section });
    };
    lines.forEach(line => {
      if (!line.trim()) return;
      if (structured && !BULLET.test(line)) {
        section = line.replace(NUMBERED, '').replace(/[*_#]+/g, '').replace(/\s+/g, ' ').trim().replace(/[.:;]+$/, '').slice(0, 120);
        return;
      }
      // Ponto e vírgula separa itens. A vírgula só separa listas de nomes
      // curtos ("Impetigo, Erisipela"); num objetivo ("Diferenciar afinidade,
      // avidez e neutralização") ela faz parte da frase.
      line.split(';').forEach(part => {
        const pieces = part.split(',');
        const nameList = pieces.length > 1 && !startsWithObjectiveVerb(part)
          && pieces.every(piece => wordCount(piece) <= 3);
        if (nameList) pieces.forEach(add);
        else add(part);
      });
    });
    return items.slice(0, MAX_TOPICS);
  }

  function parseTopicList(value) {
    return parseTopicItems(value).map(item => item.label);
  }

  function wordCount(value) {
    return normalizeText(value).split(' ').filter(Boolean).length;
  }

  function startsWithObjectiveVerb(label) {
    const first = normalizeText(String(label || '').replace(BULLET, '').replace(NUMBERED, '')).split(' ')[0] || '';
    return OBJECTIVE_VERBS.has(first);
  }

  /** Frase longa ou iniciada por verbo ("Revisar...") é objetivo, não nome de doença. */
  function isObjective(label) {
    return wordCount(label) >= OBJECTIVE_MIN_WORDS || (startsWithObjectiveVerb(label) && wordCount(label) >= 3);
  }

  // Verbos e palavras de enunciado de objetivo que não ajudam a achar a aula.
  const OBJECTIVE_VERBS = new Set((
    'relacionar desenvolver compreender conhecer estudar revisar diferenciar identificar descrever reconhecer entender explicar ' +
    'analisar discutir caracterizar correlacionar interpretar aplicar avaliar definir citar listar classificar comparar abordar'
  ).split(/\s+/));
  const OBJECTIVE_STOP = new Set([...OBJECTIVE_VERBS, ...(
    'especialmente envolvendo envolvidos envolvidas considerando proporcionados proporcionadas dependente diferentes estudados ' +
    'estudadas todas todos dinamica importante ' +
    'capacidade principais principal importancia funcoes funcao etapas etapa basicos basicas gerais geral aspectos diferentes ' +
    'mecanismo mecanismos relacao processo processos papel tipos forma formas modo atraves durante partir sobre entre suas seus ' +
    'integracao conhecimentos direcionamento prova'
  ).split(/\s+/)]);

  /** Siglas e nomes próprios: HIV, HPV, FcRn, NS1, Fab, Fc (não a 1ª palavra da frase). */
  function properTokens(label) {
    const tokens = stripAccents(label).split(/[^A-Za-z0-9]+/).filter(Boolean);
    return [...new Set(tokens.filter((token, index) => {
      const caps = (token.match(/[A-Z0-9]/g) || []).length;
      if (token.length < 2 || token.length > 6 || !/^[A-Z]/.test(token)) return false;
      return caps >= 2 || (index > 0 && token.length <= 4);
    }))];
  }

  /**
   * Sem a IA, o objetivo vira conceitos: siglas/nomes próprios (pelo menos um
   * deles precisa aparecer) e palavras de conteúdo. As siglas do título da
   * seção ("2. HIV e AIDS") entram como contexto obrigatório.
   */
  function fallbackObjectiveConcepts(label, section = '') {
    const own = properTokens(label);
    const fromSection = own.length ? [] : properTokens(section).filter(token => (token.match(/[A-Z0-9]/g) || []).length >= 2);
    const acronyms = [...own, ...fromSection];
    const acronymKeys = new Set(acronyms.map(token => token.toLowerCase()));
    const words = [...new Set(normalizeText(label).split(' ')
      .filter(word => word.length >= 5 && !STOP_WORDS.has(word) && !OBJECTIVE_STOP.has(word) && !acronymKeys.has(word)))];
    return [
      ...acronyms.map(token => ({ label: token, terms: [], must: true })),
      ...words.map(word => ({ label: word, terms: [] }))
    ];
  }

  /** Um termo vira um padrão: sigla (maiúsculas, no texto original) ou expressão normalizada. */
  function topicTermMatcher(rawTerm, { fromAi = false } = {}) {
    const raw = String(rawTerm || '').replace(/\s+/g, ' ').trim();
    if (!raw) return null;
    const compact = stripAccents(raw);
    // Sigla (HIV, NS1, FcRn) ou nome curto de molécula (Fab, Fc): compara
    // com maiúsculas no texto original, para "Fc" não casar com "fc" qualquer.
    if (/^[A-Z][A-Z0-9]{1,6}$/.test(compact) || /^[A-Z][A-Za-z0-9]{1,2}$/.test(compact) ||
        (/^[A-Z][A-Za-z0-9]{1,5}$/.test(compact) && (compact.match(/[A-Z0-9]/g) || []).length >= 2)) {
      return { kind: 'acronym', display: raw, regex: new RegExp(`(?<![A-Za-zÀ-ÿ0-9])${escapeRegex(raw)}(?![A-Za-zÀ-ÿ0-9])`, 'g') };
    }
    const key = normalizeText(raw);
    if (key.length < 4) return null;
    const words = key.split(' ');
    if (fromAi && words.length === 1 && (COMMON_WORDS.has(key) || VAGUE_ALONE.has(key))) return null;
    // Plural simples (s/es) e o par singular/plural da última palavra
    // ("regiões" ↔ "região", "virais" ↔ "viral").
    const forms = new Set([key]);
    const last = words[words.length - 1];
    const head = words.slice(0, -1).join(' ');
    const swap = (from, to) => { if (last.endsWith(from) && last.length > from.length + 2) forms.add(`${head ? `${head} ` : ''}${last.slice(0, -from.length)}${to}`); };
    swap('oes', 'ao'); swap('aes', 'ao'); swap('ao', 'oes'); swap('ais', 'al'); swap('al', 'ais'); swap('eis', 'el'); swap('el', 'eis');
    const alternatives = [...forms].map(escapeRegex).join('|');
    return { kind: 'phrase', display: raw, regex: new RegExp(`(?:^| )(?:${alternatives})(?:e?s)?(?= |$)`, 'g') };
  }

  function uniqueMatchers(list) {
    const matchers = [];
    const keys = new Set();
    list.forEach(matcher => {
      if (!matcher) return;
      const key = `${matcher.kind}:${matcher.regex.source}`;
      if (keys.has(key)) return;
      keys.add(key);
      matchers.push(matcher);
    });
    return matchers;
  }

  function shortTitle(label, words = 7) {
    const parts = String(label || '').split(/\s+/);
    return parts.length > words ? `${parts.slice(0, words).join(' ')}…` : String(label || '');
  }

  function buildTopicMatchers(topics, expansions = [], sections = []) {
    const items = Array.isArray(expansions) ? expansions : [];
    const byLabel = new Map(items.map(item => [normalizeText(item?.label), item]));
    const byIndex = new Map(items.filter(item => Number.isInteger(item?.index)).map(item => [item.index, item]));
    return topics.map((label, position) => {
      // A IA devolve o número do item; o rótulo serve de reserva.
      const expansion = byIndex.get(position + 1) || byLabel.get(normalizeText(label)) || null;
      if (isObjective(label)) {
        const aiConcepts = (Array.isArray(expansion?.concepts) ? expansion.concepts : [])
          .map(concept => ({ label: concept.label, must: false, matchers: uniqueMatchers([concept.label, ...(concept.terms || [])].map(term => topicTermMatcher(term, { fromAi: true }))) }))
          .filter(concept => concept.matchers.length);
        const fromAi = aiConcepts.length > 0;
        const concepts = fromAi ? aiConcepts : fallbackObjectiveConcepts(label, sections[position] || '')
          .map(concept => ({ ...concept, matchers: uniqueMatchers([topicTermMatcher(concept.label)]) }))
          .filter(concept => concept.matchers.length);
        // Assunto do objetivo (da IA): a aula precisa tratar dele.
        // As siglas do próprio objetivo (SUS, HIV) também valem como assunto.
        const subjectMatchers = fromAi && expansion?.subject?.label
          ? uniqueMatchers([expansion.subject.label, ...(expansion.subject.terms || []), ...properTokens(label)].map(term => topicTermMatcher(term, { fromAi: true })))
          : [];
        const count = concepts.length;
        // Com a IA, 2 conceitos no mesmo trecho bastam; sem ela, as palavras
        // soltas são mais vagas e pedimos ~40% delas juntas.
        const required = !count ? 0 : fromAi ? Math.min(2, count) : count <= 2 ? count : Math.min(4, Math.max(2, Math.ceil(count * 0.4)));
        return {
          kind: 'objetivo',
          label,
          title: String(expansion?.title || '').trim() || shortTitle(label),
          concepts,
          subjectMatchers,
          required,
          matchers: concepts.flatMap(concept => concept.matchers),
          terms: concepts.map(concept => concept.label)
        };
      }
      const extra = (Array.isArray(expansion?.terms) ? expansion.terms : []).map(term => topicTermMatcher(term, { fromAi: true }));
      const matchers = uniqueMatchers([topicTermMatcher(label), ...extra]);
      return { kind: 'tema', label, title: label, matchers, terms: matchers.map(matcher => matcher.display) };
    });
  }

  /** Objetivo: um trecho conta quando reúne os conceitos pedidos (e todas as siglas). */
  function matchObjective(topic, prepared, titleRaw, titleNormalized, { checkSubject = true } = {}) {
    const titleHits = topic.concepts.map(concept => countMatches(concept.matchers, titleRaw, titleNormalized) > 0);
    let strong = 0;
    let best = 0;
    prepared.forEach(passage => {
      const hits = topic.concepts.map((concept, index) => titleHits[index] || countMatches(concept.matchers, passage.raw, passage.normalized) > 0);
      const covered = hits.filter(Boolean).length;
      best = Math.max(best, covered);
      // Basta uma das siglas (E1, E6, E7... raramente aparecem todas juntas).
      const musts = topic.concepts.map((concept, index) => concept.must ? index : -1).filter(index => index >= 0);
      const mustOk = !musts.length || musts.some(index => hits[index]);
      if (mustOk && covered >= topic.required) strong += 1;
    });
    const inTitle = titleHits.some(Boolean);
    // Assunto do objetivo: a aula precisa tratar dele (no título ou em 2+
    // trechos). Sem ele, só vale a aula que reúne os conceitos em 3+ trechos;
    // assim "pneumotórax" + "infecção" numa aula de dor torácica não contam
    // como "complicações da punção venosa central".
    if (checkSubject && strong && strong < 3 && topic.subjectMatchers?.length) {
      const inTitleSubject = countMatches(topic.subjectMatchers, titleRaw, titleNormalized) > 0;
      const withSubject = inTitleSubject ? 2 : prepared.filter(passage => countMatches(topic.subjectMatchers, passage.raw, passage.normalized) > 0).length;
      if (withSubject < 2) return { strong: 0, best, inTitle: false };
    }
    return { strong, best, inTitle };
  }

  function countMatches(matchers, rawText, normalized) {
    let count = 0;
    matchers.forEach(matcher => {
      matcher.regex.lastIndex = 0;
      const target = matcher.kind === 'acronym' ? rawText : normalized;
      const found = target.match(matcher.regex);
      if (found) count += found.length;
    });
    return count;
  }

  /**
   * Procura cada tema em cada matéria. Roda no aparelho, sem IA: os
   * sinônimos (`expansions`, uma chamada barata) só ampliam os termos.
   */
  function searchTopicList(topicsOrText, materials = [], { expansions = [] } = {}) {
    const items = (Array.isArray(topicsOrText) ? topicsOrText : parseTopicItems(topicsOrText))
      .filter(Boolean).map(item => typeof item === 'string' ? { label: item, section: '' } : item);
    const topicMatchers = buildTopicMatchers(items.map(item => item.label), expansions, items.map(item => item.section || ''));
    const list = (Array.isArray(materials) ? materials : []).filter(material => String(material?.text || '').trim());
    let results = list.map(material => {
      const passages = splitPassages(material.text);
      const prepared = passages.map(passage => ({ raw: passage.text, normalized: ` ${normalizeText(passage.text)} ` }));
      const titleRaw = String(material.name || '');
      const titleNormalized = ` ${normalizeText(titleRaw)} `;
      const hits = topicMatchers.map((topic, index) => {
        if (!topic.matchers.length) return null;
        if (topic.kind === 'objetivo') {
          const found = matchObjective(topic, prepared, titleRaw, titleNormalized);
          if (!found.strong) return null;
          const main = found.strong >= 3 || (found.inTitle && found.strong >= 1);
          return { topic: topic.title, fullTopic: topic.label, kind: 'objetivo', index, strength: main ? 'principal' : 'citada', mentions: found.strong, passages: found.strong, inTitle: found.inTitle };
        }
        const inTitle = countMatches(topic.matchers, titleRaw, titleNormalized) > 0;
        let mentions = 0;
        let passagesWith = 0;
        let inHeading = false;
        prepared.forEach(passage => {
          const count = countMatches(topic.matchers, passage.raw, passage.normalized);
          mentions += count;
          if (!count) return;
          passagesWith += 1;
          // Título de seção/slide: linha curta que começa pelo tema ("## Impetigo", "3. Erisipela").
          if (!inHeading) {
            inHeading = passage.raw.split('\n').some(line => {
              const clean = line.replace(/^\s*(?:#{1,6}|\d{1,3}[.)-]|[-•*])?\s*/, '').trim();
              if (!clean || clean.length > 70) return false;
              const lineNormalized = ` ${normalizeText(clean)} `;
              return topic.matchers.some(matcher => {
                matcher.regex.lastIndex = 0;
                const target = matcher.kind === 'acronym' ? clean : lineNormalized;
                const found = matcher.regex.exec(target);
                return found && found.index <= 1;
              });
            });
          }
        });
        if (!inTitle && !mentions) return null;
        // Principal: está no título da matéria, tem seção própria ou a aula volta
        // ao tema muitas vezes. Citada: aparece de passagem (diagnóstico diferencial etc.).
        // Volta ao tema em 3+ menções espalhadas por 2+ trechos também é
        // principal: em 27 aulas reais, todas essas ensinavam o tema; com 1 ou 2
        // menções a aula só citava de passagem.
        const main = inTitle || mentions >= 6 || (inHeading && mentions >= 2) || (mentions >= 3 && passagesWith >= 2);
        return { topic: topic.title, fullTopic: topic.label, kind: 'tema', index, strength: main ? 'principal' : 'citada', mentions, passages: passagesWith, inTitle, inHeading };
      }).filter(Boolean);
      return { id: material.id || '', name: material.name || 'Matéria sem título', topics: hits };
    });
    // A aula que mais trata de um tema é a principal dele, mesmo sem passar do
    // corte fixo (o objetivo "Evolução do SUS" na própria aula do SUS ficava
    // como "citada" e a aula não vinha marcada).
    topicMatchers.forEach((topic, index) => {
      let best = 0;
      results.forEach(item => item.topics.forEach(hit => { if (hit.index === index) best = Math.max(best, hit.mentions); }));
      if (best < (topic.kind === 'objetivo' ? 1 : 2)) return;
      results.forEach(item => item.topics.forEach(hit => {
        // Tema: precisa voltar a ele em 2+ trechos (um parágrafo só é citação).
        if (hit.index !== index || hit.mentions !== best || (topic.kind !== 'objetivo' && hit.passages < 2)) return;
        hit.strength = 'principal';
        hit.best = true;
      }));
    });
    results.forEach(item => {
      const mainCount = item.topics.filter(hit => hit.strength === 'principal').length;
      item.hasMain = mainCount > 0;
      item.score = mainCount * 1000 + item.topics.reduce((sum, hit) => sum + hit.mentions, 0);
    });
    results = results.filter(item => item.topics.length)
      .sort((a, b) => (b.score - a.score) || a.name.localeCompare(b.name, 'pt-BR'));

    const byTopic = topicMatchers.map((topic, index) => ({
      topic: topic.title,
      fullTopic: topic.label,
      kind: topic.kind,
      terms: topic.terms,
      materials: results.filter(item => item.topics.some(hit => hit.index === index))
        .map(item => ({ id: item.id, name: item.name, strength: item.topics.find(hit => hit.index === index).strength }))
    }));
    return {
      topics: byTopic,
      materials: results,
      missing: byTopic.filter(topic => !topic.materials.length).map(topic => topic.topic),
      searched: list.length
    };
  }

  /**
   * Trechos da aula que tratam dos temas pedidos (com o trecho vizinho de
   * cada lado, para não cortar a explicação). Serve para gerar quiz e
   * flashcards só sobre o que a busca achou, sem mandar a aula inteira.
   */
  function extractTopicPassages(text, topicsOrText, { expansions = [], topicIndexes = null, maxChars = 30000, neighbors = 1 } = {}) {
    const items = (Array.isArray(topicsOrText) ? topicsOrText : parseTopicItems(topicsOrText))
      .filter(Boolean).map(item => typeof item === 'string' ? { label: item, section: '' } : item);
    const wanted = topicIndexes ? new Set(topicIndexes) : null;
    const topics = buildTopicMatchers(items.map(item => item.label), expansions, items.map(item => item.section || ''))
      .filter((topic, index) => (!wanted || wanted.has(index)) && topic.matchers.length);
    const passages = splitPassages(text);
    if (!topics.length || !passages.length) return { text: '', passages: 0, total: passages.length };
    // Peso do trecho: menções dos temas (objetivo com os conceitos juntos vale 3).
    const weights = passages.map(passage => {
      const prepared = { raw: passage.text, normalized: ` ${normalizeText(passage.text)} ` };
      return topics.reduce((sum, topic) => {
        if (topic.kind !== 'objetivo') return sum + countMatches(topic.matchers, prepared.raw, prepared.normalized);
        return sum + (matchObjective(topic, [prepared], '', ' ', { checkSubject: false }).strong > 0 ? 3 : 0);
      }, 0);
    });
    const keep = new Map();
    weights.forEach((weight, index) => {
      if (!weight) return;
      keep.set(index, Math.max(keep.get(index) || 0, weight));
      for (let offset = -neighbors; offset <= neighbors; offset += 1) {
        const other = index + offset;
        if (offset && other >= 0 && other < passages.length && !keep.has(other)) keep.set(other, 0);
      }
    });
    // Acima do limite, ficam os trechos que mais tratam dos temas (antes iam os
    // primeiros da aula e o fim era cortado), e o texto sai na ordem da aula.
    let budget = 0;
    const picked = new Set();
    [...keep.entries()].sort((a, b) => (b[1] - a[1]) || (a[0] - b[0])).forEach(([index]) => {
      const size = passages[index].text.length + 8;
      if (budget + size > maxChars) return;
      budget += size;
      picked.add(index);
    });
    const chosen = [...picked].sort((a, b) => a - b);
    let out = '';
    let used = 0;
    let previous = -2;
    for (const index of chosen) {
      const piece = passages[index].text;
      out += (out ? (index === previous + 1 ? '\n\n' : '\n\n[…]\n\n') : '') + piece;
      previous = index;
      used += 1;
    }
    return { text: out, passages: used, total: passages.length };
  }

  return {
    MAX_TOTAL_CHARS, MAX_TOPICS, MAX_TOPIC_CHARS, normalizeText, stemWord, buildConcepts, splitPassages, rankMaterials,
    parseTopicItems, parseTopicList, isObjective, fallbackObjectiveConcepts, topicTermMatcher, searchTopicList, extractTopicPassages
  };
});
