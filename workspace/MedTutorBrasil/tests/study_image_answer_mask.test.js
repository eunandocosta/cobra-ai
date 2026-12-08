const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const imagensService = require('../src/modules/imagens/imagens.service');

// Tarja da resposta: a página do material ilustra a questão, mas o que entrega
// a resposta fica coberto na frente do card.
const appSource = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
function extract(name) {
  const match = appSource.match(new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`));
  if (!match) throw new Error(`Função ${name} não encontrada em web/app.js`);
  // Começa no corpo, não no parâmetro desestruturado ({ asStimulus } = {}).
  const bodyStart = appSource.slice(match.index).search(/\)\s*\{/) + match.index;
  let depth = 0;
  for (let i = appSource.indexOf('{', bodyStart); i < appSource.length; i++) {
    if (appSource[i] === '{') depth++;
    else if (appSource[i] === '}' && --depth === 0) return appSource.slice(match.index, i + 1);
  }
  throw new Error(`Função ${name} sem fechamento`);
}

(async () => {
  // 1. Servidor: caixas viram objetos de 0 a 1000, sem arrays aninhados.
  const originalKey = process.env.GEMINI_API_KEY;
  const originalGetModel = GoogleGenerativeAI.prototype.getGenerativeModel;
  let lastPrompt = '';
  try {
    process.env.GEMINI_API_KEY = 'test-api-key';
    // Só o Gemini simulado: sem isso, uma chave OpenAI no ambiente chamaria o Luna de verdade.
    process.env.AI_CHAIN_FIGURE = 'gemini-3.5-flash-lite';
    GoogleGenerativeAI.prototype.getGenerativeModel = function () {
      return {
        generateContent: async payload => {
          // Etapa 1 (papel da figura): do tema, com texto que entrega a resposta.
          if (payload[0].text.includes('"assunto"')) {
            return { response: {
              text: () => JSON.stringify({ o_que_mostra: 'página de texto', assunto: 'do_tema', imagem_entrega_resposta: false, texto_entrega_resposta: true, imagem_medica: { caixa: [100, 0, 900, 1000], descricao: 'diagrama' } }),
              usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 60 }
            } };
          }
          lastPrompt = payload[0].text;
          return { response: {
            text: () => JSON.stringify({ regioes: [
              { box_2d: [100, 50, 140, 900], motivo: 'linha da tabela' },
              { box_2d: [500, 20, 400, 30] },
              { box_2d: [-5, 10, 1200, 60] },
              { box_2d: 'inválido' }
            ], figura_entrega_resposta: false }),
            usageMetadata: { promptTokenCount: 1400, candidatesTokenCount: 300, thoughtsTokenCount: 600 }
          } };
        }
      };
    };
    const result = await imagensService.locateAnswerRevealingRegions({
      image: { mimeType: 'image/jpeg', data: 'aGVsbG8=' },
      question: 'Qual área de Brodmann corresponde ao giro pós-central?',
      alternatives: ['Área 4', 'Área 6', 'Áreas 3, 1 e 2', 'Área 17'],
      correctIndex: 2
    });
    assert.deepEqual(result.boxes, [
      { top: 100, left: 50, bottom: 140, right: 900 },
      { top: 0, left: 10, bottom: 1000, right: 60 }
    ], 'caixa invertida ou inválida é descartada e coordenadas ficam entre 0 e 1000');
    assert.equal(result.figureRevealsAnswer, false);
    assert.equal(result.usage.outputTokens, 960, 'o raciocínio do modelo entra no custo de saída');
    assert.deepEqual(result.calls.map(call => call.task), ['papel', 'tarja'], 'cada etapa tem a sua linha de custo');
    assert.match(lastPrompt, /Resposta correta: C\) Áreas 3, 1 e 2/);

    // Flashcard sem alternativas usa a resposta esperada.
    await imagensService.locateAnswerRevealingRegions({
      image: { mimeType: 'image/png', data: 'aGVsbG8=' },
      question: 'Onde fica a área somatossensitiva primária?',
      answer: 'No giro pós-central'
    });
    assert.match(lastPrompt, /Resposta esperada: No giro pós-central/);

    await assert.rejects(imagensService.locateAnswerRevealingRegions({
      image: { mimeType: 'image/gif', data: 'aGVsbG8=' }, question: 'Pergunta longa o bastante?', answer: 'x1'
    }), /Imagem inválida/);
    await assert.rejects(imagensService.locateAnswerRevealingRegions({
      image: { mimeType: 'image/jpeg', data: 'aGVsbG8=' }, question: 'Pergunta longa o bastante?'
    }), /resposta correta/);
  } finally {
    GoogleGenerativeAI.prototype.getGenerativeModel = originalGetModel;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  }
  console.log('  [PASS] Servidor devolve caixas da tarja válidas e aceita flashcard sem alternativas');

  // 2. App: frente com tarja, verso com a página limpa.
  const escapeHtml = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const scheduled = [];
  const context = vm.createContext({ escapeHtml, String, Number, Math, Array, JSON, Promise, console });
  vm.runInContext(`
    function resolveQuizCorrectIndex(item) { return Number.isInteger(item.correctIndex) ? item.correctIndex : -1; }
    function jsAttrArg(value) { return JSON.stringify(String(value)); }
    var studyFigureCrowd = new Map();
    function fetchStudyFigureCrowd() { return { then() {} }; }
    function refreshStudyFigureNodes() {}
      var clinicalAsked = [];
      function requestStudyClinicalPhoto(item) { clinicalAsked.push(item.id); }
    ${appSource.match(/const STUDY_IMAGE_HIDDEN_REASONS = \{[\s\S]*?\};/)[0]}
    ${['firestoreSafeValue', 'questionImageForCloud', 'getStudySupportImage', 'studyImageAnswerMaskKey', 'getStudyImageAnswerMask', 'normalizeAnswerMaskBoxes', 'normalizeStudyImageCrop', 'renderStudyImageCropFrame', 'studyClinicalPhotoKey', 'needsStudyClinicalPhoto', 'getStudyImageVote', 'studyFigureVoteKey', 'getStudyImageCrowd', 'studyImageHiddenBy', 'isStudyImageHidden', 'isStudyImageApproved', 'renderStudyImageVoteRow', 'renderStudySupportImage'].map(extract).join('\n')}
  `, context);
  context.scheduleStudyImageAnswerMask = item => scheduled.push(item.id);
  const item = {
    id: 'q1', question: 'Qual área corresponde ao giro pós-central?', quizOptions: ['4', '6', '3, 1 e 2', '17'], correctIndex: 2,
    medicalImage: { imageUrl: 'https://x.supabase.co/storage/v1/object/sign/aulas/p6.jpg?token=t', title: 'Página 6', page: 6 }
  };

  const pending = context.renderStudySupportImage(item, { asStimulus: true });
  assert.match(pending, /data-answer-mask-pending="q1"/);
  assert.doesNotMatch(pending, /<img/, 'sem tarja pronta a página não aparece na frente');
  assert.deepEqual(scheduled, ['q1'], 'a tarja é pedida ao renderizar a frente');

  item.medicalImage.answerMask = { key: context.studyImageAnswerMaskKey(item), boxes: [{ top: 100, left: 50, bottom: 140, right: 900 }], figureRevealsAnswer: false };
  const masked = context.renderStudySupportImage(item, { asStimulus: true });
  assert.match(masked, /<img/);
  assert.match(masked, /top: 10%; left: 5%; width: 85%; height: 4%;/, 'a tarja fica na posição da caixa');
  assert.match(masked, /partes que entregam a resposta estão cobertas/);

  const back = context.renderStudySupportImage(item);
  assert.match(back, /<img/);
  assert.doesNotMatch(back, />\?<\/span>/, 'no verso a página aparece sem tarja');

  // Botão de ampliar: na frente amplia a página com as tarjas; no verso, a limpa.
  assert.match(masked, /onclick="openStudyImageZoom\(this, event\)"/, 'a frente tem botão de ampliar');
  assert.match(masked, /<span data-study-image-zoom-source[^>]*><img[\s\S]*>\?<\/span><\/span><button/, 'na frente, a ampliação copia a imagem junto com as tarjas');
  assert.match(back, /<img[^>]*data-study-image-zoom-source[^>]*>/, 'no verso, a ampliação copia só a imagem limpa');
  assert.match(back, /onclick="openStudyImageZoom\(this, event\)"/, 'o verso tem botão de ampliar');
  assert.doesNotMatch(pending, /openStudyImageZoom/, 'sem tarja pronta não há imagem para ampliar');

  // Pergunta editada: a tarja antiga não vale mais.
  const edited = { ...item, question: 'Outra pergunta sobre o córtex motor?' };
  assert.equal(context.getStudyImageAnswerMask(edited), null);

  item.medicalImage.answerMask = { ...item.medicalImage.answerMask, figureRevealsAnswer: true };
  const revealing = context.renderStudySupportImage(item, { asStimulus: true });
  assert.doesNotMatch(revealing, /<img/, 'se o desenho é a resposta, a figura fica para depois da correção');

  // A tarja vai para a nuvem sem arrays aninhados.
  const cloud = context.questionImageForCloud(item.medicalImage);
  assert.equal(cloud.answerMask.boxes.length, 1);
  assert.equal(cloud.answerMask.figureRevealsAnswer, true);
  assert.equal(cloud.answerMask.key, item.medicalImage.answerMask.key);
  console.log('  [PASS] Frente mostra a página tarjada, verso mostra a página limpa e a tarja é salva na nuvem');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
