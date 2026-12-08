// Questão com duas respostas certas: checagem cega (sem gabarito), regra gratuita do
// comentário que admite, descarte na geração e varredura das questões salvas.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ambiguity = require('../src/modules/quizzes/ambiguity-check');
const { modelChain } = require('../src/shared/gemini-model-fallback');

const root = path.join(__dirname, '..');
const reply = (obj, modelName = 'gpt-6-luna') => ({ result: { response: { text: () => (typeof obj === 'string' ? obj : JSON.stringify(obj)), usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 40 } } }, modelName });
const celulite = { id: 'q1', pergunta: 'Qual infecção apresenta hemocultura de baixo rendimento e cultura pouco útil quando não é supurativa?', alternativas: ['Erisipela', 'Abscesso e furúnculo', 'Impetigo', 'Celulite'], gabarito: 'D' };
const impetigo = { id: 'q2', pergunta: 'Qual infecção bacteriana da pele forma crostas melicéricas?', alternativas: ['Erisipela', 'Abscesso e furúnculo', 'Impetigo', 'Celulite'], gabarito: 'C' };
const duracao = { id: 'q3', pergunta: 'Qual componente semiológico indica o tempo de permanência do sintoma?', alternativas: ['Localização', 'Duração', 'Qualidade', 'Instalação'], gabarito: 'D' };

