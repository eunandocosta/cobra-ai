// Tutor por ponto: regras de avanço, recuo, calendário, teto do dia e domínio
// (estudo "Do zero ao domínio", 2026-12-10).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('../web/mastery-tutor.js');

const at = day => new Date(`2026-12-${String(day).padStart(2, '0')}T12:00:00`);
const answer = (point, correct, extra = {}) => M.applyAnswer(point, { correct, step: 1, maxStep: 3, questionId: `q${Math.random()}`, at: at(1), ...extra });

// Sobe com 2 acertos seguidos em questões diferentes.
let r = answer(null, true, { questionId: 'a' });
assert.strictEqual(r.point.step, 0, 'um acerto só não fecha o degrau');
assert.strictEqual(M.pointStatus(r.point), 'rising');
let same = answer(r.point, true, { questionId: 'a' });
assert.strictEqual(same.point.step, 0, 'a mesma questão repetida não conta para subir');
r = answer(r.point, true, { questionId: 'b' });
assert.strictEqual(r.point.step, 1, 'dois acertos em questões diferentes fecham o degrau');
assert.strictEqual(r.change, 'climbed');
assert.strictEqual(r.point.due, '2026-12-02', 'degrau fechado volta em 1 dia');

// Teto do dia: o 4º acerto não conta e o ponto deixa de render hoje.
r = answer(r.point, true, { step: 2 });
assert.strictEqual(r.point.today, 3);
assert.strictEqual(M.isDueToday(r.point, at(1)), false, 'com 3 acertos no dia o ponto não rende mais hoje');
const capped = answer(r.point, true, { step: 2 });
assert.strictEqual(capped.change, 'capped');
assert.strictEqual(capped.point.correct, 3, 'acerto acima do teto não soma');
assert.strictEqual(M.isDueToday(r.point, at(2)), true, 'no dia seguinte volta a render');

// Revisão acertada no dia marcado fecha o degrau com 1 acerto e alonga o intervalo.
r = answer(r.point, true, { step: 2, at: at(2) });
assert.strictEqual(r.point.step, 2, 'revisão acertada sobe o degrau com um acerto');
assert.strictEqual(r.point.due, '2026-12-05', 'segunda volta em 3 dias');

// Um erro não desce; dois seguidos descem um degrau e marcam a volta para amanhã.
let miss = answer(r.point, false, { step: 2, at: at(3) });
assert.strictEqual(miss.point.step, 2, 'o primeiro erro não desce o degrau');
miss = answer(miss.point, false, { step: 2, at: at(3) });
assert.strictEqual(miss.point.step, 1, 'dois erros seguidos descem um degrau');
assert.strictEqual(miss.change, 'dropped');
assert.strictEqual(miss.point.due, '2026-12-04');
// Erro na revisão agendada desce na hora.
const late = answer(r.point, false, { step: 2, at: at(5) });
assert.strictEqual(late.point.step, 1, 'errar a revisão agendada desce um degrau');
// Errar tentando um degrau acima não tira o que já estava fechado.
let reach = answer(r.point, false, { step: 3, at: at(3) });
reach = answer(reach.point, false, { step: 3, at: at(3) });
assert.strictEqual(reach.point.step, 2, 'errar o degrau de cima não desce o que já estava fechado');

// Ponto de questão única fecha com 1 acerto, e a mesma questão vale de novo em outro dia.
let single = M.applyAnswer(null, { correct: true, step: 2, maxStep: 2, questionId: 'p1', at: at(1), runNeeded: 1 });
assert.strictEqual(single.point.step, 2);
assert.strictEqual(single.point.due, '2026-12-02');
single = M.applyAnswer(single.point, { correct: true, step: 2, maxStep: 2, questionId: 'p1', at: at(2), runNeeded: 1 });
assert.strictEqual(single.change, 'firm', 'a mesma questão acertada depois de uma noite deixa o ponto firme');

// Com dica não muda nada.
assert.deepStrictEqual(M.applyAnswer(r.point, { correct: true, hinted: true, step: 3, at: at(4) }).point.attempts, r.point.attempts);

// Firme: degrau mais alto e acerto nele depois de uma noite.
let p = null;
p = answer(p, true, { step: 3, at: at(1) }).point;
let top = answer(p, true, { step: 3, at: at(1) });
assert.strictEqual(top.point.step, 3);
assert.strictEqual(top.point.firm, false, 'no mesmo dia ainda não é firme');
let firm = answer(top.point, true, { step: 3, at: at(2) });
assert.strictEqual(firm.change, 'firm');
assert.strictEqual(M.pointStatus(firm.point), 'firm');
// Acerto em degrau baixo no dia seguinte não deixa firme.
assert.strictEqual(answer(top.point, true, { step: 1, at: at(2) }).point.firm, false, 'acerto em degrau baixo não deixa firme');

// Dominado: 3 dias diferentes, o último 7 dias ou mais depois do anterior.
let m = answer(firm.point, true, { step: 3, at: at(5) });
assert.strictEqual(m.point.mastered, false, 'sem intervalo de 7 dias ainda não é dominado');
m = answer(m.point, true, { step: 3, at: at(12) });
assert.strictEqual(m.change, 'mastered');
assert.strictEqual(M.pointStatus(m.point), 'mastered');
assert.strictEqual(m.point.due, '2027-01-11', 'dominado volta só na manutenção de 30 dias');
// Erro na manutenção tira o domínio.
const lost = answer(m.point, false, { step: 3, at: new Date('2027-01-11T12:00:00') });
assert.strictEqual(lost.change, 'lost');
assert.strictEqual(lost.point.mastered, false);

