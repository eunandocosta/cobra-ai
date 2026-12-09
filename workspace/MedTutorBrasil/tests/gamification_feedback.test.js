// Estímulos do acerto (2026-12-06): +XP sobe da alternativa, fogo do combo,
// "Erro vencido" com XP dobrado, XP pela escrita e erro sem som nem perda.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const web = path.join(__dirname, '..', 'web');
const app = fs.readFileSync(path.join(web, 'app.js'), 'utf8');
const index = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
const cssAll = fs.readFileSync(path.join(web, 'styles.css'), 'utf8');
const rules = require(path.join(web, 'gamification-rules.js'));

// Erro: nada de som de erro nem de cartão "XP perdido".
assert.ok(!app.includes('incorrect.wav'), 'errar não toca som');
assert.ok(!app.includes('XP perdido'), 'errar não mostra perda de XP');
assert.ok(app.includes("const soundType = award.levelUp ? 'levelUp' : (gained ? 'correct' : null);"));
assert.ok(app.includes("if (!gained) return;"));

// Som do acerto sobe de tom com o combo.
assert.ok(app.includes('audio.preservesPitch = false') && app.includes('const COMBO_SOUND_STEPS = [0, 2, 4, 5, 7, 8, 9, 10, 11, 12];'));

// Menos de 3 s: marca quando a questão/cartão aparece e confere na resposta.
assert.ok(app.includes("markStudyItemShown(current.id.slice('quizBox_'.length))"), 'quiz marca a hora em que a questão aparece');
assert.ok(app.includes('if (item?.id) markStudyItemShown(item.id);'), 'flashcard marca a hora em que o cartão aparece');
assert.ok(app.includes('const answeredTooFast = takeStudyAnswerWasFast(qId);'));
assert.ok(app.includes('const answeredTooFast = takeStudyAnswerWasFast(item.id);'));

// Erro vencido: evento próprio por erro, no quiz, no simulado e no flashcard.
assert.ok(app.includes("makeGamificationEventId('mistake-won', `${item.id}@${wrongAt}`)"));
assert.ok(app.includes("gamificationEvent = makeMistakeWonEvent(item, 'flashcard');"));
assert.ok(app.includes("answeredEntry.mistakeWon = true"));
assert.ok(app.includes("won ? 'Erro vencido!'"), 'Erro vencido aparece no selo do clique');
assert.ok(app.includes("if (gamificationEvent) gamificationEvent.outcome = 'incorrect';"), '"Repetir" zera o combo e não rende XP');

// +XP sai da alternativa certa, no ponto do clique.
assert.ok(app.includes('anchor: document.getElementById(`opt_${qId}_${correctIndex}`)'));
assert.ok(app.includes('function showAnswerHit(anchor, award)'));

// Escrita: 8 palavras, uma vez por questão por dia, nos dois caminhos (salvar e conferir).
assert.strictEqual((app.match(/awardWritingXp\(item, text, input, result\);/g) || []).length, 2);
assert.ok(app.includes("makeGamificationEventId('writing', item.id)"));
assert.ok(app.includes('não vale nota, vale XP'));

// Fogo com o número dentro, nas telas de quiz e flashcard.
assert.strictEqual((index.match(/data-combo-strip/g) || []).length, 2);
assert.ok(app.includes('<b class="xp-flame-num">'));
for (const selector of ['.xp-combo-strip[hidden]', '.xp-flame.is-tier-3', '.xp-hit-chip', '@keyframes xpFlameFlicker', 'prefers-reduced-motion']) {
  assert.ok(cssAll.includes(selector), `CSS deve ter ${selector}`);
}
// Critérios no perfil descrevem as regras novas.
assert.ok(index.includes('<h3>Erro vencido</h3>') && index.includes('8 palavras ou mais'));

console.log('✅ Estímulos de XP: acerto, combo com fogo, Erro vencido e escrita validados.');

