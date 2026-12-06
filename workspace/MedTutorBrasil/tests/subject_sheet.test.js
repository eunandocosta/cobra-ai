const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Janela nova (mt-sheet): painel pela direita no computador, folha de baixo no celular.
const web = path.join(__dirname, '..', 'web');
const index = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(web, 'design-system.css'), 'utf8');
const app = fs.readFileSync(path.join(web, 'app.js'), 'utf8');

const start = index.indexOf('id="subjectDetailModal"');
const block = index.slice(start, index.indexOf('MODAL DE QUANTIDADE DE QUESTÕES', start));
assert(/class="modal-overlay mt-sheet" id="subjectDetailModal"/.test(index), 'Disciplina usa o molde novo');
assert(!/\p{Extended_Pictographic}/u.test(block), 'sem emoji na janela da Disciplina');
assert(!/font-size:\s*1[01](\.\d+)?px/.test(block), 'sem texto de 10 a 11 px na janela');
for (const tab of ['aulas', 'ementa', 'ajustes']) assert(block.includes(`data-subj-tab="${tab}"`) && block.includes(`data-subj-panel="${tab}"`), `aba ${tab}`);

assert(/\.modal-overlay\.mt-sheet\.active \.mt-sheet__win \{ animation: mtSheetFromRight/.test(css), 'computador: entra pela direita');
assert(/@media \(max-width: 760px\)[\s\S]*?animation-name: mtSheetFromBottom/.test(css), 'celular: sobe de baixo');
assert(/prefers-reduced-motion: reduce[\s\S]*?\.modal-overlay\.mt-sheet\.active \.mt-sheet__win[\s\S]*?animation: none/.test(css), 'sem animação para quem pede menos movimento');
assert(/\.quiz-explain-panel:not\(\[hidden\]\) \{ animation: mtSheetFromRight/.test(css), 'painel de explicação do quiz também desliza');
assert(/\.mt-pop-menu \{ position: fixed; z-index: 100050;/.test(css), 'menu ⋯ aparece por cima das janelas');

assert(/function countSubjectQuestionsByMaterial\(/.test(app), 'conta questões por aula');
assert(/if \(!document\.querySelector\('\.modal-overlay\.mt-sheet\.active'\)\) return;[\s\S]{0,200}closeModals\(\);/.test(app), 'Esc fecha a janela nova');

// Contagem por aula, com a função real.
const fn = app.slice(app.indexOf('function countSubjectQuestionsByMaterial('), app.indexOf('function setSubjectDetailTab('));
const ctx = { sharedQuestionsBank: [
  { subject: 'Derma', materialId: 'a1' },
  { subject: 'Derma', slideName: 'Aula 2.pdf' },
  { subject: 'Derma', slideName: 'Outra' },
  { subject: 'Cardio', materialId: 'a1' }
], isSameCurriculumSubject: (a, b) => a === b, normalizeStudyComparisonText: v => String(v).toLowerCase().trim() };
const count = new Function(...Object.keys(ctx), `${fn}; return countSubjectQuestionsByMaterial;`)(...Object.values(ctx));
const r = count('Derma', [{ id: 'a1', name: 'Aula 1.pdf' }, { id: 'a2', name: 'Aula 2.pdf' }]);
assert.equal(r.total, 3, 'total da disciplina');
assert.equal(r.byMaterial.get('a1'), 1, 'aula 1 pelo id');
assert.equal(r.byMaterial.get('a2'), 1, 'aula 2 pelo nome do slide');
console.log('  [PASS] Janela nova da Disciplina (painel no computador, folha no celular)');
