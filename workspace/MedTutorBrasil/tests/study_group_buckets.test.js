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
const normalizeStudyComparisonText = v => String(v || '').toLowerCase().trim();
const ctx = {};
new Function('ctx', 'normalizeStudyComparisonText', `${extract('studyGroupBucketOf')}\n${extract('listStudyGroupBuckets')}\n${extract('orderStudyGroupQuestions')}\nctx.list = listStudyGroupBuckets; ctx.order = orderStudyGroupQuestions;`)(ctx, normalizeStudyComparisonText);
const qs = [
  { id: 1, slideName: 'Aula A', subject: 'Dermato' },
  { id: 2, slideName: 'Aula B', subject: 'Cardio' },
  { id: 3, slideName: 'Aula A', subject: 'Dermato' },
  { id: 4, slideName: 'Aula B', subject: 'Cardio' },
  { id: 5, slideName: 'Aula C', subject: 'Cardio' }
];
const buckets = ctx.list(qs);
assert.deepStrictEqual(buckets.map(b => [b.label, b.count]), [['Aula A', 2], ['Aula B', 2], ['Aula C', 1]]);
assert.deepStrictEqual(ctx.order(qs, {}).map(q => q.id), [1, 3, 2, 4, 5], 'blocos por matéria, ordem interna mantida');
assert.deepStrictEqual(ctx.order(qs, { only: new Set(['aula b']) }).map(q => q.id), [2, 4], 'filtro de uma matéria');
assert.deepStrictEqual(ctx.order(qs, { only: new Set(['aula c', 'aula a']) }).map(q => q.id), [1, 3, 5], 'filtro de várias matérias');
assert.deepStrictEqual(ctx.order(qs, { only: new Set() }).length, 5, 'conjunto vazio = todas');
assert(/toggleStudyGroupBucket\(/.test(app) && /study-group-filter-chip/.test(app), 'faixa de matérias no grupo');
console.log('study_group_buckets: ok');
