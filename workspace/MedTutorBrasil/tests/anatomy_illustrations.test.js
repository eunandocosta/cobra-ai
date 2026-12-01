const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { IlustracoesService, isUsableLicense, formatCredit } = require('../src/modules/imagens/ilustracoes.service');
const imagensService = require('../src/modules/imagens/imagens.service');
const ilustracoesSingleton = require('../src/modules/imagens/ilustracoes.service');

console.log('🧪 Iniciando testes das ilustrações anatômicas...');

const TEXT = `1.2 Telencéfalo: organização em lobos e sulcos
O telencéfalo compreende os dois hemisférios cerebrais. Sua superfície apresenta sulcos anatômicos que delimitam giros e definem a divisão lobar clássica.
Lobo da Ínsula: situado no fundo do sulco lateral, encoberto pelos opérculos frontal, parietal e temporal.`;

// ----- Servidor: Commons e Gemini simulados -----
function commonsPage(pageid, title, { mime = 'image/png', license = 'Public domain', artist = 'Henry Vandyke Carter' } = {}) {
  return {
    pageid,
    index: pageid,
    title: `File:${title}`,
    imageinfo: [{
      url: `https://upload.wikimedia.org/wikipedia/commons/x/xx/${encodeURIComponent(title)}`,
      thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/x/xx/${encodeURIComponent(title)}/960px-${encodeURIComponent(title)}`,
      descriptionurl: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(title)}`,
      mime,
      extmetadata: {
        LicenseShortName: { value: license },
        LicenseUrl: { value: license.startsWith('CC BY') ? 'https://creativecommons.org/licenses/by/2.5' : '' },
        Artist: { value: `<a href="//x">${artist}</a>` },
        ImageDescription: { value: `<p>${title}</p>` }
      }
    }]
  };
}

const searchResults = {
  'brain lobes': [commonsPage(1, 'Gray728.svg'), commonsPage(2, 'Four lobes animation.gif', { mime: 'image/gif' }), commonsPage(3, 'Brain NC.png', { license: 'CC BY-NC 4.0' })],
  'Gray728': [commonsPage(1, 'Gray728.svg')],
  'insula': [commonsPage(4, 'Gray731.png'), commonsPage(5, 'Brain photo.JPG', { mime: 'image/jpeg', license: 'CC BY 2.5', artist: 'John A Beal, PhD' })],
  'insula opercula labeled': [commonsPage(4, 'Gray731.png'), commonsPage(6, 'Sobo 1909 633.png', { artist: 'Johannes Sobotta' })]
};

let httpCalls = 0;
const fakeHttpGet = async (url) => {
  httpCalls++;
  if (url.startsWith('https://commons.wikimedia.org/w/api.php')) {
    const query = new URL(url).searchParams.get('gsrsearch').replace(' filetype:bitmap|drawing', '');
    const pages = Object.fromEntries((searchResults[query] || []).map(page => [page.pageid, page]));
    return { status: 200, contentType: 'application/json', body: Buffer.from(JSON.stringify({ query: { pages } })) };
  }
  return { status: 200, contentType: 'image/png', body: Buffer.from('png-bytes') };
};

const geminiCalls = [];
function fakeGenAI(responder) {
  return () => ({
    getGenerativeModel: ({ model }) => ({
      generateContent: async payload => {
        geminiCalls.push({ model, payload });
        return { response: { text: () => JSON.stringify(responder(payload)), usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 } } };
      }
    })
  });
}

const refinePrompts = [];
const responder = payload => {
  if (typeof payload === 'string' && payload.includes('buscas NOVAS')) {
    refinePrompts.push(payload);
    // Repete uma busca já feita (deve ser ignorada) e propõe uma nova.
    return { buscas: ['insula', 'insula opercula labeled'] };
  }
  if (typeof payload === 'string') {
    return {
      figuras: [
        { titulo: 'Lobos e sulcos', vista: 'lateral', estruturas: ['Lobo frontal', 'Sulco central'], buscas: ['brain lobes', 'Gray728'], ancora: 'definem a divisão lobar clássica' },
        { titulo: 'Ínsula exposta', vista: 'lateral', estruturas: ['Ínsula', 'Opérculos'], buscas: ['insula'], ancora: 'encoberto pelos opérculos frontal, parietal e temporal' }
      ]
    };
  }
  const prompt = payload[0].text;
  const images = payload.filter(part => part.inlineData).length;
  if (prompt.includes('Lobos e sulcos')) {
    assert.equal(images, 1, 'GIF animado e licença NC não chegam ao juiz');
    return { avaliacoes: [{ i: 0, nota: 9 }], escolha: 0, titulo: 'Lobos do hemisfério', legenda: 'Vista lateral com os lobos.', rotulos_pt: [{ original: 'Frontal lobe', pt: 'Lobo frontal' }, { original: '', pt: 'vazio' }] };
  }
  if (images === 1) {
    // Segunda rodada da ínsula: só a candidata nova chega ao juiz.
    return { avaliacoes: [{ i: 0, nota: 9 }], escolha: 0, titulo: 'Ínsula exposta', legenda: 'Opérculos afastados.', rotulos_pt: [] };
  }
  // Ínsula, 1ª rodada: a melhor tem nota baixa → nova busca.
  return { avaliacoes: [{ i: 0, nota: 5, problemas: 'rótulos só com números' }, { i: 1, nota: 4, problemas: 'foto sem rótulos' }], escolha: -1 };
};

