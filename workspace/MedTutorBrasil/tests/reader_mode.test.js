// Modo leitura do Tratado (opção A): coluna central, sumário, marcações na
// nuvem e "Virar flashcard". Testa as funções puras e as ligações no HTML,
// sem chamar IA nem Firestore.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const reader = require(path.join(root, 'web/reader-mode.js'));
const server = require(path.join(root, 'src/modules/leitura/leitura.marks.js'));
const index = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'web/reader-mode.css'), 'utf8');
const app = fs.readFileSync(path.join(root, 'web/app.js'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'web/service-worker.js'), 'utf8');
const entry = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');

// Citação: acha a ocorrência certa quando o trecho se repete.
const text = 'A pele tem epiderme. Na derme há vasos. A epiderme é avascular e a epiderme se renova.';
const second = text.indexOf('epiderme', text.indexOf('epiderme') + 1);
const quote = reader.buildQuote(text, second, second + 'epiderme'.length);
assert.deepStrictEqual(reader.locateQuote(text, quote), { start: second, end: second + 8 }, 'acha a segunda ocorrência pelo contexto');
assert.strictEqual(reader.locateQuote(text, { exact: 'não existe' }), null);
assert.strictEqual(reader.locateQuote('', { exact: '' }), null);

// Chave do documento estável e curta.
const k1 = reader.docKeyFor('Dermatologia Clínica: Pele', 'ISH 2');
assert.strictEqual(k1, reader.docKeyFor('Dermatologia Clínica: Pele', 'ISH 2'));
assert.notStrictEqual(k1, reader.docKeyFor('Dermatologia Clínica: Pele', 'ISH 3'));
assert.ok(server.validDocId(k1), `chave aceita pelo servidor: ${k1}`);
assert.ok(server.validDocId(reader.docKeyFor('', '')), 'chave vazia ainda é válida');

// Junção: vale a edição mais nova; lápide não volta.
const base = { id: 'mk1', color: 'y', quote: { exact: 'epiderme' }, createdAt: 1, updatedAt: 10 };
const edited = { ...base, color: 'g', updatedAt: 20 };
assert.strictEqual(reader.mergeMarks([base], [edited])[0].color, 'g');
assert.strictEqual(reader.mergeMarks([edited], [base])[0].color, 'g');
const tomb = { id: 'mk1', deleted: true, updatedAt: 30 };
assert.strictEqual(reader.liveMarks(reader.mergeMarks([edited], [tomb])).length, 0, 'remoção vence a edição mais antiga');
assert.strictEqual(server.mergeMarks([edited], [tomb]).filter(m => !m.deleted).length, 0, 'servidor faz a mesma junção');
assert.strictEqual(server.mergeMarks([base], [edited])[0].color, 'g');

// Servidor: limpa e limita campos, aceita os extras do leitor de PDF.
const clean = server.sanitizeMark({ id: 'abc', color: 'x', quote: { exact: 'a'.repeat(900), prefix: 'p'.repeat(90) }, note: 'n'.repeat(2000), source: 'pdf', sourceId: 'arq1', page: 3, evil: '<script>' });
assert.strictEqual(clean.color, 'y');
assert.strictEqual(clean.quote.exact.length, 600);
assert.strictEqual(clean.quote.prefix.length, 48);
assert.strictEqual(clean.note.length, 1000);
assert.strictEqual(clean.page, 3);
assert.strictEqual(clean.source, 'pdf');
assert.ok(!('evil' in clean));
assert.strictEqual(server.sanitizeMark({ id: 'bad id!', quote: { exact: 'x' } }), null);
assert.strictEqual(server.sanitizeMark({ id: 'ok1', quote: { exact: '  ' } }), null);
const many = Array.from({ length: 400 }, (_, i) => ({ id: `m${i}`, quote: { exact: `t${i}` }, createdAt: i + 1, updatedAt: i + 1 }));
assert.ok(server.mergeMarks(many, []).length <= server.MAX_MARKS, 'limite de marcações por documento');
assert.ok(!server.validDocId('../x') && !server.validDocId('AB'), 'id do documento validado');

// Tamanho do texto dentro da faixa.
assert.strictEqual(reader.clampFont(40), 26);
assert.strictEqual(reader.clampFont(5), 14);

// HTML: janela em tela cheia, sumário, lista de marcações, balão, barra do celular.
for (const id of ['rdScroll', 'rdToc', 'rdMarksList', 'rdPop', 'rdProgress', 'rdMenuAa', 'rdMenuExport', 'readerModalContent', 'readerModalTitle', 'readerModalSubtitle', 'btnToggleReaderTheme']) {
  assert.ok(index.includes(`id="${id}"`), `index.html tem #${id}`);
}
assert.ok(/id="readerModal"[^>]*class|class="modal-overlay rd-overlay" id="readerModal"/.test(index), 'Tratado usa o modo leitura');
assert.ok(!/class="modal-overlay mt-sheet" id="readerModal"/.test(index), 'Tratado saiu do painel lateral');
for (const icon of ['bookmarks', 'download', 'format_underlined', 'ink_highlighter', 'text_fields', 'toc']) {
  assert.ok(new RegExp(`icon_names=[^"]*\\b${icon}\\b`).test(index), `ícone ${icon} carregado`);
}
assert.ok(/reader-mode\.css\?v=/.test(index) && /reader-mode\.js\?v=/.test(index), 'arquivos do modo leitura no index');
assert.ok(sw.includes('/reader-mode.js?v=') && sw.includes('/reader-mode.css?v='), 'service worker guarda os arquivos novos');

// CSS: coluna de ~66 caracteres, 18 px, entrelinha 1,65, tabela larga, impressão limpa.
assert.ok(/max-width:\s*68ch/.test(css), 'coluna de leitura de 68ch');
assert.ok(/--rd-fs:\s*18px/.test(css), 'texto de 18 px');
assert.ok(/line-height:\s*1\.65/.test(css), 'entrelinha 1,65');
assert.ok(/text-align:\s*left/.test(css), 'texto alinhado à esquerda');
assert.ok(/\.rd-wide[\s\S]*width:\s*min\(900px/.test(css), 'tabela pode passar da coluna até 900 px');
assert.ok(/@media print[\s\S]*\.rd-toc[\s\S]*display:\s*none/.test(css), 'impressão esconde sumário e marcações');
assert.ok(/data-rd-theme="dark"/.test(css), 'leitura escura própria');

// app.js delega tamanho e tema ao modo leitura.
assert.ok(/function changeReaderFontSize\(delta\) \{[\s\S]{0,200}MedTutorReader\.changeFont/.test(app));
assert.ok(/function toggleReaderTheme\(\) \{[\s\S]{0,200}MedTutorReader\.toggleTheme/.test(app));
assert.ok(typeof app.match(/function storeDerivedQuestion\(/) === 'object', 'Virar flashcard usa storeDerivedQuestion');

// Servidor: rota registrada e regra só deixa o dono ler.
assert.ok(entry.includes("app.use('/api/leitura', require('./src/modules/leitura/leitura.routes'))"));
assert.ok(/match \/marcacoes_leitura\/\{docId\} \{\s*allow read: if isOwner\(userId\);\s*allow write: if false;/.test(rules));

console.log('✅ reader_mode: coluna central, marcações na nuvem e flashcard ok');
