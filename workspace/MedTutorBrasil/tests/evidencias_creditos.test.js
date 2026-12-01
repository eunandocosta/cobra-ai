// Crédito às fontes externas (PubMed/Europe PMC): autor no texto e lista de referências
// montada com os metadados da busca. Nada aqui chama API paga nem a rede.
const assert = require('node:assert/strict');
const ev = require('../src/modules/evidencias/evidencias.service');
const { normalizeReportMarkdownForPrint } = require('../src/modules/relatorios/relatorios.service');

// Registro real do Europe PMC (PMID 38102914), reduzido aos campos usados.
const joy = ev.normalizeArticle({
  pmid: '38102914', doi: '10.4103/jcrt.jcrt_2738_22', title: 'Metastasis from renal cell carcinoma-unusual presentations.',
  authorString: 'Joy A, Kumar A, Radhakrishnan N.',
  authorList: { author: [{ fullName: 'Joy A', lastName: 'Joy', initials: 'A' }, { fullName: 'Kumar A', lastName: 'Kumar', initials: 'A' }, { fullName: 'Radhakrishnan N', lastName: 'Radhakrishnan', initials: 'N' }] },
  journalInfo: { yearOfPublication: 2023, journal: { title: 'Journal of cancer research and therapeutics', isoabbreviation: 'J Cancer Res Ther' } },
  pubYear: '2023'
});
const duo = ev.normalizeArticle({ pmid: '1', title: 'Troponina no IAM', authorString: 'Silva JP, Souza M.', journalTitle: 'Arq Bras Cardiol', pubYear: '2021', journalInfo: { volume: '116', issue: '2', journal: { isoabbreviation: 'Arq Bras Cardiol' } }, pageInfo: '200-8' });
const group = ev.normalizeArticle({ pmid: '2', title: 'Diretriz de IAM', authorList: { author: [{ collectiveName: 'Sociedade Brasileira de Cardiologia' }] }, pubYear: '2020', journalTitle: 'Arq Bras Cardiol' });
const many = ev.normalizeArticle({ pmid: '3', title: 'Estudo grande', authorString: 'A A, B B, C C, D D, E E, F F, G G.', pubYear: '2019', journalTitle: 'Lancet' });

// 1. Metadados de autoria guardados e citação autor-data em português.
assert.deepEqual(joy.authors.map(a => a.lastName), ['Joy', 'Kumar', 'Radhakrishnan']);
assert.equal(ev.citeAuthors(joy).narrative, 'Joy et al. (2023)');
assert.equal(ev.citeAuthors(duo).parenthetical, '(Silva e Souza, 2021)');
assert.equal(ev.citeAuthors(group).narrative, 'Sociedade Brasileira de Cardiologia (2020)');
assert.equal(ev.citeAuthors(ev.normalizeArticle({ title: 'Consenso de dor torácica', pubYear: '2022' })).parenthetical, '(CONSENSO..., 2022)', 'sem autor: entrada pelo título (ABNT)');

// 2. Referência completa (Vancouver, como no PubMed).
assert.equal(ev.formatReference(joy), 'Joy A, Kumar A, Radhakrishnan N. Metastasis from renal cell carcinoma-unusual presentations. J Cancer Res Ther. 2023. doi: 10.4103/jcrt.jcrt_2738_22. PMID: 38102914.');
assert.equal(ev.formatReference(duo), 'Silva JP, Souza M. Troponina no IAM. Arq Bras Cardiol. 2021;116(2):200-8. PMID: 1.');
assert.match(ev.formatReference(many), /^A A, B B, C C, D D, E E, F F, et al\. Estudo grande/);

// 3. O prompt já traz o nome dos autores e pede o crédito no texto.
const block = ev.buildEvidenceBlock([duo, joy]);
assert.match(block, /\[1\] Silva e Souza \(2021\)\. Troponina no IAM/);
assert.match(block, /\[2\] Joy et al\. \(2023\)\./);
assert.match(block, /Segundo Silva e Souza \(2021\) \[1\]/);
assert.match(block, /Não escreva lista de referências/);

// 4. Relatório: lista final só com o que foi citado, troca a lista inventada e apaga [n] inexistente.
const generated = `# IAM\n\nSegundo Silva e Souza (2021) [1], a troponina sobe em 3 horas. Outro dado [7].\n\n## Conduta\n\nTexto sem citação.\n\n### 📚 Referências Bibliográficas\n\n1. WHO. Inventada. 2024. PMID: 99999999.\n`;
const report = ev.appendReferenceList(generated, [duo, joy]);
assert.match(report.markdown, /Segundo Silva e Souza \(2021\) \[1\], a troponina/);
assert.doesNotMatch(report.markdown, /\[7\]|Inventada|99999999/);
assert.match(report.markdown, /## Referências\n\n1\. Silva JP, Souza M\. Troponina no IAM\. Arq Bras Cardiol\. 2021;116\(2\):200-8\. PMID: 1\. \[Acessar\]\(https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/1\/\)/);
assert.doesNotMatch(report.markdown, /Radhakrishnan/, 'referência não citada fica fora da lista');
assert.equal(report.references.length, 1);
assert.match(report.markdown, /## Conduta\n\nTexto sem citação\./, 'seções seguintes preservadas');
// A normalização de impressão mantém a citação e a lista.
const printed = normalizeReportMarkdownForPrint(report.markdown);
assert.match(printed, /\(2021\) \[1\]/);
assert.match(printed, /Referências[\s\S]*Silva JP, Souza M/);
// Sem artigos (caso normal de hoje), o relatório não muda.
assert.equal(ev.appendReferenceList(generated, []).markdown, generated);

// 5. Questão e flashcard: [n] vira "(Autor, ano)" e a referência completa vai à explicação.
const q = ev.creditQuestion({
  question: 'Qual marcador?', explanation: 'Segundo Joy et al. (2023) [2], metástases atípicas ocorrem.',
  justificativa: 'Segundo Joy et al. (2023) [2], metástases atípicas ocorrem.',
  flashcardBack: 'Sobe em 3 h [1].', tripartite: { correctReason: 'Ver [1].' }
}, [duo, joy]);
assert.equal(q.flashcardBack, 'Sobe em 3 h (Silva e Souza, 2021).');
assert.match(q.explanation, /^Segundo Joy et al\. \(2023\), metástases atípicas ocorrem\.\n\nReferências: Silva JP, Souza M\..*\| Joy A, Kumar A, Radhakrishnan N\./);
assert.equal(q.tripartite.correctReason, 'Ver (Silva e Souza, 2021).');
assert.equal(q.references.length, 2);
assert.equal(ev.creditQuestion({ explanation: 'Sem fonte.' }, [duo]).explanation, 'Sem fonte.');
assert.equal(ev.creditQuestion({ explanation: 'Dado [1].' }, []).explanation, 'Dado [1].', 'sem busca, nada muda');

console.log('  [PASS] Créditos às fontes externas: autor no texto, referências completas e sem lista inventada');
