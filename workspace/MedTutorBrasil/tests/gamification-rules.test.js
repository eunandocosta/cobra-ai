const assert = require('assert');
const rules = require('../web/gamification-rules');

function run() {
  assert.strictEqual(rules.baseXp({ kind: 'flashcard', difficulty: 'Fácil', reviewStatus: 'today' }), 4);
  assert.strictEqual(rules.baseXp({ kind: 'flashcard', difficulty: 'intermediario', reviewStatus: 'today' }), 5);
  assert.strictEqual(rules.baseXp({ kind: 'flashcard', difficulty: 'avancado', reviewStatus: 'overdue' }), 4);
  assert.strictEqual(rules.baseXp({ kind: 'quiz', difficulty: 'avancado' }), 10);
  assert.strictEqual(rules.QUIZ_MISTAKE_PENALTY_XP, undefined, 'errar não tira XP');
  for (const [count, multiplier] of [[0, 1], [9, 1], [10, 1.1], [19, 1.1], [20, 1.2], [30, 1.3], [40, 1.5], [79, 1.5], [80, 2]]) {
    assert.strictEqual(rules.getDailyQuizXpMultiplier(count), multiplier, `multiplicador após ${count} questões`);
  }
  // Regra A (Fernando, 2026-12-06): exercício vale mais que flashcard.
  for (const difficulty of ['easy', 'medium', 'hard']) {
    const flashcard = rules.baseXp({ kind: 'flashcard', difficulty, reviewStatus: 'today' });
    assert.ok(rules.baseXp({ kind: 'quiz', difficulty }) > flashcard, `Quiz deve render mais que flashcard (${difficulty})`);
  }

  const levelOne = rules.getLevel(0);
  const levelTwo = rules.getLevel(80);
  const levelFifteen = rules.getLevel(1724);
  const levelSixteen = rules.getLevel(1725);
  assert.deepStrictEqual([levelOne.level, levelOne.xpToNextLevel], [1, 80]);
  assert.deepStrictEqual([levelTwo.level, levelTwo.xpIntoLevel, levelTwo.xpToNextLevel], [2, 0, 85]);
  assert.deepStrictEqual([levelFifteen.level, levelFifteen.xpIntoLevel, levelFifteen.xpToNextLevel], [15, 149, 150]);
  assert.deepStrictEqual([levelSixteen.level, levelSixteen.xpIntoLevel, levelSixteen.xpToNextLevel], [16, 0, 155]);

  // Curva nova (2026-12-08): igual até o 40; depois cresce de 15% a 5,75% por nível, sem salto.
  assert.deepStrictEqual([rules.xpRequiredForNextLevel(15), rules.xpRequiredForNextLevel(16), rules.xpRequiredForNextLevel(39)], [150, 155, 270]);
  assert.strictEqual(rules.getLevel(6825).level, 40, 'o 40 continua com 6.825 XP');
  assert.strictEqual(rules.xpRequiredForNextLevel(40), 311);
  for (let n = 40; n < 200; n += 1) {
    const ratio = rules.xpRequiredForNextLevel(n) / rules.xpRequiredForNextLevel(n - 1);
    assert.ok(ratio > 1 && ratio <= 1.152, `nível ${n} deve custar mais, sem salto (${ratio})`);
  }
  let toHundred = 0;
  for (let n = 1; n < 100; n += 1) toHundred += rules.xpRequiredForNextLevel(n);
  assert.ok(toHundred > 1350000 && toHundred < 1500000, `100 em ~1 ano com ~4.000 XP/dia (${toHundred})`);
  // Ninguém desce: quem passou do 40 na curva antiga fica no mesmo nível e com a barra na mesma fração.
  const legacy = { totalXp: 32175 + 290 }; // nível 100 na curva antiga, metade da barra (580)
  const migrated = rules.normalizeState(legacy);
  const migratedLevel = rules.getLevel(migrated);
  assert.strictEqual(migratedLevel.level, 100);
  assert.ok(Math.abs(migratedLevel.xpIntoLevel / migratedLevel.xpToNextLevel - 0.5) < 0.01);
  assert.strictEqual(migratedLevel.totalXp, 32465, 'o XP total não muda');
  assert.strictEqual(rules.normalizeState({ totalXp: 3300 }).levelShift, 0, 'abaixo do 40 nada muda');
  assert.strictEqual(rules.normalizeState(migrated).levelShift, migrated.levelShift, 'a migração roda uma vez só');
  assert.strictEqual(rules.mergeStates(migrated, rules.normalizeState({ totalXp: 30000 })).levelShift, migrated.levelShift, 'na junção vale o maior ajuste');
  assert.ok(rules.hasProgressBeyond(migrated, { totalXp: 32465, levelCurve: 2, levelShift: 0 }), 'o ajuste sobe para a nuvem');
  const afterGain = rules.applyEvent(migrated, { eventId: 'curva:1', kind: 'quiz', difficulty: 'medium', outcome: 'correct', dayKey: '2026-12-08' }, Date.parse('2026-12-08T12:00:00Z'));
  assert.strictEqual(afterGain.award.level, 100, 'XP novo sobe a partir do nível mantido');

  let state = rules.createInitialState();
  assert.strictEqual(state.totalStudySeconds, 0);
  let timeResult = rules.applyStudyTimeProgress(state, 'session-study-001', 35, 1000);
  state = timeResult.state;
  assert.strictEqual(timeResult.deltaSeconds, 35);
  assert.strictEqual(state.totalStudySeconds, 35);
  timeResult = rules.applyStudyTimeProgress(state, 'session-study-001', 35, 2000);
  assert.strictEqual(timeResult.duplicate, true);
  assert.strictEqual(state.totalStudySeconds, 35);
  timeResult = rules.applyStudyTimeProgress(state, 'session-study-001', 80, 3000);
  assert.strictEqual(timeResult.deltaSeconds, 45);
  state = timeResult.state;
  timeResult = rules.applyStudyTimeProgress(state, 'session-study-002', 20, 4000);
  assert.strictEqual(timeResult.deltaSeconds, 20);
  state = timeResult.state;
  assert.strictEqual(state.totalStudySeconds, 100);
  assert.strictEqual(rules.applyStudyTimeProgress(state, 'invalid', 100, 5000).deltaSeconds, 0);

  state = rules.createInitialState();
  let outcome;
  const expected = ['c1', 'c2'];
  outcome = rules.applyEvent(state, {
    eventId: 'day-fc-c1', dayKey: '2026-10-02', kind: 'flashcard', difficulty: 'easy', reviewStatus: 'today',
    deck: { subjectKey: 'm009', bucket: 'today', cardId: 'c1', expectedCardIds: expected }
  }, 1_000_000);
  state = outcome.state;
  assert.strictEqual(outcome.award.deckBonus, 0);
  outcome = rules.applyEvent(state, {
    eventId: 'day-fc-c2', dayKey: '2026-10-02', kind: 'flashcard', difficulty: 'medium', reviewStatus: 'today',
    deck: { subjectKey: 'm009', bucket: 'today', cardId: 'c2', expectedCardIds: expected }
  }, 1_001_000);
  state = outcome.state;
  assert.strictEqual(outcome.award.deckBonus, 8);
  assert.strictEqual(outcome.award.deckCompleted, true);
  const duplicate = rules.applyEvent(state, {
    eventId: 'day-fc-c2', dayKey: '2026-10-02', kind: 'flashcard', difficulty: 'medium', reviewStatus: 'today',
    deck: { subjectKey: 'm009', bucket: 'today', cardId: 'c2', expectedCardIds: expected }
  }, 1_002_000);
  assert.strictEqual(duplicate.duplicate, true);
  assert.strictEqual(duplicate.state.totalXp, state.totalXp);

  state = rules.createInitialState();
  const comboResults = [];
  for (let index = 0; index < 30; index += 1) {
    outcome = rules.applyEvent(state, { eventId: `combo-${index}`, dayKey: '2026-10-02', kind: 'quiz', difficulty: 'easy' }, 2_000_000 + index * 1_000);
    state = outcome.state;
    comboResults.push(outcome.award);
  }
  // Multiplicador da sequência (2026-12-07): 3 ×1,5; 5 ×1,75; 10+ ×2. Sem bônus fixo.
  assert.deepStrictEqual(comboResults.slice(0, 11).map(a => a.comboMultiplier), [1, 1, 1.5, 1.5, 1.75, 1.75, 1.75, 1.75, 1.75, 2, 2]);
  assert.ok(comboResults.every(a => a.comboBonus === 0), 'bônus fixo dos degraus saiu');
  assert.deepStrictEqual(comboResults.map((a, i) => a.multiplierUp ? i + 1 : null).filter(Boolean), [3, 5, 10], 'animação ao subir de multiplicador');
  // A cada 10 acertos no dia: ×3 (vale o maior, não soma com a sequência).
  assert.deepStrictEqual(comboResults.map((a, i) => a.jackpot ? i + 1 : null).filter(Boolean), [10, 20, 30]);
  assert.deepStrictEqual(comboResults.map(a => a.streakMultiplier).slice(8, 12), [1.75, 3, 2, 2]);
  // Quiz fácil vale 5: 3º acerto 5×1,5 = 8 (7,5 arredondado); 10º 5×1,1 (dia) ×3 = 17.
  assert.strictEqual(comboResults[2].earnedXp, 8);
  assert.strictEqual(comboResults[9].earnedXp, Math.round(5 * 1.1 * 3));
  assert.strictEqual(comboResults[10].earnedXp, Math.round(5 * 1.1 * 2));
  assert.strictEqual(state.correctToday, 30);

  // A sequência atravessa o dia e pausas longas: só o erro zera (2026-12-07).
  outcome = rules.applyEvent(state, { eventId: 'new-day', dayKey: '2026-10-03', kind: 'quiz', difficulty: 'easy' }, 2_000_000 + 3 * 86_400_000);
  assert.strictEqual(outcome.award.combo, 31, 'sequência continua no dia seguinte');
  assert.strictEqual(outcome.award.comboBonus, 0);
  const afterNewDay = outcome.state;
  const wrong = rules.applyEvent(afterNewDay, { eventId: 'wrong-after-pause', dayKey: '2026-10-03', kind: 'quiz', difficulty: 'easy', outcome: 'incorrect' }, 2_000_000 + 3 * 86_400_000 + 1_000);
  assert.strictEqual(wrong.state.combo, 0, 'erro zera a sequência');
  // Dois aparelhos: vale a sequência do que respondeu por último.
  const otherDevice = rules.normalizeState({ ...afterNewDay, combo: 4, lastActivityAt: 1 });
  assert.strictEqual(rules.mergeStates(otherDevice, afterNewDay).combo, 31);
  assert.strictEqual(rules.mergeStates(afterNewDay, wrong.state).combo, 0);
  assert.strictEqual(outcome.state.correctToday, 1, 'contagem de acertos do dia recomeça');
  assert.strictEqual(outcome.award.streakMultiplier, 2, 'sequência de 31 segue ×2 no dia seguinte');

  state = rules.normalizeState({
    totalXp: 100,
    quizQuestionsDay: '2026-10-03',
    quizQuestionsAnsweredToday: 19
  });
  outcome = rules.applyEvent(state, {
    eventId: 'quiz-threshold-20', dayKey: '2026-10-03', kind: 'quiz', difficulty: 'hard', outcome: 'correct'
  }, 2_100_000);
  assert.strictEqual(outcome.award.quizQuestionsAnsweredToday, 20);
  assert.strictEqual(outcome.award.xpMultiplier, 1.2);
  assert.strictEqual(outcome.award.earnedXp, 12, '10 XP × 1,2 = 12 XP inteiros');
  assert.strictEqual(Number.isInteger(outcome.award.earnedXp), true, 'XP nunca pode conter casas decimais');
  const duplicateThreshold = rules.applyEvent(outcome.state, {
    eventId: 'quiz-threshold-20', dayKey: '2026-10-03', kind: 'quiz', difficulty: 'hard', outcome: 'correct'
  }, 2_101_000);
  assert.strictEqual(duplicateThreshold.state.quizQuestionsAnsweredToday, 20, 'evento repetido não pode contar duas vezes');

  const nextDayQuiz = rules.applyEvent(outcome.state, {
    eventId: 'quiz-new-day', dayKey: '2026-10-04', kind: 'quiz', difficulty: 'hard', outcome: 'correct'
  }, 2_102_000);
  assert.strictEqual(nextDayQuiz.award.quizQuestionsAnsweredToday, 1, 'a contagem diária deve reiniciar no dia seguinte');
  assert.strictEqual(nextDayQuiz.award.xpMultiplier, 1);

  // Errar: 0 XP, zera o combo e nunca tira XP já ganho.
  state = rules.createInitialState();
  state.totalXp = 20;
  for (const [index, kind] of [[0, 'quiz'], [1, 'flashcard']]) {
    outcome = rules.applyEvent(state, { eventId: `ok-${index}`, dayKey: '2026-10-03', kind, difficulty: 'easy', outcome: 'correct' }, 3_000_000 + index * 1_000);
    state = outcome.state;
  }
  assert.strictEqual(state.combo, 2);
  const xpBeforeMistake = state.totalXp;
  outcome = rules.applyEvent(state, { eventId: 'wrong-fc', dayKey: '2026-10-03', kind: 'flashcard', difficulty: 'hard', outcome: 'incorrect' }, 3_002_000);
  assert.strictEqual(outcome.award.earnedXp, 0, 'Repetir no flashcard não rende XP');
  assert.strictEqual(outcome.state.combo, 0, 'erro no flashcard zera o combo');
  assert.strictEqual(outcome.state.totalXp, xpBeforeMistake, 'erro não tira XP');
  state = outcome.state;
  outcome = rules.applyEvent(state, { eventId: 'wrong-quiz', dayKey: '2026-10-03', kind: 'quiz', difficulty: 'hard', outcome: 'incorrect' }, 3_003_000);
  assert.strictEqual(outcome.award.earnedXp, 0);
  assert.strictEqual(outcome.award.outcome, 'incorrect');
  assert.strictEqual(outcome.state.totalXp, xpBeforeMistake);
  state = outcome.state;

  // Menos de 3 s: sem XP e o combo fica onde estava.
  outcome = rules.applyEvent(state, { eventId: 'ok-a', dayKey: '2026-10-03', kind: 'quiz', difficulty: 'easy', outcome: 'correct' }, 3_004_000);
  state = outcome.state;
  outcome = rules.applyEvent(state, { eventId: 'fast-1', dayKey: '2026-10-03', kind: 'quiz', difficulty: 'hard', outcome: 'correct', fast: true }, 3_005_000);
  assert.strictEqual(outcome.award.earnedXp, 0, 'resposta rápida demais não rende XP');
  assert.strictEqual(outcome.award.fast, true);
  assert.strictEqual(outcome.state.combo, 1, 'resposta rápida não sobe o combo');
  state = outcome.state;

  // Erro vencido: dobro da questão, conta no combo, um por erro.
  outcome = rules.applyEvent(state, { eventId: 'won-q1', dayKey: '2026-10-03', kind: 'mistake-won', sourceKind: 'quiz', difficulty: 'medium', outcome: 'correct' }, 3_006_000);
  assert.strictEqual(outcome.award.base, 14, 'quiz médio vale 7, vencido vale 14');
  assert.strictEqual(outcome.award.mistakeWon, true);
  assert.strictEqual(outcome.state.combo, 2);
  state = outcome.state;
  assert.strictEqual(rules.applyEvent(state, { eventId: 'won-q1', dayKey: '2026-10-03', kind: 'mistake-won', sourceKind: 'quiz', difficulty: 'medium' }, 3_007_000).duplicate, true);
  assert.strictEqual(rules.baseXp({ kind: 'mistake-won', sourceKind: 'flashcard', difficulty: 'easy' }), 8);

  // Escrita: XP fixo, não mexe no combo nem na contagem do quiz.
  const answeredBefore = state.quizQuestionsAnsweredToday;
  outcome = rules.applyEvent(state, { eventId: 'write-1', dayKey: '2026-10-03', kind: 'writing' }, 3_008_000);
  assert.strictEqual(outcome.award.earnedXp, rules.WRITING_XP);
  assert.strictEqual(outcome.state.combo, 2);
  assert.strictEqual(outcome.state.quizQuestionsAnsweredToday, answeredBefore);
  assert.strictEqual(rules.countWords('No pênfigo o anticorpo ataca a desmogleína fixa'), 8);
  assert.strictEqual(rules.countWords('a b c - -'), 3);

  // Sequência de dias com meta batida. Congelamentos: +1 no 1º dia da
  // sequência e +1 a cada 3 dias de meta (4º, 7º...), acumulando.
  const streakOf = (days, today) => rules.computeGoalStreak(days, today);
  let streakInfo = streakOf(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'], '2026-12-06');
  assert.deepStrictEqual([streakInfo.streak, streakInfo.todayDone], [5, false], 'hoje ainda sem meta não quebra a sequência');
  assert.strictEqual(streakInfo.week.map(day => day.status[0]).join(''), 'mdddddt');
  assert.deepStrictEqual([streakInfo.protectorsLeft, streakInfo.daysToNextProtector], [2, 2], 'dias 1 e 4 deram congelamento; o 7º vem em 2 dias');
  assert.deepStrictEqual([streakOf(['2026-12-01'], '2026-12-01').protectorsLeft, streakOf(['2026-12-01'], '2026-12-01').daysToNextProtector], [1, 3], 'primeiro dia já dá 1');
  assert.deepStrictEqual([streakOf([], '2026-12-01').protectorsLeft, streakOf([], '2026-12-01').daysToNextProtector], [0, 1], 'sem sequência: o próximo vem ao bater a meta');
  assert.strictEqual(streakOf(['2026-12-01', '2026-12-02', '2026-12-03'], '2026-12-03').daysToNextProtector, 1, 'depois de 3 dias, o próximo é amanhã');
  streakInfo = streakOf(['2026-12-01', '2026-12-02', '2026-12-04', '2026-12-05', '2026-12-06'], '2026-12-06');
  assert.deepStrictEqual([streakInfo.streak, streakInfo.protectedDays], [5, ['2026-12-03']], 'um dia perdido é congelado');
  assert.deepStrictEqual([streakInfo.protectorsLeft, streakInfo.daysToNextProtector], [1, 2], 'gastou 1, ganhou o do 4º dia de meta (o dia congelado não conta)');
  streakInfo = streakOf(['2026-12-01', '2026-12-04', '2026-12-05'], '2026-12-06');
  assert.deepStrictEqual([streakInfo.streak, streakInfo.protectedDays, streakInfo.total, streakInfo.protectorsLeft], [2, [], 3, 1], 'dois dias sem meta com 1 congelamento quebram; a nova sequência ganha 1 no 1º dia');
  const longRun = Array.from({ length: 10 }, (_, i) => `2026-11-${String(10 + i).padStart(2, '0')}`);
  streakInfo = streakOf([...longRun, '2026-11-22'], '2026-11-22');
  assert.deepStrictEqual([streakInfo.streak, streakInfo.protectedDays, streakInfo.protectorsLeft], [11, ['2026-11-20', '2026-11-21'], 2], 'acumula sem teto: 4 ganhos, 2 gastos');
  assert.strictEqual(streakOf(['2026-11-27', '2026-11-28', '2026-11-30', '2026-12-01'], '2026-12-01').streak, 4, 'falta coberta entre semanas');
  assert.strictEqual(streakOf([], '2026-12-06').streak, 0);
  state = rules.createInitialState();
  outcome = rules.applyEvent(state, { eventId: '2026-12-06:goal-day', dayKey: '2026-12-06', kind: 'goal-day' }, 4_000_000);
  assert.deepStrictEqual([outcome.award.earnedXp, outcome.state.goalDays, outcome.state.combo], [20, ['2026-12-06'], 0], 'meta batida registra o dia e vale +20 XP');
  outcome = rules.applyEvent(rules.createInitialState(), { eventId: 'medal:q1:2', kind: 'medal', medal: 2 });
  assert.strictEqual(outcome.award.earnedXp, 5, 'prata +5 XP');
  assert.strictEqual(rules.applyEvent(rules.createInitialState(), { eventId: 'medal:q1:3', kind: 'medal', medal: 3 }).award.earnedXp, 15, 'ouro +15 XP');
  assert.strictEqual(rules.applyEvent(rules.createInitialState(), { eventId: 'medal:q1:1', kind: 'medal', medal: 1 }).award.earnedXp, 0, 'bronze sem XP extra');
  assert.strictEqual(rules.applyEvent(outcome.state, { eventId: 'medal:q1:2', kind: 'medal', medal: 2 }).duplicate, true, 'medalha paga uma vez');
  assert.deepStrictEqual(rules.normalizeState({ goalDays: ['x', '2026-12-02', '2026-12-01', '2026-12-02'] }).goalDays, ['2026-12-01', '2026-12-02']);

  // Baralhos antigos são podados ao ler (o documento chegou a 41 e ~500 KB).
  const bloated = { dailyDecks: {} };
  for (let day = 1; day <= 41; day++) {
    const key = `2026-11-${String(day % 30 + 1).padStart(2, '0')}:${day > 30 ? 'b' : 'a'}:today`;
    bloated.dailyDecks[key] = { dayKey: key.slice(0, 10), subjectKey: 'x', bucket: 'today', expectedCardIds: ['1'], completedCardIds: [], bonusAwarded: false };
  }
  const pruned = rules.normalizeState(bloated);
  const prunedDays = [...new Set(Object.keys(pruned.dailyDecks).map(key => key.slice(0, 10)))];
  assert.ok(prunedDays.length <= 2, 'só os dois dias mais recentes');
  assert.ok(Object.keys(pruned.dailyDecks).includes('2026-11-30:a:today'), 'mantém os mais recentes');
  assert.ok(!Object.keys(pruned.dailyDecks).includes('2026-11-02:a:today'), 'descarta os mais antigos');
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'web', 'app.js'), 'utf8');
  assert.ok(!app.includes('transaction.set(profileRef, { gamification'), 'set com merge não apaga baralhos podados');
  assert.ok(app.includes('this.queueGamificationWrite(() => firestoreDb.runTransaction'), 'XP e tempo gravam em fila');

  console.log('✅ Regras de XP, níveis, deck diário, combo e idempotência validadas.');
}