// Resumo da aula: em dia quando nada rende mais hoje.
const keys = [{ key: 'c:a', maxStep: 3 }, { key: 'c:b', maxStep: 3 }];
let summary = M.summarize({}, keys, at(1));
assert.strictEqual(summary.upToDate, false, 'aula sem resposta não está em dia');
assert.deepStrictEqual(summary.dueKeys, ['c:a', 'c:b']);
const closed = answer(answer(null, true, { questionId: 'x' }).point, true, { questionId: 'y' }).point;
summary = M.summarize({ 'c:a': closed, 'c:b': closed }, keys, at(1));
assert.strictEqual(summary.upToDate, true, 'todos os pontos com volta marcada: aula em dia');
assert.strictEqual(summary.nextDue, '2026-12-02');
assert.strictEqual(M.formatDay(summary.nextDue, at(1)), 'amanhã');
summary = M.summarize({ 'c:a': closed }, keys, at(1));
assert.deepStrictEqual(summary.dueKeys, ['c:b'], 'ponto ainda não visto continua na fila');
assert.strictEqual(M.summarize({ 'c:a': closed, 'c:b': closed }, keys, at(2)).upToDate, false, 'no dia da volta a aula deixa de estar em dia');
assert.strictEqual(M.summarize({ 'c:a': m.point, 'c:b': m.point }, keys, at(13)).lessonMastered, true);

// Ligação com o app.
const app = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
const index = fs.readFileSync(path.join(__dirname, '../web/index.html'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '../web/service-worker.js'), 'utf8');
assert(index.includes('/mastery-tutor.js?v=') && sw.includes('/mastery-tutor.js?v='), 'o tutor é carregado e guardado no cache');
assert(app.includes('function recordConceptTutorAnswer(') && app.includes('recordConceptTutorAnswer(item, isCorrect'), 'a resposta do Quiz alimenta o tutor');
assert(app.includes('recordConceptTutorAnswer(item, Number(rating) >= 2'), 'a nota do flashcard alimenta o tutor');
assert(app.includes('function conceptTutorSummary(') && app.includes('Você já está em dia com esta aula!'), 'Nova rodada avisa quando a aula está em dia');
assert(app.includes('record.tutor') || app.includes('tutor:'), 'o estado do tutor vai junto do mapa, que fica na nuvem');


// As funções do app, rodadas de verdade com um mapa pequeno.
const vm = require('vm');
function extract(name) {
  const start = app.indexOf(`function ${name}(`);
  assert(start >= 0, `${name} existe`);
  let depth = 0;
  for (let i = app.indexOf('{', app.indexOf(')', start)); i < app.length; i += 1) {
    if (app[i] === '{') depth += 1;
    if (app[i] === '}') { depth -= 1; if (depth === 0) return app.slice(start, i + 1); }
  }
  throw new Error(name);
}
const record = {
  id: 'cmap_teste', selected: ['c1', 'c2'],
  map: { blocks: [{ concepts: [{ id: 'c1', name: 'IgG' }, { id: 'c2', name: 'IgM' }, { id: 'c3', name: 'IgE' }] }], points: [{ id: 'pt1', conceptId: 'c1', type: 'numero', title: 'Meia-vida' }, { id: 'pt2', conceptId: 'solto', type: 'conduta', title: 'Conduta' }] }
};
const store = { cmap_teste: record };
const toasts = [];
const saved = [];
const ctx = {
  MedTutorMastery: M, console,
  sharedQuestionsBank: [
    { id: 'q1', conceptMapId: 'cmap_teste', conceptId: 'c1', conceptStep: 1, conceptName: 'IgG' },
    { id: 'q2', conceptMapId: 'cmap_teste', conceptId: 'c1', conceptStep: 1, conceptName: 'IgG' },
    { id: 'q3', conceptMapId: 'cmap_teste', conceptId: 'c1', conceptPointId: 'pt1', conceptStep: 2, conceptName: 'IgG' }
  ],
  loadConceptMaps: () => store,
  saveConceptMapRecord: (next, options) => { store[next.id] = next; saved.push(options); },
  decodeConceptText: value => String(value),
  showToast: text => toasts.push(text),
  logConceptTutorAnswer: () => {},
  examStudyPlans: [{ subject: 'Imunologia', examDate: '2099-01-01', tasks: [] }, { subject: 'Outra', examDate: '2098-01-01', tasks: [{ materialName: 'Aula X' }] }]
};
// Regras de "é caso de verdade?" e de bloco clínico x estrutural, usadas pelo plano e pelo Tutor.
const kindHelpers = ['conceptBlockKind', 'conceptKindOf', 'conceptLooksLikeCase', 'conceptItemIsPlainApply', 'conceptItemStep'].map(extract).join('\n') + '\n';
vm.createContext(ctx);
vm.runInContext(kindHelpers + 'var CONCEPT_TUTOR_PUSH_DELAY_MS = 6000;\n' + ['conceptTutorKey', 'conceptTutorPointStep', 'conceptTutorTopSteps', 'conceptTutorKeys', 'conceptTutorExamDay', 'conceptTutorSummary', 'recordConceptTutorAnswer', 'announceConceptTutorChange', 'conceptTutorLineHtml', 'mergeConceptTutorPoints'].map(extract).join('\n'), ctx);
const appKeys = vm.runInContext('conceptTutorKeys(loadConceptMaps().cmap_teste)', ctx);
assert.strictEqual(appKeys.map(entry => entry.key).join(','), 'c:c1,c:c2,p:pt1', 'entram os conceitos marcados e os pontos deles; conceito desmarcado e ponto solto não pedido ficam de fora');
assert.strictEqual(appKeys[0].maxStep, 3, 'o conceito vai pelo menos até aplicar');
assert.strictEqual(appKeys[2].maxStep, 2, 'o ponto da aula tem o degrau da questão dele');
vm.runInContext('recordConceptTutorAnswer(sharedQuestionsBank[0], true)', ctx);
assert.strictEqual(store.cmap_teste.tutor['c:c1'].correct, 1);
assert.strictEqual(saved[0].pushDelayMs, 6000, 'a resposta sobe para a nuvem com espera, para não mandar o mapa a cada clique');
vm.runInContext('recordConceptTutorAnswer(sharedQuestionsBank[1], true)', ctx);
assert.strictEqual(store.cmap_teste.tutor['c:c1'].step, 1);
assert(toasts.some(text => text.includes('Reconhecer') && text.includes('amanhã')), 'avisa o degrau fechado e quando volta');
vm.runInContext('recordConceptTutorAnswer(sharedQuestionsBank[2], true)', ctx);
assert.strictEqual(store.cmap_teste.tutor['p:pt1'].step, 2, 'ponto da aula fecha com um acerto');
assert.strictEqual(vm.runInContext('recordConceptTutorAnswer(sharedQuestionsBank[0], true, { fast: true })', ctx), null, 'resposta rápida demais não conta');
assert.strictEqual(vm.runInContext('conceptTutorExamDay({ subjectName: "imunologia", materialName: "" })', ctx), '2099-01-01', 'a prova vem do Planejamento de prova da disciplina');
assert.strictEqual(vm.runInContext('conceptTutorExamDay({ subjectName: "Nada", materialName: "aula x" })', ctx), '2098-01-01', 'ou do plano que tem a aula');
assert.strictEqual(vm.runInContext('conceptTutorExamDay({ subjectName: "Nada", materialName: "" })', ctx), '');
const line = vm.runInContext('conceptTutorLineHtml("cmap_teste")', ctx);
assert(line.includes('em subida') && line.includes('de 3 pontos') && line.includes('rende <b>1</b> ponto'), 'a barra mostra o resumo do tutor e o que ainda rende hoje');
assert.strictEqual(JSON.stringify(vm.runInContext('mergeConceptTutorPoints({ a: { updatedAt: "2" }, b: { updatedAt: "1" } }, { a: { updatedAt: "1" }, b: { updatedAt: "3", x: 1 } })', ctx)), JSON.stringify({ a: { updatedAt: '2' }, b: { updatedAt: '3', x: 1 } }));

