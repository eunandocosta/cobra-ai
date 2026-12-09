const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('🧪 Iniciando testes da largura total no Estudar...');
const css = fs.readFileSync(path.join(__dirname, '..', 'web', 'design-system.css'), 'utf8');
const block = css.slice(css.indexOf('Estudar (quiz e flashcards) ocupa toda a largura'));
assert(block.length > 100, 'bloco de largura total deve existir');
assert(/\.view-content:has\(> #tab-quizzes\.active\)[^{]*\{max-width:none;overflow-x:clip;padding-left:24px;padding-right:24px\}/.test(block), 'área de estudo sem limite de 1100 px e sem rolagem horizontal');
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

// A navegação presa do quiz não cobre a barra "Modo de Estudo" nem os nomes do menu lateral.
{
  const navRule = css.match(/#quizDeck \.quiz-carousel-nav-top\{[^}]*\}/)[0];
  assert(!navRule.includes('box-shadow'), 'fundo extra acima da navegação só quando presa (senão cobre a barra Modo de Estudo)');
  assert(css.includes('#quizDeck .quiz-carousel-nav-top.is-stuck{box-shadow'), 'fundo extra só com .is-stuck');
  const sidebarZ = Number(css.match(/\.app-root \.sidebar\{z-index:(\d+)\}/)[1]);
  const navZ = Number(navRule.match(/z-index:(\d+)/)[1]);
  const dockZ = Number(css.match(/\.mt-answer-dock\{[^}]*z-index:(\d+)/)[1]);
  assert(sidebarZ > navZ && sidebarZ > dockZ, 'menu lateral acima da navegação presa e da barra de resposta');
  const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  assert(app.includes("nav.classList.toggle('is-stuck'"), 'app marca a navegação presa');
  console.log('  [PASS] Navegação presa não cobre a barra Modo de Estudo nem o menu');
}
