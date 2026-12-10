const assert = require('assert');
const fs = require('fs');
const path = require('path');
const rules = require('../web/gamification-rules');
const catalog = require('../web/gamification-frames');

// Selos do acerto: contados na regra (nuvem), com sorteio preso ao evento.
let state = rules.createInitialState();
const t = Date.parse('2026-12-09T12:00:00Z');
const effects = {};
for (let i = 0; i < 40; i++) {
  const r = rules.applyEvent(state, { eventId: `2026-12-09:quiz:q${i}`, kind: 'quiz', outcome: 'correct', difficulty: 'medio', dayKey: '2026-12-09' }, t + i * 10000);
  state = r.state;
  if (r.award.celebration) effects[r.award.celebration.effect] = (effects[r.award.celebration.effect] || 0) + 1;
  assert.deepStrictEqual(r.award.selosUp, rules.selosForCelebration(r.award, r.award.celebration));
}
const celebrated = Object.values(effects).reduce((a, b) => a + b, 0);
assert.strictEqual(state.selos.aprovado, celebrated, 'todo acerto comemorado conta no Aprovado');
assert.strictEqual(state.selos.borda, effects.edge || 0);
assert.strictEqual(state.selos.brilhante, effects.rare || 0);
assert.strictEqual(state.selos.fogos, effects.fireworks || 0);
assert.ok(state.selos.triplo >= 1, '10º acerto do dia conta o ×3');

// O mesmo evento dá o mesmo selo em qualquer aparelho.
const once = () => rules.applyEvent(rules.createInitialState(), { eventId: 'x:quiz:1', kind: 'quiz', outcome: 'correct', difficulty: 'medio', dayKey: '2026-12-09' }, t).award.celebration;
assert.deepStrictEqual(once(), once());

// Erro: sem selo. Erro vencido: conta.
let r = rules.applyEvent(rules.createInitialState(), { eventId: 'e1', kind: 'quiz', outcome: 'incorrect', difficulty: 'medio', dayKey: '2026-12-09' }, t);
assert.deepStrictEqual(r.award.selosUp, []);
r = rules.applyEvent(r.state, { eventId: 'mw', kind: 'mistake-won', sourceKind: 'quiz', outcome: 'correct', difficulty: 'medio', dayKey: '2026-12-09' }, t + 1);
assert.strictEqual(r.state.selos.erro, 1);

// Meta da sessão: sem XP, um por sessão.
r = rules.applyEvent(r.state, { eventId: 'session-goal:1', kind: 'session-goal', dayKey: '2026-12-09' }, t + 2);
assert.deepStrictEqual([r.state.selos.sessao, r.award.earnedXp], [1, 0]);
assert.strictEqual(rules.applyEvent(r.state, { eventId: 'session-goal:1', kind: 'session-goal', dayKey: '2026-12-09' }, t + 3).duplicate, true);

// Nuvem: junta pelo maior valor e sobe se o aparelho estiver à frente.
assert.deepStrictEqual(rules.mergeStates({ selos: { aprovado: 5 } }, { selos: { aprovado: 3, borda: 2 } }).selos.aprovado, 5);
assert.ok(rules.hasProgressBeyond({ selos: { borda: 2 } }, { selos: { borda: 1 } }));

// Catálogo (regra de 2026-12-10): toda moldura tem badge, no estilo dela (Laços inclusive).
const defs = catalog.getDefinitions();
defs.forEach(def => {
  const spec = catalog.frameBadgeSpec(def);
  assert.ok(spec, def.id); assert.deepStrictEqual(spec.colors, def.colors);
  assert.ok(catalog.badgeSvg(spec).includes('badge-themed'), `badge no estilo da moldura: ${def.id}`);
});
assert.strictEqual(catalog.SELOS.length, 8);
catalog.SELOS.forEach(selo => assert.strictEqual(selo.mins.length, catalog.BADGE_TIERS.length));
assert.deepStrictEqual(catalog.crossedSeloBadges({ aprovado: 49 }, { aprovado: 100 }).map(item => item.tier), [0, 1]);
assert.ok(catalog.badgeSvg(catalog.seloBadgeSpec('mandou', 0)).includes('&#8203;'), 'emoji protegido do conversor de ícones');
assert.ok(catalog.badgeSvg(catalog.seloBadgeSpec('aprovado', 0), { locked: true }).includes('is-locked'));

