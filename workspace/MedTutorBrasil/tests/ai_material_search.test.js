'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const search = require('../web/topic-report-search');
const consulta = require('../src/modules/relatorios/consulta.service');

const root = path.join(__dirname, '..');
const filler = topic => Array.from({ length: 5 }, (_, index) => `Parágrafo ${index + 1} sobre ${topic}, com detalhes didáticos da aula.`).join('\n\n');

// 1. A lista colada vira temas: marcadores, numeração, vírgulas e repetidos.
assert.deepEqual(
  search.parseTopicList('- Hanseníase\n• Impetigo, Erisipela; 3) Melanoma\n- hanseniase\n\n-  '),
  ['Hanseníase', 'Impetigo', 'Erisipela', 'Melanoma']
);

const materials = [
  {
    id: 'pio',
    name: 'Piodermites',
    text: `# Piodermites\n\n${filler('pele')}\n\n## Impetigo\nO impetigo é contagioso. Impetigo bolhoso e não bolhoso. Tratamento do impetigo com mupirocina. Impetigo em crianças.\n\nA erisipela acomete a derme superficial. Erisipela tem bordas nítidas. Celulite atinge o subcutâneo.\n\n${filler('estafilococo')}`
  },
  {
    id: 'han',
    name: 'Aula 9 - Hanseníase',
    text: `${filler('bacilo')}\n\nA classificação operacional define o tratamento.\n\n${filler('nervos')}`
  },
  {
    id: 'lesoes',
    name: 'Lesões elementares',
    text: `${filler('mácula e pápula')}\n\nO paciente tinha placas eritematosas; diagnóstico diferencial com LES e melanoma.\n\n${filler('vesícula')}`
  },
  {
    id: 'cardio',
    name: 'Insuficiência cardíaca',
    text: `${filler('fração de ejeção')}\n\nO paciente tinha dispneia aos esforços.\n\n${filler('betabloqueador')}`
  }
];

const expansions = [
  { label: 'Dermatofitose', terms: ['tinea', 'tinha', 'micose'] },
  { label: 'Lúpus', terms: ['LES', 'lúpus eritematoso sistêmico'] },
  { label: 'Hanseníase', terms: ['lepra', 'mal de Hansen'] }
];
const topics = ['Hanseníase', 'Impetigo', 'Erisipela', 'Celulite', 'Dermatofitose', 'Melanoma', 'Lúpus', 'Escabiose'];
const result = search.searchTopicList(topics, materials, { expansions });
const byId = Object.fromEntries(result.materials.map(item => [item.id, item]));
const strength = (id, topic) => byId[id]?.topics.find(hit => hit.topic === topic)?.strength;

// 2. Cada tema é independente: uma aula aparece com todos os temas que trata.
assert.equal(strength('pio', 'Impetigo'), 'principal', 'seção própria = tema principal');
assert.equal(strength('pio', 'Erisipela'), 'citada');
assert.equal(strength('pio', 'Celulite'), 'citada');
// 3. Tema no título conta como principal mesmo sem repetir no texto.
assert.equal(strength('han', 'Hanseníase'), 'principal');
// 4. Siglas sugeridas pela IA valem (LES), e "tinha" (verbo) não vira dermatofitose.
assert.equal(strength('lesoes', 'Lúpus'), 'citada');
assert.equal(strength('lesoes', 'Melanoma'), 'citada');
assert.equal(byId.cardio, undefined, 'aula sem nenhum tema fica de fora (o "tinha" do verbo não conta)');
assert.equal(strength('lesoes', 'Dermatofitose'), undefined);
// 5. Temas sem matéria aparecem como não encontrados; aulas principais vêm antes.
assert.deepEqual(result.missing, ['Dermatofitose', 'Escabiose']);
assert.equal(result.materials[0].hasMain, true);
assert.equal(byId.lesoes.hasMain, false, 'aula só com temas citados vem desmarcada');
assert.deepEqual(result.topics.find(entry => entry.topic === 'Impetigo').materials.map(item => item.id), ['pio']);
// 6. O próprio aluno pode escrever uma palavra comum, e ela vale.
assert.ok(search.topicTermMatcher('tinha'));
assert.equal(search.topicTermMatcher('tinha', { fromAi: true }), null);
// 7. Plural e acentos não atrapalham.
assert.equal(search.searchTopicList(['Erisipela'], [{ id: 'x', name: 'x', text: 'Casos de ERISIPELAS recorrentes.' }]).materials.length, 1);

