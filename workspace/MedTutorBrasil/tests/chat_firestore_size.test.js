const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
const start = app.indexOf('    var FIRESTORE_CHAT_MAX_BYTES');
const end = app.indexOf('    function getFirestoreSyncRegistry');
const ctx = vm.createContext({ TextEncoder, JSON, console: { info() {} } });
vm.runInContext(app.slice(start, end), ctx);

const big = 'x'.repeat(150 * 1024);
const messages = Array.from({ length: 15 }, (_, i) => ({ sender: 'tutor', text: `Apostila ${i}`, htmlContent: big }));
const fitted = ctx.fitChatMessagesForFirestore(messages);
const size = Buffer.byteLength(JSON.stringify(fitted));
assert.ok(size <= 900 * 1024, `documento cabe no limite (${size} bytes)`);
assert.equal(fitted.length, 15, 'sem o HTML, todas as mensagens cabem');
assert.ok(fitted.every(m => !('htmlContent' in m)), 'HTML das apostilas fica só no aparelho');
assert.equal(messages[0].htmlContent.length, big.length, 'a conversa local não é alterada');

const small = [{ sender: 'user', text: 'oi' }, { sender: 'tutor', text: 'olá', htmlContent: '<p>olá</p>' }];
assert.deepEqual(JSON.parse(JSON.stringify(ctx.fitChatMessagesForFirestore(small))), small, 'conversa pequena vai inteira');

const huge = Array.from({ length: 100 }, (_, i) => ({ sender: 'tutor', text: 'y'.repeat(20 * 1024) + i }));
const fittedHuge = ctx.fitChatMessagesForFirestore(huge);
assert.ok(Buffer.byteLength(JSON.stringify(fittedHuge)) <= 900 * 1024);
assert.equal(fittedHuge[fittedHuge.length - 1].text, huge[99].text, 'as mensagens mais recentes ficam');
console.log('  [PASS] Conversa do chat é reduzida para caber no limite de 1 MB do Firestore');

// Sem chat no app: alocar um material não posta a apostila em conversa.
const applyStart = app.indexOf('function applyConfirmedMaterialAllocation(');
const applyBody = app.slice(applyStart, app.indexOf('\n    }\n', applyStart));
assert.ok(!applyBody.includes('chatSessions[0].messages.push'), 'alocação não grava apostila no chat');
// Relatório não espera indefinidamente pelo envio das imagens.
assert.match(app, /const VISUAL_WAIT_MS = 60000;[\s\S]*?Promise\.race\(\[\s*pendingVisualTask\.then/, 'espera pelas imagens tem limite');
console.log('  [PASS] Apostila não vai para o chat e o relatório não fica preso nas imagens');

// Relatório da disciplina: prazo renovado a cada aula lida, com andamento na tela.
assert.match(app, /getAuthoritativeSubjectText\(targetSubj, \{ onProgress \}\)/, 'validação da disciplina acompanha o progresso');
assert.match(app, /const idleLimitMs = targetMat \? 15000 : 20000;[\s\S]*?const totalLimitMs = targetMat \? 15000 : 180000;/, 'disciplina tem prazo por inatividade e teto de 3 min');
console.log('  [PASS] Validação do relatório da disciplina não desiste enquanto as aulas chegam');

// Materiais do aparelho que não chegaram ao Firestore são enviados ao abrir o app.
assert.match(app, /async syncMissingMaterials\(\) \{[\s\S]*?if \(existing\.exists\) \{[\s\S]*?continue;[\s\S]*?await docRef\.set\(compactMaterialForFirestore/, 'só envia o que não existe na nuvem');
assert.match(app, /this\.syncMissingMaterials\(\)\.catch/, 'a abertura confere pendentes em segundo plano');
assert.match(app, /changedCount\+\+;\s*\/\/ Grava o progresso a cada material[\s\S]*?saveFirestoreSyncRegistry\(uid, 'materiais', registry\);/, 'progresso do envio é gravado a cada material');
console.log('  [PASS] Materiais pendentes vão para a nuvem sem reescrever os que já estão lá');

// Relatório completo da disciplina: reúne todas as aulas, não só a primeira.
{
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  const start = src.indexOf('async function openAcademicReportForSubject(');
  const fn = src.slice(start, src.indexOf('window.openAcademicReportForSubject', start));
  const assert = require('assert');
  assert(start > 0, 'openAcademicReportForSubject existe');
  assert(!/mats\.length > 0 \? mats\[0\]/.test(fn), 'não abre só a primeira aula');
  assert(/for \(const mat of mats\)/.test(fn), 'percorre todas as aulas da disciplina');
  assert(/AcademicReportAgent\.generateReport\(/.test(fn), 'gera os relatórios que faltam');
  assert(/Parar após esta aula/.test(fn), 'permite parar a geração em sequência');
  assert(/buildSubjectFullReportHtml\(/.test(fn), 'monta um documento único');
  assert(/subjectFullReportRunning/.test(fn), 'impede duas montagens simultâneas');
  // Compilação: sumário, uma seção por aula, um só rodapé e sem IDs repetidos.
  const vm = require('vm');
  const helpers = ['function escapeHtml(', 'function buildMedTutorReportHeaderHtml(', 'function stripLessonReportForCompilation(', 'function buildSubjectFullReportHtml('].map(sig => {
    const i = src.indexOf(sig);
    return src.slice(i, src.indexOf('\n    }\n', i) + 6);
  }).join('\n');
  const ctx = { getMedTutorReportPrintFooterHtml: () => '<footer class="academic-report-print-footer">F</footer>' };
  vm.createContext(ctx);
  vm.runInContext(helpers + '\nthis.build = buildSubjectFullReportHtml;', ctx);
  const lesson = '<div class="academic-article-container" id="academicArticlePrintArea">X<footer class="academic-report-print-footer">F</footer></div>';
  const html = ctx.build('M007 HAP II', [
    { name: 'Aula 1', html: lesson },
    { name: 'Aula 2', html: '', error: 'sem texto' },
    { name: 'Aula 3', html: lesson }
  ]);
  assert(html.includes('Relatório Completo • M007 HAP II'), 'título da disciplina');
  assert(html.includes('href="#subject-report-aula-1"') && html.includes('href="#subject-report-aula-3"'), 'sumário com links');
  assert(html.includes('Aula 2') && html.includes('sem texto'), 'aula sem relatório aparece no sumário');
  assert.strictEqual((html.match(/academic-report-print-footer/g) || []).length, 1, 'um só rodapé');
  assert(!html.includes('academicArticlePrintArea'), 'sem IDs repetidos');
  console.log('✓ relatório completo da disciplina');
}
