const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const AcademicReportRenderer = require('../web/academic-report-renderer');

const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');

// Entrada no menu do usuário e modal do conversor.
assert.match(html, /onclick="openPdfConverterModal\(\)"[\s\S]*?Conversor para PDF/, 'entrada Conversor para PDF no menu do usuário');
assert.match(html, /id="pdfConverterModal"/, 'modal do conversor');
assert.match(html, /accept="\.docx,\.pptx,\.md,\.markdown,\.txt,\.zip" multiple/, 'aceita Word, PowerPoint, Markdown, TXT e zip, vários arquivos');
assert.match(html, /id="pdfConverterFolder" webkitdirectory multiple/, 'aceita pastas');

// Sem cota: nenhuma verificação de limite de arquivos ou de quantidade.
const section = app.slice(app.indexOf('async function runPdfConverter()'), app.indexOf('function converterFolderOf(file)'));
assert.doesNotMatch(section, /quota|\bcota\b|limite de (arquivos|itens)|máximo de/i, "conversor não tem limite de arquivos");
assert.match(section, /extractTextFromPptx\(file\)/, 'PowerPoint usa o extrator de slides');
assert.match(section, /extractTextFromFile\(file\)/, 'Word, Markdown e TXT usam o leitor de arquivos');
assert.match(section, /window\.print\(\);/, 'PDF sai pela impressão (Salvar como PDF)');

// Markdown vira HTML com títulos e listas.
const md = AcademicReportRenderer.render('# Título\n\nTexto.\n\n- um\n- dois', {});
assert.match(md, /<h2|<h1/, 'título markdown renderizado');
assert.match(md, /<li>um<\/li>/, 'lista renderizada');
console.log('  [PASS] Conversor ilimitado de Word, Markdown, PowerPoint e TXT para PDF');
