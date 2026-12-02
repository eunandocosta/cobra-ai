const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Selo "Imagem de apoio" só com figura real, e busca sob demanda única para
// cards marcados como visuais que ficaram sem figura na geração.
const appSource = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
function extractFunction(name) {
  const match = appSource.match(new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`));
  if (!match) throw new Error(`Função ${name} não encontrada em web/app.js`);
  let depth = 0;
  for (let i = appSource.indexOf('{', match.index); i < appSource.length; i++) {
    if (appSource[i] === '{') depth++;
    else if (appSource[i] === '}' && --depth === 0) return appSource.slice(match.index, i + 1);
  }
  throw new Error(`Função ${name} sem fechamento`);
}

const sandbox = vm.createContext({ console, setTimeout, JSON, Date, Set, Map, Promise, String, Array });
vm.runInContext(`
  var calls = 0, mode = 'ok', saved = 0, filled = [];
  var sharedQuestionsBank = [], institutionCuratedStudyQuestions = [], currentStudySubject = 'Neuro';
  function escapeHtml(v) { return String(v); }
  function renderStudySupportImage(item) { return item.medicalImage ? '<figure>img</figure>' : ''; }
  function scheduleStudyImageSlotObservation() {}
  function saveSharedQuestionsBank() { saved++; }
  function fillStudyImageSlots(item) { filled.push(item.id); }
  async function fetch() {
    calls++;
    if (mode === 'network') throw new Error('offline');
    return { ok: true, json: async () => ({ success: mode === 'ok', image: mode === 'ok' ? { imageUrl: 'https://x/a.png' } : null }) };
  }
  var studyImageOnDemandQueue = [], studyImageOnDemandQueued = new Set(), studyImageOnDemandRunning = false;
  ${['getStudySupportImage', 'needsStudyImageOnDemand', 'renderStudySupportImageOrSlot', 'findStudyItemById',
     'queueStudyImageOnDemand', 'runStudyImageOnDemandQueue'].map(extractFunction).join('\n')}
`, sandbox);
const run = code => vm.runInContext(code, sandbox);
const wait = () => new Promise(resolve => setTimeout(resolve, 10));

(async () => {
  run(`sharedQuestionsBank.push({ id: 'a', requer_imagem: true, question: 'estriado' }, { id: 'b', requer_imagem: false }, { id: 'c', requer_imagem: true })`);
  assert(run(`renderStudySupportImageOrSlot(sharedQuestionsBank[0], { asStimulus: true })`).includes('data-study-image-slot="a"'), 'card marcado sem figura ganha lugar reservado');
  assert.strictEqual(run(`renderStudySupportImageOrSlot(sharedQuestionsBank[1])`), '', 'card sem marcação não busca nada');

  run(`queueStudyImageOnDemand('a')`); await wait();
  assert.strictEqual(run('calls'), 1);
  assert(run(`!!getStudySupportImage(sharedQuestionsBank[0])`), 'figura encontrada fica guardada na questão');
  assert(run(`saved === 1 && filled[0] === 'a'`), 'salva e preenche o lugar reservado');
  run(`queueStudyImageOnDemand('a')`); await wait();
  assert.strictEqual(run('calls'), 1, 'não busca de novo');

  run(`mode = 'network'; queueStudyImageOnDemand('c')`); await wait();
  assert(run(`!sharedQuestionsBank[2].imageSearchTriedAt`), 'falha de rede não conta como tentativa');
  run(`mode = 'none'; queueStudyImageOnDemand('c')`); await wait();
  assert(run(`!!sharedQuestionsBank[2].imageSearchTriedAt && !needsStudyImageOnDemand(sharedQuestionsBank[2])`), 'sem figura no servidor, não tenta mais');
  assert.strictEqual(run('calls'), 3);

  // O selo do flashcard olha a figura, não só a marcação.
  assert(/visualBadge\.setAttribute\('data-visual-badge-for'[\s\S]{0,200}if \(getStudySupportImage\(item\)\?\.imageUrl\)/.test(appSource), 'selo do flashcard depende da figura real');
  console.log('  [PASS] Imagem de apoio sob demanda e selo só com figura');
})().catch(error => { console.error(error); process.exit(1); });
