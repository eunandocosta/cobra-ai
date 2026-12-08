// Bases de artigos: PubMed direto com a Europe PMC de reserva e SciELO (via Crossref,
// prefixo de DOI 10.1590) para referências em português. Sem rede: fetch simulado.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const evidencias = require('../src/modules/evidencias/evidencias.service');
const tutor = require('../src/modules/tutor/tutor.service');

const PUBMED_XML = `<?xml version="1.0"?><PubmedArticleSet><PubmedArticle><MedlineCitation><PMID Version="1">31020874</PMID>
<Article><Journal><JournalIssue><Volume>58</Volume><Issue>9</Issue><PubDate><Year>2019</Year></PubDate></JournalIssue><Title>International journal of dermatology</Title><ISOAbbreviation>Int J Dermatol</ISOAbbreviation></Journal>
<ArticleTitle>Leprosy reactions &amp; <i>nerve</i> damage.</ArticleTitle><Pagination><MedlinePgn>1001-1009</MedlinePgn></Pagination>
<Abstract><AbstractText Label="BACKGROUND">Type 1 reactions cause nerve damage.</AbstractText><AbstractText Label="RESULTS">Type 2 reactions were recurrent in 40&#37; of patients.</AbstractText></Abstract>
<AuthorList><Author><LastName>Mari</LastName><ForeName>Elena</ForeName><Initials>E</Initials></Author><Author><CollectiveName>Leprosy Study Group</CollectiveName></Author></AuthorList></Article></MedlineCitation>
<PubmedData><ArticleIdList><ArticleId IdType="pubmed">31020874</ArticleId><ArticleId IdType="doi">10.1111/ijd.14460</ArticleId></ArticleIdList></PubmedData></PubmedArticle></PubmedArticleSet>`;

const CROSSREF = { message: { items: [{
  DOI: '10.1590/abd1806-4841.20142364', title: ['Reações hansênicas: diagnóstico e tratamento'],
  author: [{ family: 'Nery', given: 'José Augusto da Costa' }, { family: 'Sales', given: 'Anna Maria' }],
  'container-title': ['Anais Brasileiros de Dermatologia'], 'short-container-title': ['An. Bras. Dermatol.'],
  issued: { 'date-parts': [[2013, 5]] }, volume: '88', issue: '5', page: '787-792', language: 'pt',
  abstract: '<jats:title>Resumo</jats:title><jats:p>As reações hansênicas são episódios inflamatórios agudos &amp; causam incapacidade.</jats:p>'
}] } };

