// Garante que arquivos estáticos são comprimidos uma única vez por versão e
// que o conteúdo entregue continua idêntico ao arquivo em disco.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const zlib = require('zlib');

process.env.PORT = '0';
let brotliRuns = 0;
const realBrotliCompress = zlib.brotliCompress;
zlib.brotliCompress = (...args) => { brotliRuns += 1; return realBrotliCompress(...args); };
const app = require('../index.js');
const { _staticCompressionCache: cache } = require('../src/shared/production.middleware');

function get(port, urlPath, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method, headers: { Host: 'medtutor.test', ...headers } }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

function decode(res) {
  const enc = res.headers['content-encoding'];
  if (enc === 'br') return zlib.brotliDecompressSync(res.body);
  if (enc === 'gzip') return zlib.gunzipSync(res.body);
  return res.body;
}

(async () => {
  const server = app.startServer();
  await new Promise(r => server.once('listening', r));
  const { port } = server.address();
  const web = path.join(__dirname, '..', 'web');
  const appFile = fs.existsSync(path.join(web, 'app.min.js')) ? 'app.min.js' : 'app.js';
  const appSource = fs.readFileSync(path.join(web, appFile));
  const indexSource = fs.readFileSync(path.join(web, 'index.html'));
  try {
    // Pedidos simultâneos de um arquivo ainda não comprimido compartilham a mesma compressão.
    cache.clear();
    brotliRuns = 0;
    const first = await Promise.all(Array.from({ length: 5 }, () => get(port, '/app.min.js', { 'Accept-Encoding': 'br' })));
    for (const res of first) {
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.headers['content-encoding'], 'br');
      assert.ok(decode(res).equals(appSource), 'o app.min.js descomprimido deve ser idêntico ao arquivo');
    }
    const brKeys = [...cache.keys()].filter(k => k.startsWith('br|/app.min.js|'));
    assert.strictEqual(brKeys.length, 1, 'uma entrada por arquivo e codificação');
    assert.strictEqual(brotliRuns, 1, `5 visitas simultâneas devem comprimir o arquivo uma vez só (foram ${brotliRuns})`);

    // Visita seguinte reaproveita a compressão e responde rápido.
    const t0 = Date.now();
    const again = await get(port, '/app.min.js', { 'Accept-Encoding': 'br' });
    assert.ok(decode(again).equals(appSource));
    assert.ok(Date.now() - t0 < 500, `o reaproveitamento deve ser rápido (levou ${Date.now() - t0} ms)`);
    assert.ok(again.body.equals(first[0].body), 'mesma resposta comprimida da primeira visita');
    assert.strictEqual(brotliRuns, 1, 'a visita seguinte não comprime de novo');

    // gzip, sem compressão, rotas da SPA e páginas continuam iguais ao disco.
    const gz = await get(port, '/app.min.js', { 'Accept-Encoding': 'gzip' });
    assert.strictEqual(gz.headers['content-encoding'], 'gzip');
    assert.ok(decode(gz).equals(appSource));
    const plain = await get(port, '/app.min.js');
    assert.strictEqual(plain.headers['content-encoding'], undefined);
    assert.ok(plain.body.equals(appSource));
    for (const route of ['/inicio', '/quizzes', '/index.html']) {
      const res = await get(port, route, { 'Accept-Encoding': 'br, gzip' });
      assert.strictEqual(res.status, 200, route);
      assert.ok(decode(res).equals(indexSource), `${route} deve entregar o index.html intacto`);
    }
    const css = await get(port, '/styles.css', { 'Accept-Encoding': 'br' });
    assert.ok(decode(css).equals(fs.readFileSync(path.join(web, 'styles.css'))));

    // Revalidação (304), HEAD e faixa parcial (206) não são afetados.
    const etag = again.headers.etag;
    assert.ok(etag, 'o arquivo estático deve manter o ETag');
    const notModified = await get(port, '/app.min.js', { 'Accept-Encoding': 'br', 'If-None-Match': etag });
    assert.strictEqual(notModified.status, 304);
    assert.strictEqual(notModified.body.length, 0);
    const head = await get(port, '/app.min.js', { 'Accept-Encoding': 'br' }, 'HEAD');
    assert.strictEqual(head.status, 200);
    // O ETag (tamanho e data em hexadecimal) pode conter "206" por acaso; compara o tamanho do cache.
    const cacheKeysBeforeRange = [...cache.keys()];
    const range = await get(port, '/app.min.js', { 'Accept-Encoding': 'br', Range: 'bytes=0-2047' });
    assert.strictEqual(range.status, 206);
    assert.ok(decode(range).equals(appSource.subarray(0, 2048)), 'faixa parcial deve continuar correta');
    assert.deepStrictEqual([...cache.keys()], cacheKeysBeforeRange, 'respostas parciais não entram no cache');

    // Respostas da API não são guardadas e continuam legíveis.
    const before = cache.size;
    const health = await get(port, '/api/health', { 'Accept-Encoding': 'br' });
    assert.strictEqual(JSON.parse(decode(health).toString()).status, 'ok');
    assert.strictEqual(cache.size, before, 'a API nunca entra no cache de compressão');

    console.log('✅ static_compression_cache: compressão única por arquivo, conteúdo idêntico, 304/HEAD/206 e API preservados');
  } finally {
    server.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