// Fila da nova rodada: quem tem volta para depois fica de fora, quem volta hoje pede questão inédita.
const queueDay1 = M.roundQueue({ 'c:a': closed }, keys, at(1));
assert.strictEqual(JSON.stringify([queueDay1.wait, queueDay1.review, queueDay1.fresh]), JSON.stringify([['c:a'], [], ['c:b']]));
assert.strictEqual(queueDay1.steps['c:a'], closed.step);
assert.strictEqual(M.roundQueue({ 'c:a': closed }, keys, at(2)).review.join(','), 'c:a', 'no dia da volta o ponto entra como revisão');

// Modo prova: voltas encurtadas e, na reta final, volta em 30 min e firme no mesmo dia.
const atTime = (day, hour, minute = 0) => new Date(`2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`);
assert.strictEqual(JSON.stringify(M.examInfo('2026-12-07', at(1))), JSON.stringify({ active: true, daysLeft: 6, sprint: false }));
assert.strictEqual(M.examInfo('2026-12-08', at(1)).active, false, 'com 7 dias ou mais vale o calendário normal');
assert.strictEqual(M.examInfo('2026-11-30', at(1)).active, false, 'prova que já passou não conta');
let ex = M.applyAnswer(null, { correct: true, step: 1, maxStep: 1, questionId: 'q1', at: at(1), runNeeded: 1, examDay: '2026-12-07' }).point;
assert.strictEqual(ex.due, '2026-12-02', 'a 1ª volta continua amanhã');
ex = M.applyAnswer(ex, { correct: true, step: 1, maxStep: 1, questionId: 'q2', at: at(2), runNeeded: 1, examDay: '2026-12-07' }).point;
assert.strictEqual(ex.due, '2026-12-04', 'a 2ª volta sai em 30% dos 5 dias que faltam (2 dias), e não em 3');
// Reta final: prova amanhã.
let sp = M.applyAnswer(null, { correct: true, step: 1, maxStep: 1, questionId: 'q1', at: atTime(1, 10), runNeeded: 1, examDay: '2026-12-02' });
assert.strictEqual(sp.point.due, '2026-12-01');
assert.strictEqual(M.isDueToday(sp.point, atTime(1, 10, 10), { examDay: '2026-12-02' }), false, 'na reta final o ponto espera 30 min');
assert.strictEqual(M.isDueToday(sp.point, atTime(1, 10, 31), { examDay: '2026-12-02' }), true, 'e volta no mesmo dia');
const spSummary = M.summarize({ 'c:a': sp.point }, [{ key: 'c:a', maxStep: 1 }], atTime(1, 10, 10), { examDay: '2026-12-02' });
assert(spSummary.upToDate && spSummary.exam.sprint && M.formatBack(spSummary.nextDue, spSummary.nextDueAt, atTime(1, 10, 10)) === 'às 10:30');
assert.strictEqual(M.applyAnswer(sp.point, { correct: true, step: 1, maxStep: 1, questionId: 'q2', at: atTime(1, 10, 10), runNeeded: 1, examDay: '2026-12-02' }).point.firm, false, 'acerto antes dos 30 min não deixa firme');
const spFirm = M.applyAnswer(sp.point, { correct: true, step: 1, maxStep: 1, questionId: 'q2', at: atTime(1, 10, 40), runNeeded: 1, examDay: '2026-12-02' });
assert.strictEqual(spFirm.change, 'firm', 'acerto em questão nova 30 min depois deixa firme no mesmo dia');
assert.strictEqual(M.applyAnswer(sp.point, { correct: true, step: 1, maxStep: 1, questionId: 'q2', at: atTime(1, 10, 40), runNeeded: 1 }).point.firm, false, 'sem prova perto, firme continua pedindo uma noite');
let many = sp.point;
for (let i = 0; i < 4; i++) many = M.applyAnswer(many, { correct: true, step: 1, maxStep: 1, questionId: `m${i}`, at: atTime(1, 12, i), runNeeded: 1, examDay: '2026-12-02' }).point;
assert.strictEqual(many.today, 5, 'na reta final o teto do dia sobe de 3 para 6');

