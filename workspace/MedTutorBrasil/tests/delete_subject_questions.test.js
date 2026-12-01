const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Excluir quizzes e flashcards de uma matéria não pode apagar as aulas.
// Antes, as opções "Excluir" dos menus do Quiz e dos Flashcards chamavam
// funções que também removiam os materiais (materiais_estudo).

const appSource = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
function extractFunction(name) {
  const match = appSource.match(new RegExp(`function\\s+${name}\\s*\\(`));
  if (!match) throw new Error(`Função ${name} não encontrada em web/app.js`);
  let depth = 0;
  for (let i = appSource.indexOf('{', match.index); i < appSource.length; i++) {
    if (appSource[i] === '{') depth++;
    else if (appSource[i] === '}' && --depth === 0) return appSource.slice(match.index, i + 1);
  }
  throw new Error(`Função ${name} sem fechamento`);
}

console.log('🧪 Iniciando testes de exclusão de quizzes e flashcards...');

// 1. Menus: cada um oferece a exclusão só das perguntas.
function menuHtml(id) {
  const start = indexHtml.indexOf(`id="${id}"`);
  assert.ok(start > 0, `menu ${id} existe`);
  return indexHtml.slice(start, indexHtml.indexOf('</div>\n', indexHtml.indexOf('study-menu-group-title">Excluir', start)));
}
for (const id of ['fcStudyMoreMenu', 'qzStudyMoreMenu']) {
  const menu = menuHtml(id);
  assert.ok(/onclick="deleteSubjectQuestions\(currentStudySubject\)"/.test(menu), `${id}: tem "Quizzes e flashcards da matéria"`);
  assert.ok(menu.indexOf('deleteSubjectQuestions(') < menu.indexOf('deleteSubjectAllMaterials('), `${id}: a opção segura vem antes das que apagam aulas`);
  assert.ok(!/>Conteúdos da matéria</.test(menu), `${id}: rótulo ambíguo "Conteúdos da matéria" foi trocado`);
}
console.log('  [PASS] Menus do Quiz e dos Flashcards oferecem excluir só as perguntas');

// 2. A função apaga perguntas e mantém as aulas.
function makeSandbox(confirmAnswer) {
  const calls = { deleteMaterialsBySubject: 0, deleteMaterial: 0, saveQuestions: 0, saveMaterials: 0, confirm: [], undo: null, toasts: [] };
  const sandbox = vm.createContext({
    Set, Map, Array, Object, String, console,
    calls,
    currentStudySubject: 'Cardiologia',
    chatDriveMaterials: [
      { id: 'm1', name: 'Aula IC', subject: 'Cardiologia' },
      { id: 'm2', name: 'Aula Asma', subject: 'Pneumologia' }
    ],
    sharedQuestionsBank: [
      { id: 'q1', subject: 'Cardiologia', question: 'A' },
      { id: 'q2', disciplina: 'cardiologia', question: 'B' },
      { id: 'q3', subject: 'Pneumologia', question: 'C' }
    ],
    subjectGenerationStatus: { Cardiologia: { status: 'ready', questionsCount: 2 } },
    isSameCurriculumSubject: (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase(),
    appConfirm: async (message, options) => { calls.confirm.push({ message, options }); return confirmAnswer; },
    saveSharedQuestionsBank: () => { calls.saveQuestions++; },
    saveChatDriveMaterials: () => { calls.saveMaterials++; },
    showToast: message => calls.toasts.push(message),
    showUndoToast: (message, onUndo) => { calls.toasts.push(message); calls.undo = onUndo; },
    MedTutorFirebaseService: {
      deleteMaterialsBySubject: async () => { calls.deleteMaterialsBySubject++; },
      deleteMaterial: async () => { calls.deleteMaterial++; }
    }
  });
  vm.runInContext(`${extractFunction('refreshStudyViewsAfterQuestionRemoval')}\nasync ${extractFunction('deleteSubjectQuestions')}`, sandbox);
  return sandbox;
}

(async () => {
  const sb = makeSandbox(true);
  await sb.deleteSubjectQuestions('Cardiologia');
  assert.deepStrictEqual(JSON.parse(vm.runInContext('JSON.stringify(sharedQuestionsBank.map(q => q.id))', sb)), ['q3'], 'só as perguntas de Cardiologia saem');
  assert.strictEqual(vm.runInContext('chatDriveMaterials.length', sb), 2, 'aulas continuam');
  assert.strictEqual(sb.calls.deleteMaterialsBySubject, 0, 'não chama a exclusão de materiais na nuvem');
  assert.strictEqual(sb.calls.deleteMaterial, 0, 'não exclui nenhuma aula');
  assert.strictEqual(sb.calls.saveMaterials, 0, 'não regrava a lista de materiais');
  assert.strictEqual(sb.calls.saveQuestions, 1, 'sincroniza o banco de perguntas (apaga na nuvem)');
  assert.match(sb.calls.confirm[0].message, /2 pergunta/, 'confirmação diz quantas perguntas saem');
  assert.match(sb.calls.confirm[0].message, /aulas/i, 'confirmação avisa que as aulas ficam');
  assert.strictEqual(vm.runInContext('subjectGenerationStatus.Cardiologia.questionsCount', sb), 0, 'contador da matéria zera');
  console.log('  [PASS] Exclui as perguntas da matéria e mantém as aulas');

  sb.calls.undo();
  assert.deepStrictEqual(JSON.parse(vm.runInContext('JSON.stringify(sharedQuestionsBank.map(q => q.id).sort())', sb)), ['q1', 'q2', 'q3'], 'desfazer devolve as perguntas');
  assert.strictEqual(sb.calls.saveQuestions, 2, 'desfazer sincroniza de novo');
  console.log('  [PASS] "Desfazer" devolve as perguntas excluídas');

  const cancelled = makeSandbox(false);
  await cancelled.deleteSubjectQuestions('Cardiologia');
  assert.strictEqual(vm.runInContext('sharedQuestionsBank.length', cancelled), 3, 'cancelar não apaga nada');
  assert.strictEqual(cancelled.calls.saveQuestions, 0);
  console.log('  [PASS] Cancelar não apaga nada');

  const empty = makeSandbox(true);
  await empty.deleteSubjectQuestions('Neurologia');
  assert.strictEqual(empty.calls.confirm.length, 0, 'matéria sem perguntas não pede confirmação');
  assert.strictEqual(vm.runInContext('sharedQuestionsBank.length', empty), 3);
  console.log('  [PASS] Matéria sem perguntas só avisa');

  const all = makeSandbox(true);
  await all.deleteSubjectQuestions('');
  assert.strictEqual(vm.runInContext('sharedQuestionsBank.length', all), 0, 'sem matéria selecionada, apaga as perguntas de todas');
  assert.strictEqual(vm.runInContext('chatDriveMaterials.length', all), 2, 'e mesmo assim mantém as aulas');
  assert.match(all.calls.confirm[0].message, /todas as matérias/);
  console.log('  [PASS] Sem matéria selecionada, apaga as perguntas de todas e mantém as aulas');

  console.log('✅ Exclusão de quizzes e flashcards preserva as aulas.');
})().catch(error => { console.error(error); process.exit(1); });
