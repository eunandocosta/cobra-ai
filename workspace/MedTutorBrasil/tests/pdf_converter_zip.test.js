const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');

const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
function extract(name) {
  const match = app.match(new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`));
  if (!match) throw new Error(`Função ${name} não encontrada`);
  let depth = 0;
  for (let i = app.indexOf('{', match.index); i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}' && --depth === 0) return app.slice(match.index, i + 1);
  }
  throw new Error(`Função ${name} sem fechamento`);
}
const ctx = vm.createContext({ TextDecoder, DecompressionStream, Response, Uint8Array, DataView, File, Date, console, Promise });
vm.runInContext(['readZipEntries', 'inflateZipEntry', 'converterIsIgnored', 'expandConverterFile', 'converterFolderOf']
  .map(extract).join('\n') + '\nvar PDF_CONVERTER_EXT = /\\.(docx|pptx|md|markdown|txt|zip)$/i;', ctx);

// Monta um zip (deflate) com as entradas dadas.
function buildZip(entries) {
  const locals = []; const centrals = []; let offset = 0;
  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name); const raw = Buffer.from(data); const body = zlib.deflateRawSync(raw);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(body.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(body.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBytes.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, body); centrals.push(central, nameBytes); offset += 30 + nameBytes.length + body.length;
  }
  const cb = Buffer.concat(centrals); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cb.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cb, end]);
}

(async () => {
  // zip externo com: uma aula em pasta, um zip interno e arquivos ignorados
  const inner = buildZip([{ name: 'Semana 2/aula_b.md', data: '# Aula B\n\nTexto B.' }]);
  const outer = buildZip([
    { name: 'Semana 1/aula_a.txt', data: 'Texto A.' },
    { name: 'Semana 1/', data: '' },
    { name: '__MACOSX/Semana 1/._aula_a.txt', data: 'lixo' },
    { name: 'Semana 1/.oculto.txt', data: 'oculto' },
    { name: 'interno.zip', data: inner }
  ]);
  const zipFile = new ctx.File([outer], 'material.zip');
  const out = { items: [], skipped: [] };
  await ctx.expandConverterFile(zipFile, 'Disciplina X', out);
  const names = out.items.map(item => `${item.folder} | ${item.file.name}`).sort();
  assert.deepEqual(names, [
    'Disciplina X/material/Semana 1 | aula_a.txt',
    'Disciplina X/material/interno/Semana 2 | aula_b.md'
  ], 'zips são abertos recursivamente e o caminho das pastas é preservado');
  assert.ok(out.items.every(item => item.fromZip === true), 'itens de zip são marcados');
  assert.equal(ctx.converterIsIgnored('__MACOSX/x.txt'), true, 'ignora lixo do macOS');
  assert.equal(ctx.converterIsIgnored('pasta/.oculto.txt'), true, 'ignora arquivos ocultos');
  assert.equal(ctx.converterFolderOf({ webkitRelativePath: 'Aulas/Cardio/a.docx' }), 'Aulas/Cardio', 'pasta vem do caminho relativo');
  console.log('  [PASS] Zips (inclusive aninhados) e pastas são abertos, com caminho preservado e lixo ignorado');
})().catch(error => { console.error(error); process.exit(1); });
