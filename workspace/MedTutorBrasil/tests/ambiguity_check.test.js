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

  // Barreira dupla: os dois modelos julgam todas; basta um apontar outra junto com o gabarito.
  const calls = [];
  const generateWith = async (genAI, options, text, models) => {
    calls.push({ models, text });
    if (models[0] === 'gpt-6-luna') return reply({ questoes: [{ indice: 0, satisfazem: ['D'] }, { indice: 1, satisfazem: ['C'] }, { indice: 2, satisfazem: ['B'] }] });
    return reply({ questoes: [{ indice: 0, satisfazem: ['A', 'd'] }, { indice: 1, satisfazem: ['C'] }, { indice: 2, satisfazem: ['B'] }] }, 'claude-haiku-5-5');
  };
  const out = await ambiguity.checkAmbiguity([celulite, impetigo, duracao], { genAI: {}, generateWith, judges: 2, strict: true, models: ['gpt-6-luna', 'claude-haiku-5-5', 'gemini-3.5-flash-lite'] });
  assert.deepStrictEqual(out.results.map(r => r.verdict), ['duas_respostas', 'ok', 'gabarito_duvidoso'], 'só o 2º modelo viu a erisipela, e basta');
  assert.deepStrictEqual(out.results[0].alsoFits, ['A']);
  assert.deepStrictEqual(out.results[2].alsoFits, ['B']);
  assert(out.results.every(r => r.checked && r.judges === 2));
  assert.deepStrictEqual(calls.map(c => c.models[0]).sort(), ['claude-haiku-5-5', 'gpt-6-luna'], 'dois modelos julgam; o 3º só cobre falha');
  assert(calls.every(c => c.text.includes('melicéricas')), 'os dois veem todas as questões');
  assert.strictEqual(out.usage.length, 2);

  // Gabarito recusado por um só: fora da geração mantém; na geração (strict) derruba.
  const split = async (g, o, t, models) => reply({ questoes: [{ indice: 0, satisfazem: models[0] === 'gpt-6-luna' ? ['B'] : ['D'] }] });
  const kept = await ambiguity.checkAmbiguity([duracao], { genAI: {}, judges: 2, models: ['gpt-6-luna', 'claude-haiku-5-5'], generateWith: split });
  assert.strictEqual(kept.results[0].verdict, 'ok');
  const strict = await ambiguity.checkAmbiguity([duracao], { genAI: {}, judges: 2, models: ['gpt-6-luna', 'claude-haiku-5-5'], strict: true, generateWith: split });
  assert.strictEqual(strict.results[0].verdict, 'gabarito_duvidoso', 'com dois juízes na geração, um que recusa o gabarito já barra');
  // Padrão: UM juiz confere todas; o 2º modelo só é chamado para confirmar gabarito recusado.
  const single = [];
  const one = await ambiguity.checkAmbiguity([celulite, impetigo, duracao], { genAI: {}, strict: true, models: ['gpt-6-luna', 'claude-haiku-5-5'],
    generateWith: async (g, o, text, models) => { single.push({ model: models[0], text }); return models[0] === 'gpt-6-luna'
      ? reply({ questoes: [{ indice: 0, satisfazem: ['A', 'D'] }, { indice: 1, satisfazem: ['C'] }, { indice: 2, satisfazem: ['B'] }] })
      : reply({ questoes: [{ indice: 0, satisfazem: ['B'] }] }); } });
  assert.strictEqual(ambiguity.DEFAULT_JUDGES, 1);
  assert.deepStrictEqual(one.results.map(r => r.verdict), ['duas_respostas', 'ok', 'gabarito_duvidoso']);
  assert.deepStrictEqual(single.map(c => c.model), ['gpt-6-luna', 'claude-haiku-5-5']);
  assert(single[1].text.includes('tempo de permanência') && !single[1].text.includes('melicéricas'), 'só a de gabarito recusado vai à confirmação');
  const oneKept = await ambiguity.checkAmbiguity([duracao], { genAI: {}, strict: true, models: ['gpt-6-luna', 'claude-haiku-5-5'], generateWith: split });
  assert.strictEqual(oneKept.results[0].verdict, 'ok', 'com um juiz, gabarito recusado sem confirmação mantém');
  const alone = await ambiguity.checkAmbiguity([duracao], { genAI: {}, models: ['gpt-6-luna'], generateWith: async () => reply({ questoes: [{ indice: 0, satisfazem: ['B'] }] }) });
  assert.deepStrictEqual([alone.results[0].verdict, alone.results[0].checked], ['ok', true], 'com um só modelo disponível, ele sozinho não derruba pelo gabarito');
  // Nenhuma alternativa satisfaz, com um modelo só e fora da geração: sem confirmação, mantém.
  const none = await ambiguity.checkAmbiguity([impetigo], { genAI: {}, models: ['gpt-6-luna'], generateWith: async () => reply({ questoes: [{ indice: 0, satisfazem: [] }] }) });
  assert.strictEqual(none.results[0].verdict, 'ok');
  // Lâmina basal (10/12/2026): pergunta pede a camada e o gabarito é função. Os modelos
  // dizem que nenhuma responde; confirmado por um segundo, a questão sai.
  const laminaBasal = { id: 'lb', pergunta: 'Na estrutura microscópica da membrana basal cutânea, qual é a localização ou camada correspondente à lâmina basal?', alternativas: ['Camada mais profunda voltada ao tecido conjuntivo', 'Camada intermediária da membrana basal', 'Filtro molecular e suporte do epitélio', 'Camada adjacente à membrana celular'], gabarito: 'C' };
  const noneCalls = [];
  const noneBoth = await ambiguity.checkAmbiguity([laminaBasal], { genAI: {}, strict: true, models: ['gpt-6-luna', 'claude-haiku-5-5'],
    generateWith: async (g, o, t, models) => { noneCalls.push(models[0]); return reply({ questoes: [{ indice: 0, satisfazem: [] }] }); } });
  assert.deepStrictEqual(noneCalls, ['gpt-6-luna', 'claude-haiku-5-5'], 'lista vazia também vai à confirmação');
  assert.deepStrictEqual([noneBoth.results[0].verdict, noneBoth.results[0].checked], ['nenhuma_responde', true]);
  const savedNone = await ambiguity.checkAmbiguity([laminaBasal], { genAI: {}, models: ['gpt-6-luna', 'claude-haiku-5-5'], generateWith: async () => reply({ questoes: [{ indice: 0, satisfazem: [] }] }) });
  assert.strictEqual(savedNone.results[0].verdict, 'nenhuma_responde', 'nas salvas também, com os dois de acordo');
  // Um recusa, o outro aceita: mantém.
  const noneSplit = await ambiguity.checkAmbiguity([laminaBasal], { genAI: {}, strict: true, models: ['gpt-6-luna', 'claude-haiku-5-5'],
    generateWith: async (g, o, t, models) => reply({ questoes: [{ indice: 0, satisfazem: models[0] === 'gpt-6-luna' ? [] : ['C'] }] }) });
  assert.deepStrictEqual([noneSplit.results[0].verdict, noneSplit.results[0].checked], ['ok', true]);
  // Na geração, recusa de um modelo só sem ninguém para confirmar: não conferida (não sai).
  const noneAlone = await ambiguity.checkAmbiguity([laminaBasal], { genAI: {}, strict: true, models: ['gpt-6-luna', 'claude-haiku-5-5'],
    generateWith: async (g, o, t, models) => { if (models[0] !== 'gpt-6-luna') throw new Error('HTTP 503'); return reply({ questoes: [{ indice: 0, satisfazem: [] }] }); } });
  assert.deepStrictEqual([noneAlone.results[0].verdict, noneAlone.results[0].checked], ['ok', false]);
  const keyAlone = await ambiguity.checkAmbiguity([duracao], { genAI: {}, strict: true, models: ['gpt-6-luna'], generateWith: async () => reply({ questoes: [{ indice: 0, satisfazem: ['B'] }] }) });
  assert.strictEqual(keyAlone.results[0].checked, false, 'gabarito recusado sem confirmação não passa na geração');
  // Flash-Lite devolve a lista solta, sem {"questoes": ...}: vale do mesmo jeito.
  const bare = await ambiguity.checkAmbiguity([laminaBasal], { genAI: {}, models: ['gemini-3.5-flash-lite'], generateWith: async () => reply('[ { "indice": 0, "satisfazem": [ "A", "C" ] } ]') });
  assert.deepStrictEqual([bare.results[0].verdict, bare.results[0].checked], ['duas_respostas', true], 'lista solta é lida');
  console.log('  [PASS] Nenhuma alternativa responde: confirmada por dois modelos, a questão sai');
  // Segunda barreira por sorteio: das que o juiz aprovou, uma fração vai a outro modelo.
  const draws = [0.1, 0.9, 0.1];
  const seen = [];
  const lottery = await ambiguity.checkAmbiguity([celulite, impetigo, { ...impetigo, id: 'q4' }], { genAI: {}, strict: true, secondSample: 0.25, random: () => draws.shift(), models: ['gpt-6-luna', 'claude-haiku-5-5'],
    generateWith: async (g, o, text, models) => { seen.push({ model: models[0], text }); return models[0] === 'gpt-6-luna'
      ? reply({ questoes: [{ indice: 0, satisfazem: ['D'] }, { indice: 1, satisfazem: ['C'] }, { indice: 2, satisfazem: ['C'] }] })
      : reply({ questoes: [{ indice: 0, satisfazem: ['A', 'D'] }, { indice: 1, satisfazem: ['C'] }] }); } });
  assert.deepStrictEqual(seen.map(c => c.model), ['gpt-6-luna', 'claude-haiku-5-5']);
  assert.deepStrictEqual(lottery.results.map(r => [r.verdict, r.sampled]), [['duas_respostas', true], ['ok', false], ['ok', true]], 'o sorteio pegou a celulite que o primeiro aprovou');
  const noLottery = await ambiguity.checkAmbiguity([impetigo], { genAI: {}, secondSample: 0, random: () => 0, models: ['gpt-6-luna', 'claude-haiku-5-5'],
    generateWith: async (g, o, t, models) => { assert.strictEqual(models[0], 'gpt-6-luna'); return reply({ questoes: [{ indice: 0, satisfazem: ['C'] }] }); } });
  assert.strictEqual(noLottery.results[0].sampled, false);
  assert.strictEqual(ambiguity.DEFAULT_SECOND_SAMPLE, 0.25);
  console.log('  [PASS] Barreira dupla: um modelo que aponta outra resposta já derruba');

  // Falha fechada: sem os vereditos exigidos a questão sai como NÃO conferida.
  const failed = await ambiguity.checkAmbiguity([celulite], { genAI: {}, models: ['gpt-6-luna'], generateWith: async () => { throw new Error('HTTP 500'); } });
  assert.deepStrictEqual([failed.results[0].verdict, failed.results[0].checked, failed.results[0].checkable], ['ok', false, true]);
  const broken = await ambiguity.checkAmbiguity([celulite], { genAI: {}, models: ['gpt-6-luna'], generateWith: async () => reply('não é json') });
  assert.strictEqual(broken.results[0].checked, false);
  // Um dos dois cai: o 3º da cadeia cobre e a questão fica conferida.
  const order = [];
  const covered = await ambiguity.checkAmbiguity([impetigo], { genAI: {}, judges: 2, models: ['gpt-6-luna', 'claude-haiku-5-5', 'gemini-3.5-flash-lite'],
    generateWith: async (g, o, t, models) => { order.push(models[0]); if (models[0] === 'gpt-6-luna') throw new Error('HTTP 429'); return reply({ questoes: [{ indice: 0, satisfazem: ['C'] }] }); } });
  assert.deepStrictEqual([covered.results[0].checked, covered.results[0].judges], [true, 2]);
  assert.strictEqual(order[order.length - 1], 'gemini-3.5-flash-lite', 'o reserva entra depois');
  // Um juiz que cai é coberto pelo próximo da cadeia.
  const cover1 = await ambiguity.checkAmbiguity([impetigo], { genAI: {}, models: ['gpt-6-luna', 'claude-haiku-5-5'],
    generateWith: async (g, o, t, models) => { if (models[0] === 'gpt-6-luna') throw new Error('HTTP 500'); return reply({ questoes: [{ indice: 0, satisfazem: ['C'] }] }); } });
  assert.deepStrictEqual([cover1.results[0].checked, cover1.results[0].judges], [true, 1]);
  // Só um dos dois respondeu e não há reserva: não conferida.
  const half = await ambiguity.checkAmbiguity([impetigo], { genAI: {}, judges: 2, models: ['gpt-6-luna', 'claude-haiku-5-5'],
    generateWith: async (g, o, t, models) => { if (models[0] === 'gpt-6-luna') throw new Error('HTTP 500'); return reply({ questoes: [{ indice: 0, satisfazem: ['C'] }] }); } });
  assert.deepStrictEqual([half.results[0].checked, half.results[0].judges], [false, 1]);
  const invalid = await ambiguity.checkAmbiguity([{ pergunta: 'Curta?', alternativas: ['a', 'b'], gabarito: 'A' }, { ...celulite, gabarito: 'Z' }], { genAI: {}, models: ['gpt-6-luna'], generateWith: async () => { throw new Error('não deve chamar'); } });
  assert(invalid.results.every(r => r.verdict === 'ok' && !r.checked && !r.checkable), 'questão sem dados para conferir não é barrada por isso');
  // Lotes de 6 e letras fora das alternativas ignoradas.
  let batches = 0;
  const many = await ambiguity.checkAmbiguity(Array.from({ length: 14 }, (_, i) => ({ ...impetigo, id: `m${i}` })), { genAI: {}, models: ['gpt-6-luna'],
    generateWith: async (g, o, text) => { batches += 1; return reply({ questoes: [{ indice: 0, satisfazem: ['C', 'E', 'X'] }, { indice: 9, satisfazem: ['A'] }] }); } });
  assert.strictEqual(batches, 3);
  assert.strictEqual(many.results.filter(r => r.checked).length, 3);
  assert(many.results.every(r => r.verdict === 'ok'), 'letra E não existe em questão de 4 alternativas');
  console.log('  [PASS] Falha fechada: sem dois vereditos a questão fica como não conferida');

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
  // Já conferida não é conferida de novo, exceto as aprovadas antes da v2 (nenhuma responde).
  const pendingSrc = app.slice(app.indexOf('    const AMBIGUITY_CHECK_VERSION'), app.indexOf('    function markAmbiguity'));
  const pendingIds = new Function('ambiguityPayload', `${pendingSrc} return ambiguityPending;`)(() => true)([
    { id: 'novo' }, { id: 'ok-v1', ambiguity: { status: 'ok' } }, { id: 'ok-v2', ambiguity: { status: 'ok', v: 2 } }, { id: 'oculta', ambiguity: { status: 'hidden' } }, { id: 'restaurada', ambiguity: { status: 'restored' } }
  ]).map(item => item.id);
  assert.deepStrictEqual(pendingIds, ['novo', 'ok-v1'], 'só a nova e a aprovada antes da v2 vão à conferência');
  assert(app.includes("if (wasInNotebook) annulNotebookMiss(item, wrongAt);\n            hidden += 1;"), 'questão barrada sai do Caderno de Erros');
  assert(app.includes('if (!result || !result.checked) return;'), 'sem veredito fica para a próxima');
  assert(app.includes('scheduleAmbiguityAutoCheck();'));
  // Sem botão, sem lista e sem aviso: a questão separada só deixa de aparecer.
  assert(!/Duas respostas|renderStudyAmbiguity|toggleStudyAmbiguityPanel|restoreAmbiguousQuestion/.test(app), 'o botão e a lista "Duas respostas" saíram');
  assert(!fs.readFileSync(path.join(root, 'web', 'design-system.css'), 'utf8').includes('study-ambiguity'));
  // Geração: falha fechada e modo estrito; pergunta derivada passa pela mesma barreira.
  assert(service.includes("ambiguityDeps(genAI, { strict: true })") && service.includes("ambiguous.set(blindCandidates[result.indice], 'nao_conferida')"), 'questão não conferida não é entregue');
  assert(service.includes('checkAmbiguity([{ pergunta: [generatedQuestion.vignette, generatedQuestion.pergunta].filter(Boolean).join'), 'a pergunta derivada também é conferida, com o caso clínico junto');

  // Lógica do app em isolamento: regra gratuita e leitura do gabarito.
  const cut = (from, to) => app.slice(app.indexOf(from), app.indexOf(to));
  const sandbox = new Function('resolveQuizCorrectIndex', `${cut('    const AMBIGUITY_ADMISSION', '    var studyAmbiguityRun')}
    ${cut('    function isAmbiguityHidden', '    function ambiguityScope')}
    return { isAmbiguityHidden, ambiguityPayload, ambiguityAdmittedOptions };`)(item => item.correctIndex);
  const saved = { id: 7, question: celulite.pergunta, quizOptions: celulite.alternativas, correctIndex: 3, tripartite: { distractorAnalysis: { 0: 'Também tem hemocultura de baixo rendimento, mas a aula não associa.', 1: 'É supurativo.' } } };
  assert.deepStrictEqual(sandbox.ambiguityPayload(saved), { id: '7', pergunta: celulite.pergunta, alternativas: celulite.alternativas, gabarito: 'D', correct: 3 });
  assert.deepStrictEqual(sandbox.ambiguityAdmittedOptions(saved, 3), [0]);
  assert.deepStrictEqual(sandbox.ambiguityAdmittedOptions({ ...saved, tripartite: { distractorAnalysis: { optA: 'Também é superficial.', optD: 'Também é a certa.' } } }, 3), [0], 'formato optA e comentário da correta ignorado');
  assert.strictEqual(sandbox.ambiguityPayload({ id: 1, question: 'Flashcard sem alternativas, só frente e verso?', correctIndex: -1 }), null, 'flashcard sem alternativas não é conferido');
  assert.strictEqual(sandbox.ambiguityPayload({ ...saved, vignette: 'Homem de 60 anos com placa quente na perna.' }).pergunta, `Homem de 60 anos com placa quente na perna. ${celulite.pergunta}`, 'o caso clínico vai junto com a pergunta');
  assert.strictEqual(sandbox.isAmbiguityHidden({ ambiguity: { status: 'hidden' } }), true);
  assert.strictEqual(sandbox.isAmbiguityHidden({ ambiguity: { status: 'restored' } }), false);
  console.log('  [PASS] App: questão separada sai do estudo em silêncio e não é conferida duas vezes');
  console.log('=== Tudo certo ===');
})().catch(error => { console.error(error); process.exit(1); });
