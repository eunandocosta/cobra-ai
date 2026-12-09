// Meus PDFs: só Premium e admin guardam; o resto abre e lê sem guardar.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { PassThrough, Readable, Writable } = require('node:stream');

const service = require('../src/modules/pdfs/pdfs.service');

// ---------- regras puras ----------
// Fase de testes: só o admin guarda; o Premium só vale com PDF_PREMIUM_ENABLED.
delete process.env.PDF_PREMIUM_ENABLED;
assert.equal(service.canStore({ role: 'user', premium: { active: true } }), false, 'Premium ainda não guarda na fase de testes');
assert.equal(service.storageEnabled(), true, 'guardar ligado por padrão (para o admin)');
process.env.PDF_PREMIUM_ENABLED = 'true';
assert.equal(service.canStore({ role: 'admin' }), true, 'admin sempre guarda');
assert.equal(service.canStore({ role: 'user' }), false, 'freemium não guarda');
assert.equal(service.canStore({ role: 'partner' }), false, 'parceiro sem Premium não guarda');
assert.equal(service.canStore({ role: 'user', premium: { active: true } }), true, 'Premium guarda');
assert.equal(service.canStore({ role: 'user', premium: { active: false } }), false);
assert.equal(service.canStore({ role: 'user', premium: { active: true, expiresAtMs: Date.now() - 1000 } }), false, 'Premium vencido não guarda');
assert.equal(service.canStore({ role: 'Admin' }), false, 'comparação estrita do papel');

assert.equal(service.checkUpload({ allowed: false, declaredBytes: 10, usedBytes: 0 }).code, 'premium_required');
assert.equal(service.checkUpload({ allowed: true, declaredBytes: 0, usedBytes: 0 }).code, 'length_required');
assert.equal(service.checkUpload({ allowed: true, declaredBytes: service.maxFileBytes() + 1, usedBytes: 0 }).code, 'file_too_large');
assert.equal(service.checkUpload({ allowed: true, declaredBytes: 10, usedBytes: service.quotaBytes() - 5 }).code, 'quota_exceeded');
assert.equal(service.checkUpload({ allowed: true, declaredBytes: 10, usedBytes: 0 }).ok, true);
assert.equal(service.quotaBytes(), 2 * 1024 ** 3, 'cota padrão de 2 GB');

assert.equal(service.cleanPdfName(encodeURIComponent('../../etc/Aula 1\u0007.pdf')), 'Aula 1 .pdf');
assert.equal(service.cleanPdfName(''), 'Documento.pdf');
assert.equal(service.isValidPdfId(service.newPdfId()), true);
assert.equal(service.isValidPdfId('../x'), false);
assert.equal(service.storagePath('u1', 'abc'), 'pdfs_usuarios/u1/abc.pdf');

// ---------- servidor com Firebase falso ----------
const store = new Map(); // caminho do doc -> dados
const objects = new Map(); // caminho no bucket -> Buffer
const snap = (key) => ({ exists: store.has(key), id: key.split('/').pop(), data: () => store.get(key), get: field => store.get(key)?.[field] });
function docRef(key) {
  return {
    key,
    get: async () => snap(key),
    set: async (data, opts) => { store.set(key, opts?.merge ? { ...(store.get(key) || {}), ...data } : data); },
    update: async data => { if (!store.has(key)) throw new Error('missing'); store.set(key, { ...store.get(key), ...data }); },
    collection: name => collectionRef(`${key}/${name}`)
  };
}
function collectionRef(prefix) {
  return {
    doc: id => docRef(`${prefix}/${id}`),
    orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [...store.keys()].filter(k => k.startsWith(`${prefix}/`) && k.split('/').length === prefix.split('/').length + 1).map(snap) }) }) })
  };
}
const db = {
  collection: name => collectionRef(name),
  getAll: async (...refs) => refs.map(ref => snap(ref.key)),
  runTransaction: async fn => fn({ get: ref => ref.get(), set: (ref, data, opts) => ref.set(data, opts), delete: ref => store.delete(ref.key) })
};
const tokens = { 'tok-free': 'free', 'tok-premium': 'premium', 'tok-admin': 'admin' };
const fakeAdmin = {
  getFirebaseApp: () => ({}),
  getFirebaseAuth: () => ({ verifyIdToken: async token => { if (!tokens[token]) throw Object.assign(new Error('token'), { statusCode: 401 }); return { uid: tokens[token] }; } }),
  getFirebaseFirestore: () => db
};
const fakeBucket = {
  file: name => ({
    createWriteStream: () => { const parts = []; return new Writable({ write(chunk, enc, cb) { parts.push(chunk); cb(); }, final(cb) { objects.set(name, Buffer.concat(parts)); cb(); } }); },
    createReadStream: () => Readable.from([objects.get(name)]),
    delete: async () => { objects.delete(name); }
  })
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.endsWith('shared/firebase-admin')) return fakeAdmin;
  if (request === 'firebase-admin/storage') return { getStorage: () => ({ bucket: () => fakeBucket }) };
  if (request === 'firebase-admin/firestore') return { FieldValue: { serverTimestamp: () => new Date('2026-12-06T12:00:00Z') } };
  return originalLoad.apply(this, arguments);
};
const controller = require('../src/modules/pdfs/pdfs.controller');

