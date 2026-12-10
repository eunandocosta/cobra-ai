const assert = require('assert');
const fs = require('fs');
const path = require('path');

const webDir = path.join(__dirname, '..', 'web');
const A = require(path.join(webDir, 'avatar', 'avatar.js'));

// texto do visual: ida e volta sem perda
const fig = { b: 'C', s: '#A0663E', h: 'liso_longo', hc: '#C2452F', bd: 'cavanhaque', e: '#2E9E5B', x: 'feliz', o: 'jaleco', oc: '#F5F8FC',
  n: ['steth', 'badge'], hd: 'coroa', ey: 'glasses_B', mo: 'mask', hl: 'hangloose', hr: 'asclepio' };
const str = A.serialize(fig);
assert(str.length < 160, 'o visual cabe num texto curto');
assert(/^[a-z0-9.+_-]+$/.test(str), 'texto do visual só com ASCII');
assert.deepStrictEqual(A.parse(str), A.normalize(fig), 'parse(serialize(x)) devolve o mesmo visual');
assert.deepStrictEqual(A.parse(A.serialize(A.DEFAULT)), A.normalize(A.DEFAULT));
assert.strictEqual(A.parse(A.serialize({ ...A.DEFAULT, h: '' })).h, '', 'sem cabelo sobrevive à ida e volta');
for (const [k, list] of Object.entries(A.catalog.SLOTS)) for (const [id] of list) {
  assert(/^[a-z0-9_]*$/i.test(id), `id ${id} sem acento`);
  assert.strictEqual(A.parse(A.serialize({ ...A.DEFAULT, [k]: id }))[k], id, `${k}=${id} sobrevive à ida e volta`);
}
const old = A.parse('b-a.o-jaleco-f5f8fc.a-steth+mask+glasses_b+cap');
assert.deepStrictEqual([old.n, old.mo, old.ey, old.hd], [['steth'], 'mask', 'glasses_B', 'gorro'], 'formato antigo migra para os espaços novos');
console.log('  [PASS] Visual vira texto curto e volta igual');

// texto estranho nunca quebra e cai no padrão
const junk = A.parse('b-z.s-xyz.h-<script>.x-??.o-capa.hd-xx.hr-<b>.n-coroa+steth+steth');
assert.strictEqual(junk.b, 'A'); assert.strictEqual(junk.s, A.DEFAULT.s); assert.strictEqual(junk.h, A.DEFAULT.h);
assert.strictEqual(junk.o, 'camiseta'); assert.strictEqual(junk.hd, ''); assert.strictEqual(junk.hr, '');
assert.deepStrictEqual(junk.n, ['steth'], 'pescoço sem repetição e só peças conhecidas');
console.log('  [PASS] Texto inválido cai no padrão e não repete peças');

