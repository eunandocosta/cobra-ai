const assert = require('assert');
const fs = require('fs');
const path = require('path');
const index = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
const start = index.indexOf('(function watchAppVersion()');
assert(start > 0, 'index.html vigia a versão do app');
const end = index.indexOf('})();', start) + 5;
const code = index.slice(start, end);

function run(serverHtml) {
  const listeners = {};
  const appended = [];
  const intervals = [];
  const env = {
    document: {
      visibilityState: 'visible',
      querySelector: () => ({ src: 'https://medtutorbrasil.com.br/app.min.js?v=20261205-busca-objetivos-v1' }),
      addEventListener: (type, fn) => { listeners[type] = fn; },
      createElement: () => ({ style: {}, setAttribute() {}, set innerHTML(v) { this.html = v; }, get innerHTML() { return this.html; }, querySelector: () => ({ addEventListener() {} }) }),
      body: { appendChild: el => appended.push(el) }
    },
    window: { fetch: true, addEventListener: (type, fn) => { listeners['w' + type] = fn; }, location: { reload() {} } },
    navigator: {},
    fetch: () => Promise.resolve({ ok: true, text: () => Promise.resolve(serverHtml) }),
    setInterval: fn => intervals.push(fn),
    Date
  };
  new Function(...Object.keys(env), code)(...Object.values(env));
  listeners.visibilitychange();
  return new Promise(resolve => setTimeout(() => resolve({ appended, intervals }), 20));
}

(async () => {
  const stale = await run('<script defer src="/app.min.js?v=20261205-tags-v2"></script>');
  assert.strictEqual(stale.appended.length, 1, 'versão nova no servidor mostra o aviso');
  assert(/Atualizar/.test(stale.appended[0].html));
  assert.strictEqual(stale.intervals.length, 1, 'confere de novo a cada 10 min');
  const same = await run('<script defer src="/app.min.js?v=20261205-busca-objetivos-v1"></script>');
  assert.strictEqual(same.appended.length, 0, 'mesma versão não mostra nada');
  const offline = await run('');
  assert.strictEqual(offline.appended.length, 0, 'sem resposta não mostra nada');
  console.log('app_version_banner.test.js OK');
})().catch(error => { console.error(error); process.exit(1); });