function fakeRes() {
  const res = new PassThrough();
  res.statusCode = 200; res.headers = {}; res.headersSent = false; res.body = null;
  res.status = code => { res.statusCode = code; return res; };
  res.json = body => { res.body = body; res.headersSent = true; return res; };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  return res;
}
function uploadReq(token, buffer, name = 'Aula%201.pdf') {
  const req = Readable.from([buffer]);
  req.headers = { authorization: `Bearer ${token}`, 'content-length': String(buffer.length), 'x-pdf-name': name, 'x-pdf-pages': '3' };
  req.params = {}; req.body = {};
  return req;
}
const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

(async () => {
  // Chave de emergência: PDF_STORAGE_ENABLED=false desliga até para o admin.
  process.env.PDF_STORAGE_ENABLED = 'false';
  store.set('users/admin', { role: 'admin' });
  let off = fakeRes();
  await controller.list({ headers: { authorization: 'Bearer tok-admin' } }, off);
  assert.equal(off.body.canStore, false);
  assert.equal(off.body.storageEnabled, false);
  off = fakeRes();
  await controller.upload(uploadReq('tok-admin', pdfBytes), off);
  assert.equal(off.body.code, 'storage_disabled');
  assert.equal(objects.size, 0, 'com o Storage desligado nada vai para o bucket');
  delete process.env.PDF_STORAGE_ENABLED;

  store.set('users/free', { role: 'user' });
  store.set('users/premium', { role: 'user' });
  store.set('users/admin', { role: 'admin' });
  store.set('premium_access/premium', { active: true, source: 'admin' });

  // Freemium: lista vem com canStore=false e o envio é recusado sem gravar nada.
  let res = fakeRes();
  await controller.list({ headers: { authorization: 'Bearer tok-free' } }, res);
  assert.equal(res.body.canStore, false);
  res = fakeRes();
  await controller.upload(uploadReq('tok-free', pdfBytes), res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'premium_required');
  assert.equal(objects.size, 0, 'freemium não grava no bucket');

  // Premium guarda; a cota soma o tamanho.
  res = fakeRes();
  await controller.upload(uploadReq('tok-premium', pdfBytes), res);
  assert.equal(res.statusCode, 201, JSON.stringify(res.body));
  assert.equal(res.body.file.name, 'Aula 1.pdf');
  assert.equal(res.body.file.pages, 3);
  assert.equal(store.get('pdf_library/premium').usedBytes, pdfBytes.length);
  const savedId = res.body.file.id;
  assert.equal(objects.has(`pdfs_usuarios/premium/${savedId}.pdf`), true);

  // Admin guarda mesmo sem Premium.
  res = fakeRes();
  await controller.upload(uploadReq('tok-admin', pdfBytes), res);
  assert.equal(res.statusCode, 201);

  // Arquivo que não é PDF é recusado e não sobra no bucket.
  const before = objects.size;
  res = fakeRes();
  await controller.upload(uploadReq('tok-premium', Buffer.from('<html>oi</html>')), res);
  assert.equal(res.statusCode, 415);
  assert.equal(objects.size, before, 'arquivo recusado é apagado');

  // Cota cheia.
  store.set('pdf_library/premium', { usedBytes: service.quotaBytes() - 2 });
  res = fakeRes();
  await controller.upload(uploadReq('tok-premium', pdfBytes), res);
  assert.equal(res.body.code, 'quota_exceeded');
  store.set('pdf_library/premium', { usedBytes: pdfBytes.length });

  // Outro aluno não abre o PDF de quem guardou.
  res = fakeRes();
  await controller.download({ headers: { authorization: 'Bearer tok-free' }, params: { id: savedId } }, res);
  assert.equal(res.statusCode, 404);

  // Dono baixa; a página onde parou vai para a nuvem.
  res = fakeRes();
  const chunks = [];
  res.on('data', chunk => chunks.push(chunk));
  await controller.download({ headers: { authorization: 'Bearer tok-premium' }, params: { id: savedId } }, res);
  assert.equal(Buffer.concat(chunks).toString(), pdfBytes.toString());
  assert.equal(res.headers['content-type'], 'application/pdf');
  res = fakeRes();
  await controller.update({ headers: { authorization: 'Bearer tok-premium' }, params: { id: savedId }, body: { lastPage: 7 } }, res);
  assert.equal(store.get(`pdf_library/premium/arquivos/${savedId}`).lastPage, 7);

  // Quem perde o Premium ainda vê e apaga o que guardou, mas não guarda mais.
  store.set('premium_access/premium', { active: false });
  res = fakeRes();
  await controller.list({ headers: { authorization: 'Bearer tok-premium' } }, res);
  assert.equal(res.body.canStore, false);
  assert.equal(res.body.files.length, 1);
  res = fakeRes();
  await controller.remove({ headers: { authorization: 'Bearer tok-premium' }, params: { id: savedId } }, res);
  assert.equal(res.body.usedBytes, 0);
  assert.equal(objects.has(`pdfs_usuarios/premium/${savedId}.pdf`), false);

  Module._load = originalLoad;

  // ---------- front ----------
  const web = path.join(__dirname, '..', 'web');
  const index = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(web, 'app.js'), 'utf8');
  const lib = fs.readFileSync(path.join(web, 'pdf-library.js'), 'utf8');
  const announcements = fs.readFileSync(path.join(web, 'announcements.js'), 'utf8');
  const routes = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
  assert.match(index, /onclick="openMyPdfs\(\)"/, 'menu do perfil abre Meus PDFs');
  assert(/function openMyPdfs\(/.test(app));
  assert(/\/pdf-library\.js\?v=\$\{MEDTUTOR_PDF_LIBRARY_VERSION\}/.test(app), 'leitor carregado só sob demanda');
  assert.doesNotMatch(index, /<script[^>]+pdf-library\.js/, 'leitor fora do carregamento inicial');
  for (const icon of lib.match(/icon\('([a-z_]+)'\)/g).map(m => m.slice(6, -2))) {
    assert(new RegExp(`icon_names=[^"]*\\b${icon}\\b`).test(index), `ícone ${icon} no subconjunto da fonte`);
  }
  assert.match(index, /id="tab-pdfs"/, 'tela própria do repositório de PDFs');
  assert.match(index, /id="navLinkPdfs" hidden style="display: none;"/, 'item do menu começa escondido (só admin)');
  assert.match(index, /id="btnSaveReportPdf"[^>]*onclick="saveActiveReportToMyPdfs\(\)"/, 'botão no relatório');
  assert.match(index, /id="btnSaveReportPdfBar"[^>]*onclick="saveActiveReportToMyPdfs\(\)"/, 'botão também na barra do celular');
  assert(/if \(tabId === 'pdfs' && !isMyPdfsAllowed\(\)\) tabId = 'home'/.test(app), 'quem não é admin não entra na tela');
  assert(/function closeModals\(\) \{\s*\n\s*if \(guardUnsavedReportClose\(\)\) return;/.test(app), 'aviso ao fechar o relatório sem salvar');
  assert(/Fechar sem salvar/.test(app));
  assert.match(lib, /saveReportAsPdf/);
  assert.doesNotMatch(lib, /text: 'Guardar PDF'/, 'PDF entra pelo relatório, não por envio do aparelho');
  assert.match(lib, /MAX_RENDERED_PAGES = 6/, 'limite de páginas desenhadas para o Safari');
  assert.match(lib, /Este PDF não fica guardado/, 'aviso para quem não é Premium');
  assert.match(announcements, /\/premium`/, 'admin liga o Premium no painel');
  assert.match(routes, /app\.use\('\/api\/pdfs'/);

  // ---------- Modo leitura do PDF (texto das páginas + marcações) ----------
  const vm = require('vm');
  const sandbox = { window: {}, document: undefined, console };
  vm.runInNewContext(lib, sandbox);
  const pdfLib = sandbox.window.MedTutorPdfLibrary;
  const item = (str, y, h = 10, hasEOL = true) => ({ str, transform: [h, 0, 0, h, 50, y], height: h, hasEOL });
  const blocks = pdfLib._blocksFromTextItems([
    item('Insuficiência Cardíaca', 760, 18),
    item('A insuficiência cardíaca é uma síndrome clí-', 730),
    item('nica complexa em que o coração não bombeia', 718),
    item('sangue suficiente.', 706),
    item('Classificação NYHA:', 680),
    item('classe I sem sintomas.', 668)
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(blocks)), [
    { type: 'h', text: 'Insuficiência Cardíaca' },
    { type: 'p', text: 'A insuficiência cardíaca é uma síndrome clínica complexa em que o coração não bombeia sangue suficiente.' },
    { type: 'p', text: 'Classificação NYHA: classe I sem sintomas.' }
  ], 'linhas viram parágrafos, hífen de quebra some, título maior vira subtítulo');
  // Sem hasEOL: a troca de altura (y) também quebra a linha.
  const noEol = pdfLib._blocksFromTextItems([item('Primeira ', 700, 10, false), item('linha', 700, 10, false), item('segunda linha', 688, 10, false)]);
  assert.equal(noEol.length, 1);
  assert.equal(noEol[0].text, 'Primeira linha segunda linha');
  assert.deepEqual(JSON.parse(JSON.stringify(pdfLib._blocksFromTextItems([]))), []);
  assert.equal(pdfLib._readingDocKey({ storedId: 'a'.repeat(24) }), `pdf-${'a'.repeat(24)}`);
  const localKey = pdfLib._readingDocKey({ name: 'Harrison.PDF', size: 1234 });
  assert.match(localKey, /^pdf-local-[a-z0-9]+$/);
  assert.equal(localKey, pdfLib._readingDocKey({ name: 'harrison.pdf', size: 1234 }), 'mesmo arquivo, mesma chave');
  assert.notEqual(localKey, pdfLib._readingDocKey({ name: 'harrison.pdf', size: 99 }));
  const { validDocId } = require('../src/modules/leitura/leitura.marks');
  if (typeof validDocId === 'function') {
    assert(validDocId(localKey) && validDocId(`pdf-${'a'.repeat(24)}`), 'chave aceita pelo servidor de marcações');
  }
  const html = pdfLib._readingHtml({ name: 'Aula <1>', docKey: localKey, storedId: '', pages: [[{ type: 'p', text: 'x < y' }], []], totalPages: 3 });
  assert.match(html, /data-rd-doc-key="pdf-local-/);
  assert.match(html, /data-rd-source="pdf"/);
  assert.match(html, /<h1>Aula &lt;1&gt;<\/h1>/, 'nome escapado');
  assert.match(html, /<section class="rd-pdf-page" data-rd-page="2">/);
  assert.match(html, /não tem texto para ler/, 'página só de imagem avisa');
  assert.match(html, /Mostrando as 2 primeiras de 3 páginas/);
  assert.match(html, /data-pdf-page="1">Ver página 1 original/);
  const reader = fs.readFileSync(path.join(web, 'reader-mode.js'), 'utf8');
  assert.match(reader, /data-rd-doc-key/, 'leitor usa a chave própria do documento');
  assert.match(reader, /mark\.page = page/, 'marcação guarda a página');
  const { markMeta } = require('../web/reader-mode.js');
  assert.equal(markMeta({ page: 12, section: 'Classificação' }), 'Página 12 · Classificação');
  assert.equal(markMeta({ page: 12, section: 'Página 12' }), 'Página 12');
  assert.equal(markMeta({ section: 'Etiologia' }), 'Etiologia');
  assert(/!reader\.classList\.contains\('rd-pdf-source'\)/.test(app), 'PDF em leitura não dispara o aviso do relatório');
  assert.match(fs.readFileSync(path.join(web, 'reader-mode.css'), 'utf8'), /rd-pdf-source \.js-save-report-pdf/);
  console.log('pdf_library: ok');
})().catch(error => { console.error(error); process.exit(1); });
