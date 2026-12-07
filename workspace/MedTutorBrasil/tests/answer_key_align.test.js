const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const align = require('../src/modules/quizzes/answer-key.align');

// Caso real (HPV): resposta "Crioterapia com nitrogênio líquido", gabarito D = Imiquimod.
const hpv = {
  pergunta: 'Qual procedimento usa nitrogênio líquido para destruir as lesões?',
  alternativas: ['5-fluoruracil', 'Imiquimod creme a 5%', 'Podofilina a 25%', 'Crioterapia com nitrogênio líquido'],
  gabarito: 'B',
  texto_resposta_correta: 'Crioterapia com nitrogênio líquido'
};
assert.strictEqual(align.alignAnswerKey(hpv).gabarito, 'D', 'vale o texto da resposta');
assert.strictEqual(align.alignAnswerKey({ ...hpv, gabarito: 'D' }).gabarito, 'D', 'já certo fica igual');
assert.strictEqual(align.alignAnswerKey({ ...hpv, texto_resposta_correta: 'Crioterapia' }).gabarito, 'B', 'texto que não é alternativa não mexe');
assert.strictEqual(align.alignAnswerKey({ ...hpv, texto_resposta_correta: 'D) Crioterapia com nitrogênio líquido.' }).gabarito, 'D', 'ignora letra e pontuação');
assert.strictEqual(align.indexOfAnswerText(['X', 'x', 'Y'], 'x'), -1, 'duas iguais: não decide');

const service = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.service.js'), 'utf8');
assert.ok(service.includes('answerKeyAlign.alignAnswerKeys(JSON.parse(responseText))'), 'servidor alinha antes de validar');

// App: questão salva com gabarito trocado se corrige e tira o falso erro.
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
function extract(name) {
  const m = app.match(new RegExp(`function\\s+${name}\\s*\\(`)); let d = 0;
  const b = m.index + app.slice(m.index).search(/\)\s*\{/);
  for (let i = app.indexOf('{', b); i < app.length; i++) { if (app[i] === '{') d++; else if (app[i] === '}' && --d === 0) return app.slice(m.index, i + 1); }
  throw new Error(name);
}
const sb = { saved: 0, console: { warn() {} }, setTimeout: fn => fn() };
vm.createContext(sb);
vm.runInContext([...['findQuizOptionIndexByAnswerText', 'syncItemCorrectIndexMetadata', 'resolveQuizCorrectIndex', 'repairMisalignedAnswerKeys'].map(extract),
  'function saveSharedQuestionsBank() { saved++; }', 'this.api = { repairMisalignedAnswerKeys, resolveQuizCorrectIndex };'].join('\n'), sb);
const options = ['5-fluoruracil', 'Crioterapia com nitrogênio líquido', 'Podofilina a 25%', 'Imiquimod creme a 5%'];
const saved = {
  quizOptions: options.slice(), alternativas: options.slice(), options: options.slice(), correctIndex: 3, gabarito: 'D',
  correctAnswerText: 'Crioterapia com nitrogênio líquido', resposta_correta: 'Crioterapia com nitrogênio líquido',
  quizStats: { attempts: 1, correct: 0, lastChoice: 1, lastStatus: 'incorrect' }, errorNotebook: { active: true }
};
const fine = { ...saved, quizOptions: options.slice(), correctIndex: 1, gabarito: 'B', quizStats: { lastChoice: 1, lastStatus: 'correct' }, errorNotebook: null };
assert.strictEqual(sb.api.repairMisalignedAnswerKeys([saved, fine]), 1);
assert.strictEqual(saved.correctIndex, 1);
assert.strictEqual(saved.gabarito, 'B');
assert.strictEqual(saved.quizStats.lastStatus, 'correct', 'quem marcou a certa não fica com erro');
assert.strictEqual(saved.errorNotebook.active, false, 'sai do Caderno de Erros');
assert.strictEqual(sb.saved, 1, 'salva a correção (aparelho e nuvem)');
assert.strictEqual(fine.correctIndex, 1);

console.log('answer_key_align: ok');
