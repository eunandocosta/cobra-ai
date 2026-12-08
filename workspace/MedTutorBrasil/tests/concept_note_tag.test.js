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
