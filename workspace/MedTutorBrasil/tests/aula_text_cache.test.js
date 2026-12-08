// Buscar com IA: o texto de cada aula fica guardado no aparelho e só é
// baixado de novo se a aula mudou; o contador nunca passa do total.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const app = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
const pick = (start, end) => {
  const from = app.indexOf(start);
  const to = app.indexOf(end, from);
  assert(from >= 0 && to > from, `trecho não encontrado: ${start}`);
  return app.slice(from, to);
};
const helpers = pick('    function aulaTextCachePrefix(uid)', '    function compactMaterialForFirestore(');
const method = pick('      async getAuthoritativeSubjectText(', '      // Atualiza o conteúdo textual');

function build({ chunkDelayMs = 0, revision = () => 'rev-1' } = {}) {
  const store = new Map();
  const calls = { chunks: 0 };
  const aulas = Array.from({ length: 4 }, (_, i) => ({
    id: `aula${i}`,
    text: `Aula ${i} `.repeat(50).trim(),
  }));
  const docs = aulas.map(aula => ({
    id: aula.id,
    ref: { id: aula.id },
    data: () => ({
      nome: `Aula ${aula.id}`,
      disciplina: 'Derma',
      conteudo_armazenamento: 'chunks_v1',
      conteudo_chunks: 1,
      conteudo_caracteres: aula.text.length,
      content_sha256: 'a'.repeat(64),
      conteudo_md: aula.text.slice(0, 20),
    }),
  }));
  const firestoreDb = {
    collection: () => ({
      doc: () => ({
        get: async () => ({ data: () => ({ medtutor_dados_revision: revision() }) }),
        collection: () => ({ where: () => ({ get: async () => ({ docs }) }), doc: () => ({ get: async () => null }) }),
      }),
    }),
  };
  const MedTutorLocalDB = {
    get: async key => (store.has(key) ? JSON.parse(JSON.stringify(store.get(key))) : null),
    set: async (_, key, value) => { store.set(key, JSON.parse(JSON.stringify(value))); return true; },
  };
  const factory = new Function('firestoreDb', 'MedTutorLocalDB', 'chunkDelayMs', 'calls', 'aulas', `
    const isFirebaseCloudActive = true;
    const chatDriveMaterials = [];
    const isSameCurriculumSubject = (a, b) => a === b;
    const isSyntheticDriveSummary = () => false;
    const normalizeStudyComparisonText = v => String(v).toLowerCase();
    ${helpers}
    const MedTutorLocalDBRef = MedTutorLocalDB;
    return {
      getUserId: () => 'u1',
      hasAuthenticatedCloudSession: () => true,
      async readMaterialTextChunks(ref) {
        calls.chunks += 1;
        await new Promise(r => setTimeout(r, chunkDelayMs));
        return aulas.find(a => a.id === ref.id).text;
      },
      ${method.replace(/^\s*async /, 'async ')}
    };
  `);
  return { service: factory(firestoreDb, { get: (s, k) => MedTutorLocalDB.get(k), set: MedTutorLocalDB.set }, chunkDelayMs, calls, aulas), calls, store };
}

(async () => {
  // 1) Revisão da conta muda a cada abertura (como ao responder questões):
  // a segunda abertura não baixa nenhuma aula.
  let rev = 0;
  const a = build({ revision: () => `rev-${++rev}` });
  const first = await a.service.getAuthoritativeSubjectText('Derma', { strict: true, partial: true });
  assert.strictEqual(first.count, 4);
  assert.strictEqual(a.calls.chunks, 4, 'primeira abertura baixa as 4 aulas');
  const progress = [];
  const second = await a.service.getAuthoritativeSubjectText('Derma', { strict: true, partial: true, onProgress: p => progress.push(p) });
  assert.strictEqual(second.count, 4);
  assert.strictEqual(a.calls.chunks, 4, 'segunda abertura usa o texto guardado');
  assert(progress.some(p => /Texto guardado 4\/4/.test(p.message)), 'progresso diz que veio do aparelho');
  assert.strictEqual(second.materials[0].text, first.materials[0].text, 'texto guardado é o mesmo');

  // 2) Aula lenta: passa do tempo limite, mas não é baixada duas vezes e o
  // contador nunca passa do total.
  const b = build({ chunkDelayMs: 60, revision: () => '' });
  const seen = [];
  const slow = await b.service.getAuthoritativeSubjectText('Derma', { strict: true, partial: true, docTimeoutMs: 40, onProgress: p => seen.push(p) });
  assert.strictEqual(slow.count, 4, JSON.stringify(slow.failed) + 'todas as aulas chegam esperando a mesma leitura');
  assert.strictEqual(b.calls.chunks, 4, 'nenhuma aula baixada duas vezes');
  const contents = seen.filter(p => p.stage === 'content');
  assert(contents.every(p => p.current <= p.total), 'contador nunca passa do total');
  assert(!contents.some(p => /(\d+)\/(\d+)/.test(p.message) && Number(RegExp.$1) > Number(RegExp.$2)), 'mensagem nunca mostra 30/24');
  console.log('aula_text_cache.test.js: ok');
})().catch(error => { console.error(error); process.exit(1); });
