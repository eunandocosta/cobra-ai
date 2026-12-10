const assert = require('assert');
const fs = require('fs');
const path = require('path');

// A comparação de nomes de aula guarda o resultado para textos curtos e dá o
// mesmo valor que o cálculo direto.
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
const start = app.indexOf('function normalizeStudyComparisonText(');
assert(start >= 0, 'função normalizeStudyComparisonText não encontrada');
let depth = 0, end = -1;
for (let i = app.indexOf('{', start); i < app.length; i += 1) {
  if (app[i] === '{') depth += 1;
  else if (app[i] === '}' && --depth === 0) { end = i + 1; break; }
}
const normalize = new Function(`${app.slice(start, end)}; return normalizeStudyComparisonText;`)();
const plain = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
for (const value of ['Aula 3 – Insuficiência Cardíaca.pdf', '', null, undefined, 0, 42, '  ÁÉÍ  õ ', 'x'.repeat(400) + ' Ç']) {
  assert.strictEqual(normalize(value), plain(value));
  assert.strictEqual(normalize(value), plain(value), 'segunda chamada (guardada) dá o mesmo');
}
assert(normalize.cache.has('Aula 3 – Insuficiência Cardíaca.pdf'), 'nome curto fica guardado');
assert(![...normalize.cache.keys()].some(key => key.length > 300), 'texto longo não é guardado');
for (let i = 0; i < 6000; i += 1) normalize('aula ' + i);
assert(normalize.cache.size <= 5001, 'a lista guardada tem limite');
assert(!app.includes('memory-watch') && !fs.existsSync(path.join(__dirname, '..', 'web', 'memory-watch.js')), 'sem vigia de memória no app');
console.log('name_compare_cache: ok');
