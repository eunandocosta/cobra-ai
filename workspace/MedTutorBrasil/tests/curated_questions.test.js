const assert = require('assert');
const Module = require('module');

const records = new Map();
const profileRecords = new Map([
  ['ordinary-user', { uid: 'ordinary-user', role: 'user', faculdade: 'Universo' }],
  ['partner-user', { uid: 'partner-user', role: 'partner', faculdade: 'Universo' }],
  ['admin-user', { uid: 'admin-user', role: 'admin', faculdade: 'Universo' }],
  ['other-user', { uid: 'other-user', role: 'user', faculdade: 'Outra Universidade' }]
]);

function recordKey(parts) { return parts.join('/'); }
let profileReads = 0;

class FakeDocumentReference {
  constructor(parts) { this.parts = parts; this.id = parts[parts.length - 1]; }
  collection(name) { return new FakeCollectionReference([...this.parts, name]); }
  async get() {
    if (this.parts[0] === 'users' && this.parts.length === 2) profileReads++;
    const value = this.parts[0] === 'users' && this.parts.length === 2
      ? profileRecords.get(this.id)
      : records.get(recordKey(this.parts));
    return { exists: value !== undefined, data: () => value, get: key => value?.[key] };
  }
  async set(value, options = {}) {
    const key = recordKey(this.parts);
    records.set(key, options.merge ? { ...(records.get(key) || {}), ...value } : value);
  }
  async delete() { records.delete(recordKey(this.parts)); }
}

class FakeCollectionReference {
  constructor(parts) { this.parts = parts; }
  doc(id) { return new FakeDocumentReference([...this.parts, id]); }
  async get() {
    const prefix = `${recordKey(this.parts)}/`;
    const docs = [...records.entries()]
      .filter(([key]) => key.startsWith(prefix) && key.slice(prefix.length).indexOf('/') < 0)
      .map(([key, value]) => ({ id: key.slice(prefix.length), data: () => value }));
    return { docs };
  }
}

const fakeFirestore = { collection: name => new FakeCollectionReference([name]) };
const fakeFirebaseAdmin = {
  getFirebaseAuth: () => ({ verifyIdToken: async token => ({ uid: token }) }),
  getFirebaseFirestore: () => fakeFirestore
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '../../shared/firebase-admin' && parent?.filename.endsWith('/src/modules/quizzes/quizzes.controller.js')) {
    return fakeFirebaseAdmin;
  }
  return originalLoad.call(this, request, parent, isMain);
};

const controller = require('../src/modules/quizzes/quizzes.controller');
Module._load = originalLoad;

function responseRecorder() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

async function request(method, uid, extra = {}) {
  const req = {
    headers: { authorization: uid ? `Bearer ${uid}` : '' },
    query: extra.query || {},
    params: extra.params || {},
    body: extra.body || {}
  };
  const res = responseRecorder();
  await controller[method](req, res);
  return res;
}

