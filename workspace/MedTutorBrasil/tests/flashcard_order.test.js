const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('🧪 Iniciando testes da ordem dos flashcards...');
const webDir = path.join(__dirname, '..', 'web');
const app = fs.readFileSync(path.join(webDir, 'app.js'), 'utf8');
const index = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8');

function extract(name) {
  const start = app.indexOf(`function ${name}(`);
  assert(start >= 0, `${name} deve existir`);
  let depth = 0;
  const bodyStart = start + app.slice(start).search(/\)\s*\{/);
  for (let i = app.indexOf('{', bodyStart); i < app.length; i++) {
    if (app[i] === '{') depth++;
    if (app[i] === '}' && --depth === 0) return app.slice(start, i + 1);
  }
  throw new Error(`fim de ${name} não encontrado`);
}

const store = {};
const ctx = {
  currentStudySubject: 'Hematologia',
  localStorage: { getItem: key => store[key] ?? null, setItem: (key, value) => { store[key] = String(value); } },
  console
};
vm.runInNewContext(`
  const FLASHCARD_ORDER_STORAGE_KEY = 'medtutor_flashcard_order_v1';
  ${['readFlashcardOrderPreferences', 'getFlashcardOrderScopeKey', 'getFlashcardOrderPreference', 'setFlashcardOrderPreference',
     'getFlashcardCreationKey', 'compareFlashcardsByLesson', 'getFlashcardShuffleRank', 'orderFlashcards'].map(extract).join('\n')}
  this.api = { getFlashcardOrderPreference, setFlashcardOrderPreference, orderFlashcards };
`, ctx);
const { getFlashcardOrderPreference, setFlashcardOrderPreference, orderFlashcards } = ctx.api;
const ids = list => Array.from(list, card => card.id);

// Todos com a mesma data agendada (o caso que deixava a ordem "aleatória").
const sameDay = { srs: { newScheduledDate: '2026-12-04' } };
const cards = [
  { ...sameDay, id: 'q-1764800000300-1-ab', materialName: 'Aula 10 - Coagulação' },
  { ...sameDay, id: 'q-1764800000200-2-cd', materialName: 'Aula 2 - Plaquetas' },
  { ...sameDay, id: 'q-1764800000200-0-ef', materialName: 'Aula 2 - Plaquetas' },
  { ...sameDay, id: 'q-1764800000100-0-gh', materialName: 'Aula 2 - Plaquetas', sourceRange: { start: 5, end: 9 } },
  { ...sameDay, id: 'q-1764800000900-0-ij', materialName: 'Aula 2 - Plaquetas', sourceRange: { start: 1, end: 4 } },
  { ...sameDay, id: 'q_semdata', materialName: 'Aula 2 - Plaquetas', createdAt: '2026-12-04T10:00:00.000Z' }
];
const lesson = ['q-1764800000900-0-ij', 'q-1764800000100-0-gh', 'q-1764800000200-0-ef', 'q-1764800000200-2-cd', 'q_semdata', 'q-1764800000300-1-ab'];

assert.deepStrictEqual({ ...getFlashcardOrderPreference() }, { mode: 'lesson' }, 'o padrão é a ordem da aula');
assert.deepStrictEqual(ids(orderFlashcards(cards)), lesson, 'aula 2 antes da 10, trecho da aula, depois ordem de geração');
assert.deepStrictEqual(ids(orderFlashcards(cards.slice().reverse())), lesson, 'a ordem não depende da ordem em que o banco chegou');

setFlashcardOrderPreference({ mode: 'shuffle', seed: 12345 });
const pref = getFlashcardOrderPreference();
assert.deepStrictEqual({ ...pref }, { mode: 'shuffle', seed: 12345 }, 'a semente fica salva');
const shuffled = ids(orderFlashcards(cards, pref));
assert.notDeepStrictEqual(shuffled, lesson, 'embaralhado difere da ordem da aula');
assert.deepStrictEqual(ids(orderFlashcards(cards.slice().reverse(), pref)), shuffled, 'a ordem embaralhada fica fixa');
const withNew = ids(orderFlashcards([...cards, { id: 'q-1764900000000-0-zz' }], pref)).filter(id => id !== 'q-1764900000000-0-zz');
assert.deepStrictEqual(withNew, shuffled, 'um card novo não desarruma os outros');
assert.notDeepStrictEqual(ids(orderFlashcards(cards, { mode: 'shuffle', seed: 999 })), shuffled, 'reembaralhar muda a ordem');

ctx.currentStudySubject = 'Cardiologia';
assert.deepStrictEqual({ ...getFlashcardOrderPreference() }, { mode: 'lesson' }, 'a escolha vale por disciplina');

assert(/menuitemradio[\s\S]*order-lesson[\s\S]*order-shuffle/.test(extract('renderFlashcardOrderMenuItems')), 'menu ⋯ tem ordem da aula e embaralhar');
assert(index.includes('format_list_numbered') && index.includes(',shuffle,'), 'ícones novos carregados na fonte');

console.log('✅ Ordem dos flashcards: todos os testes passaram.');