// Lembrar sem pista: firme e dominado pedem um acerto no flashcard.
const nf = (point, day, extra = {}) => M.applyAnswer(point, { correct: true, step: 1, maxStep: 1, questionId: `n${day}${Math.random()}`, at: at(day), runNeeded: 1, needFree: true, ...extra });
let f1 = nf(null, 1);
let f2 = nf(f1.point, 2);
assert.strictEqual([f2.point.firm, f2.change, f2.point.firmReady].join('|'), 'false|needfree|true', 'sem acerto sem pista o ponto fica pronto, mas não firme');
assert.strictEqual(M.summarize({ 'c:a': f2.point }, [{ key: 'c:a', maxStep: 1 }], at(2)).needFree, 1);
const f3 = nf(f2.point, 2, { free: true });
assert.strictEqual([f3.point.firm, f3.change].join('|'), 'true|firm', 'o primeiro acerto sem pista entrega o firme');
const fEarly = nf(nf(null, 1, { free: true }).point, 2);
assert.strictEqual(fEarly.change, 'firm', 'quem já lembrou sem pista antes fica firme direto');
let fc = f2.point;
for (let i = 0; i < 3; i++) fc = nf(fc, 2).point;
assert.strictEqual(nf(fc, 2, { free: true }).change, 'firm', 'o acerto sem pista vale mesmo depois do teto do dia');
const missFree = point => M.applyAnswer(point, { correct: false, step: 1, maxStep: 1, at: at(3), needFree: true }).point;
const fMiss = M.applyAnswer(missFree(missFree(f2.point)), { correct: true, step: 1, maxStep: 1, questionId: 'z', at: at(3), runNeeded: 1, needFree: true, free: true });
assert.strictEqual(fMiss.point.firm, false, 'dois erros seguidos desfazem o "pronto": o sem pista sozinho não deixa firme');

// O plano da rodada segue a fila.
const planCtx = { conceptSeededOrder: (n) => Array.from({ length: n }, (_, i) => i) };
vm.createContext(planCtx);
vm.runInContext(kindHelpers + extract('conceptTwoStepColumn') + '\n' + extract('buildConceptStudyPlan'), planCtx);
planCtx.map = {
  blocks: [{ kind: 'clinico', name: 'Bloco', dimensions: ['Cadeia', 'Função'], concepts: [
    { id: 'c1', name: 'IgG', values: ['gama', 'opsoniza'] },
    { id: 'c2', name: 'IgM', values: ['mi', 'fixa complemento'] },
    { id: 'c3', name: 'IgA', values: ['alfa', 'mucosa'] }
  ] }],
  points: [{ id: 'pt1', conceptId: 'c1', type: 'porque', title: 'P1', statement: 'x' }, { id: 'pt2', conceptId: 'c2', type: 'porque', title: 'P2', statement: 'y' }],
  confusions: [{ a: 'c1', b: 'c2' }, { a: 'c3', b: 'c2' }]
};
const planJson = vm.runInContext(`JSON.stringify(buildConceptStudyPlan(map, { perConcept: 2, round: 2, progress: { pointsAsked: ['pt1', 'pt2'], tutor: { wait: ['c:c1', 'p:pt1'], review: ['c:c2', 'c:c3', 'p:pt2'], steps: { 'c:c2': 1, 'c:c3': 3 } } } }))`, planCtx);
const queued = JSON.parse(planJson);
assert(!queued.some(line => line.conceptId === 'c1'), 'conceito e ponto com volta para depois não ganham questão hoje');
assert.strictEqual(queued.filter(line => line.conceptId === 'c2').map(line => line.direction).join(','), 'aplicar,efeito_para_causa,ponto', 'quem fechou reconhecer ganha caso para aplicar; ponto que volta hoje ganha questão inédita');
assert.strictEqual(queued.filter(line => line.conceptId === 'c3').map(line => line.direction).join(','), 'caso_dado,contraste', 'quem já fechou aplicar volta com uma questão nova só, agora em dois passos');
const plainJson = vm.runInContext(`JSON.stringify(buildConceptStudyPlan(map, { perConcept: 2, round: 2, progress: { pointsAsked: ['pt1', 'pt2'] } }))`, planCtx);
assert.strictEqual(JSON.parse(plainJson).filter(line => line.direction !== 'contraste').length, 6, 'sem a fila o plano continua como antes');

// Sondagem antes de gerar: uma questão por bloco, pelo quadro; quem acerta pula "reconhecer".
vm.runInContext(['buildConceptProbeQuestions', 'applyConceptProbeResults'].map(extract).join('\n') + '\nvar CONCEPT_PROBE_MAX = 12;', planCtx);
planCtx.MedTutorMastery = M;
planCtx.map2 = { blocks: [planCtx.map.blocks[0], { name: 'Outro', dimensions: ['Local'], concepts: [{ id: 'd1', name: 'X', values: ['pele'] }, { id: 'd2', name: 'Y', values: ['rim'] }] }, { name: 'Sem par', dimensions: ['Cor'], concepts: [{ id: 'e1', name: 'Z', values: ['azul'] }] }] };
const probes = JSON.parse(vm.runInContext('JSON.stringify(buildConceptProbeQuestions(map2, null, {}, 1))', planCtx));
assert.strictEqual(probes.length, 2, 'uma questão por bloco; bloco sem alternativa para comparar fica de fora');
assert(probes[0].options.includes(probes[0].answer) && probes[0].options.length === 3 && new Set(probes[0].options).size === 3, 'as alternativas são as células dos irmãos, sem repetir');
assert.strictEqual(JSON.parse(vm.runInContext('JSON.stringify(buildConceptProbeQuestions(map2, null, { "c:c2": { attempts: 1 } }, 1))', planCtx)).length, 1, 'bloco que o aluno já começou não é sondado');
planCtx.probes = probes;
planCtx.answers = { [probes[0].id]: true, [probes[1].id]: false };
const outcome = JSON.parse(vm.runInContext('JSON.stringify(applyConceptProbeResults({ tutor: {} }, probes, answers, new Date("2026-12-01T12:00:00")))', planCtx));
assert.strictEqual(outcome.probed.join(','), probes[0].conceptId);
assert.strictEqual(outcome.probedEasy.length, 2, 'os irmãos do bloco acertado ganham uma questão a menos');
assert.strictEqual(outcome.tutor[`c:${probes[0].conceptId}`].step, 1, 'acerto na sondagem fecha reconhecer');
assert.strictEqual(M.isDueToday(outcome.tutor[`c:${probes[0].conceptId}`], at(1)), true, 'e o ponto continua rendendo hoje');
assert.strictEqual(Object.keys(outcome.tutor).length, 1, 'erro na sondagem não mexe no Tutor');
planCtx.outcome = outcome;
const sizes = JSON.parse(vm.runInContext(`JSON.stringify([
  buildConceptStudyPlan(map, { perConcept: 2, round: 1, progress: {} }).length,
  buildConceptStudyPlan(map, { perConcept: 2, round: 1, progress: { tutor: { probed: outcome.probed, probedEasy: outcome.probedEasy } } }).length,
  buildConceptStudyPlan(map, { perConcept: 2, round: 1, progress: { tutor: { probed: outcome.probed, probedEasy: outcome.probedEasy } } }).filter(line => line.conceptId === outcome.probed[0] && line.direction !== 'ponto' && line.direction !== 'contraste').map(line => line.direction)
])`, planCtx));
assert.strictEqual(sizes[0] - sizes[1], 3, 'a rodada sai menor: 1 a menos para quem acertou e para cada irmão');
assert.strictEqual(sizes[2].join(','), 'aplicar', 'quem acertou a sondagem recebe direto o caso');

