const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('🧪 Iniciando testes do modo foco do flashcard...');
const webDir = path.join(__dirname, '..', 'web');
const app = fs.readFileSync(path.join(webDir, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(webDir, 'design-system.css'), 'utf8');
const index = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8');

function extract(name) {
  const start = app.indexOf(`function ${name}(`);
  assert(start >= 0, `${name} deve existir`);
  let depth = 0;
  const bodyStart = start + app.slice(start).search(/\)\s*\{/);
  for (let i = app.indexOf('{', bodyStart); i < app.length; i++) {
    if (app[i] === '{') depth++;
    if (app[i] === '}' && --depth === 0) return app.slice(start, i + 1);
  }
  throw new Error(`fim de ${name} não encontrado`);
}

// O card avaliado continua na tela mesmo depois de mudar de fila.
const ctx = { srsQueueFilter: 'new', currentCardIndex: 1, institutionCuratedStudyQuestions: [], flashcardStickyCard: null };
vm.runInNewContext(`${extract('getSrsFilteredList')}; this.f = getSrsFilteredList; this.isInMistakeNotebook = () => false;`, Object.assign(ctx, {
  getFilteredQuestions: () => [],
  getFlashcardQueueKey: item => item.queue,
  getCuratedQuestionTypes: () => ({ flashcards: true }),
  getFlashcardOrderPreference: () => ({ mode: 'lesson' }),
  orderFlashcards: list => list.slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
}));
const cards = [
  { id: 'a', queue: 'new', createdAt: '1' },
  { id: 'b', queue: 'due', createdAt: '2' },
  { id: 'c', queue: 'new', createdAt: '3' }
];
assert.deepStrictEqual(ctx.f(cards).map(card => card.id), ['a', 'c'], 'sem card fixo, a fila segue a regra normal');
ctx.flashcardStickyCard = { id: 'b', queue: 'new' };
assert.deepStrictEqual(ctx.f(cards).map(card => card.id), ['a', 'b', 'c'], 'o card fixo fica na posição em que estava');
ctx.srsQueueFilter = 'due';
ctx.flashcardStickyCard = { id: 'a', queue: 'new' };
assert.deepStrictEqual(ctx.f(cards).map(card => card.id), ['b'], 'o card fixo não aparece em outra fila');

// Avaliar com 1 a 4 não pula o card seguinte quando o atual sai da fila.
assert(/stillListed >= 0 \? \(stillListed \+ 1\) % after\.length : currentCardIndex % after\.length/.test(extract('answerFlashcardSrs')), 'próximo card ocupa a mesma posição');
assert(extract('evaluateWrittenAnswer').includes('flashcardStickyCard = { id: String(item.id), queue: srsQueueFilter }'), 'a correção fixa o card na tela');
// A nuvem pode trocar os objetos do banco durante a correção: o card certo é achado pelo id.
assert(extract('evaluateWrittenAnswer').includes("String(other.id) === String(item.id)"), 'correção compara o card pelo id');
assert(extract('evaluateWrittenAnswer').includes("feedbackBanner?.querySelector('.spinner, .mt-wait')"), 'o aviso de Corrigindo não fica girando sobre outro card');

// Barra do topo, menu ⋯ e correção em blocos.
for (const piece of ['fcFocusBar', 'fcFocusMenu', 'Trocar baralho ou fila', 'Eliminar card', 'Responder de novo', 'Não lembro, ver resposta', 'Estudar em modo foco']) {
  assert(app.includes(piece), `${piece} no modo foco`);
}
assert(app.includes("document.documentElement.classList.add('fc-focus')"), 'quem sai do foco volta a ele ao reabrir os flashcards');
const evalCard = extract('renderFlashcardEvaluationCard');
for (const piece of ['fc-eval-ring', 'Acertou:', 'Faltou:', 'Resposta de referência', 'data-material-converted', 'O que faltou', "'Referência'", "'Explicação'", "'Reescrever'", 'data-notebook-compact']) {
  assert(evalCard.includes(piece), `correção mostra ${piece}`);
}
// Correção em abas: uma aba aberta por vez; aviso do caderno vira etiqueta com "Não concordo".
assert(!evalCard.includes('Ver explicação completa'), 'a explicação fica na aba, não num bloco recolhido');
assert(extract('selectFlashcardEvalTab').includes('panel.hidden = panel.dataset.fcEvalPanel !== key'), 'trocar de aba mostra só o painel escolhido');
assert(extract('renderFlashcardNotebookChip').includes('Não concordo'), 'a etiqueta do caderno mantém o Não concordo');
assert(extract('refreshFlashcardNotebookSlot').includes('renderFlashcardNotebookChip'), 'desfazer o erro atualiza a etiqueta');
// Curadoria no menu ⋯ do modo foco, só para quem pode curar.
assert(app.includes("<div data-focus-curate-item></div>") && app.includes("action === 'curate') toggleCurrentCardCuration()"), 'menu ⋯ envia para a curadoria');
assert(extract('renderFlashcardCurateMenuItem').includes('isCuratorUser()') && extract('renderFlashcardCurateMenuItem').includes('Enviar para curadoria'), 'item de curadoria só para curadores');
// Fora do modo foco não há card: só as filas e o botão de entrar no foco.
assert(css.includes('html:not(.fc-focus) #flashcardDeck > :is(#flashcardBox,.study-review-actions,#fcAnswerDock,.xp-combo-strip){display:none !important}'), 'fora do foco o card some');
assert(css.includes('html.fc-focus #tab-flashcards.active #flashcardDeck:not([style*="none"]){position:fixed;inset:0'), 'o card ocupa a tela toda');
assert(css.includes('html:not(.fc-focus) .mt-focus-only{display:none !important}'), 'fora do foco a tela antiga não muda');
for (const icon of ['more_horiz', 'center_focus_strong', 'keyboard', 'add_circle', 'fact_check', 'task_alt', 'replay', 'undo', 'rocket_launch']) {
  assert(new RegExp(`icon_names=[^"]*\\b${icon}\\b`).test(index), `ícone ${icon} no subconjunto da fonte`);
}
// Filas fora do foco: blocos com ícone, nome e número, sem emoji.
const queueNav = extract('renderSrsQueueNavigation');
assert(queueNav.includes('fc-queue-count') && !/[🏛❌]/u.test(queueNav), 'filas com número em destaque e sem emoji');
assert(index.includes('class="srs-deck-status-bar fc-queues"') && index.includes('Escolha a fila'), 'cartão Escolha a fila');
assert(!/⭐ Pontos|🔵 Novos/.test(app), 'resumo do baralho sem emoji');
// Seguidas no modo foco (opção C2): faixa presa no topo da barra de resposta, sem faixa larga.
const dockSetup = extract('setupFlashcardAnswerDock');
assert(/querySelector\(':scope > \[data-combo-strip\]'\)/.test(dockSetup) && dockSetup.includes("dock.insertAdjacentElement('beforebegin', comboStrip)"), 'faixa de seguidas vai para cima da barra de resposta');
const stylesCss = fs.readFileSync(path.join(webDir, 'styles.css'), 'utf8');
assert(stylesCss.includes('html.fc-focus #flashcardDeck > .xp-combo-strip{') && stylesCss.includes('max-width:760px') && stylesCss.includes('.xp-combo-strip:not([hidden]) + #fcAnswerDock{margin-top:0;border-top:0'), 'faixa com a largura da barra e encaixada nela');
console.log('✅ Modo foco do flashcard ok');

// "Selecionar todas" (2026-12-11): o filtro "all" junta as filas e o botão existe no cabeçalho.
ctx.flashcardStickyCard = null;
ctx.srsQueueFilter = 'all';
assert.deepStrictEqual(ctx.f(cards).map(card => card.id), ['a', 'b', 'c'], 'todas as filas juntas trazem todos os cards');
ctx.srsQueueFilter = 'new';
assert(index.includes('id="srsQueue-all"') && index.includes('toggleAllSrsQueues()'), 'botão Selecionar todas no cabeçalho das filas');
assert(app.includes('function toggleAllSrsQueues('), 'toggleAllSrsQueues existe');
assert(/srsQueueFilter === 'all' && key !== 'curated'/.test(app), 'com todas selecionadas, os cinco cartões ficam marcados');
assert(css.includes('.fc-queues-all.is-active'), 'estilo do botão ligado');
console.log('✅ Selecionar todas as filas');
