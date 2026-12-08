// Figura inadequada na questão (caso real de 2026-12-08): na pergunta "qual
// forma de escabiose resulta de super-infestação?", a página escolhida era de
// outra forma de escabiose e a tag do conceito mostrava o gabarito.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const imagensService = require('../src/modules/imagens/imagens.service');

const appSource = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
function extract(name) {
  const match = appSource.match(new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`));
  if (!match) throw new Error(`Função ${name} não encontrada em web/app.js`);
  const bodyStart = appSource.slice(match.index).search(/\)\s*\{/) + match.index;
  let depth = 0;
  for (let i = appSource.indexOf('{', bodyStart); i < appSource.length; i++) {
    if (appSource[i] === '{') depth++;
    else if (appSource[i] === '}' && --depth === 0) return appSource.slice(match.index, i + 1);
  }
  throw new Error(`Função ${name} sem fechamento`);
}

const scabies = {
  id: 'q-escabiose',
  slideName: 'Dermatofitose, Esporotricose, Pediculose e Escabiose',
  question: 'Na escabiose, qual forma clínica resulta de super-infestação por deficiência imune do hospedeiro, com milhões de ácaros?',
  quizOptions: ['Escabiose Vesiculosa', 'Escabiose Nodular', 'Escabiose Clássica', 'Escabiose Crostosa'],
  correctIndex: 3,
  topic: 'Escabiose Crostosa',
  conceptName: 'Escabiose Crostosa',
  conceptBlock: 'Formas clínicas da escabiose',
  conceptDirection: 'causa_para_efeito'
};

(async () => {
  // 1. Servidor: etapa barata decide o papel; Gemini só marca a tarja quando
  // a figura vai aparecer e tem texto que entrega a resposta. Na dúvida, some.
  const originalKey = process.env.GEMINI_API_KEY;
  const originalChain = process.env.AI_CHAIN_FIGURE;
  const originalGetModel = GoogleGenerativeAI.prototype.getGenerativeModel;
  let verdict = {};
  const prompts = [];
  try {
    process.env.GEMINI_API_KEY = 'test-api-key';
    process.env.AI_CHAIN_FIGURE = 'gemini-3.5-flash-lite';
    GoogleGenerativeAI.prototype.getGenerativeModel = function (options) {
      return { generateContent: async payload => {
        prompts.push({ model: options.model, text: payload[0].text, config: options.generationConfig });
        const body = payload[0].text.includes('"assunto"') ? verdict : { regioes: [{ box_2d: [100, 100, 150, 900] }] };
        return { response: { text: () => JSON.stringify(body), usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 50 } } };
      } };
    };
    const ask = async value => {
      verdict = value;
      prompts.length = 0;
      return imagensService.locateAnswerRevealingRegions({
        image: { mimeType: 'image/jpeg', data: 'aGVsbG8=' },
        question: scabies.question, alternatives: scabies.quizOptions, correctIndex: scabies.correctIndex
      });
    };
    let result = await ask({ assunto: 'mostra_outra_alternativa', o_que_mostra: 'foto de escabiose nodular', texto_entrega_resposta: true });
    assert.equal(result.figureUnrelated, true, 'figura de um distrator não aparece');
    assert.equal(result.figureRole, 'mostra_outra_alternativa');
    assert.equal(result.figureShows, 'foto de escabiose nodular');
    assert.equal(prompts.length, 1, 'figura escondida não paga a tarja');
    assert.equal(prompts[0].model, 'gemini-3.5-flash-lite', 'o papel usa a cadeia barata');
    assert.match(prompts[0].text, /mostra_outra_alternativa/);
    assert.match(prompts[0].text, /Olhe a figura em si/);

    result = await ask({});
    assert.equal(result.figureUnrelated, true, 'sem assunto, a figura não vai para a frente');
    result = await ask({ assunto: 'inventado' });
    assert.equal(result.figureUnrelated, true, 'assunto fora da lista conta como não ajuda');
    result = await ask({ assunto: 'sem_relacao', imagem_entrega_resposta: true });
    assert.equal(result.figureUnrelated, true);

    result = await ask({ assunto: 'do_tema', imagem_entrega_resposta: true, texto_entrega_resposta: true });
    assert.equal(result.figureRevealsAnswer, true, 'foto da própria resposta fica para depois da correção');
    assert.equal(result.figureUnrelated, false);
    assert.equal(prompts.length, 1, 'figura que fica para depois não paga a tarja');

    result = await ask({ assunto: 'do_tema' });
    assert.equal(result.figureUnrelated, false);
    assert.equal(result.figureRevealsAnswer, false);
    assert.equal(prompts.length, 1, 'sem texto a cobrir, sem tarja');

    // Página de texto que diz a resposta: Gemini marca a tarja, sem raciocínio.
    result = await ask({ assunto: 'nao_ajuda', texto_entrega_resposta: true });
    assert.equal(result.figureRole, 'ajuda_sem_entregar');
    assert.equal(result.figureUnrelated, false);
    assert.equal(prompts.length, 2);
    assert.equal(prompts[1].model, 'gemini-3.5-flash');
    assert.deepEqual(prompts[1].config.thinkingConfig, { thinkingBudget: 0 });
    assert.deepEqual(result.boxes, [{ top: 100, left: 100, bottom: 150, right: 900 }]);
    assert.deepEqual(result.calls.map(call => call.task), ['papel', 'tarja']);
  } finally {
    GoogleGenerativeAI.prototype.getGenerativeModel = originalGetModel;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
    if (originalChain === undefined) delete process.env.AI_CHAIN_FIGURE;
    else process.env.AI_CHAIN_FIGURE = originalChain;
  }
  console.log('  [PASS] Checagem da figura classifica o papel e falha fechada');

  // 2. App: a página é escolhida pelo enunciado, não pelo nome da resposta.
  const sandbox = vm.createContext({ Number, Math, Array, Set, String, console, chatDriveMaterials: [] });
  vm.runInContext(`
    ${['getStudySupportImage', 'normalizeVisualMatchText', 'getVisualKeywords', 'studyItemAnswerWords', 'attachMaterialImagesToStudyItems', 'conceptNameMatchesOption'].map(extract).join('\n')}
  `, sandbox);
  const material = { id: 'm1', name: scabies.slideName, clinicalImages: [
    { page: 16, imageUrl: 'https://img/16.jpg', title: 'Escabiose crostosa', visualAssociation: 'Placas hiperceratóticas crostosas com milhões de ácaros em imunossuprimido' },
    { page: 15, imageUrl: 'https://img/15.jpg', title: 'Escabiose nodular', visualAssociation: 'Nódulos pruriginosos da escabiose nodular em genitais' },
    { page: 12, imageUrl: 'https://img/12.jpg', title: 'Ciclo do ácaro', visualAssociation: 'Sarcoptes scabiei: infestação, ácaros fêmeas no estrato córneo, resposta imune do hospedeiro' }
  ] };
  const pick = item => {
    const copy = JSON.parse(JSON.stringify(item));
    sandbox.attachMaterialImagesToStudyItems([copy], material);
    return copy.medicalImage?.page || null;
  };
  assert.equal(pick(scabies), 12, 'página que cita só a resposta ou só um distrator fica de fora');
  const onlyForms = { ...material, clinicalImages: material.clinicalImages.slice(0, 2) };
  const copy = JSON.parse(JSON.stringify(scabies));
  sandbox.attachMaterialImagesToStudyItems([copy], onlyForms);
  assert.equal(copy.medicalImage, undefined, 'sem página neutra, a questão fica sem figura');
  const comparison = { ...material, clinicalImages: [{ page: 20, imageUrl: 'https://img/20.jpg', title: 'Formas clínicas', visualAssociation: 'Comparação: escabiose clássica, nodular e crostosa; infestação por ácaros e imunidade do hospedeiro' }] };
  const compared = JSON.parse(JSON.stringify(scabies));
  sandbox.attachMaterialImagesToStudyItems([compared], comparison);
  assert.equal(compared.medicalImage?.page, 20, 'página que compara as formas segue para a tarja');
  assert.ok(!extract('attachMaterialImagesToStudyItems').includes('ensureStudyImageAnswerMask(item)'), 'a checagem roda só quando a questão abre');
  console.log('  [PASS] Página escolhida sem usar a resposta nem página de uma só alternativa');

  // 3. Tag do conceito: escondida antes de responder quando é uma alternativa.
  assert.equal(sandbox.conceptNameMatchesOption(scabies), true);
  assert.equal(sandbox.conceptNameMatchesOption({ ...scabies, quizOptions: ['A) Escabiose crostosa', 'B) Outra'] }), true);
  assert.equal(sandbox.conceptNameMatchesOption({ conceptName: 'Hipersensibilidade tipo I', quizOptions: ['IgE e mastócitos', 'IgG', 'Imunocomplexos', 'Linfócitos T'] }), false);
  assert.ok(appSource.includes("(item.conceptDirection !== 'causa_para_efeito' || conceptNameMatchesOption(item)) ? ' is-spoiler' : ''"));
  console.log('  [PASS] Tag do conceito não mostra a resposta antes de responder');

  // 4. Voto do aluno: 👍 traz de volta a figura escondida, 👎 tira da frente.
  {
    const escapeHtml = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const ctx = vm.createContext({ escapeHtml, String, Number, Math, Array, JSON, console, jsAttrArg: value => JSON.stringify(String(value)) });
    const reasons = appSource.match(/const STUDY_IMAGE_HIDDEN_REASONS = \{[\s\S]*?\};/)[0];
    vm.runInContext(`
      function resolveQuizCorrectIndex(item) { return Number.isInteger(item.correctIndex) ? item.correctIndex : -1; }
      function scheduleStudyImageAnswerMask() {}
      var studyFigureCrowd = new Map();
      var crowdAsked = [];
      function fetchStudyFigureCrowd(item) { crowdAsked.push(item.id); return { then() {} }; }
      function refreshStudyFigureNodes() {}
      ${reasons}
      ${['getStudySupportImage', 'studyImageAnswerMaskKey', 'studyFigureVoteKey', 'getStudyImageCrowd', 'getStudyImageAnswerMask', 'normalizeAnswerMaskBoxes', 'getStudyImageVote', 'studyImageHiddenBy', 'isStudyImageHidden', 'isStudyImageApproved', 'renderStudyImageVoteRow', 'renderStudySupportImage'].map(extract).join('\n')}
    `, ctx);
    const item = { id: 'q-zoster', question: 'Na infecção pelo herpes zoster, qual é a morfologia típica da lesão?', quizOptions: ['Erupção vesicular dolorosa', 'Vesículas agrupadas', 'Placa', 'Pústulas'], correctIndex: 0,
      medicalImage: { imageUrl: 'https://img/zoster.jpg', page: 2 } };
    item.medicalImage.answerMask = { key: ctx.studyImageAnswerMaskKey(item), boxes: [], figureRevealsAnswer: false, figureUnrelated: true, figureRole: 'nao_ajuda' };
    assert.equal(ctx.renderStudySupportImage(item, { asStimulus: true }), '<span data-study-figure="q-zoster" data-stimulus="1" hidden></span>', 'escondida pela checagem: só um marcador invisível na frente');
    assert.deepEqual([...ctx.crowdAsked], ['q-zoster'], 'pergunta o consenso da turma');
    const back = ctx.renderStudySupportImage(item);
    assert.match(back, /<details class="study-image-hidden"/, 'na correção a figura fica recolhida');
    assert.match(back, /não parecia ajudar nesta pergunta/);
    assert.match(back, /voteStudyImage\("q-zoster", 'up', event\)/);
    assert.match(back, /thumb_up[\s\S]*thumb_down/);

    item.medicalImage.userVote = 'up';
    const front = ctx.renderStudySupportImage(item, { asStimulus: true });
    assert.match(front, /<figure data-study-figure="q-zoster" data-stimulus="1"/, '👍 traz a figura para a frente');
    assert.match(front, /Você aprovou/);
    assert.match(front, /is-active/);

    delete item.medicalImage.answerMask.figureUnrelated;
    item.medicalImage.userVote = 'down';
    assert.equal(ctx.renderStudySupportImage(item, { asStimulus: true }), '', '👎 tira da frente');
    assert.match(ctx.renderStudySupportImage(item), /você a reprovou/);

    item.medicalImage.userVote = 'up';
    item.medicalImage.answerMask.figureRevealsAnswer = true;
    assert.match(ctx.renderStudySupportImage(item, { asStimulus: true }), /<figure/, 'o voto do aluno vale mais que a checagem');
    assert.ok(appSource.includes("userVote: image.userVote === 'up' || image.userVote === 'down' ? image.userVote : null"), 'o voto vai para a nuvem');
    assert.ok(appSource.includes("!isStudyImageHidden(item) ? 'inline-block' : 'none'"), 'selo Análise Visual some com a figura escondida');
    console.log('  [PASS] Joinha na figura: traz de volta, tira da frente e vai para a nuvem');
  }

  // 5. Consenso da turma: libera ou esconde para todos; o voto do aluno vence.
  {
    const escapeHtml = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const ctx = vm.createContext({ escapeHtml, String, Number, Math, Array, JSON, console, jsAttrArg: value => JSON.stringify(String(value)) });
    const reasons = appSource.match(/const STUDY_IMAGE_HIDDEN_REASONS = \{[\s\S]*?\};/)[0];
    vm.runInContext(`
      function resolveQuizCorrectIndex(item) { return Number.isInteger(item.correctIndex) ? item.correctIndex : -1; }
      function scheduleStudyImageAnswerMask() {}
      var studyFigureCrowd = new Map();
      function fetchStudyFigureCrowd() { return { then() {} }; }
      function refreshStudyFigureNodes() {}
      ${reasons}
      ${['getStudySupportImage', 'studyImageAnswerMaskKey', 'studyFigureVoteKey', 'getStudyImageCrowd', 'getStudyImageAnswerMask', 'normalizeAnswerMaskBoxes', 'getStudyImageVote', 'studyImageHiddenBy', 'isStudyImageHidden', 'isStudyImageApproved', 'renderStudyImageVoteRow', 'renderStudySupportImage'].map(extract).join('\n')}
    `, ctx);
    const item = { id: 'q-z', question: 'Herpes zoster: morfologia típica?', quizOptions: ['Vesículas em dermátomo', 'Placa', 'Pústula', 'Nódulo'], correctIndex: 0, medicalImage: { imageUrl: 'https://img/z.jpg' } };
    item.medicalImage.answerMask = { key: ctx.studyImageAnswerMaskKey(item), boxes: [], figureUnrelated: true, figureRole: 'nao_ajuda' };
    const key = ctx.studyFigureVoteKey(item);
    assert.match(key, /^fv1-[a-z0-9]+$/);
    assert.equal(ctx.studyFigureVoteKey({ ...item, id: 'outra-copia' }), key, 'a mesma questão em outra conta cai na mesma chave');
    ctx.studyFigureCrowd.set(key, { up: 4, down: 1, consensus: 'up' });
    assert.match(ctx.renderStudySupportImage(item, { asStimulus: true }), /<figure/, 'turma aprovou: figura volta para todos');
    assert.match(ctx.renderStudySupportImage(item, { asStimulus: true }), /Turma: 4 👍 · 1 👎/);
    item.medicalImage.userVote = 'down';
    assert.match(ctx.renderStudySupportImage(item), /você a reprovou/, 'o voto do aluno vence a turma');
    delete item.medicalImage.userVote;
    delete item.medicalImage.answerMask.figureUnrelated;
    ctx.studyFigureCrowd.set(key, { up: 0, down: 3, consensus: 'down' });
    assert.equal(ctx.renderStudySupportImage(item, { asStimulus: true }), '', 'turma reprovou: sai da frente');
    assert.match(ctx.renderStudySupportImage(item), /a turma votou que ela não ajuda/);

    const votos = require('../src/modules/imagens/figura-votos.service');
    const v = (dir, answered = true) => ({ v: dir, answered });
    assert.equal(votos.computeConsensus({ a: v('up'), b: v('up') }).consensus, null, 'menos de 3 votos não decide');
    assert.equal(votos.computeConsensus({ a: v('up'), b: v('up'), c: v('down', false) }).consensus, 'up', '2 × 0,5 = 80%');
    assert.equal(votos.computeConsensus({ a: v('up'), b: v('up'), c: v('down') }).consensus, null, '67% não decide');
    assert.equal(votos.computeConsensus({ a: v('down'), b: v('down'), c: v('down'), d: v('up', false) }).consensus, 'down');
    assert.equal(votos.cleanKey('fv1-abc123'), 'fv1-abc123');
    assert.equal(votos.cleanKey('../users/x'), '', 'chave inválida é recusada');
    assert.notEqual(votos.voterId('uid-1'), 'uid-1', 'o aluno entra anônimo');
    const summary = votos.summarizePanel([
      { id: 'fv1-a', data: { up: 4, down: 0, consensus: 'up', meta: { discipline: 'Dermato', checkRole: 'nao_ajuda', checkHidden: true, checkChecked: true, question: 'Zoster?' } } },
      { id: 'fv1-b', data: { up: 3, down: 0, consensus: 'up', meta: { discipline: 'Dermato', checkRole: 'ajuda_sem_entregar', checkHidden: false, checkChecked: true } } },
      { id: 'fv1-c', data: { up: 1, down: 0, consensus: null, meta: { discipline: 'Cardio' } } }
    ]);
    assert.deepEqual(summary.totals, { figures: 3, votes: 8, up: 8, down: 0, withConsensus: 2, compared: 2, agree: 1 });
    assert.equal(summary.disagreements.length, 1);
    assert.equal(summary.disagreements[0].question, 'Zoster?');
    assert.equal(summary.disagreements[0].checkSaysShow, false);
    assert.ok(fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8').includes('match /figura_votos/{figureKey}'), 'só o servidor mexe nos votos');
    console.log('  [PASS] Consenso da turma e painel de concordância');
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
