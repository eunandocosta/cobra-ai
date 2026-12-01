const zlib = require('zlib');

function apiRateLimit({ windowMs = 60_000, maxRequests = 120 } = {}) {
  const clients = new Map();
  let lastCleanup = Date.now();

  return (req, res, next) => {
    if (!req.pathname?.startsWith('/api/') && !req.url?.startsWith('/api/')) return next();

    const now = Date.now();
    const clientId = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
    const record = clients.get(clientId);
    const current = !record || now >= record.resetAt
      ? { count: 0, resetAt: now + windowMs }
      : record;

    current.count += 1;
    clients.set(clientId, current);
    res.setHeader('RateLimit-Limit', String(maxRequests));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, maxRequests - current.count)));

    if (current.count > maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil((current.resetAt - now) / 1000)));
      return res.status(429).json({ error: 'Muitas requisições. Tente novamente em instantes.' });
    }

    if (now - lastCleanup > windowMs) {
      lastCleanup = now;
      for (const [key, value] of clients) if (now >= value.resetAt) clients.delete(key);
    }
    next();
  };
}

function staticCacheHeaders(req, res, next) {
  const path = req.pathname || new URL(req.url, 'http://localhost').pathname;
  if (path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  } else if (path === '/service-worker.js') {
    // O navegador deve sempre verificar se há um service worker atualizado.
    res.setHeader('Cache-Control', 'no-cache');
  } else if (/^(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(req.headers.host || '')) {
    // Durante desenvolvimento, nunca reutilize bundles antigos após uma alteração.
    res.setHeader('Cache-Control', 'no-store, max-age=0');
  } else if (path === '/' || path.endsWith('.html')) {
    res.setHeader('Cache-Control', 'no-cache');
  } else if (/\.(?:js|css|svg|png|jpe?g|webp|ico|woff2?)$/i.test(path)) {
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
  }
  next();
}

// Arquivos estáticos (app.min.js, styles.css, index.html…) eram comprimidos de
// novo a cada visita no nível máximo do Brotli: ~3 s de CPU e ~40 MB por pedido
// do app.min.js. Agora cada versão de arquivo é comprimida uma única vez e
// reaproveitada; pedidos simultâneos aguardam a mesma compressão. Respostas da
// API continuam comprimidas por pedido, num nível rápido.
const STATIC_BROTLI_QUALITY = 11;
const DYNAMIC_BROTLI_QUALITY = 4;
const STATIC_CACHE_MAX_BYTES = 16 * 1024 * 1024;
const staticCompressionCache = new Map();
let staticCompressionCacheBytes = 0;

function compressBody(encoding, body, quality) {
  return new Promise((resolve, reject) => {
    const done = (error, compressed) => (error ? reject(error) : resolve(compressed));
    if (encoding === 'br') {
      zlib.brotliCompress(body, {
        params: {
          [zlib.constants.BROTLI_PARAM_QUALITY]: quality,
          [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length
        }
      }, done);
    } else {
      zlib.gzip(body, done);
    }
  });
}

function rememberStaticCompression(key, entry) {
  if (staticCompressionCache.has(key)) forgetStaticCompression(key);
  staticCompressionCache.set(key, entry);
  staticCompressionCacheBytes += entry.size;
  for (const oldestKey of staticCompressionCache.keys()) {
    if (staticCompressionCacheBytes <= STATIC_CACHE_MAX_BYTES) break;
    if (oldestKey === key) continue;
    forgetStaticCompression(oldestKey);
  }
}

function forgetStaticCompression(key) {
  const entry = staticCompressionCache.get(key);
  if (!entry) return;
  staticCompressionCache.delete(key);
  staticCompressionCacheBytes -= entry.size;
}

function staticCompressionKey(req, res, encoding) {
  const path = req.pathname || new URL(req.url, 'http://localhost').pathname;
  if (path.startsWith('/api/') || res.statusCode !== 200) return null;
  // O ETag do express.static/sendFile muda com o tamanho e a data do arquivo,
  // então um deploy novo nunca reaproveita a compressão da versão anterior.
  const etag = res.getHeader?.('ETag');
  if (!etag) return null;
  return `${encoding}|${path}|${etag}`;
}

function compression(req, res, next) {
  const acceptEncoding = req.headers['accept-encoding'] || '';
  const encoding = /\bbr\b/.test(acceptEncoding) && zlib.brotliCompress ? 'br'
    : /\bgzip\b/.test(acceptEncoding) ? 'gzip'
      : null;
  if (!encoding || req.method === 'HEAD') return next();

  const originalWrite = res.write.bind(res);
  const originalEnd = res.end.bind(res);
  const chunks = [];
  let passthrough = false;
  let cacheKey;
  let cachedEntry = null;
  const canCompress = () => /(?:text|json|javascript|xml|svg)/i.test(String(res.getHeader?.('Content-Type') || res.getHeader?.('content-type') || ''));
  const lookupCache = () => {
    if (cacheKey === undefined) cacheKey = staticCompressionKey(req, res, encoding);
    // Consulta de novo até achar: outro pedido pode ter começado a comprimir
    // este arquivo enquanto ele ainda era lido do disco.
    if (cacheKey && !cachedEntry) cachedEntry = staticCompressionCache.get(cacheKey) || null;
  };

  res.write = (chunk, chunkEncoding, callback) => {
    if (passthrough || !canCompress()) {
      passthrough = true;
      return originalWrite(chunk, chunkEncoding, callback);
    }
    lookupCache();
    // Com a versão comprimida pronta, o conteúdo lido do disco nem é guardado.
    if (chunk && !cachedEntry?.compressed) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, chunkEncoding));
    if (typeof callback === 'function') callback();
    return true;
  };

  res.end = (chunk, chunkEncoding, callback) => {
    if (typeof chunk === 'function') { callback = chunk; chunk = undefined; }
    else if (typeof chunkEncoding === 'function') { callback = chunkEncoding; chunkEncoding = undefined; }
    if (passthrough || !canCompress()) return originalEnd(chunk, chunkEncoding, callback);
    lookupCache();
    const sendCompressed = (compressed) => {
      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Vary', 'Accept-Encoding');
      res.removeHeader('Content-Length');
      originalEnd(compressed, callback);
    };
    if (cachedEntry?.compressed) {
      chunks.length = 0;
      sendCompressed(cachedEntry.compressed);
      return res;
    }
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, chunkEncoding));
    const body = Buffer.concat(chunks);
    chunks.length = 0;
    if (cachedEntry) {
      // A compressão deste arquivo já está em andamento noutro pedido; se ela
      // falhar, o arquivo segue sem compressão, como antes.
      cachedEntry.promise.then(sendCompressed, () => originalEnd(body, callback));
      return res;
    }
    const compressible = body.length >= 1024 && !res.getHeader?.('Content-Encoding');
    if (!compressible) return originalEnd(body, callback);

    const quality = cacheKey ? STATIC_BROTLI_QUALITY : DYNAMIC_BROTLI_QUALITY;
    const promise = compressBody(encoding, body, quality);
    if (cacheKey) {
      const entry = { promise, size: body.length };
      rememberStaticCompression(cacheKey, entry);
      promise.then(compressed => {
        if (staticCompressionCache.get(cacheKey) !== entry) return;
        staticCompressionCacheBytes += compressed.length - entry.size;
        entry.size = compressed.length;
        entry.compressed = compressed;
      }, () => forgetStaticCompression(cacheKey));
    }
    promise.then(sendCompressed, () => originalEnd(body, callback));
    return res;
  };
  return next();
}

module.exports = { apiRateLimit, compression, staticCacheHeaders, _staticCompressionCache: staticCompressionCache };