run();

// Medalha por questão: bronze no 1º acerto, prata +1 dia, ouro +7 dias; erro não tira.
{
  const R = require('../web/gamification-rules.js');
  let m = R.nextQuestionMedal(null, '2026-12-01', false);
  assert.strictEqual(m, null);
  m = R.nextQuestionMedal(m, '2026-12-01', true); assert.deepStrictEqual(m, { lv: 1, at: '2026-12-01' });
  m = R.nextQuestionMedal(m, '2026-12-01', true); assert.strictEqual(m.lv, 1, 'mesmo dia não vira prata');
  m = R.nextQuestionMedal(m, '2026-12-02', false); assert.strictEqual(m.lv, 1, 'erro não tira medalha');
  m = R.nextQuestionMedal(m, '2026-12-02', true); assert.deepStrictEqual(m, { lv: 2, at: '2026-12-02' });
  m = R.nextQuestionMedal(m, '2026-12-08', true); assert.strictEqual(m.lv, 2, '6 dias ainda não é ouro');
  m = R.nextQuestionMedal(m, '2026-12-09', true); assert.deepStrictEqual(m, { lv: 3, at: '2026-12-09' });
  assert.strictEqual(R.nextQuestionMedal(m, '2027-01-01', true).lv, 3);
  assert.strictEqual(R.medalFromHistory([{ d: '2026-11-01', ok: true }, { d: '2026-11-02', ok: true }]).lv, 2);
  assert.strictEqual(R.conceptTrophyLevel([3, 2, 1]), 1);
  assert.strictEqual(R.conceptTrophyLevel([3, 0]), 0);
  assert.strictEqual(R.conceptTrophyLevel([]), 0);
  console.log('✅ Medalhas por questão e troféu do conceito validados.');
}

