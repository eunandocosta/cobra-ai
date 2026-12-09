// A barra de rolagem das telas fica na borda da janela, não no meio (2026-12-09).
const fs = require('fs');
const path = require('path');
const assert = (ok, msg) => { if (!ok) { console.error('FALHOU:', msg); process.exit(1); } };
const css = fs.readFileSync(path.join(__dirname, '../web/styles.css'), 'utf8');
const ds = fs.readFileSync(path.join(__dirname, '../web/design-system.css'), 'utf8');
const base = css.match(/\n    \.view-content \{[^}]*\}/);
assert(base, 'regra base de .view-content existe');
assert(/max-width:\s*none/.test(base[0]), 'a caixa que rola ocupa a largura toda');
assert(/margin:\s*0;/.test(base[0]), 'a caixa que rola não é centralizada por margem');
assert(/calc\(\(100% - 1100px\) \/ 2 \+ 24px\)/.test(base[0]), 'o conteúdo segue centralizado em 1100px pelo padding');
assert(/#tab-flashcards\.active\)\{max-width:none;overflow-x:clip;padding-left:24px;padding-right:24px\}/.test(ds), 'Quiz e flashcards seguem em largura total');
console.log('ok scrollbar_edge');
