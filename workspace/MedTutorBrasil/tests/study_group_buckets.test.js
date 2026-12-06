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
new Function('ctx', 'normalizeStudyComparisonText', `var studyGroupBucketMemo = new WeakMap();
${extract('studyGroupBucketOf')}\n${extract('listStudyGroupBuckets')}\n${extract('orderStudyGroupQuestions')}\nctx.list = listStudyGroupBuckets; ctx.order = orderStudyGroupQuestions;`)(ctx, normalizeStudyComparisonText);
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
// Mesma questão com a aula renomeada não reaproveita a chave antiga.
const moved = { id: 9, slideName: 'Aula A' };
assert.strictEqual(ctx.list([moved])[0].key, 'aula a');
moved.slideName = 'Aula Z';
assert.strictEqual(ctx.list([moved])[0].key, 'aula z');
// getFilteredQuestions guarda o grupo só até o fim da tarefa (várias chamadas na mesma tela).
const gf = extract('getFilteredQuestions');
assert(/studyGroupFilterCache/.test(gf) && /setTimeout\(\(\) => \{ studyGroupFilterCache = null; \}, 0\)/.test(gf) && /result\.slice\(\)/.test(gf), 'cache por passada de desenho');
console.log('study_group_buckets: ok');
// Abrir tag mostra carregamento antes do trabalho pesado.
const toggle = extract('toggleStudyTagGroup');
assert(/showStudyGroupLoading\(tagId\)/.test(toggle) && /requestAnimationFrame/.test(toggle) && /hideStudyGroupLoading\(\)/.test(toggle), 'carregamento ao abrir tag');
assert(/data-tag-id="\$\{tag\.id\}"/.test(app), 'chip identificável para girar');
const css = fs.readFileSync(path.join(__dirname, '..', 'web', 'design-system.css'), 'utf8');
assert(/\.study-group-skeleton/.test(css) && /is-study-group-loading #quizDeck/.test(css), 'esqueleto e deck escondido');
const bucketToggle = extract('toggleStudyGroupBucket');
assert(/requestAnimationFrame/.test(bucketToggle) && /showStudyDeckSkeleton\(\)/.test(bucketToggle) && !/renderSlideSelectors\(\)/.test(bucketToggle), 'troca de matéria com carregamento e sem redesenhar seletores');
assert(/data-bucket="\$\{escapeHtml\(key\)\}"/.test(app));
// Faixa do grupo enxuta: chips numa linha + menu com todas as matérias.
assert(/study-group-chip-strip/.test(app) && /study-group-menu/.test(app) && /toggleStudyGroupFilterList\(event\)/.test(app), 'mescla chips + menu');
assert(!/questão\(ões\) marcada\(s\)` : ''\]\.filter\(Boolean\)\.join\(' \+ '\);\n        html = `<span class="study-group-active">/.test(app), 'contagem só uma vez');
// Apelidos de disciplina com cache: mesmo resultado, uma regex por nome.
const alias = new Function('normalizeStudyComparisonText', `${extract('getCurriculumSubjectAliases')}\n${extract('isSameCurriculumSubject')}\nreturn { get: getCurriculumSubjectAliases, same: isSameCurriculumSubject };`)(v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim());
const name = 'M009 Mecanismos de Agressão e Defesa (Imunologia)';
assert.deepStrictEqual(alias.get(name), alias.get(name));
assert(alias.get(name).includes('mecanismos de agressao e defesa imunologia') || alias.get(name).length >= 2);
const first = alias.get(name); first.push('x');
assert(!alias.get(name).includes('x'), 'cópia protegida');
assert.strictEqual(alias.same(name, 'Imunologia'), true);
assert.strictEqual(alias.same(name, 'Imunologia'), true);
assert.strictEqual(alias.same(name, 'Dermatologia'), false);
console.log('study_group_buckets (carregamento): ok');