// Moedas e loja do personagem (2026-12-07)
{
  const R = rules;
  assert.deepStrictEqual(['iniciante', 'intermediario', 'avancado', 'super_dificil', 'Super difícil', 'Avançado', ''].map(R.coinsForDifficulty), [1, 2, 3, 4, 4, 3, 1], 'acerto vale 1 a 4 moedas pelo nível');
  let s = R.createInitialState();
  let r = R.applyEvent(s, { eventId: 'c1', kind: 'quiz', difficulty: 'avancado', outcome: 'correct' });
  assert.strictEqual(r.award.coins, 3); assert.strictEqual(R.coinBalance(r.state), 3);
  s = r.state;
  let fromQuestions = 3;
  for (let i = 0; i < 4; i += 1) { const step = R.applyEvent(s, { eventId: `c-m${i}`, kind: 'quiz', difficulty: 'avancado', outcome: 'correct' }); s = step.state; fromQuestions += step.award.coins; }
  assert.strictEqual(fromQuestions, 15, 'sem multiplicador nas moedas, mesmo com sequência');
  assert.strictEqual(R.applyEvent(s, { eventId: 'c2', kind: 'quiz', difficulty: 'avancado', outcome: 'incorrect' }).award.coins, 0, 'erro não rende moeda');
  assert.strictEqual(R.applyEvent(s, { eventId: 'c3', kind: 'quiz', difficulty: 'avancado', fast: true }).award.coins, 0, 'chute rápido não rende moeda');
  assert.strictEqual(R.applyEvent(s, { eventId: 'c4', kind: 'writing', text: 'x' }).award.coins, 0, 'escrita não rende moeda');
  assert.strictEqual(R.applyEvent(s, { eventId: 'c5', kind: 'flashcard', difficulty: 'intermediario' }).award.coins, 2, 'flashcard também é questão');
  assert.strictEqual(R.applyEvent(s, { eventId: 'c1', kind: 'quiz', difficulty: 'avancado' }).duplicate, true, 'mesmo evento não paga duas vezes');
  // compra
  const poor = R.applyEvent(s, { eventId: 'p1', kind: 'purchase', item: 'hd:coroa', price: 300 });
  assert.strictEqual(poor.award.ok, false); assert.strictEqual(poor.award.reason, 'balance'); assert.deepStrictEqual(poor.state.purchases, {});
  const bought = R.applyEvent(s, { eventId: 'p2', kind: 'purchase', item: 'hd:bone', price: 10 });
  assert.strictEqual(bought.award.ok, true); assert.strictEqual(R.coinBalance(bought.state), R.coinBalance(s) - 10); assert.strictEqual(bought.award.earnedXp, 0, 'comprar não dá XP');
  assert.strictEqual(bought.state.combo, s.combo, 'comprar não mexe na sequência');
  const again = R.applyEvent(bought.state, { eventId: 'p3', kind: 'purchase', item: 'hd:bone', price: 10 });
  assert.strictEqual(again.award.reason, 'owned'); assert.strictEqual(R.coinBalance(again.state), R.coinBalance(s) - 10, 'não cobra duas vezes');
  assert.strictEqual(R.applyEvent(s, { eventId: 'p4', kind: 'purchase', item: '<x>', price: 1 }).award.ok, false, 'item inválido');
  // item desejado
  const w = R.applyEvent(bought.state, { eventId: 'w1', kind: 'wish', item: 'hd:coroa', price: 300, name: 'Coroa', createdAt: 100 });
  assert.deepStrictEqual(w.state.wish, { item: 'hd:coroa', price: 300, name: 'Coroa', at: 100 });
  const unwish = R.applyEvent(w.state, { eventId: 'w2', kind: 'wish', item: '', createdAt: 200 });
  assert.strictEqual(unwish.state.wish.item, 'x:nenhum', 'desmarcar fica guardado com a hora');
  // dois aparelhos: moedas pelo maior total, compras somadas, desejo mais novo
  const a = { ...R.createInitialState(), coinsEarned: 50, purchases: { 'hd:bone': 10 }, wish: { item: 'hd:coroa', price: 300, name: 'Coroa', at: 5 } };
  const b = { ...R.createInitialState(), coinsEarned: 70, purchases: { 'ey:escuros': 20 }, wish: { item: 'o:rei', price: 300, name: 'Manto', at: 9 } };
  const m = R.mergeStates(a, b);
  assert.strictEqual(m.coinsEarned, 70); assert.deepStrictEqual(m.purchases, { 'hd:bone': 10, 'ey:escuros': 20 }); assert.strictEqual(m.wish.item, 'o:rei');
  assert.strictEqual(R.coinBalance(m), 40);
  assert(R.hasProgressBeyond(a, b), 'compra só deste aparelho sobe para a nuvem');
  assert(!R.hasProgressBeyond(m, m));
  assert.deepStrictEqual(R.normalizeState({ purchases: { 'hd:bone': '12', '<script>': 3 }, coinsEarned: -5 }).purchases, { 'hd:bone': 12 });
  console.log('✅ Moedas por acerto, compra, item desejado e junção entre aparelhos validados.');
}