// Exemplo resolvido depois de 2 erros seguidos, montado pelo mapa.
const stuck = M.applyAnswer(M.applyAnswer(null, { correct: false, step: 1, maxStep: 3, at: at(1) }).point, { correct: false, step: 1, maxStep: 3, at: at(1) });
assert.strictEqual(stuck.change, 'stuck', 'dois erros seguidos num degrau ainda aberto avisam, sem descer');
vm.runInContext(extract('buildConceptWorkedExample'), planCtx);
const worked = JSON.parse(vm.runInContext('JSON.stringify(buildConceptWorkedExample({ map }, { conceptId: "c1" }))', planCtx));
assert.strictEqual(worked.rows.map(row => `${row.label}=${row.value}`).join(';'), 'Cadeia=gama;Função=opsoniza', 'os passos são as células do conceito, na ordem do quadro');
assert.strictEqual(worked.statements.join(), 'x', 'entram os pontos da aula ligados ao conceito');
assert.strictEqual(worked.contrast.name, 'IgM', 'e o irmão com quem ele se confunde');
assert.strictEqual(JSON.parse(vm.runInContext('JSON.stringify(buildConceptWorkedExample({ map }, { conceptId: "c2", conceptPointId: "pt2" }))', planCtx)).statements.join(), 'y', 'questão de ponto mostra o ponto dela');
assert.strictEqual(vm.runInContext('buildConceptWorkedExample({ map }, { conceptId: "nada" })', planCtx), null);

// Painel do admin: só conta, separa a sondagem e os casos fora da curva, sem identificar aluno.
{
  const answersStore = require('../src/modules/quizzes/tutor-answers.store.js');
  const ev = (extra = {}) => ({ at: '2026-12-10T12:00:00.000Z', mapId: 'cmap_teste', key: 'c:c1', name: 'IgG', subject: 'Imunologia', questionId: 'q1', step: 1, correct: true, model: 'luna', free: false, change: '', direction: 'aplicar', ...extra });
  const many = Array.from({ length: 24 }, (_, i) => ev({ questionId: `m${i}` }));
  const summary = answersStore.buildSummary([
    { uid: 'u1', events: [ev(), ev({ correct: false, change: 'stuck' }), ev({ correct: false }), ev({ correct: false }), ev({ correct: false }), ev({ direction: 'sondagem', correct: false }), ev({ at: '2026-01-01T00:00:00.000Z' })] },
    { uid: 'u2', events: many }
  ], { since: '2026-12-01' });
  assert.strictEqual(summary.totals.answers, 29, 'a sondagem e o que é mais antigo que o período ficam fora da conta principal');
  assert.strictEqual(summary.probe.answers, 1);
  assert.strictEqual(summary.totals.students, 2);
  assert.strictEqual(summary.hardestPoints[0].students, 2);
  assert.strictEqual(summary.stumblePoints[0].stumbles, 1);
  assert.strictEqual(summary.suspectQuestions[0].accuracy, 20, 'questão com 1 acerto em 5 do mesmo aluno aparece como suspeita');
  assert(summary.outliers.length === 1 && /^Aluno [0-9a-f]{6}$/.test(summary.outliers[0].student) && !JSON.stringify(summary).includes('u2'), 'caso fora da curva aparece sem o id do aluno');
  assert(summary.sampleNote.includes('Amostra pequena'));
}

// Servidor: dois aparelhos, por ponto vale o mexido por último.
const serverStore = require('../src/modules/quizzes/concept-maps.store.js');
assert.deepStrictEqual(serverStore.mergeTutorPoints({ 'c:a': { step: 1, updatedAt: '2026-12-01' } }, { 'c:a': { step: 2, updatedAt: '2026-12-02' }, 'c:b': { step: 1, updatedAt: '2026-12-01' } }), { 'c:a': { step: 2, updatedAt: '2026-12-02' }, 'c:b': { step: 1, updatedAt: '2026-12-01' } });
assert(serverStore.serializeRecord({ map: { blocks: [] }, tutor: { 'c:a': { step: 1 } }, updatedAt: 'x' }, 'cmap_abcd').json.includes('"tutor"'), 'o estado do tutor é guardado junto do mapa');

