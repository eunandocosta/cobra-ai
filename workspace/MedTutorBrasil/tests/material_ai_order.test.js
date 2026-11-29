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
assert(/reoptimizeCurrentSubjectWithAiFreeTier\('pedagogica'\)[\s\S]{0,200}Só ordem pedagógica \(IA\)/.test(html), 'botão só ordem pedagógica');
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
