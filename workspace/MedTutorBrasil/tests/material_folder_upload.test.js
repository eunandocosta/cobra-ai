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

// Arrastar e soltar de pasta: percorre subpastas (simulação das entradas do navegador).
(async () => {
  const ctxDrop = vm.createContext({ File, Promise, console, setTimeout, clearTimeout });
  vm.runInContext('var DROP_ENTRY_TIMEOUT_MS = 50;\n' + ['withDropTimeout', 'readDroppedDirectoryEntries', 'collectDroppedEntry'].map(extract).join('\n'), ctxDrop);
  const fileEntry = name => ({ isFile: true, isDirectory: false, name, file: (ok) => ok(new File(['x'], name)) });
  const dirEntry = (name, children) => ({
    isFile: false, isDirectory: true, name,
    createReader: () => { let sent = false; return { readEntries: (ok) => { if (sent) return ok([]); sent = true; ok(children); } }; }
  });
  const root = dirEntry('Aulas', [
    fileEntry('aula1.pdf'),
    dirEntry('Semana 2', [fileEntry('aula2.pptx'), dirEntry('Extra', [fileEntry('aula3.docx')])])
  ]);
  const out = [];
  await ctxDrop.collectDroppedEntry(root, '', out);
  const paths = out.map(f => f.webkitRelativePath).sort();
  assert.deepEqual(JSON.parse(JSON.stringify(paths)), ['Aulas/Semana 2/Extra/aula3.docx', 'Aulas/Semana 2/aula2.pptx', 'Aulas/aula1.pdf']);
  console.log('  [PASS] Pasta arrastada é lida com subpastas e caminho relativo');

  // Safari: um retorno que nunca chega não pode travar a leitura da pasta inteira.
  const hung = { isFile: true, isDirectory: false, name: 'nuvem.pdf', file: () => {} };
  const outHung = []; const skippedHung = [];
  await ctxDrop.collectDroppedEntry(dirEntry('Aulas', [hung, fileEntry('ok.pdf')]), '', outHung, skippedHung);
  assert.deepEqual(JSON.parse(JSON.stringify(outHung.map(f => f.webkitRelativePath))), ['Aulas/ok.pdf']);
  assert.deepEqual(JSON.parse(JSON.stringify(skippedHung)), ['Aulas/nuvem.pdf']);
  console.log('  [PASS] Arquivo arrastado sem resposta do navegador é ignorado, sem travar');
})().catch(error => { console.error(error); process.exit(1); });

// Lote grande: análises em paralelo e alocação cedendo a vez ao navegador a cada item.
(() => {
  const preload = extract('preloadQueueAnalysisAndSuggestions');
  assert.match(preload, /const PRELOAD_CONCURRENCY = 3;/, 'análises de IA rodam 3 por vez');
  assert.match(preload, /await Promise\.all\(Array\.from\(\{ length: Math\.min\(PRELOAD_CONCURRENCY, total\) \}, worker\)\)/);
  const allocateAll = extract('allocateAllPendingQueueItems');
  assert.match(allocateAll, /await new Promise\(resolve => setTimeout\(resolve, 0\)\);[\s\S]*applyConfirmedMaterialAllocation/, 'cada item cede a vez antes de alocar');
  assert.match(allocateAll, /refreshScreensAfterMaterialAllocation\(\);/, 'a tela é redesenhada uma vez no fim do lote');
  const apply = extract('applyConfirmedMaterialAllocation');
  assert.match(apply, /if \(!window\.isBatchAllocatingMaterials\) saveChatDriveMaterials\(\);/, 'em lote não salva tudo na nuvem a cada item');
  assert.match(apply, /if \(window\.isBatchAllocatingMaterials\) return;/, 'em lote não redesenha a tela a cada item');
  console.log('  [PASS] Lote grande: IA em paralelo e alocação sem congelar a tela');
})();

// Salvamento completo da lista: no máximo um em andamento e um na fila.
(async () => {
  const save = extract('saveAllChatDriveMaterialsToCloud');
  let running = 0, maxRunning = 0, calls = 0;
  const ctxSave = vm.createContext({ Promise, chatDriveMaterials: [1], chatDriveMaterialsSaveInFlight: null, chatDriveMaterialsSaveQueued: null,
    MedTutorFirebaseService: { saveAllMaterials: async () => { calls++; running++; maxRunning = Math.max(maxRunning, running); await new Promise(r => setTimeout(r, 5)); running--; } } });
  vm.runInContext('var chatDriveMaterialsSaveInFlight = null; var chatDriveMaterialsSaveQueued = null;\n' + save, ctxSave);
  await Promise.all(Array.from({ length: 15 }, () => ctxSave.saveAllChatDriveMaterialsToCloud()));
  assert.equal(maxRunning, 1, 'nunca dois envios completos ao mesmo tempo');
  assert.equal(calls, 2, '15 pedidos seguidos viram 2 envios');
  console.log('  [PASS] Salvamento da lista inteira não se acumula em paralelo');
})().catch(error => { console.error(error); process.exit(1); });