async function run() {
  const discipline = 'M011 Integração de Sistemas Humanos III';
  const question = {
    id: 'quiz-123',
    question: 'Qual estrutura conduz o impulso nervoso?',
    answer: 'O axônio.',
    quizOptions: ['Axônio', 'Dendrito', 'Soma', 'Mielina'],
    correctAnswerIndex: 0,
    __curationType: 'quizzes'
  };

  const denied = await request('saveCuratedQuestion', 'ordinary-user', { body: { discipline, question } });
  assert.strictEqual(denied.statusCode, 403, 'usuário comum não pode publicar questão na curadoria');
  assert.strictEqual(records.size, 0, 'uma tentativa negada não deve gravar documento');

  const saved = await request('saveCuratedQuestion', 'partner-user', { body: { discipline, question } });
  assert.strictEqual(saved.statusCode, 200, 'Partner pode publicar questão curada');
  assert.strictEqual(saved.body.question.institutionDisplay, 'Universo');
  assert.deepStrictEqual(saved.body.question.contentTypes, { flashcards: true, quizzes: true }, 'questão marcada no Quiz também vale no Flashcard');

  const savedFlashcard = await request('saveCuratedQuestion', 'partner-user', { body: {
    discipline,
    question: {
      id: 'flashcard-123',
      question: 'Qual é a principal função do axônio?',
      answer: 'Conduzir o impulso nervoso para longe do corpo celular.',
      __curationType: 'flashcards'
    }
  } });
  assert.strictEqual(savedFlashcard.statusCode, 200, 'Partner pode publicar flashcard curado');
  assert.deepStrictEqual(savedFlashcard.body.question.contentTypes, { flashcards: true, quizzes: false }, 'flashcard sem alternativas fica só no Flashcard');

  const savedDual = await request('saveCuratedQuestion', 'partner-user', { body: {
    discipline,
    question: {
      id: 'dual-123',
      question: 'Qual célula produz mielina no SNC?',
      answer: 'O oligodendrócito.',
      quizOptions: ['Astrócito', 'Oligodendrócito', 'Micróglia', 'Célula de Schwann'],
      correctIndex: 1,
      flashcard: { front: 'Quem produz mielina no SNC?', back: 'Oligodendrócito.' },
      __curationType: 'flashcards'
    }
  } });
  assert.strictEqual(savedDual.statusCode, 200);
  assert.deepStrictEqual(savedDual.body.question.contentTypes, { flashcards: true, quizzes: true }, 'questão marcada no Flashcard também vale no Quiz');
  assert.strictEqual(savedDual.body.question.correctAnswerIndex, 1, 'mantém a alternativa correta');
  assert.strictEqual(savedDual.body.question.curationType, 'flashcards', 'registra onde foi marcada');
  assert.deepStrictEqual(savedDual.body.question.flashcard, { front: 'Quem produz mielina no SNC?', back: 'Oligodendrócito.' }, 'guarda frente e verso do card');

  const quizWithoutOptions = await request('saveCuratedQuestion', 'partner-user', { body: {
    discipline,
    question: { id: 'quiz-sem-alt', question: 'Qual é a função do axônio?', answer: 'Conduzir o impulso.', quizOptions: ['Só uma'], __curationType: 'quizzes' }
  } });
  assert.strictEqual(quizWithoutOptions.statusCode, 400, 'marcar no Quiz exige alternativas');

  // Marcações antigas, gravadas como "só um modo", passam a valer nos dois no app.
  const appSource = require('fs').readFileSync(require('path').join(__dirname, '../web/app.js'), 'utf8');
  const fnSource = appSource.match(/function getCuratedQuestionTypes\(item\) \{[\s\S]*?\n    \}/)[0];
  const getCuratedQuestionTypes = new Function(`${fnSource}; return getCuratedQuestionTypes;`)();
  assert.deepStrictEqual(getCuratedQuestionTypes({
    answer: 'Axônio', quizOptions: ['Axônio', 'Dendrito'], contentTypes: { flashcards: true, quizzes: false }
  }), { flashcards: true, quizzes: true }, 'antiga marcação só de Flashcard aparece no Quiz');
  assert.deepStrictEqual(getCuratedQuestionTypes({
    answer: 'Axônio', quizOptions: ['A', 'B', 'C', 'D'], contentTypes: { flashcards: false, quizzes: true }
  }), { flashcards: true, quizzes: true }, 'antiga marcação só de Quiz aparece no Flashcard');
  assert.deepStrictEqual(getCuratedQuestionTypes({ answer: 'Axônio', quizOptions: [] }), { flashcards: true, quizzes: false }, 'sem alternativas não entra no Quiz');

  const shared = await request('listCuratedQuestions', 'ordinary-user', { query: { disciplina: discipline } });
  assert.strictEqual(shared.statusCode, 200, 'usuários autenticados podem ler a curadoria da própria instituição');
  assert.strictEqual(shared.body.questions.length, 3, 'a curadoria fica disponível para colegas da mesma instituição');

  const isolated = await request('listCuratedQuestions', 'other-user', { query: { disciplina: discipline } });
  assert.strictEqual(isolated.body.questions.length, 0, 'a questão não vaza para outra faculdade/universidade');

  const removed = await request('deleteCuratedQuestion', 'admin-user', {
    query: { disciplina: discipline }, params: { questionId: 'quiz-123' }
  });
  assert.strictEqual(removed.statusCode, 200, 'administrador pode remover questão curada');

  const invalid = await request('saveCuratedQuestion', 'partner-user', {
    body: { discipline, question: { id: 'bad', question: 'Q?', answer: '' } }
  });
  assert.strictEqual(invalid.statusCode, 400, 'questões sem gabarito não são aceitas na curadoria');
  // Foguete (2026-12-08): cliques seguidos do mesmo curador não releem o perfil.
  const readsBefore = profileReads;
  await request('saveCuratedQuestion', 'partner-user', { body: { discipline, question: { ...question, id: 'quiz-rapida' } } });
  await request('deleteCuratedQuestion', 'partner-user', { query: { disciplina: discipline }, params: { questionId: 'quiz-rapida' } });
  await request('saveCuratedQuestion', 'partner-user', { body: { discipline, question: { ...question, id: 'quiz-rapida' } } });
  assert.strictEqual(profileReads, readsBefore, 'perfil do curador fica guardado entre cliques');
  const stillDenied = await request('saveCuratedQuestion', 'ordinary-user', { body: { discipline, question } });
  assert.strictEqual(stillDenied.statusCode, 403, 'perfil guardado não libera quem não é curador');
  console.log('✅ Testes de permissão e escopo da curadoria passaram.');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
