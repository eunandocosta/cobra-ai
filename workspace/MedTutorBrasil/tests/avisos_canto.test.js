// Pilha de avisos do canto (opção A, 2026-12-08).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'web', 'design-system.css'), 'utf8');
const index = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');

// 1. Chamada à API não abre mais "Processando solicitação · REQ…" (só falha).
const start = app.slice(app.indexOf('      start(url, method) {'), app.indexOf('      startOperation('));
assert(!/showWorking\(\)/.test(start), 'start() não mostra cartão de "em andamento"');
const finish = app.slice(app.indexOf('      finish(requestId, url, method, response'), app.indexOf('      fail(requestId, url, method, error)'));
assert(/if \(ok\) return;/.test(finish), 'sucesso não abre cartão');
assert(/state: 'error'/.test(finish), 'falha continua aparecendo');

// 2. Tudo vai para a mesma pilha.
assert(/function mtCornerHost\(\)/.test(app) && /function mtCornerCard\(/.test(app));
assert(/mtCornerAdopt\(card\)/.test(app) && /mtCornerAdopt\(pill\)/.test(app) && /mtCornerAdopt\(panel\)/.test(app), 'progresso, pílula e falhas entram na pilha');
assert(/getElementById\('mtCorner'\)/.test(index) && /class="mt-corner-card__title">Versão nova do MedTutor/.test(index), 'versão nova entra na pilha');
assert(/\.mt-corner\{position:fixed;right:24px;bottom:24px/.test(css));
assert(/@media \(max-width:899px\)\{\.mt-corner\{left:10px;right:10px;width:auto;bottom:calc\(76px/.test(css), 'celular: largura toda, acima da navegação');

// 3. Resultado da geração vira cartão com números, sem janela.
assert(!/title: 'Quiz e flashcards gerados' \}\)/.test(app), 'sem appAlert do resultado');
const htmlStart = app.indexOf('function aiStudyResultHtml(');
const htmlEnd = app.indexOf('function showAiStudyResultCard(');
const escapeHtml = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const aiStudyResultHtml = new Function('escapeHtml', app.slice(htmlStart, htmlEnd) + '; return aiStudyResultHtml;')(escapeHtml);
const html = aiStudyResultHtml({ created: 22, planned: 27, lessons: 9, perConcept: 1, withoutNew: 2, failures: ['Urticária: <falha>'], appliedTag: 'Busca 07/12' });
assert(/is-big">22</.test(html) && /<b>9<\/b><span>aulas/.test(html) && /<b>27<\/b><span>previstas/.test(html));
assert(/Busca 07\/12/.test(html) && /2 aulas sem questão nova · 1 falha/.test(html));
assert(/&lt;falha&gt;/.test(html) && !/<falha>/.test(html), 'texto escapado');
const clean = aiStudyResultHtml({ created: 1, planned: 0, lessons: 1, perConcept: 2, withoutNew: 0, failures: [], appliedTag: '' });
assert(/questão nova</.test(clean) && !/<details/.test(clean) && !/previstas/.test(clean), 'sem problemas não mostra detalhes');

// 4. Figura esperando: bloco no tamanho da figura, sem emoji.
assert(/class="mt-figure-wait" role="status"/.test(app) && !/🖼️ Preparando a \$\{figureNoun\}/.test(app));
assert(/\.mt-figure-wait\{/.test(css));
console.log('avisos_canto.test.js OK');