// App: Coleção com selos, badge em cada moldura, vitrine e aviso.
const app = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
['gamificationSeloCollections', "subGroupOf", 'frame-option-badge', 'renderGamificationBadgeShowcase', "typeof showNewSeloBadges === 'function') showNewSeloBadges(previousState.selos, this.state.selos, anchor)", "Object.prototype.hasOwnProperty.call(award, 'celebration')", 'frame-unlock-badge'].forEach(snippet => assert.ok(app.includes(snippet), snippet));
const summary = fs.readFileSync(path.join(__dirname, '../web/session-summary.js'), 'utf8');
assert.ok(summary.includes("kind: 'session-goal'"));
assert.ok(fs.readFileSync(path.join(__dirname, '../web/material-icons.js'), 'utf8').includes('.badge-svg'));
console.log('badges ok');

// Coleções do domínio e selos com moldura (2026-12-10).
{
  let st = rules.createInitialState();
  let r = rules.applyEvent(st, { eventId: '2026-12-10:quiz:d1', kind: 'quiz', questionId: 'd1', outcome: 'correct', domainUp: ['porque', 'memoria', 'palpite', 'xx'] }, Date.parse('2026-12-10T12:00:00Z'));
  assert.deepStrictEqual(r.award.domainUp, ['porque', 'memoria', 'palpite']);
  r = rules.applyEvent(r.state, { eventId: '2026-12-10:quiz:d2', kind: 'quiz', questionId: 'd2', outcome: 'incorrect', domainUp: ['porque', 'palpite'] }, Date.parse('2026-12-10T12:01:00Z'));
  assert.deepStrictEqual(r.award.domainUp, ['palpite'], 'no erro só o primeiro palpite conta');
  r = rules.applyEvent(r.state, { eventId: '2026-12-10:quiz:d3', kind: 'quiz', questionId: 'd3', outcome: 'correct', fast: true, domainUp: ['porque'] }, Date.parse('2026-12-10T12:02:00Z'));
  assert.deepStrictEqual(r.award.domainUp, [], 'resposta rápida demais não conta');
  assert.strictEqual(rules.mergeStates({ domain: { porque: 4 } }, { domain: { porque: 2, memoria: 1 } }).domain.porque, 4);
  assert.ok(rules.hasProgressBeyond({ domain: { memoria: 2 } }, { domain: { memoria: 1 } }));
  const ids = catalog.getDefinitions().map(d => d.id);
  ['selo-aprovado-1', 'dominio-memoria-6', 'dominio-palpite-1', 'ecg-6'].forEach(id => assert.ok(ids.includes(id), id));
  assert.ok(catalog.evaluate(catalog.getDefinition('dominio-porque-1'), { domain: { porque: 10 } }).unlocked);
  assert.ok(!catalog.evaluate(catalog.getDefinition('selo-aprovado-1'), { selos: { aprovado: 49 } }).unlocked);
  assert.ok(catalog.buildSvg('selo-aprovado-1').includes('pf-front'), 'selo da base por cima da foto');
  assert.ok(catalog.buildSvg('momento-revanche-1').includes('🥊'), 'Revanche com luvas em emoji');
  const app2 = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
  ['function domainUpForAnswer', 'event.domainUp = domainUp', 'gamificationEvent.domainUp = domainUp', 'flashcardWrittenOk.add', 'domain: { ...(MedTutorGamification.state.domain'].forEach(snippet => assert.ok(app2.includes(snippet), snippet));
}
console.log('badges dominio ok');
