const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('🧪 Iniciando testes da barra fixa de resposta...');
const webDir = path.join(__dirname, '..', 'web');
const app = fs.readFileSync(path.join(webDir, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(webDir, 'design-system.css'), 'utf8');
const index = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8');

function extract(name) {
  const start = app.indexOf(`function ${name}(`);
  assert(start >= 0, `${name} deve existir`);
  let depth = 0;
  const bodyStart = start + app.slice(start).search(/\)\s*\{/);
  for (let i = app.indexOf('{', bodyStart); i < app.length; i++) {
    if (app[i] === '{') depth++;
    if (app[i] === '}' && --depth === 0) return app.slice(start, i + 1);
  }
  throw new Error(`fim de ${name} não encontrado`);
}

// Nota da IA → botão sugerido.
const ctx = {};
vm.runInNewContext(`${extract('suggestedSrsRating')}; this.f = suggestedSrsRating;`, ctx);
assert.strictEqual(ctx.f(1), 3, 'nota 1,0 sugere Bom');
assert.strictEqual(ctx.f(0.5), 2, 'nota 0,5 sugere Difícil');
assert.strictEqual(ctx.f(0), 1, 'nota 0 sugere Repetir');
assert.strictEqual(ctx.f(undefined), null, 'sem correção não sugere nada');
console.log('  [PASS] Correção sugere o botão de revisão');

// Barra do quiz: escrever, refazer, tutor e próxima, com teclas.
const ui = {};
vm.runInNewContext(`
  const escapeHtml = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const jsAttrArg = v => "'" + String(v) + "'";
  ${extract('answerDockKey')}
  ${extract('renderQuizAnswerDockHtml')}
  ${extract('renderWrittenPracticeHtml')}
  this.render = renderWrittenPracticeHtml;
`, ui);
const item = { id: 'q1' };
const docked = ui.render(item, 'slot', { dock: { retry: true } });
for (const piece of ['mt-answer-dock', 'study-written-input', 'study-written-result', 'retryQuizNow(', 'openQuestionDiscussionById(', 'navigateQuizCarousel(1)', 'Só salvar', 'não vale nota', 'mt-kbd']) {
  assert(docked.includes(piece), `barra do quiz deve ter ${piece}`);
}
assert(!ui.render(item, 'slot', { dock: { retry: false } }).includes('retryQuizNow('), 'modo prova não mostra Refazer');
assert(!ui.render(item, 'slot').includes('mt-answer-dock'), 'flashcard continua com o bloco de escrita normal');
console.log('  [PASS] Barra do quiz monta escrita e ações');

// Flashcard: campo e botões de revisão vão para a barra; atalhos existem.
assert(app.includes("dock.id = 'fcAnswerDock'") && app.includes('field.append(input)') && app.includes("dock.querySelector('.mt-dock-rate').append(srs)"), 'barra do flashcard reaproveita campo e botões existentes');
for (const key of ["key === ' '", "/^[1-4]$/.test(key)", "/^[a-e]$/.test(key)", "key === '?'"]) assert(app.includes(key), `atalho ${key}`);
assert(/@media \(hover:hover\) and \(pointer:fine\)\{\s*\.mt-kbd\{display:inline-flex\}/.test(css), 'teclas só aparecem com teclado e mouse');
assert(/\.mt-answer-dock\{position:sticky;bottom:/.test(css), 'barra fica presa no fim da tela');
for (const icon of ['arrow_upward', 'flip']) assert(new RegExp(`icon_names=[^"]*\\b${icon}\\b`).test(index), `ícone ${icon} no subconjunto da fonte`);
console.log('  [PASS] Flashcard, atalhos e estilo da barra');
console.log('✅ Barra fixa de resposta OK');
