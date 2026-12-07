// Nome da aula inteiro no seletor "Matéria específica / slide" e dica (title)
// com o texto completo nos seletores do Estudar.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');

assert(!app.includes("m.name.length > 36 ? m.name.slice(0, 33) + '...'"), 'a opção do slide não deve cortar o nome com "..."');
assert(app.includes('Passo ${stepNum}: ${escapeHtml(m.name)}'), 'a opção do slide deve trazer o nome inteiro');
assert(app.includes('title="${escapeHtml(m.name)}"'), 'a opção do slide deve ter title com o nome inteiro');
assert(/function syncStudySelectTitle\(select\)/.test(app), 'deve existir a função que põe o texto inteiro no title do seletor');
assert(app.includes('[fcPeriodSelect, qzPeriodSelect, fcDisciplineSelect, qzDisciplineSelect, fcTargetSlideSelect, quizTargetSlideSelect]'), 'período, disciplina e slide devem receber o title');
assert(app.includes("classList.contains('study-nav-select')) syncStudySelectTitle(target)"), 'trocar a opção deve atualizar o title');
assert(app.includes('🎯 Slide: <strong title="${escapeHtml(currentQuizSlideFilter)}">'), 'o chip do slide deve mostrar o nome inteiro ao parar o mouse');
console.log('full_slide_name.test.js ok');