(async () => {
  console.log('=== Bases de artigos: PubMed de reserva e SciELO ===');
  const realFetch = global.fetch;
  const calls = [];
  const respond = (body, ok = true, status = 200) => ({ ok, status, json: async () => body, text: async () => body });
  try {
    // PubMed direto: lê autores, resumo em partes, ano, DOI e entidades.
    global.fetch = async url => {
      calls.push(String(url));
      if (String(url).includes('esearch.fcgi')) return respond({ esearchresult: { idlist: ['31020874'] } });
      if (String(url).includes('efetch.fcgi')) return respond(PUBMED_XML);
      throw new Error('inesperado');
    };
    const pubmed = await evidencias.searchPubMed('leprosy reaction prognosis', { maxResults: 3 });
    assert.strictEqual(pubmed.length, 1);
    assert.strictEqual(pubmed[0].title, 'Leprosy reactions & nerve damage');
    assert.deepStrictEqual(pubmed[0].authors, [{ lastName: 'Mari', initials: 'E' }, { lastName: 'Leprosy Study Group', initials: '', collective: true }]);
    assert.strictEqual(pubmed[0].abstract, 'Type 1 reactions cause nerve damage. Type 2 reactions were recurrent in 40% of patients.');
    assert.strictEqual(pubmed[0].year, '2019');
    assert.strictEqual(pubmed[0].doi, '10.1111/ijd.14460');
    assert.strictEqual(pubmed[0].url, 'https://pubmed.ncbi.nlm.nih.gov/31020874/');
    assert.strictEqual(pubmed[0].base, 'PubMed');
    assert(calls[0].includes('sort=relevance') && calls[0].includes('term=leprosy%20reaction%20prognosis'), 'busca por relevância');
    assert(calls[1].includes('id=31020874') && calls[1].includes('retmode=xml'));
    assert(!calls.some(url => /email=|@/.test(url)), 'nenhum e-mail vai para o serviço externo');
    assert.strictEqual(evidencias.citeAuthors(pubmed[0]).parenthetical, '(Mari e Leprosy Study Group, 2019)');
    console.log('  [PASS] PubMed direto: PMIDs por relevância e resumos lidos do XML');

    // Reserva: primeira base fora do ar ou vazia chama a segunda; com resultado, não chama.
    let backupCalls = 0;
    const backup = async () => { backupCalls += 1; return pubmed; };
    const down = await evidencias.searchEvidenceWithFallback('q', {}, { primary: async () => { throw new Error('HTTP 503'); }, backup });
    assert.strictEqual(down.length, 1);
    const emptyPrimary = await evidencias.searchEvidenceWithFallback('q', {}, { primary: async () => [], backup });
    assert.strictEqual(emptyPrimary.length, 1);
    assert.strictEqual(backupCalls, 2);
    const fine = await evidencias.searchEvidenceWithFallback('q', {}, { primary: async () => [{ title: 'x' }], backup });
    assert.strictEqual(fine[0].title, 'x');
    assert.strictEqual(backupCalls, 2, 'a primeira base com resultado não gasta a reserva');
    await assert.rejects(() => evidencias.searchEvidenceWithFallback('q', {}, { primary: async () => { throw new Error('HTTP 503'); }, backup: async () => { throw new Error('HTTP 429'); } }), /503/);
    const bothEmpty = await evidencias.searchEvidenceWithFallback('q', {}, { primary: async () => [], backup: async () => { throw new Error('HTTP 429'); } });
    assert.deepStrictEqual(bothEmpty, []);
    assert(/primary = searchPubMed, backup = searchEvidence/.test(fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'evidencias', 'evidencias.service.js'), 'utf8')), 'PubMed primeiro, Europe PMC de reserva');
    console.log('  [PASS] PubMed fora do ar ou vazio cai na Europe PMC');

    // SciELO pela Crossref: prefixo 10.1590, só com resumo, JATS limpo.
    calls.length = 0;
    global.fetch = async url => { calls.push(String(url)); return respond(CROSSREF); };
    const scielo = await evidencias.searchScielo('reação hansênica prognóstico', { maxResults: 4 });
    assert(calls[0].startsWith('https://api.crossref.org/works?'));
    assert(decodeURIComponent(calls[0]).includes('filter=prefix:10.1590,has-abstract:true,type:journal-article'));
    assert(calls[0].includes('rows=12'), 'pede mais para poder filtrar');
    assert(!/mailto|@/.test(calls[0]), 'nenhum e-mail vai para o serviço externo');
    assert(!decodeURIComponent(calls[0]).includes('language'), 'a Crossref recusa o campo language no select');
    assert.strictEqual(scielo[0].title, 'Reações hansênicas: diagnóstico e tratamento');
    assert.deepStrictEqual(scielo[0].authors, [{ lastName: 'Nery', initials: 'JADC' }, { lastName: 'Sales', initials: 'AM' }]);
    assert.strictEqual(scielo[0].abstract, 'As reações hansênicas são episódios inflamatórios agudos & causam incapacidade.');
    assert.strictEqual(scielo[0].year, '2013');
    assert.strictEqual(scielo[0].url, 'https://doi.org/10.1590/abd1806-4841.20142364');
    assert.strictEqual(scielo[0].base, 'SciELO');
    assert.strictEqual(evidencias.citeAuthors(scielo[0]).parenthetical, '(Nery e Sales, 2013)');
    assert(evidencias.formatReference(scielo[0]).includes('An. Bras. Dermatol. 2013;88(5):787-792'));
    // Artigo que só casa uma palavra solta da busca fica de fora.
    global.fetch = async () => respond({ message: { items: [{ ...CROSSREF.message.items[0], title: ['Reação de resistência à Giberela em trigo'], abstract: '<jats:p>Cultivares de trigo.</jats:p>' }, CROSSREF.message.items[0]] } });
    const filtered = await evidencias.searchScielo('reação hansênica prognóstico');
    assert.deepStrictEqual(filtered.map(article => article.title), ['Reações hansênicas: diagnóstico e tratamento']);
    global.fetch = async () => respond({}, false, 500);
    await assert.rejects(() => evidencias.searchScielo('x'), /HTTP 500/);
    // Europe PMC focada: palavras no título ou resumo, só PubMed com resumo.
    calls.length = 0;
    global.fetch = async url => { calls.push(String(url)); return respond({ resultList: { result: [{ title: 'Leprosy reactions.', pmid: '1', pubYear: '2014', abstractText: '<h4>Background</h4>Reactions damage nerves.', pubTypeList: { pubType: ['Review'] } }] } }); };
    const focused = await evidencias.searchEvidence('leprosy (reaction): "prognosis"', { focused: true });
    assert(decodeURIComponent(calls[0]).includes('query=TITLE_ABS:(leprosy reaction prognosis) AND HAS_ABSTRACT:y AND SRC:MED'), 'busca focada no título e no resumo');
    assert.strictEqual(focused[0].abstract, 'Background Reactions damage nerves.');
    assert.strictEqual(focused[0].review, true);
    await evidencias.searchEvidence('aula hemostasia');
    assert(decodeURIComponent(calls[1]).includes('query=aula hemostasia&'), 'os outros usos da busca não mudam');
    console.log('  [PASS] Europe PMC focada no título e no resumo; revisão marcada');
    console.log('  [PASS] SciELO: busca pela Crossref com o prefixo da coleção e resumo limpo');
  } finally {
    global.fetch = realFetch;
  }

  // Tutor: a busca em português roda junto e a SciELO ocupa uma das 3 vagas.
  const reply = obj => ({ result: { response: { text: () => JSON.stringify(obj), usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } } }, modelName: 'claude-haiku-5-5' });
  const long = 'Resumo longo o bastante para valer como fonte. '.repeat(6);
  const intl = n => ({ title: `Intl ${n}`, authors: [{ lastName: `Autor${n}`, initials: 'A' }], year: '2020', journal: 'J', pmid: String(100 + n), doi: `10.1/${n}`, abstract: long, url: `https://pubmed.ncbi.nlm.nih.gov/${100 + n}/`, base: 'PubMed' });
  const br = { title: 'Reações hansênicas', authors: [{ lastName: 'Nery', initials: 'J' }], year: '2013', journal: 'An Bras Dermatol', pmid: '', doi: '10.1590/x', abstract: long, url: 'https://doi.org/10.1590/x', base: 'SciELO' };
  let complementPrompt = '';
  const gen = async (genAI, config, prompt) => {
    if (prompt.includes('busca_pt')) return reply({ busca: 'leprosy reaction prognosis', busca_ampla: 'leprosy reactions', busca_pt: 'reação hansênica prognóstico' });
    if (prompt.includes('Artigos (resumos')) { complementPrompt = prompt; return reply({ responde: true, alem_da_aula: 'A reação tipo 2 recorre mais (Nery, 2013).', fontes: ['a3'] }); }
    return reply({ coberto: false, tipo: 'comparacao', resposta: 'As fontes não dizem qual tem pior prognóstico.', fontes: ['t8'] });
  };
  const searched = [];
  const ans = await tutor.answer({ question: 'Qual tem pior prognóstico?', trechos: [{ id: 't8', text: 'x' }], context: { stem: 'Q', answered: true } }, {
    genAI: {}, generate: gen,
    search: async query => { searched.push(query); return [intl(1), intl(2), intl(3)]; },
    searchPt: async query => { searched.push(`pt:${query}`); return [br, { ...br, title: 'Sem resumo', doi: '10.1590/y', abstract: '' }]; }
  });
  assert(searched.includes('leprosy reaction prognosis') && searched.includes('pt:reação hansênica prognóstico'), 'as duas buscas rodam');
  assert(complementPrompt.includes('[a3] (Nery, 2013)') && complementPrompt.includes('[a2] (Autor2, 2020)') && !complementPrompt.includes('Autor3'), 'duas vagas internacionais e uma da SciELO');
  assert.strictEqual(ans.artigos.length, 1);
  assert.strictEqual(ans.artigos[0].base, 'SciELO');
  assert.strictEqual(ans.artigos[0].url, 'https://doi.org/10.1590/x');
  assert.strictEqual(ans.alem_da_aula, 'A reação tipo 2 recorre mais (Nery, 2013).');

  // Só a SciELO achou: ela sozinha sustenta o complemento. SciELO fora do ar não derruba.
  const onlyBr = await tutor.answer({ question: 'Qual tem pior prognóstico?', trechos: [{ id: 't8', text: 'x' }] }, {
    genAI: {}, generate: async (g, c, prompt) => (prompt.includes('Artigos (resumos') ? reply({ responde: true, alem_da_aula: 'Texto (Nery, 2013).', fontes: ['a1'] }) : gen(g, c, prompt)),
    search: async () => [], searchPt: async () => [br]
  });
  assert.strictEqual(onlyBr.artigos[0].base, 'SciELO');
  const brDown = await tutor.answer({ question: 'Qual tem pior prognóstico?', trechos: [{ id: 't8', text: 'x' }] }, {
    genAI: {}, generate: async (g, c, prompt) => (prompt.includes('Artigos (resumos') ? reply({ responde: true, alem_da_aula: 'Texto (Autor1, 2020).', fontes: ['a1'] }) : gen(g, c, prompt)),
    search: async () => [intl(1)], searchPt: async () => { throw new Error('HTTP 503'); }
  });
  assert.strictEqual(brDown.artigos[0].base, 'PubMed');
  console.log('  [PASS] Tutor: busca em português junto, uma vaga para a SciELO, falha de uma base não derruba a outra');

  const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  assert(app.includes("<i>${escapeHtml(article.base || 'além da aula')}</i>"), 'a etiqueta do artigo mostra a base');
  const service = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'tutor', 'tutor.service.js'), 'utf8');
  assert(service.includes('evidencias.searchEvidenceWithFallback') && service.includes('evidencias.searchScielo'), 'o Tutor usa a reserva e a SciELO por padrão');
  console.log('  [PASS] Etiqueta do artigo mostra a base (PubMed ou SciELO)');
  console.log('=== Tudo certo ===');
})().catch(error => { console.error(error); process.exit(1); });
