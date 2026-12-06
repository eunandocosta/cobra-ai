// Aviso padrão (.mt-toast): emoji do texto vira ícone e cor do tipo.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'web', 'design-system.css'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
const icons = app.match(/const MT_TOAST_ICONS = \[[\s\S]*?\];/)[0];
const parse = app.match(/function parseMtToastMessage\(message\) \{[\s\S]*?\n    \}/)[0];
const parseMtToastMessage = new Function(`${icons}\n${parse}\nreturn parseMtToastMessage;`)();

const cases = [
  ['⚠️ Selecione uma aula primeiro.', 'warning', 'warn', 'Selecione uma aula primeiro.'],
  ['✅ Relatório salvo.', 'check_circle', 'ok', 'Relatório salvo.'],
  ['🗑️ 12 questões excluídas.', 'delete', 'info', '12 questões excluídas.'],
  ['⚠️ Erro ao salvar.', 'error', 'bad', 'Erro ao salvar.'],
  ['🧑‍🏫 Estilo do professor aplicado.', 'school', 'info', 'Estilo do professor aplicado.'],
  ['ℹ️ Nada novo.', 'info', 'info', 'Nada novo.'],
  ['Nenhuma aula com esta tag.', '', 'info', 'Nenhuma aula com esta tag.']
];
for (const [msg, icon, tone, text] of cases) {
  const out = parseMtToastMessage(msg);
  assert.strictEqual(out.text, text, msg);
  assert.strictEqual(out.tone, tone, msg);
  assert.strictEqual(out.icon, icon, msg);
}
console.log('  [PASS] emoji vira ícone e tom, e sai do texto');

const iconSubset = html.match(/icon_names=([^&"]+)/)[1].split(',');
for (const [, icon] of icons.matchAll(/'[^']+', '([a-z_]+)', '/g)) assert(iconSubset.includes(icon), `ícone fora do subconjunto: ${icon}`);
for (const icon of ['close', 'sell', 'error', 'warning', 'check_circle', 'info', 'delete', 'bolt']) assert(iconSubset.includes(icon), icon);
console.log('  [PASS] todos os ícones do aviso existem no subconjunto Material');

assert(html.includes('<div id="toast" class="mt-toast toast-popup"'), 'o #toast nasce no molde novo');
assert(!/🏷 Estudando/.test(app), 'aviso do grupo sem emoji');
assert(/showToast\(total \? `Estudando \$\{label\}`/.test(app), 'aviso do grupo com título "Estudando <tag>"');
assert(!/aula\(s\)` : '', questionCounts/.test(app), 'chips de tag sem "aula(s)"');
assert(/html:root\[data-theme\] \.mt-toast \{[\s\S]*?z-index: 100100/.test(css), 'aviso acima das janelas');
assert(!/MedCopilot AI/.test(app.match(/fcPendingDesc\.textContent = [^;]+;/)[0]), 'faixa pendente sem MedCopilot');
console.log('  [PASS] aviso do grupo, chips, faixa pendente e camada');
