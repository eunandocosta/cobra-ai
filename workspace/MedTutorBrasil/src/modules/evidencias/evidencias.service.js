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

async function searchEvidence(query, { maxResults = 5, timeoutMs = 8000 } = {}) {
  if (!query) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `${EUROPE_PMC_SEARCH}?query=${encodeURIComponent(query)}&format=json&pageSize=${maxResults}&resultType=core`;
    const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal });
    if (!response.ok) throw new Error(`Europe PMC respondeu HTTP ${response.status}`);
    const data = await response.json();
    return (data.resultList?.result || []).map(item => ({
      title: String(item.title || '').replace(/<[^>]*>/g, '').trim(),
      journal: String(item.journalTitle || item.journalInfo?.journal?.title || '').trim(),
      year: String(item.pubYear || ''),
      pmid: String(item.pmid || ''),
      doi: String(item.doi || ''),
      url: item.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${item.pmid}/` : (item.doi ? `https://doi.org/${item.doi}` : '')
    })).filter(article => article.title);
  } finally {
    clearTimeout(timer);
  }
}

// Bloco que vai ao prompt: referências para validar e complementar, sem alterar o material.
function buildEvidenceBlock(articles) {
  if (!articles.length) return '';
  return `

### VALIDAÇÃO EM BASES CIENTÍFICAS (COMPLEMENTO OPCIONAL)
Referências localizadas nas bases indexadas (Europe PMC / PubMed). Use-as somente para validar ou complementar o conteúdo.
Não altere o material original, não invente dados e cite a referência [n] ao usar uma informação dela.
${articles.map((article, index) => `[${index + 1}] ${article.title} — ${article.journal}${article.year ? ` (${article.year})` : ''}${article.url ? ` — ${article.url}` : ''}`).join('\n')}
`;
}

async function loadEvidence(context) {
  const articles = await searchEvidence(buildEvidenceQuery(context));
  return { articles, block: buildEvidenceBlock(articles), query: buildEvidenceQuery(context) };
}

module.exports = { buildEvidenceQuery, searchEvidence, buildEvidenceBlock, loadEvidence };
