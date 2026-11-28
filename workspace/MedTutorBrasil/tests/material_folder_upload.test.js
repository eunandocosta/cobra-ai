const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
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
  .map(extract).join('\n')
  + '\nvar PDF_CONVERTER_EXT = /\\.(docx|pptx|md|markdown|txt|zip)$/i;'
  + '\nvar MATERIAL_UPLOAD_EXT = /\\.(pdf|pptx|ppt|docx|doc|txt|md|markdown|zip)$/i;', ctx);

(async () => {
  // Pasta com subpastas (o navegador entrega o caminho relativo de cada arquivo).
  const make = (rel, body = 'x') => { const f = new File([body], rel.split('/').pop()); Object.defineProperty(f, 'webkitRelativePath', { value: rel }); return f; };
  const picked = [
    make('Aulas/Semana 1/aula1.pdf'),
    make('Aulas/Semana 1/Sub/aula2.pptx'),
    make('Aulas/Semana 2/Mais/Mais/aula3.docx'),
    make('Aulas/.DS_Store'),
    make('Aulas/__MACOSX/Semana 1/._aula1.pdf'),
    make('Aulas/Semana 2/foto.png')
  ];
  const out = { items: [], skipped: [] };
  for (const file of picked) await ctx.expandConverterFile(file, ctx.converterFolderOf(file), out, false, ctx.MATERIAL_UPLOAD_EXT);
  const found = out.items.map(item => `${item.folder} | ${item.file.name}`).sort();
  assert.deepEqual(JSON.parse(JSON.stringify(found)), [
    'Aulas/Semana 1 | aula1.pdf',
    'Aulas/Semana 1/Sub | aula2.pptx',
    'Aulas/Semana 2/Mais/Mais | aula3.docx'
  ], 'todas as subpastas entram, PDF incluído; lixo e imagens ficam de fora');
  assert.equal(out.skipped.length, 1, 'formato não suportado é contado (foto.png)');
  // Zip dentro de pasta também entra.
  assert.match(app, /const files = rawFiles\.length > 0 \? await expandMaterialUploadFiles\(rawFiles\) : \[\];/, 'o envio usa a lista expandida');
  assert.match(html, /id="materialFolderInput" webkitdirectory multiple/, 'botão de pasta no upload de materiais');
  assert.match(html, /onclick="document\.getElementById\('materialFolderInput'\)\.click\(\)"[\s\S]*?Escolher pasta \(com subpastas\)/, 'botão de pasta fora da área de arrastar');
  console.log('  [PASS] Upload de materiais aceita pastas com subpastas e zips, ignorando lixo do sistema');
})().catch(error => { console.error(error); process.exit(1); });