(async () => {
  console.log('=== Questão com duas respostas certas ===');

  // O prompt é cego: nem a letra nem a palavra "correta" aparecem.
  const prompt = ambiguity.buildBlindPrompt([{ ...celulite, indice: 0 }]);
  assert(prompt.includes('A) Erisipela | B) Abscesso e furúnculo | C) Impetigo | D) Celulite'));
  assert(!/gabarito: ?D|correta:/i.test(prompt) && prompt.includes('NÃO há gabarito'), 'o modelo não vê o gabarito');
  console.log('  [PASS] Checagem cega: o modelo não recebe o gabarito');

  // Duas respostas: o gabarito cabe e outra também.
  const calls = [];
  const generateWith = async (genAI, options, text, models) => {
    calls.push({ models, text });
    if (models[0] === 'gpt-6-luna') return reply({ questoes: [{ indice: 0, satisfazem: ['A', 'd'] }, { indice: 1, satisfazem: ['C'] }, { indice: 2, satisfazem: ['B'] }] });
    return reply({ questoes: [{ indice: 0, satisfazem: ['B'] }] }, 'claude-haiku-5-5');
  };
  const out = await ambiguity.checkAmbiguity([celulite, impetigo, duracao], { genAI: {}, generateWith, models: ['gpt-6-luna', 'claude-haiku-5-5'] });
  assert.deepStrictEqual(out.results.map(r => r.verdict), ['duas_respostas', 'ok', 'gabarito_duvidoso']);
  assert.deepStrictEqual(out.results[0].alsoFits, ['A']);
  assert.deepStrictEqual(out.results[2].alsoFits, ['B']);
  assert(out.results.every(r => r.checked));
  assert.strictEqual(calls.length, 2, 'uma chamada para o lote e uma de confirmação');
  assert.deepStrictEqual(calls[1].models, ['claude-haiku-5-5'], 'gabarito recusado é confirmado por outro modelo');
  assert(calls[1].text.includes('tempo de permanência') && !calls[1].text.includes('melicéricas'), 'só a questão duvidosa vai à confirmação');
  assert.strictEqual(out.usage.length, 2);

  // Gabarito recusado sem confirmação (o 2º modelo aceita o gabarito, ou não há 2º): mantém.
  const kept = await ambiguity.checkAmbiguity([duracao], { genAI: {}, models: ['gpt-6-luna', 'claude-haiku-5-5'],
    generateWith: async (g, o, t, models) => reply({ questoes: [{ indice: 0, satisfazem: models[0] === 'gpt-6-luna' ? ['B'] : ['D'] }] }) });
  assert.strictEqual(kept.results[0].verdict, 'ok');
  const alone = await ambiguity.checkAmbiguity([duracao], { genAI: {}, models: ['gpt-6-luna'], generateWith: async () => reply({ questoes: [{ indice: 0, satisfazem: ['B'] }] }) });
  assert.strictEqual(alone.results[0].verdict, 'ok', 'um modelo sozinho não derruba pelo gabarito');
  // Nenhuma alternativa satisfaz: sem outra resposta apontada, mantém.
  const none = await ambiguity.checkAmbiguity([impetigo], { genAI: {}, models: ['gpt-6-luna'], generateWith: async () => reply({ questoes: [{ indice: 0, satisfazem: [] }] }) });
  assert.strictEqual(none.results[0].verdict, 'ok');
  console.log('  [PASS] Duas respostas derruba; gabarito recusado só com confirmação de outro modelo');

  // Falha da IA, resposta quebrada e questão sem dados: nada é derrubado e fica sem conferir.
  const failed = await ambiguity.checkAmbiguity([celulite], { genAI: {}, models: ['gpt-6-luna'], generateWith: async () => { throw new Error('HTTP 500'); } });
  assert.deepStrictEqual([failed.results[0].verdict, failed.results[0].checked], ['ok', false]);
  const broken = await ambiguity.checkAmbiguity([celulite], { genAI: {}, models: ['gpt-6-luna'], generateWith: async () => reply('não é json') });
  assert.strictEqual(broken.results[0].checked, false);
  const invalid = await ambiguity.checkAmbiguity([{ pergunta: 'Curta?', alternativas: ['a', 'b'], gabarito: 'A' }, { ...celulite, gabarito: 'Z' }], { genAI: {}, models: ['gpt-6-luna'], generateWith: async () => { throw new Error('não deve chamar'); } });
  assert(invalid.results.every(r => r.verdict === 'ok' && !r.checked));
  // Lotes de 6 e letras fora das alternativas ignoradas.
  let batches = 0;
  const many = await ambiguity.checkAmbiguity(Array.from({ length: 14 }, (_, i) => ({ ...impetigo, id: `m${i}` })), { genAI: {}, models: ['gpt-6-luna'],
    generateWith: async (g, o, text) => { batches += 1; return reply({ questoes: [{ indice: 0, satisfazem: ['C', 'E', 'X'] }, { indice: 9, satisfazem: ['A'] }] }); } });
  assert.strictEqual(batches, 3);
  assert.strictEqual(many.results.filter(r => r.checked).length, 3);
  assert(many.results.every(r => r.verdict === 'ok'), 'letra E não existe em questão de 4 alternativas');
  console.log('  [PASS] Falha da IA ou resposta quebrada não derruba nenhuma questão');

  // Regra gratuita: comentário de alternativa errada que admite.
  assert(ambiguity.commentAdmitsItFits('Também tem hemocultura de baixo rendimento, mas a aula não associa a cultura inútil a ela.'));
  assert(ambiguity.commentAdmitsItFits('Também é uma valva atrioventricular.'));
  assert(ambiguity.commentAdmitsItFits('Ela também pode causar tosse seca.'));
  assert(!ambiguity.commentAdmitsItFits('É uma infecção da derme superficial, de bordas bem delimitadas.'));
  assert(!ambiguity.commentAdmitsItFits('Causa poliúria, mas também hipernatremia, sem glicosúria.'), '"também" no meio da frase não conta');
  assert(!ambiguity.commentAdmitsItFits('Também chamada de sarna, não é bacteriana.'));
  assert.deepStrictEqual(ambiguity.admittedDistractors(['Também tem baixo rendimento.', 'É supurativo.', 'É superficial.', 'Também é a correta.'], 3), [0]);
  console.log('  [PASS] Regra gratuita: comentário que admite que a alternativa também cabe');

  // Cadeia de modelos, geração e rota.
  assert.deepStrictEqual([...modelChain('ambiguity')], ['gpt-6-luna', 'claude-haiku-5-5', 'gemini-3.5-flash-lite']);
  const service = fs.readFileSync(path.join(root, 'src', 'modules', 'quizzes', 'quizzes.service.js'), 'utf8');
  assert(service.indexOf('reviewGeneratedQuestions(questoesNormalizadas') < service.indexOf('ambiguityCheck.checkAmbiguity(blindCandidates'), 'a checagem cega roda depois da revisão');
  assert(service.includes('const questoesRevisadas = review.kept.filter(question => !ambiguous.has(question));'));
  assert(service.includes("markCandidateRejected(question.__auditIndex, `ai_ambiguity:${reason}`)"));
  assert(service.includes("usableModels(modelChain('ambiguity'))"));
  assert(service.includes('.slice(0, 30)'), 'a varredura aceita até 30 questões por pedido');
  const routes = fs.readFileSync(path.join(root, 'src', 'modules', 'quizzes', 'quizzes.routes.js'), 'utf8');
  assert(routes.includes("router.post('/conferir-ambiguidade', withAccess("), 'rota protegida por acesso');
  console.log('  [PASS] Geração descarta depois da revisão; rota da varredura protegida');

  // Front: a mesma regra, questão separada fora das filas e do simulado, painel.
  const app = fs.readFileSync(path.join(root, 'web', 'app.js'), 'utf8');
  const serverRule = fs.readFileSync(path.join(root, 'src', 'modules', 'quizzes', 'ambiguity-check.js'), 'utf8').match(/const ADMISSION = (\/.+\/i);/)[1];
  assert(app.includes(`const AMBIGUITY_ADMISSION = ${serverRule};`), 'a regra do app é a mesma do servidor');
  assert(app.includes("&& (includeAmbiguous || !isAmbiguityHidden(item))"), 'questão separada sai das filas de estudo');
  assert(app.includes("isQuizCapableQuestion(question) && question?.ambiguity?.status !== 'hidden'"), 'e do simulado');
  assert(app.includes("fetch('/api/quizzes/conferir-ambiguidade'"));
  assert(app.includes("markAmbiguity(item, 'restored'") && app.includes('!item?.ambiguity && ambiguityPayload(item)'), 'restaurada ou já conferida não é conferida de novo');
  assert(app.includes('if (!result || !result.checked) return;'), 'sem veredito fica para a próxima');
  assert(app.includes('${renderStudyAmbiguityToggle()}') && app.includes('scheduleAmbiguityAutoCheck();'));

  // Lógica do app em isolamento: regra gratuita e leitura do gabarito.
  const cut = (from, to) => app.slice(app.indexOf(from), app.indexOf(to));
  const sandbox = new Function('resolveQuizCorrectIndex', `${cut('    const AMBIGUITY_ADMISSION', '    var studyAmbiguityOpen')}
    ${cut('    function isAmbiguityHidden', '    function ambiguityScope')}
    return { isAmbiguityHidden, ambiguityPayload, ambiguityAdmittedOptions };`)(item => item.correctIndex);
  const saved = { id: 7, question: celulite.pergunta, quizOptions: celulite.alternativas, correctIndex: 3, tripartite: { distractorAnalysis: { 0: 'Também tem hemocultura de baixo rendimento, mas a aula não associa.', 1: 'É supurativo.' } } };
  assert.deepStrictEqual(sandbox.ambiguityPayload(saved), { id: '7', pergunta: celulite.pergunta, alternativas: celulite.alternativas, gabarito: 'D', correct: 3 });
  assert.deepStrictEqual(sandbox.ambiguityAdmittedOptions(saved, 3), [0]);
  assert.deepStrictEqual(sandbox.ambiguityAdmittedOptions({ ...saved, tripartite: { distractorAnalysis: { optA: 'Também é superficial.', optD: 'Também é a certa.' } } }, 3), [0], 'formato optA e comentário da correta ignorado');
  assert.strictEqual(sandbox.ambiguityPayload({ id: 1, question: 'Flashcard sem alternativas, só frente e verso?', correctIndex: -1 }), null, 'flashcard sem alternativas não é conferido');
  assert.strictEqual(sandbox.isAmbiguityHidden({ ambiguity: { status: 'hidden' } }), true);
  assert.strictEqual(sandbox.isAmbiguityHidden({ ambiguity: { status: 'restored' } }), false);
  console.log('  [PASS] App: questão separada sai do estudo, pode ser restaurada e não é conferida duas vezes');
  console.log('=== Tudo certo ===');
})().catch(error => { console.error(error); process.exit(1); });
