const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');

// Escolha da disciplina do lote antes do envio.
assert.match(html, /id="universalBatchSubjectSelect"/, 'seletor de disciplina do lote no upload');
assert.match(app, /function populateUniversalBatchSubjects\(\)/, 'lista as disciplinas da grade');
assert.match(app, /populateUniversalBatchSubjects\(\);\s*modal\.classList\.add\('active'\);/, 'preenche a lista ao abrir o upload');

// Com disciplina escolhida: todos os itens vão para ela e a alocação é automática.
assert.match(app, /const batchSubject = document\.getElementById\('universalBatchSubjectSelect'\)\?\.value \|\| '';\s*if \(batchSubject\) queue\.forEach\(item => \{ item\.forcedSubject = batchSubject; \}\);/, 'disciplina do lote marcada em cada item');
assert.match(app, /await startItemByItemAllocationQueue\(queue, Boolean\(batchSubject\)\);/, 'com disciplina do lote, alocação automática');
assert.match(app, /const finalSubject = item\.forcedSubject \|\| \(candidate/, 'alocação em lote respeita a disciplina escolhida');
assert.match(app, /const finalSubj = pendingUploadMaterial\.forcedSubject \|\| \(candidate/, 'material único respeita a disciplina escolhida');
console.log('  [PASS] Disciplina escolhida antes do envio vale para o lote inteiro, sem perguntar arquivo a arquivo');
