// Estímulos do acerto (2026-12-06): +XP sobe da alternativa, fogo do combo,
// "Erro vencido" com XP dobrado, XP pela escrita e erro sem som nem perda.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const web = path.join(__dirname, '..', 'web');
const app = fs.readFileSync(path.join(web, 'app.js'), 'utf8');
const index = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
const cssAll = fs.readFileSync(path.join(web, 'styles.css'), 'utf8');

// Erro: nada de som de erro nem de cartão "XP perdido".
assert.ok(!app.includes('incorrect.wav'), 'errar não toca som');
assert.ok(!app.includes('XP perdido'), 'errar não mostra perda de XP');
assert.ok(app.includes("const soundType = award.levelUp ? 'levelUp' : (gained ? 'correct' : null);"));
assert.ok(app.includes("if (!gained) return;"));

// Som do acerto sobe de tom com o combo.
assert.ok(app.includes('audio.preservesPitch = false') && app.includes('[1, 1.06, 1.12, 1.19][comboStep]'));

// Menos de 3 s: marca quando a questão/cartão aparece e confere na resposta.
assert.ok(app.includes("markStudyItemShown(current.id.slice('quizBox_'.length))"), 'quiz marca a hora em que a questão aparece');
assert.ok(app.includes('if (item?.id) markStudyItemShown(item.id);'), 'flashcard marca a hora em que o cartão aparece');
assert.ok(app.includes('const answeredTooFast = takeStudyAnswerWasFast(qId);'));
assert.ok(app.includes('const answeredTooFast = takeStudyAnswerWasFast(item.id);'));

// Erro vencido: evento próprio por erro, no quiz, no simulado e no flashcard.
assert.ok(app.includes("makeGamificationEventId('mistake-won', `${item.id}@${wrongAt}`)"));
assert.ok(app.includes("gamificationEvent = makeMistakeWonEvent(item, 'flashcard');"));
assert.ok(app.includes("answeredEntry.mistakeWon = true"));
assert.ok(app.includes('<strong>Erro vencido!</strong>'));
assert.ok(app.includes("if (gamificationEvent) gamificationEvent.outcome = 'incorrect';"), '"Repetir" zera o combo e não rende XP');

// +XP sobe da alternativa certa.
assert.ok(app.includes('anchor: document.getElementById(`opt_${qId}_${correctIndex}`)'));
assert.ok(app.includes('function showFloatingXp(anchor, award, strip = null)'));

// Escrita: 8 palavras, uma vez por questão por dia, nos dois caminhos (salvar e conferir).
assert.strictEqual((app.match(/awardWritingXp\(item, text, input, result\);/g) || []).length, 2);
assert.ok(app.includes("makeGamificationEventId('writing', item.id)"));
assert.ok(app.includes('não vale nota, vale XP'));

// Fogo com o número dentro, nas telas de quiz e flashcard.
assert.strictEqual((index.match(/data-combo-strip/g) || []).length, 2);
assert.ok(app.includes('<b class="xp-flame-num">'));
for (const selector of ['.xp-combo-strip[hidden]', '.xp-flame.is-tier-3', '.xp-float', '.xp-mistake-won', '@keyframes xpFlameFlicker', 'prefers-reduced-motion']) {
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
assert.ok(app.includes('GOAL_STAMP_SEEN_KEY'), 'o carimbo anima só uma vez por dia');
for (const selector of ['.goal-stamp-tile.is-stamping', '@keyframes goalStampIn', '.goal-stamp-chip.is-ice', '.goal-stamp-tile.is-protected']) assert.ok(cssAll.includes(selector), `CSS deve ter ${selector}`);
assert.ok(/icon_names=[^"]*\bac_unit\b/.test(index) && /icon_names=[^"]*\bcheck\b/.test(index), 'ícones do carimbo e do congelamento na fonte');
console.log('✅ Carimbo do dia e congelamentos validados.');

// Card de XP opção A (2026-12-06): XP entra na faixa do combo, sem cobrir a questão.
assert.ok(app.includes('class="xp-combo-level"') && app.includes('class="xp-combo-bar"'), 'faixa do combo mostra XP e barra de nível');
assert.ok(app.includes('function findVisibleComboStrip(') && app.includes('showFloatingXp(anchor, award, strip)'), 'o +XP voa até a faixa do combo');
assert.ok(app.includes('combo >= 2 || Boolean(gain)'), 'faixa aparece ao ganhar XP mesmo antes do combo 2');
for (const selector of ['.xp-combo-gain', '.xp-combo-strip.is-xp-landed', '.xp-float.is-flying']) assert.ok(cssAll.includes(selector), `CSS deve ter ${selector}`);
console.log('✅ Card de XP na faixa do combo validado.');

// Medalhas por questão e troféu do conceito (2026-12-06).
assert.ok(app.includes('recordQuestionMedal(item, isCorrect, now);') && app.includes('if (Number(rating) >= 2) recordQuestionMedal(item, true);'), 'quiz e flashcard dão medalha');
assert.ok(app.includes('getMistakeRetryRemainingMs(item) > 0) return 0;'), 'acerto de treino (menos de 2 min do erro) não dá medalha');
assert.ok(app.includes('data-medal-for=') && app.includes('renderFlashcardMedalHolder(item)'), 'medalha aparece no cartão da questão e do flashcard');
assert.ok(app.includes('MedTutorGamificationRules.conceptTrophyLevel(') && app.includes('qm-trophy-row'), 'conceito ganha troféu');
for (const selector of ['.qm-medal', '.qm-medal-pop', '.qm-trophy', '.qm-badge']) assert.ok(cssAll.includes(selector), `CSS deve ter ${selector}`);
console.log('✅ Medalhas e troféus na interface validados.');
// Fogo nas bordas no combo: cresce até o 10 e volta a cada 10 (2026-12-06).
assert.ok(app.includes('function showComboEdgeFire(') && app.includes("showComboEdgeFire(award.combo)"), 'acerto seguido acende fogo nas bordas');
assert.ok(app.includes('if (n >= 10) return n % 10 === 0 ? 1 : 0;') && app.includes("return n === 5 ? .75 : n === 3 ? .45 : 0;"), 'fogo só em 3, 5, 10 e depois a cada 10');
assert.ok(app.includes('const MAX_PARTICLES = 650;'), 'fogo do combo limitado');
assert.ok(cssAll.includes('.combo-edge-fire{') && cssAll.includes('pointer-events:none'), 'fogo do combo não bloqueia cliques');
console.log('✅ Fogo nas bordas do combo validado.');
