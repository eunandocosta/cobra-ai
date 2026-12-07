const assert = require('assert');
const fs = require('fs');
const path = require('path');

const webDir = path.join(__dirname, '..', 'web');
const A = require(path.join(webDir, 'avatar', 'avatar.js'));

// texto do visual: ida e volta sem perda
const fig = { b: 'C', s: '#A0663E', h: 'liso_longo', hc: '#C2452F', bd: 'cavanhaque', e: '#2E9E5B', x: 'feliz', o: 'jaleco', oc: '#F5F8FC', a: ['steth', 'badge', 'glasses_B'] };
const str = A.serialize(fig);
assert(str.length < 120, 'o visual cabe num texto curto');
assert.deepStrictEqual(A.parse(str), A.normalize(fig), 'parse(serialize(x)) devolve o mesmo visual');
assert.deepStrictEqual(A.parse(A.serialize(A.DEFAULT)), A.normalize(A.DEFAULT));
assert.strictEqual(A.parse(A.serialize({ ...A.DEFAULT, h: '' })).h, '', 'sem cabelo sobrevive à ida e volta');
console.log('  [PASS] Visual vira texto curto e volta igual');

// texto estranho nunca quebra e cai no padrão
const junk = A.parse('b-z.s-xyz.h-<script>.x-??.o-capa.a-coroa+mask+mask');
assert.strictEqual(junk.b, 'A'); assert.strictEqual(junk.s, A.DEFAULT.s); assert.strictEqual(junk.h, A.DEFAULT.h);
assert.strictEqual(junk.o, 'camiseta'); assert.deepStrictEqual(junk.a, ['mask']);
assert.deepStrictEqual(A.normalize({ a: ['glasses_A', 'glasses_C'] }).a, ['glasses_A'], 'só um par de óculos');
console.log('  [PASS] Texto inválido cai no padrão e não repete peças');

// desbloqueio por nível; moedas só quando existirem
const lvl1 = { level: 1, coinsEnabled: false };
const e1 = A.enforceUnlocks(fig, lvl1);
assert.strictEqual(e1.o, 'camiseta', 'jaleco exige nível'); assert.deepStrictEqual(e1.a, ['glasses_B'], 'óculos são livres');
assert.strictEqual(e1.h, 'liso_longo', 'cabelo é sempre livre'); assert.strictEqual(e1.s, '#A0663E', 'pele é sempre livre');
const e10 = A.enforceUnlocks(fig, { level: 10 });
assert.strictEqual(e10.o, 'jaleco'); assert.deepStrictEqual(e10.a, ['steth', 'badge', 'glasses_B']);
assert(!A.isUnlocked(A.unlockOf('a', 'cap'), { level: 99, coins: 999 }), 'sem moedas no app, peça paga fica fechada');
assert(A.isUnlocked(A.unlockOf('a', 'cap'), { level: 1, coinsEnabled: true, coins: 80 }));
for (const [, , r] of [...A.catalog.OUTFITS, ...A.catalog.ACCESSORIES]) assert(!r || !r.price, 'nada é vendido por dinheiro');
const pop = A.catalog.HAIRS.filter(([, , r]) => r && r.coins);
assert(pop.length >= 8, 'há cabelos de cultura pop pagos com moedas');
for (const [k] of pop) {
  assert.strictEqual(A.enforceUnlocks({ ...A.DEFAULT, h: k }, { level: 99 }).h, A.DEFAULT.h, `${k} fica fechado sem moedas`);
  assert.strictEqual(A.enforceUnlocks({ ...A.DEFAULT, h: k }, { level: 1, coinsEnabled: true, coins: 999 }).h, k, `${k} abre com moedas`);
}
for (const [k, , r] of A.catalog.HAIRS) if (!r) assert.strictEqual(A.enforceUnlocks({ ...A.DEFAULT, h: k }, { level: 1 }).h, k, `cabelo básico ${k || 'sem cabelo'} é livre`);
console.log('  [PASS] Peças médicas abrem por nível; identidade é livre; cabelos pop pedem moedas');

// tons
const t = A.tones5('#5BB8F0');
assert.strictEqual(t.length, 5);
const lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
for (let i = 1; i < 5; i++) assert(lum(t[i]) >= lum(t[i - 1]), 'tons vão do escuro ao claro');
assert.strictEqual(A.skinRamp('#E8A877').length, 4);
console.log('  [PASS] Rampas de cor ordenadas');

// atlas tem todas as peças do catálogo
const meta = JSON.parse(fs.readFileSync(path.join(webDir, 'avatar', 'avatar-atlas.json'), 'utf8'));
const need = [];
for (const [b] of A.catalog.FACES) need.push(`head_${b}`, `neck_${b}`, `body_${b}`, `coat_${b}`, `scrubv_${b}`);
for (const [h] of A.catalog.HAIRS) if (h) need.push(`hair_${h}`);
for (const [bd] of A.catalog.BEARDS) if (bd) need.push(`beard_${bd}`);
for (const [x] of A.catalog.EXPRS) need.push(`face_${x}`);
for (const [a] of A.catalog.ACCESSORIES) need.push(a);
for (const n of need) assert(meta.tiles[n], `peça ${n} existe no atlas`);
assert(fs.statSync(path.join(webDir, 'avatar', 'avatar-atlas.png')).size < 40000, 'atlas leve');
console.log('  [PASS] Atlas tem todas as peças do catálogo');

// ligado no app
const index = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(webDir, 'service-worker.js'), 'utf8');
const m = index.match(/\/avatar\/avatar\.js\?v=([\w-]+)/);
assert(m && index.includes(`/avatar/avatar.css?v=${m[1]}`) && sw.includes(`/avatar/avatar.js?v=${m[1]}`), 'avatar carregado com versão no index e no SW');
assert(/MedTutorAvatar\.openEditor\(\)[\s\S]{0,200}Meu personagem/.test(index), 'item "Meu personagem" no menu do perfil');
const css = fs.readFileSync(path.join(webDir, 'avatar', 'avatar.css'), 'utf8');
assert(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css), 'editor usa só tokens de cor');
console.log('  [PASS] Editor ligado ao menu do perfil');