// Hoje: meta dentro do Continuar, sequência com fogo e fogo enchendo a tela (2026-12-06).
assert.ok(index.includes('id="homeContinueGoal"') && index.includes('class="home-streak" id="homeGoalCard"'), 'meta no botão e sequência no cartão Hoje');
assert.ok(app.includes('MedTutorGamificationRules.computeGoalStreak(') && app.includes("kind: 'goal-day'"), 'sequência usa os dias de meta salvos no progresso');
assert.ok(app.includes("'dias'} de meta</span>"), 'quando a sequência quebra, mostra o total e nunca "você perdeu"');
assert.ok(!/perdeu (a|sua) sequ/i.test(app));
assert.ok(app.includes("new Audio('/assets/audio/gamification/goal-fire.mp3')") && fs.existsSync(path.join(web, 'assets/audio/gamification/goal-fire.mp3')), 'som de brasa existe e só carrega perto da meta');
assert.ok(fs.statSync(path.join(web, 'assets/audio/gamification/goal-fire.mp3')).size < 80_000, 'som de brasa leve');
assert.ok(app.includes('const MAX_PARTICLES = 650;') && app.includes('canvas.width = canvas.height = 0;'), 'fogo limitado e memória liberada no fim');
assert.ok(app.includes('Encerrar por hoje') && app.includes("prefers-reduced-motion: reduce)').matches"), 'fim claro de sessão e respeito a reduzir movimento');
for (const selector of ['.goal-fire-overlay', '.home-streak-day.is-protected', '#homeContinueBtn.is-goal-reached']) assert.ok(cssAll.includes(selector), `CSS deve ter ${selector}`);
console.log('✅ Hoje: meta no Continuar, sequência com fogo e fogo na tela validados.');

// Carimbo do dia (2026-12-06): a meta é de questões, não de dias; semana em 7 blocos e congelamentos à vista.
assert.ok(app.includes('`Meta do dia: ${goal} questões`') && !app.includes('Bata a meta de ${goal} para acender o fogo'), 'o cartão diz que a meta é de questões');
assert.ok(app.includes('function renderGoalStampTiles(') && app.includes('goal-stamp-tile is-stamp') && app.includes('goal-stamp-fill'), 'bloco de hoje enche e vira carimbo');
assert.ok(app.includes('info.protectorsLeft') && app.includes("'congelamento' : 'congelamentos'"), 'mostra quantos congelamentos restam');
assert.ok(app.includes('goalNextProtectorText(info, stamped)') && app.includes('goal-stamp-next-ice') && app.includes('info.daysToNextProtector'), 'mostra quando vem o próximo congelamento');
assert.ok(app.includes('GOAL_STAMP_SEEN_KEY'), 'o carimbo anima só uma vez por dia');
for (const selector of ['.goal-stamp-tile.is-stamping', '@keyframes goalStampIn', '.goal-stamp-chip.is-ice', '.goal-stamp-tile.is-protected']) assert.ok(cssAll.includes(selector), `CSS deve ter ${selector}`);
assert.ok(/icon_names=[^"]*\bac_unit\b/.test(index) && /icon_names=[^"]*\bcheck\b/.test(index), 'ícones do carimbo e do congelamento na fonte');
console.log('✅ Carimbo do dia e congelamentos validados.');

// Carimbo em qualquer tela (2026-12-06): a celebração da meta mostra o carimbo; sem avisos, um carimbo pequeno no topo.
assert.ok(app.includes('class="goal-fire-seal"') && app.includes('goal-stamp-week goal-fire-week'), 'celebração mostra o carimbo e a semana em blocos');
assert.ok(app.includes('function showGoalStampToast(') && app.includes('showGoalStampToast(status, info)'), 'sem avisos em tela cheia, o carimbo aparece pequeno no topo');
for (const selector of ['@keyframes goalSealSlam', '.goal-stamp-toast.is-on', '.goal-fire-week']) assert.ok(cssAll.includes(selector), `CSS deve ter ${selector}`);
console.log('✅ Carimbo em qualquer tela validado.');