// loja: só a camiseta e a identidade são livres; o resto pede moedas
const noCoins = { level: 99, coinsEnabled: false };
const allKeys = [];
for (const [k, list] of Object.entries(A.catalog.SLOTS)) for (const [id] of list) allKeys.push(`${k}:${id}`);
for (const [id] of A.catalog.HAIRS) allKeys.push(`h:${id}`);
for (const [id] of A.catalog.NECK) allKeys.push(`n:${id}`);
const rich = { level: 1, coinsEnabled: true, coins: 0, owned: new Set(allKeys) };
const richNotOwned = { level: 1, coinsEnabled: true, coins: 1e6, owned: new Set() };
const e1 = A.enforceUnlocks(fig, noCoins);
assert.strictEqual(e1.o, 'camiseta', 'jaleco é da loja'); assert.strictEqual(e1.ey, '', 'óculos são da loja');
assert.deepStrictEqual([e1.hd, e1.mo, e1.hl, e1.hr, e1.n.length], ['', '', '', '', 0], 'chapéu, boca, mãos e pescoço fecham sem moedas');
assert.strictEqual(e1.h, 'liso_longo', 'cabelo básico é livre'); assert.strictEqual(e1.s, '#A0663E', 'pele é sempre livre');
assert.deepStrictEqual(A.enforceUnlocks(fig, rich), A.normalize(fig), 'comprado, tudo abre');
assert.strictEqual(A.enforceUnlocks(fig, richNotOwned).hd, '', 'saldo alto não abre peça: precisa comprar');
assert.deepStrictEqual(A.unownedIn(A.normalize(fig), richNotOwned).sort(), ['hd:coroa', 'hl:hangloose', 'hr:asclepio', 'mo:mask', 'n:badge', 'n:steth', 'o:jaleco', 'ey:glasses_B'].sort(), 'lista as peças que o aluno está só provando');
assert.deepStrictEqual(A.itemInfo('hd:coroa'), { key: 'hd:coroa', cat: 'hd', id: 'coroa', name: 'Coroa', rule: { coins: 300 }, price: 300 });
assert.strictEqual(A.itemInfo('hd:nada'), null);
const freeOutfits = A.catalog.OUTFITS.filter(([, , r]) => !r).map(([k]) => k);
assert.deepStrictEqual(freeOutfits, ['camiseta'], 'só a camiseta simples vem liberada');
const shop = [];
for (const [k, list] of Object.entries(A.catalog.SLOTS)) for (const [id, , r] of list) {
  assert(!r || !r.price, 'nada é vendido por dinheiro');
  if (!r) continue;
  shop.push(id);
  assert(r.coins > 0, `${id} tem preço em moedas`);
  assert.strictEqual(A.enforceUnlocks({ ...A.DEFAULT, [k]: id }, noCoins)[k], A.DEFAULT[k], `${id} fica fechado sem moedas`);
  assert(!A.isUnlocked(r, { level: 1, coinsEnabled: true, coins: 1e6, owned: new Set() }, `${k}:${id}`), `${id} só abre depois de comprado`);
  assert(A.isUnlocked(r, { level: 1, coinsEnabled: true, coins: 0, owned: new Set([`${k}:${id}`]) }, `${k}:${id}`), `${id} abre quando comprado`);
}
assert(shop.length >= 35, 'loja com roupas, chapéus, óculos, boca e mãos');
for (const [id] of A.catalog.NECK) assert(!A.isUnlocked(A.unlockOf('n', id), noCoins), `${id} é da loja`);
const pop = A.catalog.HAIRS.filter(([, , r]) => r && r.coins);
assert(pop.length >= 8, 'há cabelos de cultura pop pagos com moedas');
for (const [k] of pop) {
  assert.strictEqual(A.enforceUnlocks({ ...A.DEFAULT, h: k }, noCoins).h, A.DEFAULT.h, `${k} fica fechado sem moedas`);
  assert.strictEqual(A.enforceUnlocks({ ...A.DEFAULT, h: k }, rich).h, k, `${k} abre com moedas`);
}
for (const [k, , r] of A.catalog.HAIRS) if (!r) assert.strictEqual(A.enforceUnlocks({ ...A.DEFAULT, h: k }, { level: 1 }).h, k, `cabelo básico ${k || 'sem cabelo'} é livre`);
console.log('  [PASS] Só camiseta, pele, olhos e cabelo básico são livres; loja pede moedas');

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
for (const [b] of A.catalog.FACES) need.push(`head_${b}`, `neck_${b}`, `body_${b}`);
const slotLists = [...Object.values(A.catalog.SLOTS), A.catalog.NECK];
for (const list of slotLists) for (const [, , , layers] of list) for (const l of layers) for (const [b] of A.catalog.FACES) need.push(l.replace('{b}', b));
for (const [h] of A.catalog.HAIRS) if (h) need.push(`hair_${h}`);
for (const [bd] of A.catalog.BEARDS) if (bd) need.push(`beard_${bd}`);
for (const [x] of A.catalog.EXPRS) need.push(`face_${x}`);
for (const n of need) assert(meta.tiles[n], `peça ${n} existe no atlas`);
assert(fs.statSync(path.join(webDir, 'avatar', 'avatar-atlas.png')).size < 60000, 'atlas leve');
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

// Personagem obrigatório (Fernando, 2026-12-10): quem não tem cria antes de estudar.
const D = A.firstRunDecision;
assert.strictEqual(D({ uid: 'u1', cloud: 'b-a' }), 'cloud', 'tem na nuvem: só traz');
assert.strictEqual(D({ uid: 'u1', cloud: '', local: 'b-a', owner: 'u1' }), 'upload', 'criou aqui e a nuvem não recebeu: sobe sem pedir de novo');
assert.strictEqual(D({ uid: 'u1', cloud: '', local: 'b-a', owner: '' }), 'upload', 'cópia antiga sem dono sobe para a conta');
assert.strictEqual(D({ uid: 'u1', cloud: '', local: 'b-a', owner: 'u2' }), 'create', 'personagem de outra conta no aparelho não vale');
assert.strictEqual(D({ uid: 'u1', cloud: '', local: '' }), 'create', 'sem personagem em lugar nenhum: abre o editor');
assert.strictEqual(D({ uid: 'u1', cloudError: true }), 'skip', 'sem rede não trava o app');
assert.strictEqual(D({ uid: '' }), 'skip');
const avatarSrc = fs.readFileSync(path.join(webDir, 'avatar', 'avatar.js'), 'utf8');
assert(/\.set\(\{ avatar: str, avatarUpdatedAt: Date\.now\(\) \}, \{ merge: true \}\)/.test(avatarSrc), 'salva na nuvem com set+merge (update falhava sem documento)');
assert(/e\.key === 'Escape' && !\(state && state\.required\)/.test(avatarSrc), 'o obrigatório não fecha com Esc');
assert.deepStrictEqual(A.FREE_TABS, ['b', 's', 'h', 'bd', 'e', 'x', 'o'], 'na primeira vez só as abas com peças livres');
const appSrc = fs.readFileSync(path.join(webDir, 'app.js'), 'utf8');
assert(/renderActiveTabContent\(\);\s*\/\/[^\n]*\n\s*try \{ window\.MedTutorAvatar\?\.ensureCreated\?\.\(user\.uid\)/.test(appSrc), 'o app confere o personagem logo depois de liberar o acesso');
console.log('  [PASS] Personagem obrigatório: nuvem decide, sem rede não trava');