// Missões do dia e baú (2026-12-07)
{
  const R = rules;
  const day = '2026-12-07';
  const ids = R.missionsForDay(day);
  assert.strictEqual(ids.length, 3); assert.strictEqual(ids[0], 'acertos'); assert.strictEqual(new Set(ids).size, 3, 'três missões diferentes');
  assert.deepStrictEqual(R.missionsForDay(day), ids, 'mesmas missões em qualquer aparelho');
  const seen = new Set(); for (let d = 1; d <= 28; d += 1) R.missionsForDay(`2026-02-${String(d).padStart(2, '0')}`).forEach(id => seen.add(id));
  assert.strictEqual(seen.size, Object.keys(R.MISSION_POOL).length, 'as missões variam ao longo dos dias');
  let s = R.createInitialState();
  s.combo = 30;
  let first = R.applyEvent(s, { eventId: 'm0', kind: 'quiz', difficulty: 'iniciante', outcome: 'correct', dayKey: day });
  assert.strictEqual(first.state.missions.counts.bestCombo, 1, 'seguidos da missão contam só a partir de hoje');
  s = first.state;
  let paid = 0, chest = 0;
  for (let i = 1; i < 30; i += 1) {
    const r = R.applyEvent(s, { eventId: `m${i}`, kind: i % 2 ? 'flashcard' : 'quiz', difficulty: 'avancado', outcome: 'correct', dayKey: day });
    s = r.state; paid += r.award.missionsCompleted.length; if (r.award.chestOpened) chest += 1;
    if (r.award.missionsCompleted.length || r.award.chestOpened) assert.strictEqual(r.award.missionCoins, r.award.missionsCompleted.length * R.MISSION_COINS + (r.award.chestOpened ? R.CHEST_COINS : 0));
  }
  const st = R.missionStatus(s, day);
  assert.strictEqual(paid, st.doneCount, 'cada missão paga uma vez só');
  if (st.doneCount === 3) assert.strictEqual(chest, 1, 'baú abre uma vez quando as 3 fecham');
  // missões do dia anterior não contam hoje
  const next = R.missionStatus(s, '2026-12-08');
  assert.strictEqual(next.doneCount, 0); assert.strictEqual(next.chest, false);
  // baú com as 3 missões, valores do Fernando
  const fake = { ...R.createInitialState(), missions: { day, counts: { correct: 99, flashcard: 99, quiz: 99, bestCombo: 99, hard: 99, run: 0 }, paid: [], chest: false } };
  const r = R.applyEvent(fake, { eventId: 'mx', kind: 'quiz', difficulty: 'iniciante', outcome: 'correct', dayKey: day });
  assert.strictEqual(r.award.missionsCompleted.length, 3); assert.strictEqual(r.award.chestOpened, true);
  assert.strictEqual(r.award.missionCoins, 3 * 5 + 15, '5 por missão e 15 no baú');
  assert.strictEqual(R.coinBalance(r.state), 1 + 30);
  assert.strictEqual(R.applyEvent(r.state, { eventId: 'my', kind: 'quiz', difficulty: 'iniciante', outcome: 'correct', dayKey: day }).award.missionCoins, 0, 'não paga de novo');
  // erro zera a sequência da missão
  const wrong = R.applyEvent(r.state, { eventId: 'mz', kind: 'quiz', difficulty: 'iniciante', outcome: 'incorrect', dayKey: day });
  assert.strictEqual(wrong.state.missions.counts.run, 0);
  // dois aparelhos no mesmo dia: contagens pelo maior, pagas somadas; dia mais novo vence
  const a = { ...R.createInitialState(), missions: { day, counts: { correct: 5, flashcard: 2, quiz: 0, bestCombo: 3, hard: 0, run: 0 }, paid: ['acertos'], chest: false } };
  const b = { ...R.createInitialState(), missions: { day, counts: { correct: 3, flashcard: 7, quiz: 1, bestCombo: 1, hard: 2, run: 1 }, paid: [], chest: false } };
  const m = R.mergeStates(a, b).missions;
  assert.deepStrictEqual([m.counts.correct, m.counts.flashcard, m.counts.hard, m.paid], [5, 7, 2, ['acertos']]);
  assert.strictEqual(R.mergeStates(a, { missions: { day: '2026-12-08', counts: {}, paid: [], chest: false } }).missions.day, '2026-12-08');
  assert(R.hasProgressBeyond(a, b), 'missão paga só aqui sobe para a nuvem');
  console.log('✅ Missões do dia (5 moedas) e baú (15) validados.');
}

