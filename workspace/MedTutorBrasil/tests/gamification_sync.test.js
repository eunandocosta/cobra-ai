// Nível que "voltava" ao trocar de aparelho (2026-12-06): o progresso da
// nuvem substituía o do aparelho ao entrar. Simula dois aparelhos e a nuvem.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const R = require('../web/gamification-rules');

function extractObject(source, marker) {
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `não achei ${marker}`);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') { depth -= 1; if (depth === 0) return source.slice(open, i + 1); }
  }
  throw new Error('objeto sem fim');
}

const appSource = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
const gamificationLiteral = extractObject(appSource, 'const MedTutorGamification = {');

function makeCloud(initial) {
  const doc = { gamification: initial ? R.normalizeState(initial) : undefined };
  return { doc, reads: 0, writes: 0 };
}

function makeDevice(cloud, { uid = 'u1', stored = null, pending = [] } = {}) {
  const storage = new Map();
  if (stored) storage.set(`medtutor_gamification_v1_${uid}`, JSON.stringify(R.normalizeState(stored)));
  if (pending.length) storage.set(`medtutor_gamification_pending_v1_${uid}`, JSON.stringify(pending));
  const device = { online: true };
  const localStorage = {
    getItem: key => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key)
  };
  const transact = fn => {
    if (!device.online) return Promise.reject(new Error('offline'));
    cloud.reads += 1;
    return Promise.resolve(fn());
  };
  const service = {
    hasAuthenticatedCloudSession: () => device.online,
    commitGamificationEvent: (_, event) => transact(() => {
      const result = R.applyEvent(R.normalizeState(cloud.doc.gamification), event, Number(event.createdAt) || Date.now());
      if (!result.duplicate) { cloud.doc.gamification = result.state; cloud.writes += 1; }
      return result;
    }),
    commitGamificationMerge: (_, localState) => transact(() => {
      const remote = R.normalizeState(cloud.doc.gamification);
      if (!R.hasProgressBeyond(localState, remote)) return { state: remote, changed: false };
      cloud.doc.gamification = R.mergeStates(remote, localState);
      cloud.writes += 1;
      return { state: cloud.doc.gamification, changed: true };
    })
  };
  const factory = new Function('MedTutorGamificationRules', 'MedTutorFirebaseService', 'MedTutorStudyTimeTracker', 'localStorage', 'getLocalDateKey', 'recordFrameCatalogActiveDay',
    `return (${gamificationLiteral});`);
  const g = factory(R, service, { loadSession() {}, flush() {} }, localStorage, () => '2026-12-06', () => {});
  g.render = () => {};
  g.showReward = () => {};
  device.g = g;
  device.storage = storage;
  return device;
}

let seq = 0;
const quiz = () => ({ eventId: `2026-12-06:quiz:q${seq += 1}`, kind: 'quiz', difficulty: 'hard', outcome: 'correct', createdAt: Date.now() + seq * 1000 });

(async () => {
  // 1) Pura: maior valor, sem duplicar, dias de meta somados.
  const a = R.normalizeState({ totalXp: 3300, totalStudySeconds: 50, goalDays: ['2026-12-01'], recentEventIds: ['x'] });
  const b = R.normalizeState({ totalXp: 1200, totalStudySeconds: 90, goalDays: ['2026-12-02'], recentEventIds: ['y'] });
  const m = R.mergeStates(b, a);
  assert.strictEqual(m.totalXp, 3300);
  assert.strictEqual(m.totalStudySeconds, 90);
  assert.deepStrictEqual(m.goalDays, ['2026-12-01', '2026-12-02']);
  assert.deepStrictEqual(R.mergeStates(m, a), m, 'juntar de novo não muda nada');
  assert.ok(R.hasProgressBeyond(a, b));
  assert.ok(!R.hasProgressBeyond(b, m));

  // 2) Caso do Fernando: computador no nível 25 (3300 XP) que a nuvem não
  // recebeu; celular e nuvem com 1200. O computador entra: a nuvem sobe.
  const cloud = makeCloud({ totalXp: 1200 });
  const pc = makeDevice(cloud, { stored: { totalXp: 3300 } });
  await pc.g.hydrate('u1');
  assert.strictEqual(pc.g.state.totalXp, 3300, 'o computador não pode voltar para 1200');
  assert.strictEqual(cloud.doc.gamification.totalXp, 3300, 'a nuvem recebe o nível do computador');
  assert.strictEqual(R.getLevel(3300).level, 25);

  // 3) O celular que ficou para trás entra e mostra o nível 25; não empurra 1200.
  const phone = makeDevice(cloud, { stored: { totalXp: 1200 } });
  await phone.g.hydrate('u1');
  assert.strictEqual(phone.g.state.totalXp, 3300);
  assert.strictEqual(cloud.doc.gamification.totalXp, 3300);
  assert.strictEqual(cloud.writes, 1, 'o celular atrasado não grava nada');

  // 4) Ganhos feitos sem nuvem nos dois aparelhos se SOMAM depois.
  pc.online = false; phone.online = false;
  const pcEvents = [quiz(), quiz()];
  const phoneEvents = [quiz(), quiz(), quiz()];
  for (const e of pcEvents) await pc.g.award(e, { quiet: true });
  for (const e of phoneEvents) await phone.g.award(e, { quiet: true });
  const pcGain = pc.g.state.totalXp - 3300;
  const phoneGain = phone.g.state.totalXp - 3300;
  assert.ok(pcGain > 0 && phoneGain > 0);
  pc.online = true; phone.online = true;
  await pc.g.hydrate('u1');
  await phone.g.hydrate('u1');
  const cloudXp = cloud.doc.gamification.totalXp;
  assert.ok(cloudXp >= 3300 + pcGain + phoneGain - 4, `soma dos dois aparelhos (nuvem ${cloudXp})`);
  assert.strictEqual(phone.g.state.totalXp, cloudXp);
  await pc.g.refreshFromCloudIfStale(0);
  assert.strictEqual(pc.g.state.totalXp, cloudXp, 'voltar para a aba traz o nível do outro aparelho');

  // 5) Repetir a sincronização não duplica XP.
  await pc.g.hydrate('u1');
  await phone.g.hydrate('u1');
  assert.strictEqual(cloud.doc.gamification.totalXp, cloudXp);

  // 6) Logado mas com a nuvem ainda não confirmada: o evento vai para a fila.
  const cloud2 = makeCloud({ totalXp: 500 });
  const early = makeDevice(cloud2, { stored: { totalXp: 500 } });
  early.online = false;
  await early.g.hydrate('u1');
  await early.g.award(quiz(), { quiet: true });
  const earned = early.g.state.totalXp - 500;
  assert.strictEqual(JSON.parse(early.storage.get('medtutor_gamification_pending_v1_u1')).length, 1);
  early.online = true;
  await early.g.hydrate('u1');
  assert.strictEqual(cloud2.doc.gamification.totalXp, 500 + earned);
  assert.ok(!early.storage.has('medtutor_gamification_pending_v1_u1'), 'fila esvaziada');

  console.log('✅ Nível não volta ao trocar de aparelho: XP junta pelo maior valor e ganhos offline somam.');
})().catch(error => { console.error(error); process.exit(1); });
