const assert = require('assert');
const fs = require('fs');
const path = require('path');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
const index = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');

function extract(name) {
  const m = app.match(new RegExp(`function\\s+${name}\\s*\\(`));
  let depth = 0;
  for (let i = app.indexOf(') {', m.index) + 2; i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}' && --depth === 0) return app.slice(m.index, i + 1);
  }
}
const normalizeStudyComparisonText = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const build = new Function('normalizeStudyComparisonText', `var studyGroupBucketMemo = new WeakMap();\n${extract('studyGroupBucketOf')}\n${extract('buildStudyMaterialMatcher')}; return buildStudyMaterialMatcher;`)(normalizeStudyComparisonText);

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
assert((index.match(/onclick="openStudyAiSearch\(\)"><span class="material-symbol-font study-menu-icon" aria-hidden="true">auto_awesome<\/span><span class="study-menu-label">Buscar com IA por temas/g) || []).length === 2, 'Buscar com IA fica em Opções do quiz e do flashcard');
assert(extract('materialTagsChanged').includes("studyMaterialGroup?.kind === 'tag'"), 'grupo de tag acompanha mudanças nas tags');
console.log('study_material_group.test.js OK');

// Buscar com IA aberto do estudo gera quiz e flashcards só dos temas achados.
const S = require('../web/topic-report-search.js');
const lesson = '## Impetigo\nImpetigo bolhoso por S. aureus.\n\n' + 'Parágrafo neutro sobre outro assunto, com bastante texto de enchimento para separar os trechos.\n\n'.repeat(40) + '## Erisipela\nErisipela causada por estreptococo.\n\n' + 'Mais texto neutro de outra parte da aula, longe dos temas.\n\n'.repeat(40) + '## Escabiose\nSarna.';
const both = S.extractTopicPassages(lesson, ['Impetigo', 'Erisipela', 'Escabiose'], { topicIndexes: [0, 1], neighbors: 0 });
assert(/Impetigo bolhoso/.test(both.text) && /Erisipela causada/.test(both.text), 'traz os trechos dos temas pedidos');
assert(!/Sarna/.test(both.text), 'não traz tema que a aula não deve cobrir neste pedido');
assert(both.passages < both.total, 'manda só parte da aula');
assert(/\[…\]/.test(both.text), 'marca o corte entre trechos distantes');
assert.strictEqual(S.extractTopicPassages(lesson, ['Hanseníase']).text, '', 'tema ausente não traz nada');
const gen = extract('generateAiMaterialStudy');
assert(gen.includes('extractTopicPassages') && gen.includes('customInstructions') && gen.includes("kind: 'questoes'"), 'gera com trechos e foco e abre só as questões novas');
assert(extract('openStudyAiSearch').includes("origin: 'study'"), 'busca do estudo abre no modo gerar');
assert(index.includes('onclick="generateAiMaterialStudy()"') && index.includes('id="aiMaterialStudyCount"'));
console.log('study_material_group (gerar pela busca) OK');

// Várias aulas: a janela de progresso não fecha entre uma aula e outra.
const progressSrc = extract('setStudyGenerationProgress');
const calls = [];
const doc = { getElementById: () => null, createElement: () => ({ style: {}, set innerHTML(v) {} }), body: { appendChild() {} } };
const run = new Function('document', 'window', 'showToast', 'calls', `var studyProcessingTimer = null, studyProcessingStartedAt = 0; var studyGenerationBatch = null;
  var mtProgressHidden = false; function mtProgressEnsure() {} function mtProgressSetHidden() {} function mtProgressRemove() {} function mtWaitFormatSeconds() { return '0 s'; }
  ${progressSrc.replace("if (state.done) {\n        mtProgressRemove();", "calls.push(state); if (state.done) {\n        mtProgressRemove();")}
  studyGenerationBatch = { current: 2, total: 15, name: 'Aula HIV', next: 'Aula 3', stopRequested: false };
  setStudyGenerationProgress({ done: true });
  setStudyGenerationProgress({ title: 'Gerando questão 1 de 5', current: 1, total: 5 });
  studyGenerationBatch = null;
  setStudyGenerationProgress({ batchDone: true });`);