(async () => {
  assert.equal(isUsableLicense('Public domain'), true);
  assert.equal(isUsableLicense('CC BY-SA 4.0'), true);
  assert.equal(isUsableLicense('CC0'), true);
  assert.equal(isUsableLicense('CC BY-NC 4.0'), false);
  assert.equal(isUsableLicense('CC BY-ND 3.0'), false);
  assert.equal(isUsableLicense(''), false);
  assert.equal(formatCredit({ author: 'Mysid', license: 'Public domain' }), 'Imagem: Mysid · Public domain · Wikimedia Commons');
  console.log('  [PASS] Só licenças livres; crédito com autor, licença e fonte');

  const service = new IlustracoesService({ httpGet: fakeHttpGet, genAIFactory: fakeGenAI(responder) });
  const result = await service.illustrateText(TEXT, { subject: 'Neuroanatomia' });
  assert.equal(result.figures.length, 2, 'só entram figuras com nota >= 7');
  const [figure, insula] = result.figures;
  assert.equal(insula.fileTitle, 'Sobo 1909 633.png', 'a segunda rodada de busca acha a figura que faltava');
  assert.equal(refinePrompts.length, 1, 'nova busca só para a figura recusada');
  assert.match(refinePrompts[0], /Gray731\.png: nota 5, rótulos só com números/, 'a nova busca sabe por que as candidatas foram recusadas');
  assert.equal(figure.fileTitle, 'Gray728.svg');
  assert.match(figure.imageUrl, /960px-/, 'usa a miniatura padrão de 960 px');
  assert.equal(figure.author, 'Henry Vandyke Carter', 'autor sem HTML');
  assert.equal(figure.license, 'Public domain');
  assert.equal(figure.credit, 'Imagem: Henry Vandyke Carter · Public domain · Wikimedia Commons');
  assert.equal(figure.anchor, 'definem a divisão lobar clássica');
  assert.deepEqual(figure.labels, [{ original: 'Frontal lobe', pt: 'Lobo frontal' }], 'rótulo vazio é descartado');
  assert.equal(figure.origin, 'atlas_aberto');
  assert.ok(result.usage.inputTokens > 0, 'informa o consumo de tokens');
  assert.equal(geminiCalls.length, 5, '1 plano + 1 julgamento por figura + 1 nova busca e 1 novo julgamento para a recusada');
  assert.equal(geminiCalls[0].model, 'gemini-3.5-flash-lite', 'o plano usa o Flash-Lite');
  assert.equal(geminiCalls[1].model, 'gemini-3.5-flash', 'o julgamento usa o Flash com visão');
  console.log('  [PASS] Plano, busca, julgamento olhando a imagem, descarte de nota baixa e segunda rodada');

  const callsBefore = geminiCalls.length;
  await service.illustrateText(TEXT, { subject: 'Neuroanatomia' });
  assert.equal(geminiCalls.length, callsBefore, 'o mesmo texto vem do cache');
  await service.illustrateText(`${TEXT}\nOutro parágrafo qualquer sobre o mesmo tema dos lobos.`, { subject: 'Neuroanatomia' });
  assert.equal(geminiCalls.length, callsBefore + 1, 'texto novo: só o plano; as figuras já julgadas vêm do cache');
  console.log('  [PASS] Cache por texto e por figura');

  const short = await service.illustrateText('curto', {});
  assert.deepEqual(short.figures, []);

  // Fluxo da busca usada no chat e nas questões: anatomia tenta o atlas primeiro.
  assert.equal(imagensService.isAnatomyText('Telencéfalo: lobos e sulcos'), true);
  assert.equal(imagensService.isAnatomyText('Tratamento da hipertensão com IECA'), false);
  assert.equal(imagensService.isAnatomyText('Qual é a conduta?', 'Neuroanatomia'), true);
  const original = ilustracoesSingleton.illustrateText;
  ilustracoesSingleton.illustrateText = async (_text, options) => ({ figures: [{ ...figure, maxFigures: options.maxFigures }], usage: {} });
  const curated = await imagensService.getCuratedMedicalImage('Lobo da ínsula e opérculos (teste único)', 'Neuroanatomia', false);
  assert.equal(curated.success, true);
  assert.equal(curated.image.author, 'Henry Vandyke Carter');
  assert.equal(curated.image.maxFigures, 1, 'questão recebe uma figura; relatório até 3');
  ilustracoesSingleton.illustrateText = original;
  console.log('  [PASS] Busca de imagens usa o atlas primeiro em textos de anatomia');

  // ----- Navegador: inserção no relatório e crédito -----
  const appSource = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  function extract(name) {
    const match = appSource.match(new RegExp(`function\\s+${name}\\s*\\(`));
    let depth = 0;
    for (let i = appSource.indexOf('{', match.index); i < appSource.length; i++) {
      if (appSource[i] === '{') depth++;
      else if (appSource[i] === '}' && --depth === 0) return appSource.slice(match.index, i + 1);
    }
    throw new Error(`Função ${name} sem fechamento`);
  }
  const ctx = vm.createContext({});
  vm.runInContext(['escapeHtml', 'formatMedicalImageCreditText', 'formatMedicalImageCreditHtml', 'renderMedicalImageLabelsHtml', 'normalizeIllustrationAnchorText', 'buildAnatomyIllustrationHtml', 'insertAnatomyIllustrationsIntoHtml'].map(extract).join('\n'), ctx);

  const html = `<h2>Telencéfalo</h2><p>Sua superfície apresenta sulcos que <strong>definem a divisão lobar clássica</strong>:</p><ul><li>Lobo da Ínsula: encoberto pelos opérculos frontal, parietal e temporal.</li><li>Lobo límbico</li></ul><p>Fim.</p>`;
  const figures = [
    { ...figure, anchor: 'definem a divisão lobar clássica' },
    { ...figure, imageUrl: 'https://upload.wikimedia.org/insula.png', title: 'Ínsula', anchor: 'encoberto pelos opérculos frontal, parietal e temporal', labels: [], author: 'A <b>B</b>', license: 'CC BY 2.5', licenseUrl: 'https://creativecommons.org/licenses/by/2.5', sourceUrl: 'javascript:alert(1)' },
    { ...figure, imageUrl: 'https://upload.wikimedia.org/nada.png', anchor: 'frase que não existe no texto', structures: ['Cerebelo'] }
  ];
  const { html: out, placed } = ctx.insertAnatomyIllustrationsIntoHtml(html, figures);
  assert.equal(placed.length, 2, 'figura sem lugar no texto fica de fora');
  assert.ok(out.indexOf('Gray728') > out.indexOf('divisão lobar clássica') && out.indexOf('Gray728') < out.indexOf('<ul>'), 'entra logo depois do parágrafo-âncora');
  assert.ok(out.indexOf('insula.png') > out.indexOf('</ul>'), 'dentro de lista, entra depois da lista inteira');
  assert.match(out, /Ilustração 1:[\s\S]*Ilustração 2:/, 'numeração na ordem do texto');
  assert.match(out, /Frontal lobe<\/span> = Lobo frontal/, 'rótulos traduzidos');
  assert.match(out, /Imagem: Henry Vandyke Carter · Public domain · <a href="https:\/\/commons\.wikimedia\.org/, 'crédito com autor, licença e link da fonte');
  assert.match(out, /Imagem: A &lt;b&gt;B&lt;\/b&gt;/, 'autor é escapado');
  assert.match(out, /<a href="https:\/\/creativecommons\.org\/licenses\/by\/2\.5"[^>]*>CC BY 2\.5<\/a>/, 'licença com link');
  assert.doesNotMatch(out, /javascript:/, 'link que não é http não entra');
  const again = ctx.insertAnatomyIllustrationsIntoHtml(out, figures);
  assert.equal(again.placed.length, 0, 'não duplica figura já inserida');
  console.log('  [PASS] Relatório: figura depois da frase-âncora, com rótulos e crédito');

  assert.match(appSource, /fetchAnatomyIllustrations\(aiGeneratedArticle, \{/, 'o relatório da aula pede as ilustrações');
  assert.match(appSource, /const fromAtlas = !!image\.author \|\| image\.origin === 'atlas_aberto'/, 'questões identificam figura de atlas');
  console.log('✅ Ilustrações anatômicas: todos os testes passaram');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
