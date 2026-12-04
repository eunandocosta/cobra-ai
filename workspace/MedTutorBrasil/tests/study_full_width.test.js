const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('🧪 Iniciando testes da largura total no Estudar...');
const css = fs.readFileSync(path.join(__dirname, '..', 'web', 'design-system.css'), 'utf8');
const block = css.slice(css.indexOf('Estudar (quiz e flashcards) ocupa toda a largura'));
assert(block.length > 100, 'bloco de largura total deve existir');
assert(/\.view-content:has\(> #tab-quizzes\.active\)[^{]*\{max-width:none;overflow-x:clip\}/.test(block), 'área de estudo sem limite de 1100 px e sem rolagem horizontal');
assert(/#tab-quizzes \.quiz-container,#tab-flashcards \.flashcard-wrapper,\.mt-answer-dock\{max-width:none;width:100%\}/.test(block), 'questão, flashcard e barra de resposta acompanham a largura');
console.log('  [PASS] Quiz, flashcard e barra de resposta usam a largura toda');
assert(block.includes('.unified-study-control-card:not(.filters-open) .study-nav-hierarchy'), 'filtros recolhidos num resumo');
assert(block.includes(':not(.qz-progress-filter):not(.mode-switch):not(.dropdown-filter-container):not(.primary)'), 'Gerar Estudo, Responder, modo e Opções continuam visíveis');
assert(/#quizDeck \.quiz-box:not\(\[aria-hidden="true"\]\)\{display:grid;grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/.test(block), 'enunciado e alternativas lado a lado no computador');
assert(block.includes('.quiz-options-list{grid-column:2'), 'alternativas na coluna da direita');
console.log('  [PASS] Tela compacta: filtros recolhidos e questão em duas colunas');
let depth = 0;
for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
  if (ch === '{') depth++;
  if (ch === '}') depth--;
  assert(depth >= 0, 'chave fechada a mais em design-system.css');
}
assert.strictEqual(depth, 0, 'toda chave aberta em design-system.css deve ser fechada (senão as regras seguintes só valem dentro da última @media)');
console.log('  [PASS] Chaves do CSS balanceadas');
console.log('✅ Largura total no Estudar OK');
