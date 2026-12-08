const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
const grab = (name) => {
  const start = source.indexOf(`function ${name}(`);
  assert(start >= 0, `${name} deve existir`);
  const end = source.indexOf('\n}\n', start);
  return source.slice(start, end + 3);
};
const ctx = {};
vm.runInNewContext(`${grab('friendlyAiModelName')}\n${grab('quizModelBadgeHtml')}\nthis.badge = quizModelBadgeHtml;`, ctx);

assert(ctx.badge({ generatorModel: 'claude-haiku-5-5' }).includes('✨ Claude Haiku 5.5'), 'mostra o nome legível do modelo');
assert(ctx.badge({ generatorModel: 'gemini-3.5-flash-lite' }).includes('Gemini 3.5 Flash-Lite'));
assert(ctx.badge({ generatorModel: 'gpt-6-luna, gpt-6-luna, claude-haiku-5-5' }).includes('GPT-6 Luna + Claude Haiku 5.5'), 'junta modelos sem repetir');
assert.strictEqual(ctx.badge({}), '', 'questão sem modelo guardado não mostra etiqueta');
assert.strictEqual(ctx.badge({ generatorModel: '  ' }), '');
assert(!ctx.badge({ generatorModel: '<img src=x>' }).includes('<img'), 'o nome é escapado');
assert(source.includes('${quizModelBadgeHtml(item)}'), 'a etiqueta entra na linha de etiquetas do Quiz');
console.log('quiz_model_badge ok');