// Card de XP opção A (2026-12-06): XP entra na faixa do combo, sem cobrir a questão.
assert.ok(app.includes('class="xp-combo-level"') && app.includes('class="xp-combo-bar"'), 'faixa do combo mostra XP e barra de nível');
assert.ok(app.includes('function findVisibleComboStrip(') && !app.includes('showFloatingXp('), 'o +XP não voa mais pela tela até a faixa');
assert.ok(app.includes('combo >= 2 || Boolean(gain)'), 'faixa aparece ao ganhar XP mesmo antes do combo 2');
for (const selector of ['.xp-combo-gain', '.xp-combo-bar']) assert.ok(cssAll.includes(selector), `CSS deve ter ${selector}`);
console.log('✅ Card de XP na faixa do combo validado.');

// Medalhas por questão e troféu do conceito (2026-12-06).
assert.ok(app.includes('recordQuestionMedal(item, isCorrect, now);') && app.includes('if (Number(rating) >= 2) recordQuestionMedal(item, true);'), 'quiz e flashcard dão medalha');
assert.ok(app.includes('getMistakeRetryRemainingMs(item) > 0) return 0;'), 'acerto de treino (menos de 2 min do erro) não dá medalha');
assert.ok(app.includes('data-medal-for=') && app.includes('renderFlashcardMedalHolder(item)'), 'medalha aparece no cartão da questão e do flashcard');
assert.ok(app.includes('MedTutorGamificationRules.conceptTrophyLevel(') && app.includes('qm-trophy-row'), 'conceito ganha troféu');
for (const selector of ['.qm-medal', '.qm-medal-pop', '.qm-trophy', '.qm-badge']) assert.ok(cssAll.includes(selector), `CSS deve ter ${selector}`);
console.log('✅ Medalhas e troféus na interface validados.');
// Acerto no lugar do clique (Fernando, 2026-12-06): nada por cima da tela, efeito e som no clique.
assert.ok(!app.includes('showAnswerBurst(') && !cssAll.includes('.answer-burst-canvas') && !cssAll.includes('.xp-mistake-won'), 'sem canvas de tela cheia, sem "N seguidas!" gigante e sem cartão central');
assert.ok(!app.includes('showMistakeWonBanner('), 'Erro vencido vira etiqueta no selo do clique');
assert.ok(!app.includes('showComboEdgeFire('), 'o fogo nas bordas do 3/5/10 foi substituído');
assert.ok(app.includes('return n === 3 || n === 5 || (n >= 10 && n % 5 === 0);') && app.includes('isComboHighlight(combo)') && app.includes('seguidas!`'), '"N seguidas!" no 3, 5, 10 e depois a cada 5, dentro do selo');
assert.ok(app.includes('const ANSWER_HIT_PARTS = 28;') && app.includes("document.addEventListener('pointerdown'"), 'partículas fixas e ponto do último clique');
assert.ok(app.includes('const instant = quiet ? null : this.showInstantReward(event, anchor);'), 'efeito e som saem antes de esperar a nuvem');
assert.ok(app.includes("dailyDecks: JSON.parse(JSON.stringify(this.state.dailyDecks || {}))"), 'a prévia não mexe no estado real');
assert.ok(app.includes("(soundType === 'correct' && instant?.sound)"), 'o som do acerto não toca duas vezes');
const quizAnswerFn = app.slice(app.indexOf('    function answerQuizOption('), app.indexOf('    function answerQuizOption(') + 6000);
assert.ok(quizAnswerFn.indexOf('awardQuizGamification(item, {') < quizAnswerFn.indexOf('runAfterNextPaint(() => {') && quizAnswerFn.indexOf('runAfterNextPaint(() => {') < quizAnswerFn.indexOf('saveSharedQuestionsBank();'), 'quiz: prêmio antes de salvar e redesenhar');
assert.ok(/\.xp-hit \{|\.xp-hit\{[^}]*pointer-events:none/.test(cssAll), 'o efeito não bloqueia cliques');
for (const kf of ['@keyframes xpHitPA', '@keyframes xpHitChipB', '.xp-hit-pop']) assert.ok(cssAll.includes(kf), `CSS deve ter ${kf}`);
assert.ok(!/@keyframes xpHit[^{]*\{[^@]*(width|height|top|left|margin)\s*:/.test(cssAll.slice(cssAll.indexOf('@keyframes xpHitRingA'))), 'efeito anima só transform/opacity');
assert.ok(app.includes('function comboSoundRate(') && app.includes('comboSoundRate(award.combo)'), 'cada acerto seguido sobe uma nota');
console.log('✅ Acerto no lugar do clique validado.');
// Nível de ouro (G2) a cada 5 e coroa de louros (L2) a cada 10.
assert.strictEqual(rules.levelUpTier(5), 'gold');
assert.strictEqual(rules.levelUpTier(25), 'gold');
assert.strictEqual(rules.levelUpTier(10), 'laurel');
assert.strictEqual(rules.levelUpTier(30), 'laurel');
assert.strictEqual(rules.levelUpTier(21), 'normal');
assert.strictEqual(rules.levelUpTier(1), 'normal');
assert.ok(app.includes("modal.classList.toggle('lvx-laurel', tier === 'laurel')") && cssAll.includes('.lvx-overlay.lvx-laurel .lvx-wreath { display: inline; }'), 'coroa de louros só aparece no nível múltiplo de 10');
console.log('✅ Níveis especiais validados.');

// Desafio semanal da Turma por tag (2026-12-06).
{
  assert.strictEqual(rules.turmaWeekKey(new Date(2026, 11, 6)), '2026-W49', 'domingo fecha a semana');
  assert.strictEqual(rules.turmaWeekKey(new Date(2026, 11, 7)), '2026-W50', 'segunda abre semana nova');
  let me = rules.normalizeTurmaState({ joined: ['AV2'] }, '2026-W49');
  me = rules.addTurmaProgress(me, ['av2', 'Prova 1'], { xp: 60, correct: 1, week: '2026-W49' });
  assert.deepStrictEqual(me.weekly.xp, { av2: 60 }, 'só conta tag em que a pessoa entrou');
  const friends = [
    { name: 'Ana', turma: { joined: ['Av2'], weekly: { week: '2026-W49', xp: { av2: 300 }, correct: { av2: 40 } } } },
    { name: 'Bia', turma: { joined: ['Outra'] } }
  ];
  let s = rules.turmaGroupSummary('AV2', [{ name: 'Você', me: true, turma: me }, ...friends], '2026-W49');
  assert.strictEqual(s.people.length, 2, 'entra quem tem tag com o mesmo nome');
  assert.strictEqual(s.goal, 500, '250 XP por pessoa');
  assert.strictEqual(s.myRank, 2);
  assert.strictEqual(s.hit, false);
  assert.strictEqual(rules.turmaBonusFor(s), 'participation', 'participou e não bateu: +50');
  me = rules.addTurmaProgress(me, ['AV2'], { xp: 200, correct: 10, week: '2026-W49' });
  s = rules.turmaGroupSummary('AV2', [{ name: 'Você', me: true, turma: me }, ...friends], '2026-W49');
  assert.strictEqual(s.hit, true);
  assert.strictEqual(rules.turmaBonusFor(s), 'hit');
  const low = rules.turmaGroupSummary('AV2', [{ name: 'Você', me: true, turma: rules.addTurmaProgress(rules.normalizeTurmaState({ joined: ['AV2'] }, '2026-W49'), ['AV2'], { xp: 10, week: '2026-W49' }) }, { name: 'Ana', turma: { joined: ['AV2'], weekly: { week: '2026-W49', xp: { av2: 900 } } } }], '2026-W49');
  assert.strictEqual(rules.turmaBonusFor(low), null, 'menos de 50 XP na semana não ganha bônus');
  const rolled = rules.normalizeTurmaState(me, '2026-W50');
  assert.strictEqual(rolled.prev.week, '2026-W49');
  assert.deepStrictEqual(rolled.weekly.xp, {}, 'semana nova começa zerada');
  assert.strictEqual(rules.applyEvent(rules.createInitialState(), { eventId: 'turma:w:av2', kind: 'turma-bonus', bonus: 'hit' }).award.earnedXp, 100);
  assert.strictEqual(rules.applyEvent(rules.createInitialState(), { eventId: 'turma:w:av2', kind: 'turma-bonus', bonus: 'participation' }).award.earnedXp, 30);
  assert.ok(app.includes('MedTutorTurma.recordAward(normalized, result.award)'), 'XP do acerto alimenta o desafio');
  assert.ok(index.includes('id="turmaChallengeHost"') && app.includes('function renderTurmaChallengeCard(') && app.includes('function renderTurmaHomeLine('), 'card na Turma e linha no Hoje');
  assert.ok(app.includes('function showTurmaTrophy(') && app.includes('Caminhão de XP') && app.includes('Órbita: cada avatar anda exatamente em cima do anel'), 'troféu da turma com caminhão de XP');
  console.log('✅ Desafio semanal da Turma validado.');
}

{
  // Multiplicador da sequência e ×3 do 10º acerto do dia (2026-12-07).
  for (const file of ['multiplier.mp3', 'jackpot.mp3']) {
    const full = path.join(web, 'assets/audio/gamification', file);
    assert.ok(fs.existsSync(full) && fs.statSync(full).size < 60_000, `som ${file} existe e é leve`);
  }
  assert.ok(app.includes("multiplier: '/assets/audio/gamification/multiplier.mp3'") && app.includes("jackpot: '/assets/audio/gamification/jackpot.mp3'"), 'sons registrados');
  assert.ok(app.includes('function playStreakMultiplierSound(') && app.includes("award?.jackpot || award?.viradaDone ? 'jackpot'"), 'som especial no multiplicador e no ×3');
  assert.ok(app.includes('xp-combo-mult') && app.includes('xp-combo-jackpot') && app.includes("' is-jackpot' : multUp ? ' is-mult'"), 'faixa e acerto mostram o multiplicador');
  assert.ok(cssAll.includes('@keyframes xpHitMult') && cssAll.includes('@keyframes xpCoin') && cssAll.includes('.xp-combo-strip.is-jackpot'), 'animações do multiplicador e das moedas');
  console.log('✅ Multiplicador da sequência e ×3 do dia validados.');
}

{
  // A faixa não pode encolher no Quiz (overflow:hidden num item flex tira a altura mínima).
  assert.ok(cssAll.includes('.xp-combo-strip{position:relative;overflow:clip;flex-shrink:0}') && !/\.xp-combo-strip\{[^}]*overflow:hidden/.test(cssAll), 'faixa de seguidas com altura própria no Quiz');
  console.log('✅ Faixa do Quiz sem encolher validada.');
}

// Quiz: faixa de seguidas vira pílula na linha "Questão 1 de 12" (opção B, 2026-12-07).
{
  const fs = require('fs');
  const path = require('path');
  const appSrc = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../web/styles.css'), 'utf8');
  const render = appSrc.slice(appSrc.indexOf('function renderQuizzesList('), appSrc.indexOf("quizDeck.innerHTML = '';", appSrc.indexOf('function renderQuizzesList(')));
  assert.ok(render.includes('parkQuizComboStrip(quizDeck)'), 'faixa sai do deck antes de redesenhar');
  const setup = appSrc.slice(appSrc.indexOf('function setupQuizCarousel('), appSrc.indexOf('bindQuizNavStuckWatcher();', appSrc.indexOf('function setupQuizCarousel(')));
  assert.ok((setup.match(/placeQuizComboStrip\(deck\)/g) || []).length === 2, 'faixa entra na linha da questão (carrossel e questão única)');
  assert.ok(/status\.prepend\(strip\)/.test(appSrc), 'pílula vai para .quiz-carousel-status');
  assert.ok(css.includes('#tab-quizzes > .xp-combo-strip{display:none!important}'), 'sem quiz na tela a faixa some');
  assert.ok(css.includes('.quiz-carousel-status > .xp-combo-strip,#quizDeck > .xp-combo-strip{margin:0;height:34px'), 'pílula compacta');
}

{
  // Moeda do acerto e loja (2026-12-07): um plim só, saldo no topo, compra e item desejado.
  const coinWav = path.join(web, 'assets/audio/gamification/coin.wav');
  assert.ok(fs.existsSync(coinWav) && fs.statSync(coinWav).size < 30_000, 'som da moeda existe e é leve');
  assert.ok(app.includes("coin: '/assets/audio/gamification/coin.wav'") && app.includes('COIN_SOUND_RATES'), 'plim da moeda registrado, com tom pelo valor');
  assert.ok(app.includes('function showCoinFly(') && app.includes("showCoinFly(anchor, gainedCoins, award.coinBalance)"), 'moedas voam da resposta até o saldo');
  assert.ok(!/showCoinFly[\s\S]{0,4000}MedTutorAvatar\.render/.test(app), 'sem personagem na animação por enquanto');
  const html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
  assert.ok(html.includes('id="topbarCoinChip"') && html.includes('id="topbarCoinBalance"') && html.includes('id="avatarCoinBalance"'), 'saldo no topo e no menu');
  assert.ok(app.includes('purchase(item, price)') && app.includes('setWish(item, price, name)') && app.includes('function renderWishHomeLine('), 'compra e item desejado passam pela gamificação');
  assert.ok(app.includes("normalized.kind !== 'purchase' && normalized.kind !== 'wish'"), 'comprar não conta como dia de estudo');
  console.log('✅ Moeda do acerto, saldo e loja ligados.');
}

{
  // Missões do dia e baú no Hoje (2026-12-07)
  assert.ok(app.includes('function renderMissionsCard(') && app.includes("id = 'homeMissionsCard'") && app.includes('MedTutorGamificationRules.missionStatus('), 'cartão das missões no Hoje');
  assert.ok(app.includes('function showMissionToast(') && app.includes('award.chestOpened'), 'aviso de missão cumprida e do baú');
  assert.ok(app.includes('Math.min(coins, 6)'), 'muitas moedas voam no máximo 6 de cada vez');
  console.log('✅ Missões do dia e baú ligados.');
}

{
  // Comemoração do acerto (2026-12-08): camada fixa, som por efeito, pílula com "falta N".
  assert.ok(app.includes('function showCorrectCelebration(') && app.includes('showCorrectCelebration(anchor, award, pick, stage);'), 'efeito sai junto com o acerto no clique');
  assert.ok(app.includes('MedTutorGamificationRules.pickCorrectCelebration(award)'), 'regra única decide o efeito');
  for (const file of ['cel-carimbo', 'cel-borda', 'cel-personagem', 'cel-raro', 'cel-fogos']) {
    assert.ok(app.includes(`/assets/audio/gamification/${file}.mp3`) && fs.existsSync(path.join(web, 'assets/audio/gamification', `${file}.mp3`)), `som ${file}`);
  }
  assert.ok(app.includes('class="xp-combo-next">falta ${nextTier.combo - combo} para'), 'pílula mostra quanto falta para o próximo multiplicador');
  // Palco do acerto (2026-12-09): tudo sai no espaço vazio, não por cima do texto.
  assert.ok(app.includes('function celebrationStage(') && app.includes("quizBox.querySelector('.quiz-question-prompt')") && app.includes("document.getElementById('fcAnswerDock')"), 'palco entre a pergunta e a barra de resposta');
  assert.ok(app.includes('answerHitFx.stagePoint') && app.includes("anchor.closest?.('#fcAnswerDock, #flashcardBox, .quiz-box')") && app.includes('requestAnimationFrame(drawHit)'), '+XP e moedas no palco, medido depois do próximo cartão');
  const css = fs.readFileSync(path.join(web, 'styles.css'), 'utf8');
  assert.ok(!css.includes('.xp-cel-stage{') && css.includes('.xp-cel-stamp.is-stage{'), 'sem fundo atrás dos efeitos e carimbo centrado no palco');
  assert.ok(/\.xp-cel\{position:fixed[^}]*pointer-events:none/.test(css), 'camada não bloqueia cliques');
  console.log('✅ Comemoração do acerto ligada.');
}
