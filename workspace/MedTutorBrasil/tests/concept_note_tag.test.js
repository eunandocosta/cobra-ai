// Etiqueta "já está em <aula>" no mapa de conceitos: fica dentro da coluna do
// conceito (quebra linha), com o nome inteiro da aula no title.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const css = fs.readFileSync(path.join(__dirname, '../web/design-system.css'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
assert(/\.concept-name > \.concept-tag\{[^}]*max-width:100%/.test(css), 'etiquetas do conceito não passam da largura da coluna');
assert(/\.concept-name > \.concept-note\{[^}]*white-space:normal/.test(css), 'a etiqueta da aula repetida quebra linha');
assert(app.includes('function conceptNoteHtml(note)') && app.includes('${conceptNoteHtml(notes?.get(concept.id))}'), 'o mapa usa a etiqueta com title');
assert(app.includes('text: `já está em ${short(seen.get(key))}`') && app.includes('Também está na aula'), 'texto claro e nome inteiro no title');
assert(!app.includes('`repete ${seen.get(key)}`'), 'o texto antigo "repete" saiu');
console.log('concept_note_tag ok');
// 2026-12-08: selo curto com balão no hover e no toque; colunas com número fixo.
assert(app.includes('function bindConceptNotePop(root)') && app.includes('data-note-pop='), 'o selo abre a descrição num balão (toque no celular)');
assert(app.includes("badge: 'já está em outra aula'"), 'o selo fica curto');
assert(/repeat\(var\(--concept-dims,3\)/.test(css) && !/\.concept-row\{[^}]*auto-fit/.test(css), 'colunas do quadro sem auto-fit (nada cai na faixa do checkbox)');
// Desde o mapa recolhido (2026-12-10) todo bloco ocupa a largura toda, um por linha.
assert(app.includes('class="concept-map-blocks is-folded"') && /\.concept-map-blocks\.is-folded\{display:flex;flex-direction:column/.test(css), 'todo bloco ocupa a largura toda');
console.log('concept_note_pop ok');
