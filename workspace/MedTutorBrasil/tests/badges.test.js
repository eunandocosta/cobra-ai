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

// Catálogo: cada moldura tem badge com as mesmas cores, menos os Laços.
const defs = catalog.getDefinitions();
defs.forEach(def => {
  const spec = catalog.frameBadgeSpec(def);
  if (def.family === 'laco') assert.strictEqual(spec, null);
  else { assert.ok(spec, def.id); assert.deepStrictEqual(spec.colors, def.colors); }
});
assert.strictEqual(catalog.SELOS.length, 8);
catalog.SELOS.forEach(selo => assert.strictEqual(selo.mins.length, catalog.BADGE_TIERS.length));
assert.deepStrictEqual(catalog.crossedSeloBadges({ aprovado: 49 }, { aprovado: 100 }).map(item => item.tier), [0, 1]);
assert.ok(catalog.badgeSvg(catalog.seloBadgeSpec('mandou', 0)).includes('&#8203;'), 'emoji protegido do conversor de ícones');
assert.ok(catalog.badgeSvg(catalog.seloBadgeSpec('aprovado', 0), { locked: true }).includes('is-locked'));

// App: Coleção com selos, badge em cada moldura, vitrine e aviso.
const app = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
['gamificationSeloCollections', "chip('selos', 'Selos do acerto'", 'frame-option-badge', 'renderGamificationBadgeShowcase', "typeof showNewSeloBadges === 'function') showNewSeloBadges(previousState.selos, this.state.selos, anchor)", "Object.prototype.hasOwnProperty.call(award, 'celebration')", 'frame-unlock-badge'].forEach(snippet => assert.ok(app.includes(snippet), snippet));
const summary = fs.readFileSync(path.join(__dirname, '../web/session-summary.js'), 'utf8');
assert.ok(summary.includes("kind: 'session-goal'"));
assert.ok(fs.readFileSync(path.join(__dirname, '../web/material-icons.js'), 'utf8').includes('.badge-svg'));
console.log('badges ok');
