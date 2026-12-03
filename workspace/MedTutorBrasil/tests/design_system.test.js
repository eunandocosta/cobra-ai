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

// --- as telas só usam classes mt- que existem no arquivo novo ---
for (const m of index.matchAll(/class="([^"]*)"/g)) {
  for (const cls of m[1].split(/\s+/).filter(c => c.startsWith('mt-'))) {
    assert(css.includes('.' + cls), `classe ${cls} usada no index.html deve existir em design-system.css`);
  }
}
assert(!/^\s*(html|body|:root|\*|[a-z]+)\s*[,{]/m.test(components), 'componentes não devem estilizar elementos soltos (só classes mt-)');
assert(index.includes('/design-system.css?v=20261203-carregamento-inicial-v1') && sw.includes('/design-system.css?v=20261203-carregamento-inicial-v1'), 'o arquivo novo entra no app e no cache do PWA');
console.log('  [PASS] Arquivo carregado e classes mt- usadas existem');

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

// --- etapa 3: navegação com cinco lugares iguais no computador e no celular ---
const sidebarNav = index.slice(index.indexOf('<nav class="nav-list">'), index.indexOf('</nav>', index.indexOf('<nav class="nav-list">')));
const bottomNav = index.slice(index.indexOf('<nav class="mobile-bottom-nav"'), index.indexOf('</nav>', index.indexOf('<nav class="mobile-bottom-nav"')));
const places = [['home', 'Hoje'], ['study', 'Estudar'], ['curriculum', 'Matérias'], ['sce', 'Revisões'], ['challenges', 'Turma']];
for (const [tab, label] of places) {
  assert(sidebarNav.includes(`navigateTab('${tab}', this)`) && sidebarNav.includes(`>${label}<`), `barra lateral deve ter ${label}`);
  assert(bottomNav.includes(`navigateTab('${tab}', this)`) && bottomNav.includes(`>${label}<`), `barra do celular deve ter ${label}`);
}
assert.strictEqual((bottomNav.match(/class="mobile-nav-btn/g) || []).length, 5, 'barra do celular com exatamente 5 itens');
assert(!bottomNav.includes('openGeneralUploadModal') && !sidebarNav.includes('Público Geral') && !sidebarNav.includes('studySidebarSubmenu'), 'sem Upload na barra, sem selo e sem submenu');
const topbarActions = index.slice(index.indexOf('<div class="topbar-actions">'), index.indexOf('<div class="user-profile-dropdown"'));
const topbarButtons = (topbarActions.match(/<button /g) || []).length;
assert.strictEqual(topbarButtons, 3, `topo com busca, tema e perfil (achei ${topbarButtons} botões)`);
assert(topbarActions.includes('openAppSearch()') && topbarActions.includes('toggleTheme()') && topbarActions.includes('toggleUserProfileDropdown'), 'os três itens do topo');
const profileMenu = index.slice(index.indexOf('<div class="user-profile-dropdown"'), index.indexOf('<!-- ÁREA DE CONTEÚDO DAS ABAS -->'));
for (const fn of ['openGamificationModal()', 'openDoubtsDrawer()', 'openSyllabusModal()', 'openConfigModal()', 'openSupportModal()', 'openCurrentTabHelp()', 'openPdfConverterModal()', 'MedTutorAuthService.signOut()']) {
  assert(profileMenu.includes(fn), `menu do perfil deve ter ${fn}`);
}
assert(!/id="topbarConfigButton"[^>]*hidden/.test(index) && !profileMenu.includes('user-dropdown-mobile-only'), 'itens do perfil valem no computador e no celular');
const curriculumTab = index.slice(index.indexOf('<section id="tab-curriculum"'), index.indexOf('<section id="tab-sce"'));
assert(curriculumTab.includes('id="btnUniversalUpload"') && curriculumTab.includes('Enviar aula'), 'Matérias é o lugar de enviar aula');
assert(index.slice(index.indexOf('<section id="tab-challenges"')).includes('id="btnOpenClassmates"'), 'Amigos fica em Turma');
for (const tab of ['flashcards', 'quizzes']) {
  const section = index.slice(index.indexOf(`<section id="tab-${tab}"`), index.indexOf(`<section id="tab-${tab}"`) + 1400);
  assert(section.includes('study-mode-switch') && section.includes(`handleStudySubmenuSelect('quizzes', event)`) && section.includes(`handleStudySubmenuSelect('flashcards', event)`), `Estudar (${tab}) troca entre quiz e flashcards no alto`);
}
assert(index.includes('id="appSearchModal"') && /function collectAppSearchResults/.test(app) && /getAllCurriculumSubjects/.test(app.slice(app.indexOf('function collectAppSearchResults'))), 'busca encontra disciplinas, aulas e funções');
for (const icon of ['today', 'event_repeat', 'person_add']) assert(new RegExp(`icon_names=[^"]*\\b${icon}\\b`).test(index), `ícone ${icon} no subconjunto da fonte`);
const iconNames = index.match(/icon_names=([^&"]+)/)[1].split(',');
assert.deepStrictEqual(iconNames, [...iconNames].sort(), 'icon_names em ordem alfabética (exigência do Google Fonts)');
console.log('  [PASS] Navegação: 5 lugares, topo com 3 itens, perfil, Estudar unificado e busca');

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
// --- M do logo animado como ECG nas telas de carregamento ---
for (const mark of ['pwa-boot-mark', 'auth-session-mark']) {
  const at = index.indexOf(`<div class="${mark}" aria-hidden="true">`);
  const chunk = index.slice(at, at + 400);
  assert(chunk.includes('class="icon ecg-trace"') && chunk.includes('class="ecg-trace-line" pathLength="1"'), `${mark} deve desenhar o M como ECG`);
}
assert(/@keyframes mt-ecg-trace/.test(css) && /prefers-reduced-motion: reduce[\s\S]*ecg-trace-line[^}]*animation: none/.test(css), 'animação ECG deve existir e parar com movimento reduzido');
console.log('  [PASS] M do logo animado como ECG, com movimento reduzido respeitado');
console.log('🎉 Testes do sistema de design concluídos!\n');

// --- abertura do app: carregamento fica na frente até os dados chegarem ---
{
  const start = app.indexOf('async continueWithAuthenticatedUser(user)');
  const body = app.slice(start, app.indexOf('async redeemAccessCoupon', start));
  assert(body.indexOf('await this.waitForStartupData(') >= 0 && body.indexOf('await this.waitForStartupData(') < body.indexOf("this.setAuthScreenState('hidden')"), 'a tela de estudo só aparece depois dos dados (ou do limite de espera)');
  assert(/const STARTUP_DATA_WAIT_MS = \d+;/.test(app) && app.includes("'Carregando seus estudos'"), 'o carregamento inicial deve ter limite e texto próprio');
  assert(index.includes('id="authSessionCheckTitle"') && index.includes('class="startup-sync-pill"') && css.includes('body.startup-data-syncing .startup-sync-pill'), 'aviso de sincronização deve existir para rede lenta');
  console.log('  [PASS] Abertura do app mantém o carregamento até os dados chegarem');
}
