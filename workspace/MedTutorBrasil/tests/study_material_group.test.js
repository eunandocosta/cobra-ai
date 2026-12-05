const assert = require('assert');
const fs = require('fs');
const path = require('path');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
const index = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');

function extract(name) {
  const m = app.match(new RegExp(`function\\s+${name}\\s*\\(`));
  let depth = 0;
  for (let i = app.indexOf('{', m.index); i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}' && --depth === 0) return app.slice(m.index, i + 1);
  }
}
const normalizeStudyComparisonText = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const build = new Function('normalizeStudyComparisonText', `${extract('buildStudyMaterialMatcher')}; return buildStudyMaterialMatcher;`)(normalizeStudyComparisonText);

const matches = build([
  { id: 'm009-a', name: 'Aula 03 · Imunoglobulinas', subject: 'M009' },
  { id: 'm010-b', name: 'Aula 12 · Lúpus', originalFileName: 'lupus.pdf', subject: 'M010' }
]);
assert(matches({ materialId: 'm009-a' }), 'questão ligada pelo id da aula');
assert(matches({ sourceMaterialId: 'm010-b' }));
assert(!matches({ materialId: 'outra', slideName: 'Aula 03 · Imunoglobulinas' }), 'id de outra aula vence o nome');
assert(matches({ slideName: 'aula 12 · lupus' }), 'sem id, casa pelo nome da aula');
assert(matches({ materialName: 'lupus.pdf' }), 'ou pelo nome do arquivo');
assert(!matches({ slideName: '' }), 'questão sem aula não entra');
assert(!matches({ slideName: 'Aula 99' }));

// O grupo vale para quiz e flashcard porque entra no filtro central.
const filtered = extract('getFilteredQuestions');
assert(filtered.indexOf('if (studyMaterialGroup) return list.filter(studyMaterialGroup.matches);') < filtered.indexOf('currentStudySubject) {'), 'grupo substitui disciplina e slide');
['handlePeriodSelectChange', 'handleDisciplineSelectChange', 'handleSlideSelectChange'].forEach(name => {
  assert(extract(name).includes('clearStudyMaterialGroup({ render: false })'), `${name} sai do grupo`);
});
assert(extract('renderSharedStudyItems').includes('!studyMaterialGroup && !curatedCount'), 'grupo não mostra o aviso de disciplina sem questões');
assert(extract('renderSharedStudyItems').includes('renderStudyGroupBars()'), 'faixa de grupo no quiz e no flashcard');
assert(index.includes('onclick="studyAiMaterialSelection()"'), 'Buscar com IA tem Estudar marcadas');
assert(extract('renderStudyGroupBars').includes('onclick="openStudyAiSearch()"'), 'Buscar com IA na tela de estudo');
assert(extract('materialTagsChanged').includes("studyMaterialGroup?.kind === 'tag'"), 'grupo de tag acompanha mudanças nas tags');
console.log('study_material_group.test.js OK');