// Registro de respostas para a análise: fila no aparelho, sobe em lote, só campos conhecidos.
const logStore = {};
const fetched = [];
const logCtx = {
  MedTutorMastery: M, console, Promise, JSON, Math, Date, Set,
  localStorage: { getItem: key => logStore[key] || null, setItem: (key, value) => { logStore[key] = value; } },
  examStudyPlans: [],
  conceptMapsSignedIn: () => 'u1',
  setTimeout: () => 1,
  fetch: (url, options) => { fetched.push({ url, body: JSON.parse(options.body) }); return Promise.resolve({ ok: true, json: () => Promise.resolve({ saved: JSON.parse(options.body).events.map(event => event.id) }) }); }
};
vm.createContext(logCtx);
vm.runInContext(`var CONCEPT_TUTOR_LOG_KEY = 'k'; var CONCEPT_TUTOR_LOG_BATCH = 2; var CONCEPT_TUTOR_LOG_MAX = 400; var CONCEPT_TUTOR_LOG_DELAY_MS = 60000; var conceptTutorLogTimer = null; var conceptTutorLogSending = false;\n`
  + ['conceptTutorExamDay', 'loadConceptTutorLog', 'saveConceptTutorLog', 'buildConceptTutorLogEvent', 'logConceptTutorAnswer', 'flushConceptTutorLog'].map(extract).join('\n'), logCtx);
logCtx.item = { id: 'q1', conceptName: 'IgG', conceptDirection: 'aplicar', generatorModel: 'luna', options: ['a', 'b'] };
logCtx.rec = { id: 'cmap_teste', subjectName: 'Imunologia', materialName: 'Aula 1' };
logCtx.res = M.applyAnswer(null, { correct: true, step: 1, maxStep: 3, questionId: 'q1', at: at(1) });
vm.runInContext(`logConceptTutorAnswer(item, rec, 'c:c1', { correct: true, step: 1, maxStep: 3 }, res)`, logCtx);
assert.strictEqual(fetched.length, 0, 'uma resposta só fica na fila do aparelho');
assert.strictEqual(JSON.parse(logStore.k).length, 1);
(async () => {
  vm.runInContext(`logConceptTutorAnswer(item, rec, 'c:c1', { correct: false, step: 1, maxStep: 3 }, res)`, logCtx);
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.strictEqual(fetched.length, 1, 'com o lote cheio as respostas sobem juntas');
  assert.strictEqual(fetched[0].url, '/api/quizzes/respostas-tutor');
  assert.strictEqual(JSON.parse(logStore.k).length, 0, 'o que subiu sai da fila');
  const sent = fetched[0].body.events[0];
  assert.strictEqual([sent.key, sent.kind, sent.model, sent.subject, sent.step, sent.examDaysLeft].join('|'), 'c:c1|quiz|luna|Imunologia|1|-1');
  const answersStore = require('../src/modules/quizzes/tutor-answers.store.js');
  const cleaned = answersStore.cleanBatch({ events: [...fetched[0].body.events, { id: 'x' }, { ...sent, id: 'ta_outro1', enunciado: 'texto livre', step: 99 }] });
  assert.strictEqual(cleaned.count, 3, 'evento sem os campos mínimos fica de fora');
  assert.strictEqual(cleaned.id, sent.id, 'o lote leva o id da 1ª resposta, para reenvio não duplicar');
  assert(!('enunciado' in cleaned.events[2]) && cleaned.events[2].step === 4, 'campo desconhecido não entra e número fica na faixa');
  assert.strictEqual(answersStore.cleanBatch({ events: [] }), null);
  console.log('mastery_tutor registro ok');
})().catch(error => { console.error(error); process.exit(1); });

// Etiqueta honesta: "aplicar" que saiu como pergunta direta vale reconhecer e não é caso.
const cmapServer = require('../src/modules/quizzes/concept-map');
const direct = 'Qual camada da epiderme contém grânulos de querato-hialina e marca o início da queratinização?';
const labTale = 'Em um experimento, observa-se uma camada com células achatadas e grânulos basofílicos no citoplasma. Qual camada da epiderme é essa?';
const realCase = 'Mulher de 34 anos procura atendimento com placas eritematosas e descamativas nos cotovelos há 6 meses. Ao exame, a raspagem produz sangramento puntiforme. Qual é o diagnóstico mais provável?';
[direct, labTale].forEach(text => {
  assert.strictEqual(cmapServer.looksLikeCase(text), false);
  assert.strictEqual(vm.runInContext(`conceptLooksLikeCase(${JSON.stringify(text)})`, planCtx), false);
});
assert.strictEqual(cmapServer.looksLikeCase(realCase), true);
assert.strictEqual(vm.runInContext(`conceptLooksLikeCase(${JSON.stringify(realCase)})`, planCtx), true, 'aparelho e servidor usam a mesma regra');
assert.deepStrictEqual(cmapServer.deliveredStepAndLevel({ conceptDirection: 'aplicar', conceptStep: 3 }, direct, 'avancado'), { step: 1, level: 'intermediario' });
assert.deepStrictEqual(cmapServer.deliveredStepAndLevel({ conceptDirection: 'aplicar', conceptStep: 3 }, realCase, 'avancado'), { step: 3, level: 'avancado' });
assert.deepStrictEqual(cmapServer.deliveredStepAndLevel({ conceptDirection: 'ponto', conceptPointType: 'conduta', conceptStep: 3 }, direct, 'avancado'), { step: 2, level: 'intermediario' });
assert.deepStrictEqual(cmapServer.deliveredStepAndLevel({ conceptDirection: 'efeito_para_causa', conceptStep: 1 }, direct, 'intermediario'), { step: 1, level: 'intermediario' });
assert.strictEqual(vm.runInContext(`conceptItemStep({ conceptDirection: 'aplicar', conceptStep: 3, question: ${JSON.stringify(direct)} })`, planCtx), 1, 'questão já salva como caso, sem caso, vale degrau 1');
assert.strictEqual(vm.runInContext(`conceptItemStep({ conceptDirection: 'aplicar', conceptStep: 3, question: ${JSON.stringify(realCase)} })`, planCtx), 3);
assert(/conceptItemIsPlainApply\(item\) \? '' : ' · caso'/.test(app), 'a etiqueta "· caso" só aparece quando há caso');

