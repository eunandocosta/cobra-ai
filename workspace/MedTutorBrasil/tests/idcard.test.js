const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const catalog = require('../web/gamification-frames');

// Carteirinha (2026-12-10): 3 medalhas escolhidas, cópia pública e visão do colega.
const app = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../web/index.html'), 'utf8');
const start = app.indexOf('    // Badges por id estável.');
const end = app.indexOf('    Object.assign(window, { openIdCardBadgePicker');
assert.ok(start > 0 && end > start, 'bloco da carteirinha no app.js');

const frames = [
  { id: 'curadoria-1', family: 'curadoria', title: 'Curadoria · Bronze', colors: ['#cd7f32', '#ffd8b0', '#4a2a10'] },
  { id: 'curadoria-2', family: 'curadoria', title: 'Curadoria · Prata', colors: ['#c0c8d2', '#ffffff', '#3b4450'] },
  { id: 'laco-1', family: 'laco', title: 'Laço', colors: ['#f00', '#faa', '#300'], year: 2026, month: 10 }
];
const unlockedFrames = new Set(['curadoria-1', 'curadoria-2', 'laco-1']);
const store = {};
const writes = [];
const sandbox = {
  console, JSON, Math, Number, String, Array, Map, Set, Date, Object, setTimeout: () => 0, clearTimeout: () => {},
  window: {}, MedTutorFrameCatalog: catalog,
  escapeHtml: v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  getGamificationFrameDefinitions: () => frames,
  gamificationFrameRequirement: id => ({ unlocked: unlockedFrames.has(id) }),
  gamificationSeloCollections: () => catalog.SELOS.map(s => catalog.seloState(s.key, s.key === 'aprovado' ? 120 : 0)),
  getGamificationFrameCounts: () => ({}), gamificationFrameCountsCache: {},
  getFrameCatalogMetrics: () => ({ answered: 1234 }), readFrameCatalogProgress: () => ({}),
  localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  MedTutorGamification: { state: { totalStudySeconds: 0 } },
  MedTutorGamificationRules: { getLevel: () => ({ level: 7 }), normalizeState: s => s || {} },
  MedTutorAuthService: { currentUser: { uid: 'u1' }, userProfile: { nome: 'Ana' } },
  MedTutorFirebaseService: { hasAuthenticatedCloudSession: () => true },
  firestoreDb: { collection: () => ({ doc: uid => ({ set: async (data, opts) => { writes.push({ uid, data, opts }); } }) }) },
  document: { getElementById: () => null }
};
vm.createContext(sandbox);
vm.runInContext(app.slice(start, end) + "\nconst __plain = v => JSON.parse(JSON.stringify(v));" + '\nthis.api = { gamificationBadgeFromId, gamificationUnlockedBadges, gamificationTopBadges, idCardShownBadges, readIdCardChosenIds, syncIdCardPublic, idCardPeriodLabel, idCardBadgeRowHtml };', sandbox);
const raw = sandbox.api;
const plain = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const api = Object.fromEntries(Object.entries(raw).map(([k, fn]) => [k, (...a) => { const r = fn(...a); return r && typeof r.then === 'function' ? r : (typeof r === 'string' ? r : plain(r)); }]));

(async () => {
  // Ids estáveis: tudo é refeito pelo catálogo; id estranho não vira nada.
  assert.strictEqual(api.gamificationBadgeFromId('selo:aprovado:1').tier, 'Prata');
  assert.strictEqual(api.gamificationBadgeFromId('frame:curadoria-2').title, 'Curadoria');
  assert.ok(api.gamificationBadgeFromId('frame:laco-1'), 'laço tem badge (regra de 2026-12-10)');
  assert.strictEqual(api.gamificationBadgeFromId('selo:aprovado:9'), null);
  assert.strictEqual(api.gamificationBadgeFromId('frame:<img src=x>'), null);
  assert.strictEqual(api.gamificationBadgeFromId({}), null);

  // Ganhos: Aprovado com 120 tem Bronze e Prata; Curadoria 1 e 2; o Laço também tem badge.
  const ids = api.gamificationUnlockedBadges({}).map(i => i.id);
  assert.deepStrictEqual(ids, ['selo:aprovado:1', 'selo:aprovado:0', 'frame:curadoria-2', 'frame:curadoria-1', 'frame:laco-1']);
  // Sem escolha: as mais altas, uma por coleção.
  let shown = api.idCardShownBadges({});
  assert.strictEqual(shown.chosen, false);
  assert.deepStrictEqual(shown.list.map(i => i.id).sort(), ['frame:curadoria-2', 'frame:laco-1', 'selo:aprovado:1']);

  // Escolhidas na nuvem valem antes do aparelho; badge que não é mais da pessoa some.
  store.medtutor_idcard_badges_v1_u1 = JSON.stringify(['selo:aprovado:0']);
  assert.deepStrictEqual(api.readIdCardChosenIds(), ['selo:aprovado:0']);
  sandbox.MedTutorAuthService.userProfile.carteirinha = { escolhidas: true, badges: ['frame:curadoria-1', 'selo:fogos:0', 'selo:aprovado:0', 'x'] };
  shown = api.idCardShownBadges({});
  assert.strictEqual(shown.chosen, true);
  assert.deepStrictEqual(shown.list.map(i => i.id), ['frame:curadoria-1', 'selo:aprovado:0']);

  // Cópia pública: só ids, questões e nível; não grava de novo sem mudança.
  assert.strictEqual(await api.syncIdCardPublic(false), true);
  assert.strictEqual(writes.length, 1);
  const sent = writes[0].data.carteirinha;
  assert.deepStrictEqual([sent.badges, sent.escolhidas, sent.questoes, sent.nivel], [['frame:curadoria-1', 'selo:aprovado:0'], true, 1234, 7]);
  assert.deepStrictEqual(Object.keys(writes[0].data), ['carteirinha']);
  assert.strictEqual(writes[0].opts.merge, true);
  assert.strictEqual(await api.syncIdCardPublic(false), false);
  assert.strictEqual(writes.length, 1);

  // Período e linha de medalhas com vaga vazia.
  assert.strictEqual(api.idCardPeriodLabel('5'), '5º período');
  assert.strictEqual(api.idCardPeriodLabel('9º Semestre (Internato)'), '9º Semestre (Internato)');
  assert.strictEqual(api.idCardPeriodLabel(''), '—');
  const row = api.idCardBadgeRowHtml(shown.list, { editable: true });
  assert.strictEqual((row.match(/idcard-medal/g) || []).length, 3);
  assert.ok(row.includes('Escolher'));

  // Telas: carteirinha no Perfil, escolha das medalhas e visão do colega.
  ['id="gamificationIdCard"', 'id="idCardFaculdade"', 'id="idCardPeriodo"', 'id="idCardQuestoes"', 'id="idCardLevel"', 'id="idCardPickerModal"', 'id="idCardViewerModal"', 'openIdCardAvatarEditor()']
    .forEach(snippet => assert.ok(html.includes(snippet), snippet));
  assert.ok(app.includes('data-idcard-uid'), 'nome na Turma abre a carteirinha');
  console.log('idcard ok');
})().catch(error => { console.error(error); process.exit(1); });
