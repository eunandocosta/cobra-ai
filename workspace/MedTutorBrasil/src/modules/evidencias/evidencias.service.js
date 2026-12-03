// Validação e complemento com bases científicas indexadas (Europe PMC, que reúne PubMed
// e outras bases). Usado só quando o desenvolvedor pede. Não altera o material armazenado.
const EUROPE_PMC_SEARCH = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search';

const STOPWORDS = new Set([
  'para', 'com', 'sem', 'uma', 'uns', 'umas', 'que', 'dos', 'das', 'nos', 'nas', 'pelo', 'pela', 'pelos', 'pelas',
  'como', 'mais', 'menos', 'muito', 'pode', 'podem', 'sobre', 'entre', 'ainda', 'também', 'quando', 'onde',
  'este', 'esta', 'estes', 'estas', 'isso', 'aquele', 'aquela', 'seus', 'suas', 'nosso', 'nossa', 'aula',
  'slide', 'slides', 'pagina', 'página', 'material', 'conteudo', 'conteúdo', 'texto', 'figura', 'imagem',
  'tabela', 'resumo', 'capitulo', 'capítulo', 'introducao', 'introdução', 'objetivo', 'objetivos', 'exemplo',
  'the', 'and', 'with', 'from', 'that', 'this'
]);

function normalizeWords(value) {
  return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// Escolhe os termos mais frequentes do texto (com título e disciplina) para a busca.
function buildEvidenceQuery({ text = '', title = '', subject = '' } = {}, maxTerms = 6) {
  const source = `${title} ${title} ${subject} ${subject} ${String(text).slice(0, 4000)}`;
  const counts = new Map();
  for (const word of normalizeWords(source).match(/[a-z]{5,}/g) || []) {
    if (STOPWORDS.has(word)) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, maxTerms).map(([word]) => word).join(' ');
}

function cleanText(value) {
  return String(value || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

// Autores na ordem da publicação: sobrenome e iniciais (ou nome do grupo).
function parseAuthors(item = {}) {
  const list = Array.isArray(item.authorList?.author) ? item.authorList.author : [];
  const authors = list.map(author => {
    if (author.collectiveName) return { lastName: cleanText(author.collectiveName), initials: '', collective: true };
    const lastName = cleanText(author.lastName || String(author.fullName || '').split(' ')[0]);
    const initials = cleanText(author.initials || String(author.fullName || '').split(' ').slice(1).join('')).replace(/[^A-Za-zÀ-ÿ]/g, '');
    return lastName ? { lastName, initials } : null;
  }).filter(Boolean);
  if (authors.length) return authors;
  // Sem lista detalhada: "Joy A, Kumar A, Radhakrishnan N."
  return cleanText(item.authorString).replace(/\.$/, '').split(/,\s*/).map(part => {
    const match = part.trim().match(/^(.+?)\s+([A-Z]{1,4})$/);
    return match ? { lastName: match[1], initials: match[2] } : (part.trim() ? { lastName: part.trim(), initials: '', collective: true } : null);
  }).filter(Boolean);
}

function normalizeArticle(item = {}) {
  const journalInfo = item.journalInfo || {};
  const pmid = String(item.pmid || '');
  const doi = String(item.doi || '');
  return {
    title: cleanText(item.title).replace(/\.$/, ''),
    authors: parseAuthors(item),
    journal: cleanText(item.journalTitle || journalInfo.journal?.title),
    journalAbbrev: cleanText(journalInfo.journal?.isoabbreviation || journalInfo.journal?.medlineAbbreviation || item.journalTitle),
    year: String(item.pubYear || journalInfo.yearOfPublication || ''),
    volume: String(journalInfo.volume || item.journalVolume || ''),
    issue: String(journalInfo.issue || item.issue || ''),
    pages: String(item.pageInfo || ''),
    pmid,
    doi,
    // Resumo: só para conferir se o artigo sustenta um complemento de explicação.
    abstract: cleanText(item.abstractText),
    url: pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : (doi ? `https://doi.org/${doi}` : '')
  };
}

// Citação autor-data em português: "Joy (2023)", "Joy e Kumar (2023)", "Joy et al. (2023)".
function citeAuthors(article = {}) {
  const names = (article.authors || []).map(author => author.lastName);
  // Sem autoria (ABNT): entra a primeira palavra do título em maiúsculas.
  const who = !names.length ? `${String(article.title || 'Sem título').split(/\s+/)[0].toUpperCase()}...`
    : names.length === 1 ? names[0]
      : names.length === 2 ? `${names[0]} e ${names[1]}` : `${names[0]} et al.`;
  const year = article.year || 's.d.';
  return { narrative: `${who} (${year})`, parenthetical: `(${who}, ${year})` };
}

// Referência no estilo Vancouver (o mesmo do PubMed), com até 6 autores.
function formatReference(article = {}) {
  const authors = article.authors || [];
  const names = authors.slice(0, 6).map(author => author.collective ? author.lastName : `${author.lastName} ${author.initials}`.trim());
  const authorText = names.length ? `${names.join(', ')}${authors.length > 6 ? ', et al' : ''}. ` : '';
  const volumeIssue = `${article.volume || ''}${article.issue ? `(${article.issue})` : ''}`;
  const where = [article.journalAbbrev || article.journal, [article.year, volumeIssue].filter(Boolean).join(';') + (article.pages ? `:${article.pages}` : '')]
    .filter(Boolean).join('. ');
  return `${authorText}${article.title}. ${where}.${article.doi ? ` doi: ${article.doi}.` : ''}${article.pmid ? ` PMID: ${article.pmid}.` : ''}`
    .replace(/\.\./g, '.').replace(/\s+/g, ' ').trim();
}

function citedIndexes(text, total) {
  const found = new Set();
  for (const match of String(text || '').matchAll(/\[(\d{1,2}(?:\s*[,–-]\s*\d{1,2})*)\]/g)) {
    for (const part of match[1].split(/\s*,\s*/)) {
      const [from, to = from] = part.split(/\s*[–-]\s*/).map(Number);
      for (let n = from; n <= Math.min(to, from + 20); n += 1) if (n >= 1 && n <= total) found.add(n);
    }
  }
  return [...found].sort((a, b) => a - b);
}

// Remove do texto números de referência que não existem na lista ([7] com só 5 artigos).
function dropUnknownCitations(text, total) {
  return String(text || '').replace(/\s?\[(\d{1,2})\](?!\()/g, (match, n) => (Number(n) >= 1 && Number(n) <= total ? match : ''));
}

// Relatório: a lista de referências vem dos metadados da busca, não do modelo, e só
// traz o que o texto citou. Qualquer lista escrita pelo modelo é trocada por esta.
function appendReferenceList(markdown, articles = []) {
  let text = String(markdown || '');
  if (!articles.length) return { markdown: text, references: [] };
  text = text.replace(/\n#{2,3}\s*(?:\d+\.\s*)?(?:📚\s*)?Refer[êe]ncias[^\n]*\n[\s\S]*?(?=\n#{1,3}\s|$)/i, '\n');
  text = dropUnknownCitations(text, articles.length);
  const cited = citedIndexes(text, articles.length);
  if (!cited.length) return { markdown: text.trim(), references: [] };
  const references = cited.map(n => {
    const { abstract, ...article } = articles[n - 1];
    return { number: n, cite: citeAuthors(article).parenthetical, text: formatReference(article), ...article };
  });
  const list = references.map(ref => `${ref.number}. ${ref.text}${ref.url ? ` [Acessar](${ref.url})` : ''}`).join('\n');
  return { markdown: `${text.trim()}\n\n## Referências\n\n${list}\n`, references };
}

// Questões e flashcards: [n] solto não diz nada ao aluno; vira "(Autor et al., ano)"
// e a referência completa vai ao fim da explicação, que já é salva com a questão.
function creditQuestion(item = {}, articles = []) {
  if (!articles.length || !item || typeof item !== 'object') return item;
  const fields = ['question', 'pergunta', 'explanation', 'justificativa', 'flashcardFront', 'flashcardBack', 'clinicalPearl', 'perola_clinica'];
  const cited = citedIndexes(fields.map(field => item[field]).join(' '), articles.length);
  const replaceCitations = value => dropUnknownCitations(value, articles.length).replace(/\[(\d{1,2})\](?!\()/g, (match, n) => {
    const article = articles[Number(n) - 1];
    return article ? citeAuthors(article).parenthetical : '';
  }).replace(/(\b[\wÀ-ÿ-]+(?: e [\wÀ-ÿ-]+| et al\.)? \((\d{4}|s\.d\.)\))\s*\(([^()]+), \2\)/g, '$1')
    .replace(/(\(([^()]+), (\d{4}|s\.d\.)\))\s*\(\2, \3\)/g, '$1');
  const result = { ...item };
  for (const field of fields) if (typeof result[field] === 'string') result[field] = replaceCitations(result[field]);
  if (!cited.length) return result;
  const references = cited.map(n => ({ cite: citeAuthors(articles[n - 1]).parenthetical, text: formatReference(articles[n - 1]), url: articles[n - 1].url, pmid: articles[n - 1].pmid, doi: articles[n - 1].doi }));
  const footer = `\n\nReferência${references.length > 1 ? 's' : ''}: ${references.map(ref => ref.text).join(' | ')}`;
  for (const field of ['explanation', 'justificativa']) if (typeof result[field] === 'string' && result[field]) result[field] += footer;
  if (result.tripartite && typeof result.tripartite.correctReason === 'string') {
    result.tripartite = { ...result.tripartite, correctReason: replaceCitations(result.tripartite.correctReason) };
  }
  result.references = references;
  return result;
}

async function searchEvidence(query, { maxResults = 5, timeoutMs = 8000 } = {}) {
  if (!query) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `${EUROPE_PMC_SEARCH}?query=${encodeURIComponent(query)}&format=json&pageSize=${maxResults}&resultType=core`;
    const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal });
    if (!response.ok) throw new Error(`Europe PMC respondeu HTTP ${response.status}`);
    const data = await response.json();
    return (data.resultList?.result || []).map(normalizeArticle).filter(article => article.title);
  } finally {
    clearTimeout(timer);
  }
}

// Bloco que vai ao prompt: referências para validar e complementar, sem alterar o material.
// Cada uma já traz a forma de citar o autor; a lista final é montada pelo servidor.
function buildEvidenceBlock(articles) {
  if (!articles.length) return '';
  return `

### VALIDAÇÃO EM BASES CIENTÍFICAS (COMPLEMENTO OPCIONAL)
Referências localizadas nas bases indexadas (Europe PMC / PubMed). Use-as somente para validar ou complementar o conteúdo.
Não altere o material original e não invente dados.
Ao usar uma informação de uma referência, dê o crédito aos autores no próprio texto e mantenha o número dela, por exemplo: "Segundo ${citeAuthors(articles[0]).narrative} [1], ..." ou "... ${citeAuthors(articles[0]).parenthetical} [1]".
Use somente as referências abaixo, com os autores como estão escritos. Não escreva lista de referências: ela é anexada automaticamente com os dados completos.
${articles.map((article, index) => `[${index + 1}] ${citeAuthors(article).narrative}. ${article.title} — ${article.journal}${article.url ? ` — ${article.url}` : ''}`).join('\n')}
`;
}

async function loadEvidence(context) {
  const articles = await searchEvidence(buildEvidenceQuery(context));
  return { articles, block: buildEvidenceBlock(articles), query: buildEvidenceQuery(context) };
}

module.exports = {
  buildEvidenceQuery, searchEvidence, buildEvidenceBlock, loadEvidence,
  normalizeArticle, citeAuthors, formatReference, appendReferenceList, creditQuestion
};