// Mapa marca o bloco como clínico ou estrutural; mapa antigo é lido pelas colunas.
const rawMap = cmapServer.normalizeConceptMap({ tema: 't', confusoes: [], blocos: [
  { nome: 'Camadas da epiderme', natureza: 'estrutural', dimensoes: ['Função'], conceitos: [{ nome: 'Basal', profundidade: 'aprofundado', valores: ['renova'] }, { nome: 'Córnea', profundidade: 'aprofundado', valores: ['barreira'] }] },
  { nome: 'Piodermites', natureza: 'clinico', dimensoes: ['Agente'], conceitos: [{ nome: 'Erisipela', profundidade: 'aprofundado', valores: ['estreptococo'] }, { nome: 'Impetigo', profundidade: 'aprofundado', valores: ['estafilococo'] }] }
] });
assert.deepStrictEqual(rawMap.blocks.map(block => block.kind), ['estrutural', 'clinico']);
assert(cmapServer.mapSchema.properties.blocos.items.required.includes('natureza'));
assert.strictEqual(vm.runInContext(`conceptBlockKind({ name: 'Camadas da epiderme', dimensions: ['Função', 'Localização'] })`, planCtx), 'estrutural');
assert.strictEqual(vm.runInContext(`conceptBlockKind({ name: 'Piodermites', dimensions: ['Agente', 'Quadro clínico'] })`, planCtx), 'clinico');
assert.strictEqual(vm.runInContext(`conceptBlockKind({ name: 'Grupo', dimensions: ['Tipo'] })`, planCtx), '');
assert.strictEqual(vm.runInContext(`conceptBlockKind({ kind: 'clinico', name: 'Camadas', dimensions: ['Função'] })`, planCtx), 'clinico', 'a marca do mapa vale mais que as colunas');

// Plano: conceito estrutural já reconhecido não ganha "caso"; o clínico ganha.
planCtx.kindMap = {
  blocks: [
    { id: 'k1', name: 'Camadas', kind: 'estrutural', dimensions: ['Função', 'Célula'], concepts: [
      { id: 's1', name: 'Basal', values: ['renova', 'queratinócito'] }, { id: 's2', name: 'Espinhosa', values: ['coesão', 'desmossomo'] }, { id: 's3', name: 'Córnea', values: ['barreira', 'corneócito'] }] },
    { id: 'k2', name: 'Piodermites', kind: 'clinico', dimensions: ['Agente', 'Lesão'], concepts: [
      { id: 'd1', name: 'Erisipela', values: ['estreptococo', 'placa de borda nítida'] }, { id: 'd2', name: 'Impetigo', values: ['estafilococo', 'crosta melicérica'] }, { id: 'd3', name: 'Celulite', values: ['misto', 'borda mal definida'] }] }
  ],
  points: [{ id: 'kp1', conceptId: 's1', type: 'porque', title: 'Renovação', statement: 'A camada basal renova a epiderme porque abriga as células-tronco.' }],
  confusions: []
};
const kindPlan = JSON.parse(vm.runInContext(`JSON.stringify(buildConceptStudyPlan(kindMap, { perConcept: 2, round: 2, progress: { tutor: { wait: [], review: [], steps: { 'c:s1': 1, 'c:s2': 1, 'c:d1': 1 }, probed: ['s3'] } } }))`, planCtx));
const linesOf = id => kindPlan.filter(entry => entry.conceptId === id).map(entry => entry.direction);
assert.deepStrictEqual(linesOf('s1'), ['ponto'], 'estrutural reconhecido com ponto pendente: só o porquê da aula');
assert.strictEqual(linesOf('s2').length, 1, 'estrutural reconhecido sem ponto: uma revisão do quadro');
assert(!kindPlan.some(entry => entry.direction === 'aplicar' && /^s/.test(entry.conceptId)), 'nenhum caso em conceito estrutural, nem depois da sondagem');
assert.strictEqual(linesOf('d1')[0], 'aplicar', 'conceito clínico reconhecido segue para o caso');

// Tutor: estrutural tem topo em reconhecer (os porquês são pontos próprios) e fica firme sem caso.
const kindRecord = { id: 'kmap', map: planCtx.kindMap, selected: [], tutor: {} };
ctx.kindRecord = kindRecord;
const kindKeys = JSON.parse(vm.runInContext('JSON.stringify(conceptTutorKeys(kindRecord, []))', ctx));
assert.strictEqual(kindKeys.find(entry => entry.key === 'c:s1').maxStep, 1);
assert.strictEqual(kindKeys.find(entry => entry.key === 'c:d1').maxStep, 3);
const oldTop = M.applyAnswer(M.applyAnswer(null, { correct: true, step: 1, maxStep: 3, questionId: 'o1', at: at(1) }).point, { correct: true, step: 1, maxStep: 3, questionId: 'o2', at: at(1) }).point;
assert.strictEqual(oldTop.topDay || '', '', 'com topo 3 o degrau 1 não era o topo');
const nowTop = M.applyAnswer(oldTop, { correct: true, step: 1, maxStep: 1, questionId: 'o3', at: at(2), runNeeded: 1 }).point;
assert.strictEqual(nowTop.topDay, M.dayKey ? M.dayKey(at(2)) : nowTop.topDay, 'ponto que já estava no degrau passa a contar o topo novo');
assert(nowTop.topDay, 'topo marcado');

