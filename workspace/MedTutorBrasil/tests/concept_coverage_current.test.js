// Barra de cobertura do Conceito por conceito: segue o mapa da questão na tela
// (num grupo com várias aulas ficava "Sífilis" parado na questão de Lúpus) e
// nomes com acento em código ("L&uacute;pus") aparecem decodificados.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const app = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
const { decodeHtmlEntities } = require('../src/modules/quizzes/concept-map.js');

function extract(name) {
  const start = app.indexOf(`function ${name}(`);
  assert(start >= 0, `${name} existe`);
  let depth = 0;
  for (let i = app.indexOf('{', start); i < app.length; i += 1) {
    if (app[i] === '{') depth += 1;
    if (app[i] === '}') { depth -= 1; if (depth === 0) return app.slice(start, i + 1); }
  }
  throw new Error(name);
}

const maps = {
  m_sifilis: { id: 'm_sifilis', materialName: 'Manifestações Clínicas', map: { theme: 'Sífilis', blocks: [{ concepts: [{ id: 'c1', name: 'Cancro duro' }, { id: 'c2', name: 'Roséola' }] }] } },
  m_lupus: { id: 'm_lupus', materialName: 'Sistema Tegumentar', map: { theme: 'L&uacute;pus cut&acirc;neo', blocks: [{ concepts: [{ id: 'c1', name: 'L&amp;uacute;pus Eritematoso Cut&amp;acirc;neo Agudo (LECA)' }, { id: 'c2', name: 'Lúpus discoide' }] }] } }
};
const ctx = {
  escapeHtml: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  // Mesmo comportamento do DOMParser do navegador para estes casos.
  DOMParser: class { parseFromString(html) { const body = html.replace(/^<!doctype html><body>/, ''); return { body: { textContent: decodeHtmlEntities(body.replace(/&amp;(?=[a-z#])/gi, '&').replace(/&lt;/g, '<')).replace(/&amp;/g, '&') } }; } },
  loadConceptMaps: () => maps,
  isInMistakeNotebook: () => false,
  renderTrophyIconHtml: () => '',
  jsAttrArg: value => JSON.stringify(value),
  quizProgressFilter: 'all',
  MedTutorGamificationRules: undefined
};
vm.createContext(ctx);
vm.runInContext(['decodeConceptText', 'computeConceptCoverage'].map(extract).join('\n') + '\nvar conceptCoverageList = [];\n' + extract('renderConceptCoverageHtml'), ctx);

const list = [
  { id: 'q1', conceptMapId: 'm_sifilis', conceptId: 'c1' },
  { id: 'q2', conceptMapId: 'm_sifilis', conceptId: 'c2' },
  { id: 'q3', conceptMapId: 'm_sifilis', conceptId: 'c1' },
  { id: 'q4', conceptMapId: 'm_lupus', conceptId: 'c1', conceptName: 'L&amp;uacute;pus Eritematoso' }
];
const onLupus = ctx.renderConceptCoverageHtml(list, 'm_lupus');
assert(onLupus.includes('data-concept-map="m_lupus"'), 'na questão de Lúpus a barra é do mapa de Lúpus, mesmo com Sífilis tendo mais questões');
assert(onLupus.includes('Cobertura: Lúpus cutâneo'), 'tema decodificado no título');
assert(onLupus.includes('tema 2 de 2 desta lista'), 'avisa que a lista tem mais de um tema');
assert(onLupus.includes('Lúpus Eritematoso Cutâneo Agudo (LECA): falta'), 'nome do conceito decodificado mesmo com código escapado duas vezes');
assert(!/&amp;[a-z]+;/.test(onLupus.replace(/&amp;(?=quot;)/g, '')), 'nenhum código de acento cru');
const first = ctx.renderConceptCoverageHtml(list, '');
assert(first.includes('data-concept-map="m_sifilis"') && first.includes('tema 1 de 2'), 'sem questão atual vale o mapa da 1ª questão');
const single = ctx.renderConceptCoverageHtml(list.slice(0, 2), 'm_lupus');
assert(single.includes('data-concept-map="m_sifilis"') && !single.includes('desta lista'), 'mapa fora da lista: usa o da lista, sem aviso de vários temas');

assert(app.includes('syncConceptCoverageToQuestion(deck, current);'), 'o carrossel troca a barra ao mudar de questão');
assert(app.includes('🧩 ${escapeHtml(decodeConceptText(item.conceptName))}'), 'etiqueta do conceito decodificada');
assert.strictEqual(decodeHtmlEntities('L&amp;uacute;pus Cut&acirc;neo &Ccedil;'), 'Lúpus Cutâneo Ç', 'servidor decodifica antes de mandar à IA');
assert.strictEqual(decodeHtmlEntities('R&D &foo; 5 &lt; 6'), 'R&D &foo; 5 < 6', 'código desconhecido fica como está');
console.log('concept_coverage_current ok');
