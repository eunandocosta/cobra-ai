// Caso clínico repetido no enunciado: o bloco "Caso clínico" some quando só copia o
// enunciado (questões já salvas) e o servidor descarta a cópia (questões novas).
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'test-key';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const quizzesService = require('../src/modules/quizzes/quizzes.service');

// Questão do print de 2026-12-06 (M009): o caso e o enunciado contam a mesma história.
const repeated = {
  vignette: 'Paciente de 35 anos apresenta quadro agudo de hepatite viral com replicação ativa no parênquima hepático. Na resposta imune inata precoce para conter essa infecção através da produção maciça de interferons tipo I, destaca-se a atuação de uma subpopulação específica.',
  question: 'Um paciente de 35 anos apresenta quadro agudo de hepatite viral com replicação viral ativa no parênquima hepático. No reconhecimento precoce de patógenos virais no fígado e na subsequente produção maciça de interferons tipo I para conter a disseminação sistêmica, qual subpopulação de células dendríticas é a principal responsável por essa resposta rápida?'
};
// Caso de verdade: o enunciado só pergunta sobre ele.
const distinct = {
  vignette: 'Homem de 62 anos, ex-tabagista (45 maços-ano), com dispneia aos médios esforços e tosse produtiva crônica matinal. Espirometria: VEF1/CVF pós-BD = 0,58.',
  question: 'Qual o distúrbio ventilatório mais provável?'
};

// Servidor
assert.strictEqual(quizzesService.isVignetteRepeatedInQuestion(repeated.vignette, repeated.question), true, 'o caso do print repete o enunciado');
assert.strictEqual(quizzesService.isVignetteRepeatedInQuestion(distinct.vignette, distinct.question), false, 'caso que só é perguntado não é repetição');
assert.strictEqual(quizzesService.vignetteUnlessRepeated(repeated.vignette, repeated.question), '', 'o servidor descarta o caso repetido');
assert.strictEqual(quizzesService.vignetteUnlessRepeated(distinct.vignette, distinct.question), distinct.vignette, 'o servidor mantém o caso que acrescenta dados');
assert.strictEqual(quizzesService.vignetteUnlessRepeated('', 'Qualquer pergunta?'), '');

const serviceSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.service.js'), 'utf8');
assert.ok(serviceSource.includes('vignette: vignetteUnlessRepeated(parsed.vignette, parsed.question)'), 'a pergunta derivada passa pelo filtro');
assert.ok(serviceSource.includes('vignette: vignetteUnlessRepeated(item.vignette, sharedStem)'), 'a análise de material passa pelo filtro');
assert.ok(/Nunca repita o caso nos dois campos/.test(serviceSource), 'o prompt da derivada pede o caso num campo só');

// Tela (mesma regra no app.js)
const appSource = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
function extract(name) {
  const start = appSource.indexOf(`    function ${name}(`);
  assert.ok(start >= 0, `${name} existe no app.js`);
  const end = appSource.indexOf('\n    }\n', start);
  return appSource.slice(start, end + 6);
}
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(['vignetteCompareWords', 'isVignetteRepeatedInQuestion', 'studyVignetteText', 'studyFullStemText'].map(extract).join('\n') + '\nthis.studyVignetteText = studyVignetteText; this.studyFullStemText = studyFullStemText;', sandbox);

assert.strictEqual(sandbox.studyVignetteText(repeated), '', 'a questão já salva do print não mostra o caso repetido');
assert.strictEqual(sandbox.studyVignetteText(distinct), distinct.vignette, 'caso que acrescenta dados continua aparecendo');
assert.strictEqual(sandbox.studyVignetteText({ question: 'Pergunta?' }), '');
assert.strictEqual(sandbox.studyFullStemText(repeated), repeated.question, 'a referência da derivada não manda o caso duas vezes');
assert.strictEqual(sandbox.studyFullStemText(distinct), `${distinct.vignette}\n\n${distinct.question}`, 'a referência da derivada leva o caso e a pergunta (antes só o caso)');

assert.ok(!appSource.includes('Caso Clínico & Determinantes de Saúde'), 'o rótulo antigo com emoji saiu');
assert.ok(appSource.includes('<span class="quiz-vignette-label"><span class="material-symbol-font" aria-hidden="true">stethoscope</span>Caso clínico</span>'), 'o rótulo usa ícone Material');
assert.ok(!/item\.vignette \|\| item\.question/.test(appSource), 'a derivada não perde o enunciado quando há caso');

const css = fs.readFileSync(path.join(__dirname, '..', 'web', 'styles.css'), 'utf8');
assert.ok(/\.quiz-vignette-box \{[\s\S]*?border: 1px solid[\s\S]*?box-shadow: inset 3px 0 0 var\(--neon\)/.test(css), 'o bloco do caso tem borda inteira');

console.log('vignette_repeat: ok');