run(doc, { setInterval() {}, clearInterval() {} }, () => {}, calls);
assert.strictEqual(calls[0].done, undefined, 'fim de uma aula não fecha a janela');
assert(/Aula 2 de 15 concluída/.test(calls[0].title) && /Aula 3/.test(calls[0].detail));
assert(/^Aula 2 de 15 · Gerando questão 1 de 5/.test(calls[1].title) && calls[1].actions.length === 1, 'mostra a aula e o botão de parar');
assert.strictEqual(calls[2].done, true, 'fim do lote fecha a janela');
assert(extract('generateAiMaterialStudy').includes('studyGenerationBatch = { current: 0, total: picked.length'), 'lote marca as aulas');
console.log('study_material_group (progresso em lote) OK');

// Tags carregam depois do login (antes, carregar sem conta travava a faixa vazia).
const storeSrc = app.slice(app.indexOf('const MaterialTagStore = {'), app.indexOf('window.MaterialTagStore = MaterialTagStore;'));
assert(/if \(!uid\) return Promise\.resolve\(this\.state\);/.test(storeSrc), 'sem conta não marca como carregado');
assert(extract('renderStudyGroupBars').includes('!MaterialTagStore.isFresh(accountUid)') && storeSrc.includes('this.uid === uid && (this.fromCloud'), 'recarrega quando a conta muda ou a nuvem libera');
console.log('study_material_group (tags após login) OK');

// Muitas tags: botão "Tags N" abre uma caixa (busca a partir de 8), fecha fora/Esc e ao escolher.
{
  const bars = extract('renderStudyGroupBars');
  assert(bars.includes('study-tag-box-toggle') && bars.includes('onclick="toggleStudyTagBox(event)"'), 'botão Tags abre a caixa');
  assert(bars.includes('usable.length > 8') && bars.includes('oninput="filterStudyTagBox(this.value)"'), 'busca na caixa com mais de 8 tags');
  assert(!/<span class="mt-tag-bar-label">Tags:<\/span>\$\{chips\}/.test(bars), 'a fileira solta de tags saiu');
  assert(extract('toggleStudyTagGroup').includes('studyTagBoxOpen = false'), 'escolher uma tag fecha a caixa');
  assert(app.includes("event.key !== 'Escape' || !studyTagBoxOpen"), 'Esc fecha a caixa');
  const css = fs.readFileSync(path.join(__dirname, '../web/design-system.css'), 'utf8');
  assert(css.includes('.study-tag-box{position:absolute') && /@media \(max-width:640px\)\{\s*\.study-tag-box\{position:fixed/.test(css), 'caixa flutua; no celular vira folha de baixo');
  console.log('study_material_group (caixa de tags) OK');
}

// Tag no Estudar é só da questão (2026-12-07): tag de aula não traz as questões da aula.
{
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'web', 'app.js'), 'utf8');
  const start = src.indexOf("if (kind === 'tag') {\n        const tag = MaterialTagStore.state.catalog[tagId];");
  const block = src.slice(start, start + 900);
  require('assert').ok(block.includes('materialIds = [];') && !block.includes('MaterialTagStore.state.assign'), 'grupo da tag usa só qassign');
  require('assert').ok(src.includes('const usable = tags.filter(tag => questionCounts[tag.id]);'));
  console.log('Tag do Estudar só com questões marcadas: ok');
}

// Tag individual da disciplina: o grupo e as contagens só olham a disciplina aberta.
{
  const start = extract('startStudyMaterialGroup');
  assert(start.includes('const scope = studyTagSubjectScope();') && start.includes('scope.has(id)'), 'grupo da tag só com questões da disciplina aberta');
  const scopeFn = extract('studyTagSubjectScope');
  assert(scopeFn.includes('isSameCurriculumSubject(question.subject || question.disciplina'), 'escopo pela disciplina da questão');
  const bars = extract('renderStudyGroupBars');
  assert(bars.includes("countByTag(MaterialTagStore.state, studyTagSubjectScope(), 'qassign')"), 'contagem da caixa só da disciplina');
  assert(bars.includes('getMaterialsForSubject(currentStudySubject)'), 'aulas contadas só da disciplina');
  console.log('study_material_group (tag por disciplina) OK');
}