{
  // Comemoração do acerto (Fernando, 2026-12-08): um efeito por acerto, cresce com a sequência.
  const R = require('../web/gamification-rules');
  const pick = (award, r = 0.5) => R.pickCorrectCelebration({ earnedXp: 10, ...award }, () => r);
  assert.strictEqual(pick({ combo: 1 }).effect, 'stamp');
  assert.ok(R.CELEBRATION_STAMP_PHRASES.includes(pick({ combo: 4 }).phrase), 'carimbo com frase da lista');
  assert.strictEqual(pick({ combo: 2 }, 0.01).effect, 'rare', '~1 em 8 vira acerto raro');
  assert.strictEqual(pick({ combo: 2 }, 0.99).effect, 'stamp');
  assert.strictEqual(pick({ combo: 3 }, 0.01).effect, 'edge', '3 seguidas: borda acesa, sem sorteio');
  for (const combo of [5, 15, 25]) assert.deepStrictEqual(pick({ combo }), { effect: 'buddy', phrase: `${combo} seguidas!` });
  assert.deepStrictEqual(pick({ combo: 2, mistakeWon: true }), { effect: 'buddy', phrase: 'Erro vencido!' });
  for (const combo of [10, 20, 30]) assert.strictEqual(pick({ combo, mistakeWon: true }).effect, 'fireworks', 'fogos vencem o personagem');
  assert.strictEqual(pick({ combo: 3, jackpot: true }).effect, 'fireworks', '×3 do dia: fogos');
  assert.strictEqual(pick({ combo: 4, kind: 'writing' }), null, 'escrita fica só com o +XP');
  assert.strictEqual(R.pickCorrectCelebration({ earnedXp: 0, combo: 0 }), null, 'erro continua neutro');
  assert.strictEqual(pick({ combo: 5, levelUp: true }), null, 'subida de nível tem a própria tela');
  console.log('✅ Regra da comemoração do acerto validada.');
}
{
  const R = require('../web/gamification-rules');
  assert.strictEqual(R.pickCorrectCelebration({ earnedXp: 10, combo: 5, revancheWon: true }, () => 0.5).effect, 'revanche', 'Revanche tem vaga própria');
  assert.strictEqual(R.pickCorrectCelebration({ earnedXp: 10, combo: 10, revancheWon: true }, () => 0.5).effect, 'fireworks');
}
