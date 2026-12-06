const assert = require('assert');
const fs = require('fs');
const path = require('path');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');

function extract(name) {
  const m = app.match(new RegExp(`function\\s+${name}\\s*\\(`));
  let depth = 0;
  for (let i = app.indexOf(') {', m.index) + 2; i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}' && --depth === 0) return app.slice(m.index, i + 1);
  }
}
const fieldsSrc = app.match(/const DERIVED_INHERITED_FIELDS = \[[\s\S]*?\];/)[0];

// A pergunta com contexto herda aula, trecho, conceito, nível e eixo da original.
const inherit = new Function(`${fieldsSrc}\n${extract('inheritDerivedQuestionTraits')}; return inheritDerivedQuestionTraits;`)();
const original = {
  id: 'q1', subject: 'M009', slideName: 'Aula 03', materialName: 'Aula 03', materialId: 'm9',
  sourceRange: { start: 1, end: 3 }, difficultyLevel: 'avancado', learningAxis: 'clinico',
  conceptId: 'c7', conceptMapId: 'map1', learningFocus: ''
};
const derived = inherit({ id: 'deriv_1', subject: 'Clínica Médica', question: 'Nova' }, original);
assert.strictEqual(derived.subject, 'M009', 'mesma disciplina da original');
assert.strictEqual(derived.materialId, 'm9', 'mesma aula');
assert.strictEqual(derived.slideName, 'Aula 03');
assert.deepStrictEqual(derived.sourceRange, { start: 1, end: 3 });
assert.notStrictEqual(derived.sourceRange, original.sourceRange, 'cópia, não referência');
assert.strictEqual(derived.difficultyLevel, 'avancado');
assert.strictEqual(derived.learningAxis, 'clinico');
assert.strictEqual(derived.conceptId, 'c7');
assert.strictEqual(derived.derivedFrom, 'q1');
assert.strictEqual(derived.id, 'deriv_1', 'id próprio');
assert(!('learningFocus' in derived), 'campo vazio não é copiado');

// O fluxo de gerar usa a herança, copia as tags e oferece abrir a nova.
const submit = extract('submitDerivedQuestionWithContext');
assert(submit.includes('original: item') && extract('storeDerivedQuestion').includes('inheritDerivedQuestionTraits(newQuestionData, original)'), 'a herança fica no salvamento comum (pergunta com contexto e Virar treino)');
assert(submit.includes('copyQuestionTagsToDerived(item.id, newQuestionData.id)'));
assert(submit.includes("openDerivedQuestionInPlace(newId, origin), 8000, 'Abrir'"));
const copyTags = extract('copyQuestionTagsToDerived');
assert(copyTags.includes("tagsOf(state, originalId, 'qassign')") && copyTags.includes('materialTagsChanged()'), 'tags da questão vão para a nova e o grupo é reaplicado');
assert(extract('showUndoToast').includes('button.textContent = actionLabel'));
assert(extract('openDerivedQuestionModalFromCurrentFlashcard').includes("origin = 'flashcard'"));
console.log('derived_question_inherit: ok');
