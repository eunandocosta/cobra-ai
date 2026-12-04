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
assert(extract('evaluateWrittenAnswer').includes("feedbackBanner?.querySelector('.spinner')"), 'o aviso de Corrigindo não fica girando sobre outro card');

// Barra do topo, menu ⋯ e correção em blocos.
for (const piece of ['fcFocusBar', 'fcFocusMenu', 'Trocar baralho ou fila', 'Eliminar card', 'Responder de novo', 'Não lembro, ver resposta', 'Estudar em modo foco']) {
  assert(app.includes(piece), `${piece} no modo foco`);
}
assert(app.includes("document.documentElement.classList.add('fc-focus')"), 'quem sai do foco volta a ele ao reabrir os flashcards');
const evalCard = extract('renderFlashcardEvaluationCard');
for (const piece of ['fc-eval-ring', 'Acertou:', 'Faltou:', 'Resposta de referência', 'Ver explicação completa', 'data-material-converted']) {
  assert(evalCard.includes(piece), `correção mostra ${piece}`);
}
assert(css.includes('html.fc-focus #tab-flashcards.active #flashcardDeck:not([style*="none"]){position:fixed;inset:0'), 'o card ocupa a tela toda');
assert(css.includes('html:not(.fc-focus) .mt-focus-only{display:none !important}'), 'fora do foco a tela antiga não muda');
for (const icon of ['more_horiz', 'center_focus_strong', 'keyboard', 'add_circle']) {
  assert(new RegExp(`icon_names=[^"]*\\b${icon}\\b`).test(index), `ícone ${icon} no subconjunto da fonte`);
}
console.log('✅ Modo foco do flashcard ok');
