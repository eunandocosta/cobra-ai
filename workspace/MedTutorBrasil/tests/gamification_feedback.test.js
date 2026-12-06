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
assert.ok(app.includes('function showFloatingXp(anchor, award)'));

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
