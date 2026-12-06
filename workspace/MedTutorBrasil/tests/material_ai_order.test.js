// Ordenação das aulas com IA: data primeiro (padrão) ou só ordem pedagógica.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { normalizeMaterialSequence } = require('../src/modules/quizzes/quizzes.service');

const order = normalizeMaterialSequence([
  { id: 'b', step: 1, phase: 2, phaseName: 'Fisiologia <b>', icon: '⚡' },
  { id: 'intrusa', step: 2 },
  { id: 'a', step: 3 },
  { id: 'b', step: 4 }
], ['a', 'b', 'c']);
assert.deepStrictEqual(order.map(item => item.id), ['b', 'a', 'c'], 'ids desconhecidos ignorados, repetidos uma vez, ausentes no fim');
assert.deepStrictEqual(order.map(item => item.step), [1, 2, 3], 'passos únicos e contínuos');
assert(!order[0].phaseName.includes('<'), 'remove HTML da fase');
console.log('  [PASS] Servidor normaliza a ordem devolvida pela IA');

const routes = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.routes.js'), 'utf8');
assert(/router\.post\('\/sequenciar-aulas', withAccess\(/.test(routes), 'rota protegida /api/quizzes/sequenciar-aulas');

const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
assert(!/renderSubjectMaterials\(/.test(app), 'não chama a função inexistente renderSubjectMaterials');
assert(/fetch\('\/api\/quizzes\/sequenciar-aulas'/.test(app), 'usa o Gemini do servidor, sem chave no navegador');
assert(/orderMode === 'pedagogica'\s*\?\s*copy\.slice\(\)\.sort\(comparePedagogical\)\s*:\s*orderMaterialsChronologyFirst\(copy, comparePedagogical\)/.test(app), 'modo pedagógico ignora datas; padrão mantém a data primeiro');
assert(/if \(aiA && aiB && aiA\.step !== aiB\.step\) return aiA\.step - aiB\.step;/.test(app), 'ordem salva da IA vale sobre a heurística');
assert(/async saveMaterialsAiOrder\(/.test(app) && /\{ ordem_ia: material\.ordem_ia/.test(app), 'ordem salva no Firestore sem reenviar o texto');
assert(/reoptimizeCurrentSubjectWithAiFreeTier\('cronologica'\)/.test(html), 'botão Reordenar c/ IA usa data primeiro');
assert(/reoptimizeCurrentSubjectWithAiFreeTier\('pedagogica'\)[\s\S]{0,200}Só a ordem pedagógica/.test(html), 'botão só ordem pedagógica');
console.log('  [PASS] Botões de ordenação com IA ligados ao novo fluxo');

// Revisão dos nomes das aulas (somente desenvolvedor/admin).
{
  const { normalizeNameSuggestions } = require('../src/modules/quizzes/quizzes.service');
  const out = normalizeNameSuggestions([
    { id: 'a', suggestedName: 'Sistema <b>Renal</b>.pdf', reason: 'ok' },
    { id: 'a', suggestedName: 'Repetida' },
    { id: 'intrusa', suggestedName: 'Não enviada' },
    { id: 'b', suggestedName: 'x' }
  ], [{ id: 'a', currentName: 'aula3.pdf' }, { id: 'b', currentName: 'B' }]);
  assert.deepStrictEqual(out.map(item => [item.id, item.suggestedName]), [['a', 'Sistema Renal']], 'limpa HTML/extensão, ignora repetidas, desconhecidas e curtas');

  const controller = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.controller.js'), 'utf8');
  assert(/async suggestMaterialNames[\s\S]{0,200}resolveBetaAccess\(req\)[\s\S]{0,120}if \(!access\.isDeveloper\) return res\.status\(403\)/.test(controller), 'servidor recusa quem não é dev/admin');
  assert(/router\.post\('\/sugerir-nomes', withAccess\(/.test(routes), 'rota /api/quizzes/sugerir-nomes');
  assert(/id="modalSubjectReviewNamesBtn"[^>]*display: none/.test(html), 'botão começa oculto');
  assert(/reviewNamesBtn\.style\.display = \(matCount > 0 && isBetaDeveloperUser\(\)\)/.test(app), 'botão aparece só para dev/admin');
  const fn = app.slice(app.indexOf('async function reviewSubjectMaterialNamesWithAi('), app.indexOf('window.reviewSubjectMaterialNamesWithAi'));
  assert(/await openMaterialNameReviewDialog\(suggestions\)[\s\S]*applyMaterialRenames\(picked\)/.test(fn), 'nada é renomeado sem a revisão');
  assert(/start \+= 8/.test(fn), 'envia em lotes de 8');
  console.log('  [PASS] Revisão dos nomes das aulas restrita a dev/admin e com confirmação');
}

// Exclusão e auditoria de duplicatas.
{
  assert(!/MedTutorLocalDB\.delete\(/.test(app), 'MedTutorLocalDB não tem delete(); usa remove()');
  const audit = app.slice(app.indexOf('async removeExactCloudMaterialDuplicates('), app.indexOf('async syncMissingMaterials('));
  assert(/skippedUnreadable\.push\(/.test(audit), 'material ilegível é registrado e ignorado');
  assert(/expanded\.filter\(item => !item\.unreadable\)\.forEach/.test(audit), 'ilegível nunca entra na comparação (não é removido nem principal)');
  assert(/return \{[^}]*skippedUnreadable \}/.test(audit), 'auditoria informa os ignorados');
  console.log('  [PASS] Auditoria de duplicatas continua quando um material está ilegível');
}

// Exclusão de materiais vazios (somente dev/admin).
{
  assert(app.includes("isBetaDeveloperUser() ? { icon: 'cleaning_services', label: 'Excluir aulas vazias (admin)', run: () => removeEmptyMaterials() } : null"), 'item do ⋯ da grade aparece só para dev/admin');
  const finder = app.slice(app.indexOf('async function findEmptyCloudMaterials('), app.indexOf('var emptyMaterialCleanupRunning'));
  const inspect = app.slice(app.indexOf('async function inspectCloudMaterialEmptiness('), app.indexOf('async function findEmptyCloudMaterials('));
  assert(/collection\('conteudo_chunks'\)\.get\(\{ source: 'server' \}\)/.test(inspect), 'lê todas as partes direto do servidor');
  assert(/catch \(error\) \{\s*return \{ status: 'nao_carregou'/.test(inspect), 'falha de leitura mantém o material');
  assert(/if \(chunkText\.trim\(\)\) return \{ status: 'texto' \}/.test(inspect), 'parte com texto mantém o material');
  assert(inspect.indexOf("status: 'perdido'") > inspect.indexOf('chunkText.trim()'), 'só vira texto perdido depois de confirmar que as partes estão vazias');
  assert(/colRef\.get\(\{ source: 'server' \}\)/.test(finder), 'lê direto do servidor, não do cache');
  assert(/if \(localText\.trim\(\)\) \{ keptLocalText\.push/.test(finder), 'mantém quem tem texto no aparelho');
  assert(/if \(images > 0\) \{ keptWithImages\.push/.test(finder), 'mantém material só de imagens');
  const fn = app.slice(app.indexOf('async function removeEmptyMaterials('), app.indexOf('window.removeEmptyMaterials'));
  assert(/if \(!isBetaDeveloperUser\(\)\)/.test(fn), 'recusa quem não é dev/admin');
  assert(fn.indexOf('await appConfirm(') < fn.indexOf('deleteMaterial(item.id)'), 'só exclui após confirmação');
  assert(fn.indexOf("['vazio', 'perdido'].includes(recheck.status)") > 0 && fn.indexOf("['vazio', 'perdido'].includes(recheck.status)") < fn.indexOf('deleteMaterial(item.id)'), 'confere de novo no servidor logo antes de excluir');
  console.log('  [PASS] Exclusão de materiais vazios restrita a dev/admin, com confirmação');
}

// Exclusão de aula: sai da tela na hora, nuvem em segundo plano.
{
  const start = app.indexOf('async function deleteMaterialsFromSubject(');
  const body = app.slice(start, app.indexOf('\n    }\n', start) + 6);
  assert(body.indexOf('chatDriveMaterials = chatDriveMaterials.filter(m => !targetIds.has(m.id))') < body.indexOf('openSubjectDetailModal(targetSubject)'), 'remove da memória e redesenha antes da nuvem');
  assert(body.indexOf('openSubjectDetailModal(targetSubject)') < body.indexOf('await MedTutorFirebaseService.deleteMaterial(target.id)'), 'a exclusão na nuvem não bloqueia a tela');
  assert(!/saveChatDriveMaterials\(\)/.test(body), 'não dispara o salvamento completo de todos os materiais');
  assert(/if \(questionsChanged\) saveSharedQuestionsBank\(\)/.test(body), 'só salva as questões se alguma saiu');
  assert(body.indexOf('await appConfirm(') < body.indexOf('chatDriveMaterials = chatDriveMaterials.filter'), 'só exclui depois de confirmar');
  assert(/return deleteMaterialsFromSubject\(\[materialIdOrName\], subjectName\)/.test(app), 'exclusão de uma aula usa o mesmo caminho');
  console.log('  [PASS] Exclusão de aula imediata, sem salvamento completo');
}

// Excluir várias aulas: o item Excluir do menu ⋯ liga a seleção com a aula marcada.
{
  assert(/label: 'Excluir aulas…', danger: true, run: \(\) => startSubjectMaterialSelection\(m\.id \|\| m\.name, subject\)/.test(app), 'Excluir no menu ⋯ da aula abre a seleção');
  assert(/subjectMaterialSelection = \{ subject: [^}]*ids: new Set\(\[String\(materialId\)\]\) \}/.test(app), 'a aula clicada já vem marcada');
  assert(/class="material-select-box"/.test(app) && /id="materialSelectionDeleteBtn"/.test(app), 'mostra caixas de seleção e o botão de excluir selecionadas');
  assert(/deleteMaterialsFromSubject\(\[\.\.\.subjectMaterialSelection\.ids\], subjectMaterialSelection\.subject\)/.test(app), 'exclui todas as selecionadas juntas');
  const close = app.slice(app.indexOf('function closeModals() {'), app.indexOf('function closeModals() {') + 120);
  assert(/subjectMaterialSelection = null/.test(close), 'fechar o modal desliga a seleção');
  console.log('  [PASS] Seleção de várias aulas para excluir');
}

// Aula excluída não volta: lápide no aparelho e no perfil da nuvem.
{
  const helpers = app.slice(app.indexOf('const MATERIAL_TOMBSTONE_MAX_AGE_MS'), app.indexOf('function mergeChatMessageHistory('));
  const sandbox = { localStorage: { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = String(v); } } };
  const api = new Function('localStorage', `${helpers}; return { getMaterialTombstones, saveMaterialTombstones, mergeMaterialTombstones, isMaterialTombstoned, withoutTombstonedMaterials };`)(sandbox.localStorage);
  const now = new Date().toISOString();
  api.saveMaterialTombstones('u1', { a: now, antigo: '2000-01-01T00:00:00.000Z' });
  assert.deepStrictEqual(Object.keys(api.getMaterialTombstones('u1')), ['a'], 'lápides antigas expiram');
  const merged = api.mergeMaterialTombstones('u1', { b: now });
  assert(merged.a && merged.b, 'une lápides do aparelho e da nuvem');
  const list = api.withoutTombstonedMaterials([{ id: 'a' }, { id: 'b' }, { id: 'c' }], merged);
  assert.deepStrictEqual(list.map(m => m.id), ['c'], 'remove da lista as aulas excluídas');

  const del = app.slice(app.indexOf('async deleteMaterialDocumentAndChunks('), app.indexOf('async removeExactCloudMaterialDuplicates('));
  assert(del.indexOf('recordMaterialTombstones([docRef.id])') < del.indexOf("collection('conteudo_chunks')"), 'grava a lápide antes de apagar');
  const record = app.slice(app.indexOf('async recordMaterialTombstones('), app.indexOf('async deleteMaterialDocumentAndChunks('));
  assert(/set\(\{ materiais_excluidos: patch \}, \{ merge: true \}\)/.test(record), 'lápide vai para o perfil na nuvem');
  assert(/delete registry\[id\]/.test(record), 'tira a aula do registro de envio');
  assert(/isMaterialTombstoned\(materialTombstones, doc\.id\)/.test(app), 'abertura ignora e conclui a exclusão de aulas com lápide');
  assert(/withoutTombstonedMaterials\(chatDriveMaterials, materialTombstones\)/.test(app), 'cópia local antiga não traz a aula de volta');
  const sync = app.slice(app.indexOf('async syncMissingMaterials('), app.indexOf('async syncMissingMaterials(') + 800);
  assert(/!isMaterialTombstoned\(tombstones, material\)/.test(sync), 'envio de pendentes não reenvia aula excluída');
  const order = app.slice(app.indexOf('async saveMaterialsAiOrder('), app.indexOf('async saveMaterialsAiOrder(') + 600);
  assert(/!isMaterialTombstoned\(tombstones, material\)/.test(order), 'ordem da IA não recria aula excluída');
  console.log('  [PASS] Aula excluída não volta de outro aparelho nem da nuvem');
}
