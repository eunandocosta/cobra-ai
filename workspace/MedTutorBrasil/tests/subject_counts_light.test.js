const assert = require('assert');
const fs = require('fs');
const path = require('path');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');

function extract(name) {
  const m = app.match(new RegExp(`function\\s+${name}\\s*\\(`));
  assert(m, `função ${name} não encontrada`);
  let depth = 0;
  for (let i = app.indexOf(') {', m.index) + 2; i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}' && --depth === 0) return app.slice(m.index, i + 1);
  }
}

// A contagem leve dá o mesmo número que a lista completa da disciplina, sem
// preparar (normalizar) nenhuma aula.
const build = new Function(`
  let normalizeCalls = 0;
  let currentStudySubject = 'Cardiologia';
  let chatDriveMaterials = [];
  let sharedQuestionsBank = [];
  const alias = value => String(value || '').toLowerCase().replace(/\\s+i+$/,'').trim();
  function isSameCurriculumSubject(a, b) { return alias(a) === alias(b); }
  function normalizeMaterial(m) {
    normalizeCalls++;
    if (!m || typeof m !== 'object') return m;
    const subject = m.subject || m.disciplina || (typeof currentStudySubject !== 'undefined' ? currentStudySubject : 'Clínica Médica');
    return { ...m, subject, disciplina: subject };
  }
  function sortMaterialsInPedagogicalOrder(list) { return list.slice(); }
  ${extract('getMaterialsForSubject')}
  ${extract('countMaterialsBySubjectName')}
  ${extract('countMaterialsForSubject')}
  ${extract('countQuestionsBySubjectName')}
  ${extract('countQuestionsForSubject')}
  return {
    set(materials, questions, subject) { chatDriveMaterials = materials; sharedQuestionsBank = questions; currentStudySubject = subject; normalizeCalls = 0; },
    calls: () => normalizeCalls,
    full: name => getMaterialsForSubject(name).length,
    light: (name, counts) => countMaterialsForSubject(name, counts),
    materialCounts: () => countMaterialsBySubjectName(),
    oldQuestions: name => sharedQuestionsBank.filter(q => isSameCurriculumSubject(q.subject || q.disciplina, name)).length,
    questions: (name, counts) => countQuestionsForSubject(name, counts),
    questionCounts: () => countQuestionsBySubjectName()
  };
`)();

const materials = [
  { id: 'a', subject: 'Cardiologia' },
  { id: 'b', disciplina: 'cardiologia I' },
  { id: 'c', subject: 'Neurologia', disciplina: 'Cardiologia' },
  { id: 'd' },
  { id: 'e', subject: '', disciplina: '' },
  { id: 'f', subject: 'Pediatria' }
];
const questions = [
  { subject: 'Cardiologia' }, { disciplina: 'Cardiologia I' }, { subject: 'Pediatria' }, {}, { subject: 'Neurologia' }
];
const names = ['Cardiologia', 'Cardiologia I', 'Neurologia', 'Pediatria', 'Dermatologia', '', undefined];

for (const current of ['Cardiologia', 'Neurologia', '']) {
  build.set(materials, questions, current);
  const expected = names.map(name => build.full(name));
  build.set(materials, questions, current);
  const counts = build.materialCounts();
  const got = names.map(name => build.light(name, counts));
  assert.deepStrictEqual(got, expected, `mesma contagem de aulas (disciplina atual: "${current}")`);
  assert.deepStrictEqual(names.map(name => build.light(name)), expected, 'também sem o mapa pronto');
  assert.strictEqual(build.calls(), 0, 'contar não prepara nenhuma aula');
  const qCounts = build.questionCounts();
  names.filter(Boolean).forEach(name => assert.strictEqual(build.questions(name, qCounts), build.oldQuestions(name), `questões de ${name}`));
}
build.set(null, questions, 'Cardiologia');
assert.strictEqual(build.light('Cardiologia'), 0, 'sem lista de aulas, zero');

// Os seletores e a sincronização usam a contagem leve dentro dos laços.
const selectors = extract('renderSlideSelectors');
assert.strictEqual((selectors.match(/getMaterialsForSubject\(/g) || []).length, 1, 'só a disciplina atual carrega a lista completa');
assert(selectors.includes('countMaterialsForSubject(sName, materialCountsBySubject)'));
assert(selectors.includes('countQuestionsForSubject(sName, questionCountsBySubject)'));
assert(selectors.includes('currentSubjectQuestions.filter('), 'questões da disciplina filtradas uma vez');
assert(extract('synchronizePendingDisciplinesQuestions').includes('countMaterialsForSubject(name, materialCountsBySubject) > 0'));
console.log('subject_counts_light: ok');
