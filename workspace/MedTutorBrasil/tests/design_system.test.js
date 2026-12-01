const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('🧪 Iniciando testes do sistema de design (nova interface)...');
const webDir = path.join(__dirname, '..', 'web');
const css = fs.readFileSync(path.join(webDir, 'design-system.css'), 'utf8');
const index = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(webDir, 'service-worker.js'), 'utf8');
const app = fs.readFileSync(path.join(webDir, 'app.js'), 'utf8');

// --- tokens: cada um existe no Noite (padrão) e no Dia ---
function block(selector) {
  const start = css.indexOf(selector + ' {');
  assert(start >= 0, `bloco ${selector} deve existir`);
  return css.slice(start, css.indexOf('\n}', start));
}
function tokens(text) {
  const out = {};
  for (const m of text.matchAll(/(--mt-[\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}
const night = tokens(block(':root'));
const day = tokens(block(':root[data-theme="light"]'));
const colorTokens = Object.keys(night).filter(k => /^#/.test(night[k]));
assert(colorTokens.length >= 18 && colorTokens.length <= 30, `paleta enxuta: ${colorTokens.length} cores`);
for (const k of colorTokens) assert(day[k], `${k} deve ter valor no Dia`);
for (const k of Object.keys(day)) assert(night[k], `${k} do Dia deve existir também no Noite`);
assert.strictEqual(day['--mt-brand'], '#07289B', 'azul royal aprovado no Dia');
assert.strictEqual(day['--mt-bg'], '#F0F5F9', 'fundo do Dia azul-acinzentado, não branco');
assert.strictEqual(night['--mt-bg'], '#0B1320', 'fundo do Noite azul-marinho');
console.log(`  [PASS] ${colorTokens.length} cores definidas nos dois temas`);

// --- componentes não usam cor literal, só tokens ---
const components = css.slice(css.indexOf('/* ===================== COMPONENTES'));
const literal = components.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
assert(!literal, `componente com cor literal: ${literal && components.slice(literal.index - 40, literal.index + 20)}`);
console.log('  [PASS] Componentes usam só tokens de cor');

// --- contraste WCAG AA (4,5:1) nos pares de texto ---
function lum(hex) {
  const n = hex.replace('#', '');
  const c = [0, 2, 4].map(i => parseInt(n.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
const pairs = [
  ['--mt-ink', '--mt-bg'], ['--mt-ink', '--mt-surface'], ['--mt-ink-2', '--mt-surface'], ['--mt-ink-2', '--mt-bg'],
  ['--mt-brand', '--mt-surface'], ['--mt-brand', '--mt-bg'], ['--mt-brand', '--mt-brand-soft'], ['--mt-on-brand', '--mt-brand'],
  ['--mt-ok', '--mt-ok-soft'], ['--mt-bad', '--mt-bad-soft'], ['--mt-warn', '--mt-warn-soft'], ['--mt-on-deep', '--mt-deep'],
  ['--mt-surface', '--mt-ok'], ['--mt-surface', '--mt-bad'],
];
for (const [theme, t] of [['Noite', night], ['Dia', { ...night, ...day }]]) {
  for (const [fg, bg] of pairs) {
    const r = ratio(t[fg], t[bg]);
    assert(r >= 4.5, `${theme}: ${fg} sobre ${bg} tem contraste ${r.toFixed(2)} (mínimo 4,5)`);
  }
}
console.log('  [PASS] Contraste AA em todos os pares de texto, Dia e Noite');

// --- etapa 1 não muda nenhuma tela: nada no app usa as classes mt- ainda ---
assert(!/class="[^"]*\bmt-/.test(index), 'index.html ainda não deve usar classes mt- (etapa 1)');
assert(!/['"` ]mt-(btn|card|chip|seg|row|option|nav-item|bottom-nav|input|field|icontile|title|eyebrow|logo|link|progress)\b/.test(app), 'app.js ainda não deve usar classes mt- (etapa 1)');
assert(!/^\s*(html|body|:root|\*|[a-z]+)\s*[,{]/m.test(components), 'componentes não devem estilizar elementos soltos (só classes mt-)');
assert(index.includes('/design-system.css?v=20261201-nova-interface-v1') && sw.includes('/design-system.css?v=20261201-nova-interface-v1'), 'o arquivo novo entra no app e no cache do PWA');
console.log('  [PASS] Arquivo carregado sem afetar as telas atuais');

// --- etapa 2: as telas atuais usam a paleta nova pela ponte ---
const styles = fs.readFileSync(path.join(webDir, 'styles.css'), 'utf8');
const bridge = css.slice(css.indexOf('PONTE PARA AS TELAS ATUAIS'), css.indexOf('/* ===================== COMPONENTES'));
for (const [legacy, token] of [['--bg-base', '--mt-bg'], ['--bg-card', '--mt-surface'], ['--neon', '--mt-brand'], ['--text-primary', '--mt-ink'], ['--border', '--mt-line']]) {
  assert(bridge.includes(`${legacy}: var(${token})`), `${legacy} deve apontar para ${token}`);
}
assert(/--clin-grad: linear-gradient\(var\(--mt-brand\), var\(--mt-brand\)\)/.test(bridge), 'o degradê vira cor sólida');
assert(!/color: #FFFFFF !important;/.test(styles.slice(styles.indexOf('ESQUEMA CLÍNICO (DIA E NOITE)'))), 'texto sobre o botão principal usa --mt-on-brand (legível no Noite)');
assert(!/rgba\(0, 229, 255,/.test(styles + index + app), 'o ciano antigo não deve sobrar como cor fixa');
assert(!/Plus Jakarta/.test(styles + index), 'a fonte antiga sai');
assert(index.includes('family=Sora') && index.includes('family=Inter'), 'Sora e Inter carregadas');
assert(index.includes('M3.2 15.5h2.4V8.25l6.4 8.25 6.4-8.25v7.25h2.4') && !index.includes('M22 12h-4l-3 9L9 3l-3 9H2'), 'o logo C substitui o traçado de ECG');
assert(index.includes('apple-touch-icon" sizes="180x180" href="/icons/medtutor-icon-180.png'), 'iPhone usa o PNG de 180 px');
const manifest = JSON.parse(fs.readFileSync(path.join(webDir, 'manifest.webmanifest'), 'utf8'));
assert(manifest.icons.some(i => i.sizes === '512x512' && i.type === 'image/png'), 'Android usa o PNG de 512 px');
console.log('  [PASS] Telas atuais ligadas à paleta, fontes e logo novos');

// --- logo C: vetor puro, sem fonte, sem deformar ---
const icons = path.join(webDir, 'icons');
for (const f of ['medtutor-logo.svg', 'medtutor-logo-noite.svg', 'medtutor-simbolo.svg', 'medtutor-icon-v2.svg']) {
  const s = fs.readFileSync(path.join(icons, f), 'utf8');
  assert(/viewBox="0 0 \d+ \d+"/.test(s), `${f} precisa de viewBox para escalar`);
  assert(!/<text|<image|font-family|preserveAspectRatio="none"/.test(s), `${f} deve ser só desenho vetorial`);
  assert(s.length < 12000, `${f} deve ser leve (${s.length} bytes)`);
}
assert(fs.readFileSync(path.join(icons, 'medtutor-simbolo.svg'), 'utf8').includes('currentColor'), 'o símbolo segue a cor do tema');
for (const size of [180, 192, 512]) {
  const buf = fs.readFileSync(path.join(icons, `medtutor-icon-${size}.png`));
  assert(buf.slice(1, 4).toString() === 'PNG', `medtutor-icon-${size}.png deve ser PNG`);
  assert.strictEqual(buf.readUInt32BE(16), size, `largura do PNG ${size}`);
  assert.strictEqual(buf.readUInt32BE(20), size, `altura do PNG ${size}`);
}
console.log('  [PASS] Logo em SVG vetorial e ícones PNG 180, 192 e 512');
console.log('🎉 Testes do sistema de design concluídos!\n');