// 8. A resposta de sinônimos da IA é limitada e limpa.
const parsed = consulta.parseTopicExpansionJson('```json\n{"temas":[{"label":"Escabiose","termos":["sarna","Sarcoptes scabiei","", "a","b","c","d","e","f","g"]},{"termos":["x"]}]}\n```');
assert.equal(parsed.length, 1);
assert.equal(parsed[0].label, 'Escabiose');
assert.equal(parsed[0].terms.length, 8);

// 9. A rota existe e o botão/janela estão no app.
const routes = fs.readFileSync(path.join(root, 'src/modules/relatorios/relatorios.routes.js'), 'utf8');
assert.ok(routes.includes("router.post('/consulta/temas'"));
const app = fs.readFileSync(path.join(root, 'web/app.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
assert.ok(app.includes("{ icon: 'auto_awesome', label: 'Buscar com IA', run: () => openAiMaterialSearchModal(subjectName) }"), 'Buscar com IA no ⋯ de cada disciplina');
assert.ok(index.includes('id="aiMaterialSearchModal"') && index.includes("downloadAiMaterialReports('all')") && index.includes("downloadAiMaterialReports('selected')"));
assert.ok(app.includes('AcademicReportAgent.generateReport({ materialId: item.id'), 'relatórios que faltam usam o mesmo gerador do relatório por matéria');
// Na vista "Por tema", repetições da mesma matéria têm caixa travada (cinza) que segue a marcação da primeira.
assert.ok(!app.includes('is-repeat') && app.includes('function syncAiMaterialDuplicates(changed = null)') && app.includes('Já marcada em ${owner.dataset.aiGroup'), 'matéria repetida mostra a caixa travada');
assert.ok(fs.readFileSync(path.join(root, 'web/design-system.css'), 'utf8').includes('.ai-search-item.is-locked'));
// Formatos: Word e Markdown saem em .zip (ou arquivo único); PDF abre um só documento para "Salvar como PDF".
['word', 'pdf', 'md'].forEach(value => assert.ok(index.includes(`name="aiMaterialDownloadFormat" value="${value}"`), `formato ${value}`));
assert.ok(app.includes("report.markdown.trim() || htmlReportToMarkdown(report.html)"), 'Markdown usa o texto salvo do relatório e converte o HTML só se faltar');
assert.ok(app.includes('openAiMaterialReportsForPdf(subject, ready)') && app.includes('buildSubjectFullReportHtml(subject, reports.map'), 'PDF reúne os relatórios num documento com sumário');

// 10. O .zip gerado no navegador abre e mantém o conteúdo e nomes com acento.
function extract(name) {
  const match = app.match(new RegExp(`function\\s+${name}\\s*\\(`));
  let depth = 0;
  for (let i = app.indexOf('{', match.index); i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}' && --depth === 0) return app.slice(match.index, i + 1);
  }
  throw new Error(`Função ${name} sem fechamento`);
}
const ctx = vm.createContext({ TextEncoder, Uint8Array, DataView, ArrayBuffer, Blob });
vm.runInContext(extract('buildStoredZip'), ctx);
(async () => {
  const blob = ctx.buildStoredZip([
    { name: 'Relatório Hanseníase.doc', content: '﻿<html>um</html>' },
    { name: 'Relatório Hanseníase.doc', content: '<html>dois</html>' }
  ]);
  const buffer = Buffer.from(await blob.arrayBuffer());
  const entries = [];
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const size = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const name = buffer.slice(offset + 30, offset + 30 + nameLength).toString('utf8');
    const data = buffer.slice(offset + 30 + nameLength, offset + 30 + nameLength + size);
    assert.equal(buffer.readUInt32LE(offset + 14), zlib.crc32(data), 'CRC correto');
    entries.push({ name, text: data.toString('utf8') });
    offset += 30 + nameLength + size;
  }
  assert.deepEqual(entries.map(entry => entry.name), ['Relatório Hanseníase.doc', 'Relatório Hanseníase (2).doc']);
  assert.equal(entries[1].text, '<html>dois</html>');
  const end = buffer.length - 22;
  assert.equal(buffer.readUInt32LE(end), 0x06054b50);
  assert.equal(buffer.readUInt16LE(end + 10), 2);
  console.log('✅ ai_material_search: busca por lista de temas, sinônimos e .zip de relatórios');
})().catch(error => { console.error(error); process.exit(1); });
