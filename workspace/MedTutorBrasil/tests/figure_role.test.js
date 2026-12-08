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
  // 1. Servidor: o papel da figura decide se ela aparece. Na dúvida, não aparece.
  const originalKey = process.env.GEMINI_API_KEY;
  const originalGetModel = GoogleGenerativeAI.prototype.getGenerativeModel;
  let reply = {};
  let lastPrompt = '';
  try {
    process.env.GEMINI_API_KEY = 'test-api-key';
    GoogleGenerativeAI.prototype.getGenerativeModel = function () {
      return { generateContent: async payload => {
        lastPrompt = payload[0].text;
        return { response: { text: () => JSON.stringify(reply), usageMetadata: {} } };
      } };
    };
    const ask = async value => {
      reply = { regioes: [], ...value };
      return imagensService.locateAnswerRevealingRegions({
        image: { mimeType: 'image/jpeg', data: 'aGVsbG8=' },
        question: scabies.question, alternatives: scabies.quizOptions, correctIndex: scabies.correctIndex
      });
    };
    let result = await ask({ papel: 'mostra_outra_alternativa', o_que_mostra: 'foto de escabiose nodular', figura_relacionada: true });
    assert.equal(result.figureUnrelated, true, 'figura de um distrator não aparece');
    assert.equal(result.figureRole, 'mostra_outra_alternativa');
    assert.equal(result.figureShows, 'foto de escabiose nodular');
    assert.match(lastPrompt, /mostra_outra_alternativa/);
    assert.match(lastPrompt, /Olhe a figura em si/);

    result = await ask({ figura_relacionada: true });
    assert.equal(result.figureUnrelated, true, 'sem papel, a figura não vai para a frente');
    result = await ask({ papel: 'inventado' });
    assert.equal(result.figureUnrelated, true, 'papel fora da lista conta como não ajuda');
    result = await ask({ papel: 'nao_ajuda' });
    assert.equal(result.figureUnrelated, true);

    result = await ask({ papel: 'entrega_resposta' });
    assert.equal(result.figureRevealsAnswer, true, 'foto da própria resposta fica para depois da correção');
    assert.equal(result.figureUnrelated, false);

    result = await ask({ papel: 'ajuda_sem_entregar', figura_relacionada: true });
    assert.equal(result.figureUnrelated, false);
    assert.equal(result.figureRevealsAnswer, false);
    result = await ask({ papel: 'ajuda_sem_entregar', figura_relacionada: false });
    assert.equal(result.figureUnrelated, true, 'o campo antigo ainda esconde');
  } finally {
    GoogleGenerativeAI.prototype.getGenerativeModel = originalGetModel;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  }
  console.log('  [PASS] Checagem da figura classifica o papel e falha fechada');

  // 2. App: a página é escolhida pelo enunciado, não pelo nome da resposta.
  const sandbox = vm.createContext({ Number, Math, Array, Set, String, console, chatDriveMaterials: [] });
  vm.runInContext(`
    function ensureStudyImageAnswerMask() {}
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
  console.log('  [PASS] Página escolhida sem usar a resposta nem página de uma só alternativa');

  // 3. Tag do conceito: escondida antes de responder quando é uma alternativa.
  assert.equal(sandbox.conceptNameMatchesOption(scabies), true);
  assert.equal(sandbox.conceptNameMatchesOption({ ...scabies, quizOptions: ['A) Escabiose crostosa', 'B) Outra'] }), true);
  assert.equal(sandbox.conceptNameMatchesOption({ conceptName: 'Hipersensibilidade tipo I', quizOptions: ['IgE e mastócitos', 'IgG', 'Imunocomplexos', 'Linfócitos T'] }), false);
  assert.ok(appSource.includes("(item.conceptDirection !== 'causa_para_efeito' || conceptNameMatchesOption(item)) ? ' is-spoiler' : ''"));
  console.log('  [PASS] Tag do conceito não mostra a resposta antes de responder');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