// Sinais e fases não são diagnóstico: sem caso. Caso de doença leva o conceito parecido.
assert.strictEqual(vm.runInContext(`conceptBlockKind({ kind: 'achado', name: 'Leito da ferida', dimensions: ['Conduta'] })`, planCtx), 'estrutural');
assert.strictEqual(vm.runInContext(`conceptBlockKind({ name: 'Fases do reparo', dimensions: ['Quadro clínico'] })`, planCtx), 'estrutural');
assert(cmapServer.mapSchema.properties.blocos.items.properties.natureza.enum.includes('achado'));
planCtx.kindMap.confusions = [{ a: 'd1', b: 'd3', criterion: 'borda nítida x mal definida' }];
const rivalPlan = JSON.parse(vm.runInContext(`JSON.stringify(buildConceptStudyPlan(kindMap, { perConcept: 1, round: 2, selected: ['d1', 'd2'], progress: { tutor: { wait: [], review: [], steps: { 'c:d1': 1, 'c:d2': 1 } } } }))`, planCtx)).filter(entry => entry.direction === 'aplicar');
assert.strictEqual(rivalPlan[0].rivalName, 'Celulite', 'o parecido vem das confusões do mapa');
assert.strictEqual(rivalPlan[0].criterion, 'borda nítida x mal definida');
assert(rivalPlan[0].distractors.includes('Celulite') && rivalPlan[0].rivalFindings.length >= 1);
assert(rivalPlan[1].rivalName && rivalPlan[1].distractors.includes(rivalPlan[1].rivalName), 'sem confusão no mapa, o parecido é um irmão do bloco');
const cleanRival = cmapServer.sanitizePlanEntry(rivalPlan[0]);
assert.strictEqual(cleanRival.rivalName, 'Celulite');
const rivalText = cmapServer.describePlanEntry(cleanRival, 0);
assert(/exclui "Celulite"/.test(rivalText) && /pergunta final é neutra/.test(rivalText));
assert(!/exclui/.test(cmapServer.describePlanEntry(cmapServer.sanitizePlanEntry({ ...rivalPlan[0], rivalName: '' }), 0)), 'sem parecido, o caso segue a regra antiga');

// Caso em dois passos: doença com "aplicar" fechado ganha caso sem o nome e pergunta sobre um dado do quadro.
planCtx.twoMap = { blocks: [{ id: 't1', name: 'Piodermites', kind: 'clinico', dimensions: ['Agente', 'Lesão', 'Tratamento'], concepts: [
  { id: 'e1', name: 'Erisipela', values: ['estreptococo', 'placa de borda nítida', 'penicilina'] },
  { id: 'e2', name: 'Impetigo', values: ['estafilococo', 'crosta melicérica', 'mupirocina'] },
  { id: 'e3', name: 'Celulite', values: ['misto', 'borda mal definida', 'cefalexina'] }] }], points: [], confusions: [] };
const twoPlan = JSON.parse(vm.runInContext(`JSON.stringify(buildConceptStudyPlan(twoMap, { perConcept: 2, round: 3, progress: { tutor: { wait: [], review: ['c:e1'], steps: { 'c:e1': 3, 'c:e2': 1 } } } }))`, planCtx));
const twoLine = twoPlan.find(entry => entry.conceptId === 'e1');
assert.strictEqual(twoLine.direction, 'caso_dado');
assert.strictEqual(twoLine.askDimension, 'Tratamento', 'conduta e tratamento vêm primeiro');
assert.strictEqual(twoLine.answer, 'penicilina');
assert.deepStrictEqual(twoLine.distractors, ['mupirocina', 'cefalexina']);
assert(twoLine.findings.length === 1 && /Lesão/.test(twoLine.findings[0]) && !twoLine.findings.join(' ').includes('penicilina'), 'o caso recebe só o que se vê no paciente, sem o dado perguntado e sem o agente');
assert.strictEqual(twoPlan.filter(entry => entry.conceptId === 'e1').length, 1);
assert.strictEqual(twoPlan.find(entry => entry.conceptId === 'e2').direction, 'aplicar', 'quem só reconheceu segue para o caso de diagnóstico');
const twoAsked = JSON.parse(vm.runInContext(`JSON.stringify(buildConceptStudyPlan(twoMap, { perConcept: 1, round: 3, selected: ['e1'], progress: { cellsAsked: ['e1|Tratamento'], tutor: { wait: [], review: [], steps: { 'c:e1': 3 } } } }))`, planCtx));
assert.notStrictEqual(twoAsked[0].askDimension, 'Tratamento', 'dado já perguntado dá lugar a outro');
const twoClean = cmapServer.sanitizePlanEntry(twoLine);
assert.strictEqual(twoClean.direction, 'caso_dado');
assert.strictEqual(twoClean.step, 3);
assert(/dois passos/.test(cmapServer.describePlanEntry(twoClean, 0)) && /Tratamento/.test(cmapServer.describePlanEntry(twoClean, 0)));
assert.strictEqual(cmapServer.planEntryLevel(twoClean), 'avancado');
assert.deepStrictEqual(cmapServer.deliveredStepAndLevel({ conceptDirection: 'caso_dado', conceptStep: 3 }, direct, 'avancado'), { step: 1, level: 'intermediario' });
// Trava: caso que já traz o dado perguntado não é entregue.
const leak = require('../src/modules/quizzes/answer-leak.guard');
const leaky = { sentido: 'caso_dado', pergunta: 'Uma mulher de 32 anos tem sinusites e diarreia crônica. Na dosagem, a IgG está acentuadamente reduzida, e a IgA e a IgM também estão em queda. Qual é o perfil laboratorial típico?', alternativas: ['Queda acentuada de IgG associada à queda de IgA e/ou IgM', 'Queda isolada de IgA com IgG e IgM preservadas', 'Ausência de células B circulantes', 'IgM elevada com ausência de IgG'], gabarito: 'A' };
assert.strictEqual(leak.caseStatesAskedAnswer(leaky), true);
assert.strictEqual(leak.caseStatesAskedAnswer({ ...leaky, sentido: 'aplicar' }), false, 'a trava só vale para o caso em dois passos');
assert.strictEqual(leak.caseStatesAskedAnswer({ sentido: 'caso_dado', pergunta: 'Um homem de 25 anos tem infecções de repetição, IgM elevada e IgG, IgA e IgE muito reduzidas. Qual é a causa molecular mais provável?', alternativas: ['Mutação na tirosina quinase de Bruton', 'Ausência ou mutação do ligante de CD40 ou de enzimas de troca de classe'], gabarito: 'B' }), false);
assert(/' · caso em 2 passos'/.test(app));

console.log('mastery_tutor ok');
