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
