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

  const MAX_TOPICS = 40;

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

  /** "- Hanseníase\n• Impetigo, Erisipela; 3) Melanoma" → ['Hanseníase', 'Impetigo', 'Erisipela', 'Melanoma'] */
  function parseTopicList(value) {
    const seen = new Set();
    const topics = [];
    String(value || '').split(/[\n;,]+/).forEach(line => {
      const label = line.replace(/^\s*(?:[-–—•*·>]+|\d{1,3}\s*[.)-])\s*/, '').replace(/\s+/g, ' ').trim().replace(/[.:]+$/, '');
      const key = normalizeText(label);
      if (key.length < 3 || seen.has(key)) return;
      seen.add(key);
      topics.push(label.slice(0, 80));
    });
    return topics.slice(0, MAX_TOPICS);
  }

  /** Um termo vira um padrão: sigla (maiúsculas, no texto original) ou expressão normalizada. */
  function topicTermMatcher(rawTerm, { fromAi = false } = {}) {
    const raw = String(rawTerm || '').replace(/\s+/g, ' ').trim();
    if (!raw) return null;
    const compact = stripAccents(raw);
    if (/^[A-Z][A-Z0-9]{1,6}$/.test(compact)) {
      return { kind: 'acronym', display: raw, regex: new RegExp(`(?<![A-Za-zÀ-ÿ0-9])${escapeRegex(raw)}(?![A-Za-zÀ-ÿ0-9])`, 'g') };
    }
    const key = normalizeText(raw);
    if (key.length < 4) return null;
    const words = key.split(' ');
    if (fromAi && words.length === 1 && (COMMON_WORDS.has(key) || VAGUE_ALONE.has(key))) return null;
    // Plural simples (s/es) no fim da expressão.
    return { kind: 'phrase', display: raw, regex: new RegExp(`(?:^| )${escapeRegex(key)}(?:e?s)?(?= |$)`, 'g') };
  }

  function buildTopicMatchers(topics, expansions = []) {
    const byLabel = new Map((Array.isArray(expansions) ? expansions : [])
      .map(item => [normalizeText(item?.label), Array.isArray(item?.terms) ? item.terms : []]));
    return topics.map(label => {
      const own = topicTermMatcher(label);
      const extra = (byLabel.get(normalizeText(label)) || []).map(term => topicTermMatcher(term, { fromAi: true }));
      const matchers = [];
      const keys = new Set();
      [own, ...extra].forEach(matcher => {
        if (!matcher) return;
        const key = `${matcher.kind}:${matcher.regex.source}`;
        if (keys.has(key)) return;
        keys.add(key);
        matchers.push(matcher);
      });
      return { label, matchers, terms: matchers.map(matcher => matcher.display) };
    });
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
    const topics = Array.isArray(topicsOrText) ? topicsOrText.filter(Boolean) : parseTopicList(topicsOrText);
    const topicMatchers = buildTopicMatchers(topics, expansions);
    const list = (Array.isArray(materials) ? materials : []).filter(material => String(material?.text || '').trim());
    const results = list.map(material => {
      const passages = splitPassages(material.text);
      const prepared = passages.map(passage => ({ raw: passage.text, normalized: ` ${normalizeText(passage.text)} ` }));
      const titleRaw = String(material.name || '');
      const titleNormalized = ` ${normalizeText(titleRaw)} `;
      const hits = topicMatchers.map((topic, index) => {
        if (!topic.matchers.length) return null;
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
        const main = inTitle || mentions >= 6 || (inHeading && mentions >= 2);
        return { topic: topic.label, index, strength: main ? 'principal' : 'citada', mentions, passages: passagesWith, inTitle, inHeading };
      }).filter(Boolean);
      const mainCount = hits.filter(hit => hit.strength === 'principal').length;
      return {
        id: material.id || '',
        name: material.name || 'Matéria sem título',
        topics: hits,
        hasMain: mainCount > 0,
        score: mainCount * 1000 + hits.reduce((sum, hit) => sum + hit.mentions, 0)
      };
    }).filter(item => item.topics.length)
      .sort((a, b) => (b.score - a.score) || a.name.localeCompare(b.name, 'pt-BR'));

    const byTopic = topicMatchers.map((topic, index) => ({
      topic: topic.label,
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

  return {
    MAX_TOTAL_CHARS, MAX_TOPICS, normalizeText, stemWord, buildConcepts, splitPassages, rankMaterials,
    parseTopicList, topicTermMatcher, searchTopicList
  };
});
