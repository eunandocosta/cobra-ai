// PDF.js e Supabase deixam de ser baixados em toda abertura do app e passam a
// carregar na primeira vez em que são necessários, sem mudar o que fazem.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');

assert.doesNotMatch(html, /<script[^>]+pdf\.js\/3\.11\.174\/pdf\.min\.js/, 'o index.html não baixa o PDF.js na abertura');
assert.doesNotMatch(html, /<script[^>]+supabase-js@2\/dist\/umd\/supabase\.min\.js/, 'o index.html não baixa o Supabase na abertura');
assert.match(html, /firebase-firestore-compat\.js/, 'o Firebase continua carregando na abertura');

// Cada uso espera a biblioteca antes de consultar o objeto global.
const pdfText = app.slice(app.indexOf("if (file.type === 'application/pdf'"), app.indexOf("if (file.type === 'application/pdf'") + 900);
assert.match(pdfText, /await ensurePdfJsLoaded\(\);\s*if \(window\.pdfjsLib\)/, 'a leitura de texto do PDF carrega o PDF.js antes');
const pdfPages = app.slice(app.indexOf('async function extractPdfVisualPages('), app.indexOf('async function extractPdfVisualPages(') + 400);
assert.match(pdfPages, /await ensurePdfJsLoaded\(\);\s*if \(!window\.pdfjsLib\) return \[\];/, 'as páginas do PDF carregam o PDF.js antes');
const supabaseInit = app.slice(app.indexOf('supabaseStorageInitPromise = (async () => {'), app.indexOf('supabaseStorageInitPromise = (async () => {') + 300);
assert.match(supabaseInit, /await ensureSupabaseLoaded\(\);\s*if \(!window\.supabase\?\.createClient\)/, 'o Supabase é carregado antes de criar o cliente');
const professorExamPages = app.slice(app.indexOf('async function pdfPagesToInlineImages('), app.indexOf('async function pdfPagesToInlineImages(') + 300);
assert.match(professorExamPages, /await ensurePdfJsLoaded\(\);\s*if \(!window\.pdfjsLib\) return \[\];/, 'as páginas da prova do professor carregam o PDF.js antes');
assert.equal((app.match(/window\.pdfjsLib/g) || []).length, 14, 'nenhum outro uso do PDF.js sem carregamento');

// Comportamento do carregador: uma só tag por biblioteca, nova tentativa após falha.
const start = app.indexOf('    const MEDTUTOR_PDFJS_SRC');
const end = app.indexOf('    async function getSupabaseStorageClient() {');
const loaderSource = app.slice(start, end);
function makeContext() {
  const appended = [];
  const window = {};
  const document = {
    createElement: () => ({ remove() { this.removed = true; } }),
    head: { appendChild: script => appended.push(script) }
  };
  const ctx = vm.createContext({ window, document, Promise });
  vm.runInContext(`${loaderSource}; this.api = { ensurePdfJsLoaded, ensureSupabaseLoaded };`, ctx);
  return { ctx, window, appended };
}

(async () => {
  const { ctx, window, appended } = makeContext();
  const a = ctx.api.ensurePdfJsLoaded();
  const b = ctx.api.ensurePdfJsLoaded();
  assert.equal(appended.length, 1, 'dois usos simultâneos criam uma única tag de script');
  assert.equal(appended[0].src, 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js', 'mesma versão do PDF.js de antes');
  window.pdfjsLib = { GlobalWorkerOptions: {} };
  appended[0].onload();
  assert.equal(await a, true);
  assert.equal(await b, true);
  assert.equal(await ctx.api.ensurePdfJsLoaded(), true, 'já carregado: não baixa de novo');
  assert.equal(appended.length, 1);

  const s1 = ctx.api.ensureSupabaseLoaded();
  assert.equal(appended[1].src, 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js', 'mesma origem do Supabase de antes');
  appended[1].onerror();
  assert.equal(await s1, false, 'falha de rede: o uso segue o caminho de erro que já existia');
  assert.equal(appended[1].removed, true);
  const s2 = ctx.api.ensureSupabaseLoaded();
  assert.equal(appended.length, 3, 'depois de uma falha, o próximo uso tenta de novo');
  window.supabase = { createClient() {} };
  appended[2].onload();
  assert.equal(await s2, true);

  console.log('  [PASS] PDF.js e Supabase carregam sob demanda, uma vez, com nova tentativa após falha');
})().catch(error => { console.error(error); process.exit(1); });
