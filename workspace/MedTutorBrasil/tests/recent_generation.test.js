const assert = require('assert');
const fs = require('fs');
const path = require('path');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
function extract(name) {
  const m = new RegExp(`function ${name}\\(`).exec(app);
  assert(m, name);
  let i = app.indexOf(') {', m.index) + 2, depth = 0;
  for (; i < app.length; i += 1) {
    if (app[i] === '{') depth += 1;
    else if (app[i] === '}') { depth -= 1; if (!depth) break; }
  }
  return app.slice(m.index, i + 1);
}
const ctx = {};
new Function('ctx', `${extract('studyQuestionCreatedAt')}\n${extract('listRecentGenerationBatches')}\n${extract('formatGenerationBatchWhen')}\nctx.at = studyQuestionCreatedAt; ctx.list = listRecentGenerationBatches; ctx.when = formatGenerationBatchWhen;`)(ctx);

const now = Date.parse('2026-12-05T23:00:00Z');
const min = 60 * 1000;
assert.strictEqual(ctx.at({ id: `q_${now - 5 * min}_3` }), now - 5 * min, 'hora vem do id do servidor');
assert.strictEqual(ctx.at({ id: 'abc', originAt: '2026-12-05T20:00:00Z' }), Date.parse('2026-12-05T20:00:00Z'));
assert.strictEqual(ctx.at({ id: 'pubmed-123' }), 0);

const bank = [
  // Buscar com IA: 3 aulas, uma por minuto
  { id: `q_${now - 10 * min}_1`, slideName: 'Aula A', subject: 'M009', origin: 'busca-ia' },
  { id: `q_${now - 10 * min}_2`, slideName: 'Aula A', subject: 'M009' },
  { id: `q_${now - 9 * min}_1`, slideName: 'Aula B', subject: 'M009' },
  { id: `q_${now - 8 * min}_1`, slideName: 'Aula C', subject: 'M009' },
  // geração separada 2 h antes
  { id: `q_${now - 120 * min}_1`, slideName: 'Aula Z', subject: 'M010' },
  // reforço de cópia não conta; 10 dias atrás fica fora
  { id: `q_${now - 9 * min}_9`, reinforcementOf: `q_${now - 9 * min}_1` },
  { id: `q_${now - 10 * 24 * 60 * min}_1`, slideName: 'Velha' },
  { id: 'sem-hora', slideName: 'X' }
];
const batches = ctx.list(bank, { now });
assert.strictEqual(batches.length, 2);
assert.strictEqual(batches[0].ids.length, 4);
assert.deepStrictEqual(batches[0].aulas.sort(), ['Aula A', 'Aula B', 'Aula C']);
assert.strictEqual(batches[0].fromSearch, true);
assert.strictEqual(batches[1].ids.length, 1);
assert.strictEqual(batches[1].fromSearch, false);
assert(/^Hoje /.test(ctx.when(now - 10 * min, now)));
assert(/^Ontem /.test(ctx.when(now - 26 * 60 * min, now)));

assert(/question\.origin = 'busca-ia'/.test(app), 'próximas geradas pelo Buscar com IA ficam marcadas');
assert(/Geradas recentemente/.test(app) && /tagRecentBatch\(/.test(app) && /studyRecentBatch\(/.test(app));
// Tag automática na geração pelo Buscar com IA.
const def = new Function(`${extract('defaultAiStudyTagName')}; return defaultAiStudyTagName;`)();
assert.strictEqual(def(new Date(2026, 11, 5, 21, 0)), 'Busca 05/12');
assert(def(new Date(2026, 0, 9)).length <= 12, 'cabe no limite de 12 caracteres');
const tagFn = extract('tagGeneratedQuestions');
assert(/setTagOnItems\(state, created\.tagId, questionIds, true, 'qassign'\)/.test(tagFn), 'tag vai nas questões novas');
assert(/if \(!name \|\| !questionIds\.length\) return ''/.test(tagFn), 'nome apagado = sem tag');
const index = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
assert(/id="aiMaterialStudyTag"[^>]*maxlength="12"/.test(index) && /clearAiMaterialStudyTag\(\)/.test(index), 'campo de tag com opção de tirar');
console.log('recent_generation: ok');
