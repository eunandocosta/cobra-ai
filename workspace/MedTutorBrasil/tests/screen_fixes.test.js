// Correções de tela de 2026-12-07: menu Opções no celular, cor --mt-card e
// seletor "Perfil de Acesso" só para admin confirmado pelo servidor.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const web = file => fs.readFileSync(path.join(__dirname, '..', 'web', file), 'utf8');
const app = web('app.js');
const html = web('index.html');
const css = web('styles.css');

const toggle = app.slice(app.indexOf('function toggleStudyMoreOptions'), app.indexOf('// MODAL E LÓGICA DE TROCA DE DISCIPLINA'));
assert.ok(!/window\.innerWidth > 768/.test(toggle), 'o menu Opções deve flutuar em qualquer largura');
assert.ok(toggle.includes('window.innerWidth - menuWidth - 12'), 'o menu Opções fica preso dentro da tela');
console.log('  [PASS] Menu Opções fica dentro da tela também no celular');

assert.ok(/:root\s*\{\s*--mt-card:/.test(css), '--mt-card precisa existir');
console.log('  [PASS] --mt-card definido para os dois temas');

const row = html.slice(html.indexOf('id="userRoleQuickRow"') - 120, html.indexOf('id="userRoleQuickSelect"'));
assert.ok(row.includes('admin-menu-entry') && /\shidden>/.test(row), 'a linha do Perfil de Acesso nasce oculta e segue o admin');
assert.ok(css.includes('.user-role-quick-row[hidden] { display: none !important; }'));
const setRole = app.slice(app.indexOf('function setUserRole'), app.indexOf('window.setUserRole'));
assert.ok(setRole.indexOf('adminMenuIsAdmin !== true') < setRole.indexOf('userProfile.role = role'), 'só admin confirmado troca de papel');
console.log('  [PASS] Perfil de Acesso só para admin confirmado pelo servidor');
