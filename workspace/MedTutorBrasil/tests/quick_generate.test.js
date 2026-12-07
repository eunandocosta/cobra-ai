const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Q = require('../web/quick-generate.js');
const index = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '..', 'web', 'service-worker.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'web', 'quick-generate.css'), 'utf8');

const aula3 = { id: 'm3', name: 'Aula 03 · Imunoglobulinas', subject: 'M009' };
const aula4 = { id: 'm4', name: 'Aula 04 · Complemento', subject: 'M009' };
const aula5 = { id: 'm5', name: 'Aula 05 · Hipersensibilidade', subject: 'M009' };
const banco = { id: 'm6', name: 'Banco de questões', subject: 'M009', materialType: 'questions_only' };
const materials = [aula3, aula4, aula5, banco];
const questions = [
  { id: 'a', materialId: 'm3', question: 'Qual imunoglobulina atravessa a placenta?', errorNotebook: { active: true } },
  { id: 'b', materialId: 'm3', question: 'Qual é a Ig da mucosa?' },
  { id: 'c', materialId: 'm4', question: 'Qual via do complemento usa lectina?', errorNotebook: { active: true } },
  { id: 'd', materialId: 'm4', question: 'O que é C3b?', errorNotebook: { active: true } }
];
const findMaterial = q => materials.find(m => m.id === q.materialId) || null;
const isMistake = q => Boolean(q.errorNotebook?.active);

// Aula em foco: conta as questões dela e o reforço usa os erros dela.
let out = Q.buildQuickGenerateOptions({ materials, questions, focusMaterial: aula3, findMaterial, isMistake });
assert.strictEqual(out.lesson.name, aula3.name);
assert.strictEqual(out.lesson.count, 2);
assert.strictEqual(out.mistakes.total, 3);
assert.strictEqual(out.mistakes.material.id, 'm3', 'reforço prefere os erros da aula em foco');
assert.deepStrictEqual(out.mistakes.stems, ['Qual imunoglobulina atravessa a placenta?']);
assert.deepStrictEqual(out.empty.map(m => m.id), ['m5'], 'aula sem questões, sem contar o banco de questões');

// Aula em foco sem erros: reforça a aula com mais erros.
out = Q.buildQuickGenerateOptions({ materials, questions, focusMaterial: aula5, findMaterial, isMistake });
assert.strictEqual(out.lesson.count, 0);
assert.strictEqual(out.mistakes.material.id, 'm4');
assert.strictEqual(out.mistakes.count, 2);

// Sem aula em foco e sem erros.
out = Q.buildQuickGenerateOptions({ materials, questions: questions.map(q => ({ ...q, errorNotebook: null })), findMaterial, isMistake });
assert.strictEqual(out.lesson, null);
assert.strictEqual(out.mistakes.material, null);

// Instrução do reforço: pede questões novas sobre o mesmo conceito, sem repetir.
const instr = Q.mistakeInstructions(['Enunciado A', 'Enunciado B']);
assert(/NOVAS/.test(instr) && /sem repetir/.test(instr) && instr.includes('1) Enunciado A') && instr.includes('2) Enunciado B'));
assert(Q.questionStem({ question: 'x'.repeat(400) }).length <= 180, 'enunciado longo é cortado');

// Botão à vista no Quiz e no Flashcard, com o nome claro, e arquivos no cache do app.
['qz', 'fc'].forEach(tab => {
  assert(index.includes(`id="${tab}QuickGenerateBtn" onclick="openQuickGenerateMenu('${tab}', event)"`), `botão no ${tab}`);
});
assert((index.match(/auto_awesome<\/span>Gerar questões<\/button>/g) || []).length === 2, 'rótulo "Gerar questões"');
assert(index.includes('/quick-generate.js?v=20261207-conceito-sem-dica-v1') && index.includes('/quick-generate.css?v=20261207-conceito-sem-dica-v1'));
assert(sw.includes('/quick-generate.js?v=20261207-conceito-sem-dica-v1') && sw.includes('/quick-generate.css?v=20261207-conceito-sem-dica-v1'));
assert(/\.study-buttons-group > \.quick-gen-btn[\s\S]*display: inline-flex !important/.test(css), 'a barra compacta não esconde o botão');
assert(css.includes('prefers-reduced-motion'), 'brilho respeita quem pede menos movimento');
console.log('quick_generate.test.js OK');

// No modo foco do flashcard a barra some: o menu ⋯ também abre o Gerar questões.
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
assert(app.includes("item('add_circle', 'Gerar questões', 'generate'") && app.includes("action === 'generate' && typeof window.openQuickGenerateMenu === 'function'"), 'Gerar questões no menu do modo foco');
console.log('quick_generate.test.js (modo foco) OK');
