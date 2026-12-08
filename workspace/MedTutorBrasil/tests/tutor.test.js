const assert = require('assert');
const fs = require('fs');
const path = require('path');
const tutor = require('../src/modules/tutor/tutor.service');

console.log('🧪 Iniciando testes do chat tutor...');

(async () => {
  // Trechos de ~900 caracteres que não cortam no meio da frase.
  const paragraph = 'A hemostasia primária forma o tampão plaquetário com adesão pelo fator de von Willebrand. ';
  const chunks = tutor.chunkText(Array.from({ length: 40 }, (_, i) => `${paragraph}Parágrafo ${i + 1}.`).join('\n\n'));
  assert(chunks.length > 2, 'aula longa vira vários trechos');
  assert(chunks.every(chunk => chunk.text.length <= 1100), 'cada trecho fica perto de 900 caracteres');
  assert.deepStrictEqual(chunks.slice(0, 2).map(chunk => chunk.id), ['t1', 't2'], 'trechos numerados t1, t2...');
  console.log('  [PASS] Aula vira trechos curtos');

  // Vetor guardado em int8 continua apontando para o mesmo lado.
  const a = Array.from({ length: 768 }, (_, i) => Math.sin(i));
  const b = Array.from({ length: 768 }, (_, i) => Math.sin(i) + 0.05 * Math.cos(i * 3));
  const c = Array.from({ length: 768 }, (_, i) => Math.cos(i * 7));
  const qa = tutor.dequantize(tutor.quantize(a));
  assert(Math.abs(tutor.cosine(qa, a) - 1) < 0.01, 'quantizar quase não muda o vetor');
  assert(tutor.cosine(tutor.dequantize(tutor.quantize(b)), qa) > tutor.cosine(tutor.dequantize(tutor.quantize(c)), qa), 'trecho parecido fica acima do diferente');
  console.log('  [PASS] Vetores em int8 mantêm a ordem de semelhança');

  // Indexar: texto curto é recusado; o resto vira vetores sem chamar a rede de verdade.
  const fakeGenAI = { getGenerativeModel: () => ({ batchEmbedContents: async ({ requests }) => ({ embeddings: requests.map(() => ({ values: a })) }) }) };
  await assert.rejects(() => tutor.indexMaterial({ text: 'curto' }, { genAI: fakeGenAI }), /texto suficiente/);
  const indexed = await tutor.indexMaterial({ text: Array(20).fill(paragraph).join('\n\n') }, { genAI: fakeGenAI });
  assert(indexed.chunks.length >= 1 && typeof indexed.chunks[0].vec === 'string', 'índice devolve trechos com vetor compacto');
  console.log('  [PASS] Indexação da aula');

  // Resposta: manda só os trechos recebidos e devolve os blocos.
  let sentPrompt = '';
  const reply = json => ({ result: { response: { text: () => JSON.stringify(json), usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 200 } } }, modelName: 'flash-lite' });
  const generate = async (_g, _o, prompt) => { sentPrompt = prompt; return reply({ coberto: true, mecanismo: 'M', consequencia: 'C', no_paciente: 'P', para_nao_confundir: 'N', fontes: ['t2', 'x9'], teste_rapido: 'T?' }); };
  const ans = await tutor.answer({ question: 'Por que o tampão vem antes?', trechos: [{ id: 't2', text: 'trecho dois' }, { id: 't5', text: 'trecho cinco' }] }, { genAI: {}, generate, search: async () => { throw new Error('não deveria buscar'); } });
  assert(sentPrompt.includes('[t2] (aula) trecho dois') && sentPrompt.includes('[t5]'), 'prompt leva os trechos');
  assert.deepStrictEqual(ans.fontes, ['t2'], 'fonte inventada (x9) é descartada');
  assert.strictEqual(ans.teste_rapido, 'T?', 'termina com teste rápido');
  assert.deepStrictEqual(ans.artigos, [], 'dentro da aula não há selo "além da aula"');
  console.log('  [PASS] Resposta em blocos só com os trechos da aula');

  // Formato novo: seu erro, lado a lado, além da aula, id da fonte limpo e nome do modelo.
  let richPrompt = '';
  const rich = await tutor.answer({
    question: 'por que não cabe roséola?',
    trechos: [{ id: 't12', text: 'roséola no tronco' }, { id: 't13', text: 'sifílides em palmas' }],
    context: { stem: 'Qual lesão acomete palmas?', options: ['Sifílides papulosas', 'Condiloma plano', 'Roséola'], answered: true, wrong: true, studentAnswer: 'B) Condiloma plano', correctAnswer: 'A) Sifílides papulosas', explanation: 'Palmas e plantas são das sifílides.', optionNotes: [{ letter: 'B', text: 'Fica em dobras.' }] }
  }, { genAI: {}, generate: async (_g, _o, prompt) => { if (prompt.includes('Fontes (')) richPrompt = richPrompt || prompt; return reply({ tipo: 'alternativa', coberto: true, resposta: 'R', seu_erro: 'Condiloma fica em dobras.', comparar: { colunas: ['Lesão', 'Onde', 'Quando', 'Sobra'], linhas: [{ nome: 'Roséola', valores: ['mácula', 'tronco', 'primeira'] }, { nome: 'Sifílides', valores: ['pápula', 'palmas'] }, { nome: '', valores: ['x'] }] }, mecanismo: '', consequencia: '', no_paciente: '', para_nao_confundir: '', alem_da_aula: 'Extra.', fontes: ['[t12] Roséola', '[T13]', 't99'], teste_rapido: 'T?' }); } });
  assert(richPrompt.includes('(ERROU a questão)') && richPrompt.includes('Explicação da questão: Palmas') && richPrompt.includes('B) Fica em dobras.'), 'prompt leva o erro, a explicação e o comentário das alternativas');
  assert.strictEqual(rich.tipo, 'alternativa');
  assert.strictEqual(rich.seu_erro, 'Condiloma fica em dobras.');
  assert.strictEqual(rich.defensavel, false, 'teste da troca negativo: a resposta não é dada como defensável');
  {
    // Aluno errou e a alternativa dele também cabe: chamada própria, e a resposta recebe o veredito.
    const seen = [];
    const blindSeen = [];
    const wrongCtx = { stem: 'Qual doença tem protocolo no SUS?', options: ['Melanoma', 'Hanseníase'], answered: true, wrong: true, studentAnswer: 'B) Hanseníase', correctAnswer: 'A) Melanoma' };
    const swapGen = async (_g, _o, prompt) => { seen.push(prompt); return seen.length === 1 ? reply({ defensavel: true, motivo: 'Hanseníase também tem protocolo no SUS.', o_que_faltou: 'Dizer que é câncer.' }) : reply({ coberto: true, resposta: 'O enunciado não separa.', seu_erro: 'Seu raciocínio cabia.', comparar: { colunas: [], linhas: [] }, fontes: [] }); };
    const fair = await tutor.answer({ question: 'por que não hanseníase?', trechos: [{ id: 't1', text: 'x' }], context: wrongCtx }, { genAI: {}, generate: swapGen, blindCheck: async questions => { blindSeen.push(questions[0]); return { results: [{ checked: true, satisfy: ['A', 'B'] }], usage: [{ model: 'gpt-6-luna', promptTokens: 50, outputTokens: 10 }] }; } });
    assert(seen.length === 2 && seen[0].includes('Teste da troca') && seen[1].includes('TAMBÉM satisfaz o enunciado') && seen[1].includes('Hanseníase também tem protocolo'), 'teste da troca roda antes e entra no pedido da resposta');
    assert(fair.defensavel === true && fair.troca.motivo && fair.troca.confirmada === true && fair.usage.length === 3, 'resposta marcada como defensável, confirmada às cegas');
    assert.deepStrictEqual(blindSeen[0], { pergunta: wrongCtx.stem, alternativas: wrongCtx.options, gabarito: 'A' }, 'a conferência cega não recebe o que o aluno marcou');
    // Sem confirmação cega (caso das gomas x neurossífilis): o Tutor não diz "defensável".
    for (const blindCheck of [async () => ({ results: [{ checked: true, satisfy: ['A'] }], usage: [] }), async () => ({ results: [{ checked: false, satisfy: [] }], usage: [] }), async () => { throw new Error('HTTP 500'); }]) {
      const prompts = [];
      const strictAns = await tutor.answer({ question: 'por que não hanseníase?', trechos: [{ id: 't1', text: 'x' }], context: wrongCtx }, { genAI: {}, blindCheck,
        generate: async (_g, _o, prompt) => { prompts.push(prompt); return prompts.length === 1 ? reply({ defensavel: true, motivo: 'Pode ter.', o_que_faltou: '' }) : reply({ coberto: true, resposta: 'R', seu_erro: 'Escorregou.', comparar: { colunas: [], linhas: [] }, fontes: [] }); } });
      assert(strictAns.defensavel === false && strictAns.troca.defensavel === false && strictAns.troca.confirmada === false && !prompts[1].includes('TAMBÉM satisfaz o enunciado'), 'sem confirmação cega não há "defensável"');
    }
    assert(seen[0].includes('como regra e não como exceção'), 'o teste da troca não aceita "pode acontecer"');
    seen.length = 0;
    const again = await tutor.answer({ question: 'e a psoríase?', trechos: [{ id: 't1', text: 'x' }], context: { ...wrongCtx, troca: fair.troca } }, { genAI: {}, generate: async (_g, _o, prompt) => { seen.push(prompt); return reply({ coberto: true, resposta: 'R', comparar: { colunas: [], linhas: [] }, fontes: [] }); } });
    assert(seen.length === 1 && again.defensavel === true, 'veredito guardado pelo app não é pago de novo');
    seen.length = 0;
    await tutor.answer({ question: 'por quê?', trechos: [{ id: 't1', text: 'x' }], context: { ...wrongCtx, wrong: false } }, { genAI: {}, generate: async (_g, _o, prompt) => { seen.push(prompt); return reply({ coberto: true, resposta: 'R', comparar: { colunas: [], linhas: [] }, fontes: [] }); } });
    assert(seen.length === 1, 'quem acertou não passa pelo teste da troca');
  }
  assert.deepStrictEqual(rich.comparar, { colunas: ['Lesão', 'Onde', 'Quando'], linhas: [{ nome: 'Roséola', valores: ['mácula', 'tronco', 'primeira'] }, { nome: 'Sifílides', valores: ['pápula', 'palmas', ''] }] }, 'tabela limitada a 3 colunas e sem linha vazia');
  assert.strictEqual(rich.alem_da_aula, 'Extra.');
  assert.deepStrictEqual(rich.fontes, ['t12', 't13'], 'id da fonte vem limpo mesmo quando o modelo escreve "[t12] título"');
  assert.strictEqual(rich.modelo, 'flash-lite', 'a resposta diz qual modelo a escreveu');
  const right = await tutor.answer({ question: 'por quê?', trechos: [{ id: 't1', text: 'x' }], context: { stem: 'Q', answered: true, wrong: false } }, { genAI: {}, generate: async () => reply({ resposta: 'R', seu_erro: 'não deveria aparecer', comparar: { colunas: [], linhas: [] }, fontes: [] }) });
  assert.strictEqual(right.seu_erro, '', 'quem acertou não recebe o bloco do erro');
  assert.strictEqual(right.comparar, null, 'sem comparação, sem tabela');
  const quoted = await tutor.answer({ question: 'por quê?', trechos: [{ id: 't1', text: 'x' }] }, { genAI: {}, generate: async () => reply({ resposta: 'R', mecanismo: '""', consequencia: '-', alem_da_aula: '""', comparar: { colunas: ['Onde', 'Quando'], linhas: [{ nome: 'Roséola (C)', valores: ['tronco', 'antes'] }, { nome: 'Sifílides (A, certa)', valores: ['palmas', 'depois'] }] }, fontes: [] }) });
  assert(quoted.mecanismo === '' && quoted.consequencia === '' && quoted.alem_da_aula === '', 'campo que veio só com aspas ou traço conta como vazio');
  assert.deepStrictEqual(quoted.comparar.linhas.map(row => row.nome), ['Roséola', 'Sifílides'], 'nome da linha sem letra nem parênteses');
  assert.deepStrictEqual(tutor.normalizeComparison({ colunas: ['Lesão', 'Onde', 'Aspecto'], linhas: [{ nome: 'A', valores: ['tronco', 'mácula'] }, { nome: 'B', valores: ['palmas', 'pápula'] }] }).colunas, ['Onde', 'Aspecto'], 'coluna do nome contada a mais é retirada');
  console.log('  [PASS] Formato novo: erro do aluno, lado a lado, além da aula e modelo');

  // Busca: a dúvida sozinha e a dúvida com o enunciado, numa chamada só.
  let embedded = [];
  const twoGenAI = { getGenerativeModel: () => ({ batchEmbedContents: async ({ requests }) => { embedded = requests.map(r => r.content.parts[0].text); return { embeddings: requests.map(() => ({ values: a })) }; } }) };
  const two = await tutor.embedQuestion({ text: 'por que não roséola?', contexto: 'Qual lesão acomete palmas? Sifílides; Condiloma' }, { genAI: twoGenAI });
  assert(embedded.length === 2 && embedded[1].includes('Condiloma') && two.vec && two.vecContexto, 'consulta devolve dois vetores');
  const one = await tutor.embedQuestion({ text: 'por que não roséola?' }, { genAI: twoGenAI });
  assert(embedded.length === 1 && !one.vecContexto, 'sem contexto, um vetor só');
  console.log('  [PASS] Busca na aula com enunciado e alternativas');

  // A aula cobre só em parte: busca artigos e completa com referência.
  {
    const art = { title: 'Oral secondary syphilis', abstract: 'Mucous patches are covered by a grayish pseudomembrane. '.repeat(6), authors: [{ lastName: 'Mari' }, { lastName: 'Nudo' }, { lastName: 'Palese' }], journal: 'IJIP', year: '2019', pmid: '31020874', url: 'https://pubmed.ncbi.nlm.nih.gov/31020874/' };
    const prompts = [];
    let step = 0;
    const gen = async (_g, _o, prompt) => {
      prompts.push(prompt);
      step += 1;
      if (step === 1) return reply({ tipo: 'outro', coberto: false, resposta: 'A aula não diz se é úmida.', seu_erro: '', comparar: { colunas: [], linhas: [] }, alem_da_aula: '', fontes: ['t11'], teste_rapido: 'T?' });
      if (step === 2) return reply({ busca: 'secondary syphilis mucous patches' });
      return reply({ responde: true, alem_da_aula: 'A placa mucosa é coberta por pseudomembrana acinzentada (Mari et al., 2019).', fontes: [] });
    };
    let searched = '';
    const partial = await tutor.answer({ question: 'é placa úmida?', trechos: [{ id: 't11', text: 'Placas mucosas: esbranquiçadas e erosadas.' }], context: { stem: 'Qual lesão de mucosa?', answered: true, materialName: 'Sífilis' } },
      { genAI: {}, generate: gen, search: async query => { searched = query; return [art]; } });
    assert.strictEqual(searched, 'secondary syphilis mucous patches', 'aula insuficiente dispara a busca de artigos');
    assert(prompts[1].includes('é placa úmida?') && prompts[1].includes('Qual lesão de mucosa?'), 'a busca leva a dúvida e o enunciado');
    assert(partial.alem_da_aula.includes('(Mari et al., 2019)') && partial.artigos.length === 1 && partial.artigos[0].pmid === '31020874', 'complemento cita o artigo e mostra a referência');
    assert.deepStrictEqual(partial.fontes, ['t11', 'a1'], 'fontes juntam a aula e o artigo');
    assert(partial.semReferencia === false && partial.buscouArtigos === true && partial.usage.length === 3, 'três chamadas registradas no custo');

    // Artigos não respondem: fica o conhecimento geral, marcado sem referência.
    step = 0;
    const gen2 = async () => { step += 1; return step === 1 ? reply({ coberto: true, resposta: 'R', alem_da_aula: 'Conhecimento de livro-texto.', comparar: { colunas: [], linhas: [] }, fontes: ['t11'] }) : step === 2 ? reply({ busca: 'x' }) : reply({ responde: false, alem_da_aula: '', fontes: [] }); };
    const noRef = await tutor.answer({ question: 'por quê?', trechos: [{ id: 't11', text: 'x' }] }, { genAI: {}, generate: gen2, search: async () => [art] });
    assert(noRef.alem_da_aula === 'Conhecimento de livro-texto.' && noRef.artigos.length === 0 && noRef.semReferencia === true, 'sem artigo útil, avisa que é sem referência');
    // Busca fora do ar não derruba a resposta.
    step = 0;
    const offline = await tutor.answer({ question: 'por quê?', trechos: [{ id: 't11', text: 'x' }] }, { genAI: {}, generate: gen2, search: async () => { throw new Error('fora do ar'); } });
    assert(offline.resposta === 'R' && offline.semReferencia === true, 'falha na busca mantém a resposta da aula');
  }
  console.log('  [PASS] Aula insuficiente: busca artigos e completa com referência');
  {
    // Busca específica vazia: tenta a ampla. Nenhum artigo e nada de conhecimento geral: chamada de reserva.
    const tried = [];
    let n = 0;
    const gen3 = async (_g, _o, prompt) => { n += 1; return n === 1 ? reply({ coberto: false, resposta: 'As fontes não dizem qual é pior.', alem_da_aula: '', comparar: { colunas: [], linhas: [] }, fontes: ['t8'] }) : n === 2 ? reply({ busca: 'leprosy reactions prognosis comparison', busca_ampla: 'leprosy reactions' }) : reply({ alem_da_aula: 'A reação tipo 1 preocupa mais pelo dano neural.' }); };
    const backup = await tutor.answer({ question: 'Qual tem pior prognóstico?', trechos: [{ id: 't8', text: 'x' }], context: { stem: 'Q', answered: true } }, { genAI: {}, generate: gen3, search: async query => { tried.push(query); return []; } });
    assert.deepStrictEqual(tried, ['leprosy reactions prognosis comparison', 'leprosy reactions'], 'sem resultado na busca específica, tenta a ampla');
    assert(backup.alem_da_aula.includes('dano neural') && backup.semReferencia === true && backup.buscouArtigos === true && backup.usage.length === 3, 'sem artigo, o aluno recebe conhecimento geral marcado sem referência');
    // Fora da aula e sem artigo: também responde, em vez de só avisar.
    n = 1;
    const outside = await tutor.answer({ question: 'Pênfigo é tipo II?', foraDaAula: true }, { genAI: {}, generate: gen3, search: async () => [] });
    assert(!outside.semFonte && outside.alem_da_aula.includes('dano neural') && outside.semReferencia === true, 'fora da aula sem artigo: conhecimento geral sem referência');
  }
  console.log('  [PASS] Busca ampla e reserva de conhecimento geral');

  // Marcação crua do modelo: os campos que vazaram dentro de "resposta" voltam para o lugar.
  {
    const { repairLeakedFields } = require('../src/shared/ai-providers');
    const schema = { type: 'object', properties: { resposta: { type: 'string' }, seu_erro: { type: 'string' }, comparar: { type: 'object' }, fontes: { type: 'array' }, teste_rapido: { type: 'string' } } };
    const leaked = { tipo: 'comparacao', resposta: 'Por isso a resposta é a D.</resposta>\n<parameter name="seu_erro">Você marcou Escabiose Vesiculosa.</parameter>\n<parameter name="comparar">{"colunas":["Carga","Hospedeiro"],"linhas":[{"nome":"Crostosa","valores":["milhões","imunossuprimido"]},{"nome":"Clássica","valores":["poucos","imunocompetente"]}]}</parameter>\n<parameter name="fontes">["t3"]</parameter>\n<parameter name="teste_rapido">O que define a crostosa?</parameter>\n<parameter name="inventado">x' };
    const fixed = repairLeakedFields(leaked, schema);
    assert.strictEqual(fixed.resposta, 'Por isso a resposta é a D.', 'a resposta fica sem a marcação');
    assert.strictEqual(fixed.seu_erro, 'Você marcou Escabiose Vesiculosa.', 'o erro do aluno volta para o campo dele');
    assert(fixed.comparar.linhas.length === 2 && fixed.fontes[0] === 't3' && fixed.teste_rapido === 'O que define a crostosa?' && !('inventado' in fixed), 'tabela, fontes e teste rápido recuperados; campo fora do schema é ignorado');
    assert.deepStrictEqual(repairLeakedFields({ resposta: 'ok', seu_erro: 'x' }, schema), { resposta: 'ok', seu_erro: 'x' }, 'resposta normal não muda');
    // Mesmo sem o conserto do fornecedor, o Tutor não mostra marcação ao aluno.
    const shown = await tutor.answer({ question: 'por quê?', trechos: [{ id: 't1', text: 'x' }] }, { genAI: {}, generate: async () => reply({ coberto: true, resposta: 'É a D.</resposta> <parameter name="seu_erro">Você marcou a A.', comparar: { colunas: [], linhas: [] }, fontes: [] }) });
    assert.strictEqual(shown.resposta, 'É a D.', 'marcação crua nunca chega à tela');
    const four = tutor.normalizeComparison({ colunas: ['Carga', 'Hospedeiro'], linhas: ['Crostosa', 'Clássica', 'Nodular', 'Vesiculosa', 'Extra'].map(nome => ({ nome, valores: ['a', 'b'] })) });
    assert.strictEqual(four.linhas.length, 4, 'lado a lado aceita as 4 alternativas');
  }
  console.log('  [PASS] Marcação crua do modelo é consertada e nunca aparece');

  // Fora da aula sem artigo: não inventa.
  const none = await tutor.answer({ question: 'Pênfigo é tipo II?', trechos: [{ id: 't1', text: 'x' }], foraDaAula: true }, { genAI: {}, generate: async () => reply({ busca: 'pemphigus type II' }), search: async () => [] });
  assert.strictEqual(none.semFonte, true, 'sem fonte, avisa em vez de inventar');
  console.log('  [PASS] Fora da aula e sem artigo: avisa sem inventar');

  // Fora da aula com artigo: cita com o selo.
  let call = 0;
  const article = { title: 'Pemphigus review', abstract: 'A'.repeat(300), authors: ['Smith J'], journal: 'J Derm', year: '2024', pmid: '123', url: 'https://pubmed.ncbi.nlm.nih.gov/123/' };
  const withArticle = await tutor.answer({ question: 'Pênfigo é tipo II?', foraDaAula: true }, {
    genAI: {},
    generate: async () => (++call === 1 ? reply({ busca: 'pemphigus' }) : reply({ coberto: true, mecanismo: 'Anticorpos', consequencia: 'c', no_paciente: 'p', para_nao_confundir: '', fontes: ['a1'], teste_rapido: 't' })),
    search: async () => [article]
  });
  assert.strictEqual(withArticle.artigos.length, 1, 'artigo usado aparece');
  assert.strictEqual(withArticle.artigos[0].pmid, '123');
  console.log('  [PASS] Fora da aula usa artigo com crédito');

  // Questão ainda sem resposta: o prompt não leva gabarito e proíbe entregar a letra.
  await tutor.answer({ question: 'Qual é a certa?', trechos: [{ id: 't1', text: 'x' }], context: { stem: 'Enunciado', options: ['a', 'b'], answered: false, studentAnswer: 'B) b', correctAnswer: 'A) a' } }, { genAI: {}, generate });
  assert(!sentPrompt.includes('Resposta certa') && !sentPrompt.includes('O aluno respondeu'), 'sem resposta na tela, o gabarito não vai ao modelo');
  assert(sentPrompt.includes('AINDA NÃO RESPONDEU'), 'prompt proíbe entregar a resposta');
  await tutor.answer({ question: 'Por quê?', trechos: [{ id: 't1', text: 'x' }], context: { stem: 'Enunciado', answered: true, studentAnswer: 'B) b', correctAnswer: 'A) a' } }, { genAI: {}, generate });
  assert(sentPrompt.includes('Resposta certa: A) a') && sentPrompt.includes('O aluno respondeu: B) b'), 'depois de responder, o tutor sabe o gabarito');
  console.log('  [PASS] Tutor não entrega a resposta antes de o aluno responder');

  // Teste rápido.
  const checked = await tutor.checkQuickTest({ teste: 'O que vem primeiro?', resposta: 'a coagulação' }, { genAI: {}, generate: async () => reply({ acertou: false, retorno: 'r', para_lembrar: 'l', ponto_que_errou: 'ordem' }) });
  assert.strictEqual(checked.acertou, false);
  assert.strictEqual(checked.ponto_que_errou, 'ordem', 'erro vai para o caderno de erros');
  console.log('  [PASS] Conferência do teste rápido');

  // Front: rotas e painel ligados.
  const root = path.join(__dirname, '..');
  const app = fs.readFileSync(path.join(root, 'web', 'app.js'), 'utf8');
  const server = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
  assert(server.includes("app.use('/api/tutor'"), 'rotas do tutor registradas');
  assert(/openQuestionDiscussion = function \(item, origin\) \{ openTutorPanel\(item, origin\); \}/.test(app), '"Perguntar ao tutor" abre o painel novo');
  assert(app.includes('TUTOR_OUT_OF_LECTURE') || app.includes('0.62'), 'limiar para buscar fora da aula');
  assert(app.includes('busquei artigos e nenhum respondeu'), 'rodapé avisa quando a busca não achou nada');
  console.log('  [PASS] Painel ligado aos botões da questão');


  // Virar treino: o pedido leva o ponto errado e a resposta do aluno.
  const fnBody = name => { const i = app.indexOf(`function ${name}(`); let d = 0; for (let j = app.indexOf('{', i + app.slice(i).search(/\)\s*\{/)); j < app.length; j++) { if (app[j] === '{') d++; if (app[j] === '}' && --d === 0) return app.slice(i, j + 1); } };
  const vm = require('vm');
  // Painel: resposta de outra sessão (quizStats.lastChoice) não conta como respondida.
  {
    const ctxSandbox = { quizStudyMode: 'tutor', quizTutorChoices: {}, quizExamState: { userChoices: {}, finished: false }, tutorState: { origin: 'quiz', material: null },
      document: { getElementById: () => null }, resolveQuizCorrectIndex: () => 2, sanitizeSharedQuestionStem: v => v };
    vm.runInNewContext(`${fnBody('tutorPlain')}; ${fnBody('tutorOptionNote')}; ${fnBody('tutorQuizChoiceNow')}; ${fnBody('tutorFlashcardAnsweredNow')}; ${fnBody('tutorItemContext')}; this.f = tutorItemContext;`, ctxSandbox);
    const item = { id: 'q2', question: 'Q?', quizOptions: ['a', 'b', 'c', 'd'], quizStats: { lastChoice: 2 }, lastEvaluation: { studentAnswer: 'antiga' } };
    let ctx = ctxSandbox.f(item);
    assert(!ctx.answered && !ctx.studentAnswer && !ctx.correctAnswer, 'questão em aberto: sem letra nem gabarito');
    ctxSandbox.quizTutorChoices.q2 = 1;
    ctx = ctxSandbox.f(item);
    assert(ctx.answered && ctx.studentAnswer.startsWith('B)') && ctx.correctAnswer.startsWith('C)'), 'respondeu agora: sabe a letra e o gabarito');
    ctxSandbox.quizStudyMode = 'exam'; ctxSandbox.quizExamState.userChoices.q2 = 1;
    assert(!ctxSandbox.f(item).answered, 'simulado em andamento não revela');
    ctxSandbox.tutorState.origin = 'flashcard';
    ctx = ctxSandbox.f({ id: 'f1', flashcard: { front: 'F?', back: 'verso' }, lastEvaluation: { studentAnswer: 'antiga' } });
    assert(!ctx.answered && !ctx.correctAnswer && !ctx.studentAnswer, 'flashcard sem virar: sem verso');
  }
  console.log('  [PASS] Painel só sabe a resposta depois de responder');

  // Resposta pronta (sem IA): dúvida sobre uma alternativa usa o comentário guardado na questão.
  {
    const box = { quizStudyMode: 'tutor', quizTutorChoices: {}, quizExamState: { userChoices: {}, finished: false }, tutorState: { origin: 'quiz', material: null }, resolveQuizCorrectIndex: () => 0 };
    vm.runInNewContext(`${fnBody('tutorPlain')}; ${fnBody('tutorOptionNote')}; ${fnBody('tutorNorm')}; ${fnBody('tutorMentionedOption')}; ${fnBody('tutorQuizChoiceNow')}; ${fnBody('tutorReadyAnswer')}; this.f = tutorReadyAnswer;`, box);
    const item = { id: 'q15', question: 'Qual lesão acomete palmas e plantas?', quizOptions: ['Sifílides papulosas', 'Condiloma plano', 'Roséola sifilítica', 'Placas mucosas'],
      tripartite: { correctReason: 'Palmas, plantas, face e couro cabeludo são o padrão das sifílides papulosas.', distractorAnalysis: { 1: 'Fica em dobras e áreas de atrito, não em palmas.', 2: 'É mácula de tronco e raiz dos membros, a primeira lesão.' } } };
    assert.strictEqual(box.f(item, 'por que nesse caso não cabe roséola sifilítica?'), null, 'antes de responder não há resposta pronta (entregaria o gabarito)');
    box.quizTutorChoices.q15 = 1;
    const ready = box.f(item, 'por que nesse caso não cabe roséola sifilítica?');
    assert(ready && ready.pronta && ready.resposta.includes('Roséola sifilítica') && ready.resposta.includes('mácula de tronco'), 'responde com o comentário da alternativa perguntada');
    assert(ready.certa.includes('Sifílides papulosas') && ready.seu_erro.includes('Condiloma plano') && ready.seu_erro.includes('dobras'), 'traz a certa e o erro do aluno');
    assert(ready.teste_rapido.includes('Roséola sifilítica') && ready.teste_rapido.includes('Sifílides papulosas'), 'termina com teste rápido');
    const mine = box.f(item, 'Por que a minha resposta está errada?');
    assert(mine && mine.resposta.includes('Condiloma plano') && !mine.seu_erro, 'sugestão "por que errei" usa a alternativa marcada, sem repetir no bloco do erro');
    assert(box.f(item, 'por que não é a C?').resposta.includes('Roséola'), 'entende a letra');
    assert.strictEqual(box.f(item, 'por que não cabe placas mucosas?'), null, 'sem comentário guardado, vai para a IA');
    assert.strictEqual(box.f(item, 'por que ela está no radar epidemiológico?'), null, 'pergunta livre vai para a IA');
    assert.strictEqual(box.f(item, 'como tratar a roséola sifilítica?'), null, 'só dúvidas de "por que" usam a resposta pronta');
    box.tutorState.origin = 'flashcard';
    assert.strictEqual(box.f(item, 'por que não cabe roséola sifilítica?'), null, 'flashcard não usa');
  }
  assert(app.includes('Resposta pronta da questão · sem IA, custo zero') && app.includes('Respondido por ${escapeHtml(model)}') && app.includes("block('is-ex', 'balance', 'Sua resposta é defensável', a.seu_erro) : block('is-warn', 'error', 'Onde você escorregou', a.seu_erro)") && app.includes('tutorCompareHtml(a.comparar)') && app.includes("'Além da aula · com referência' : 'Além da aula · sem referência', a.alem_da_aula"), 'painel mostra a origem da resposta e os blocos novos');
  assert(app.includes('contexto }, signal)') && app.includes('query.vecContexto'), 'busca na aula leva o enunciado e as alternativas');
  console.log('  [PASS] Resposta pronta sem IA e origem da resposta');
  const sandbox = {};
  vm.runInNewContext(`${fnBody('tutorPracticeRequest')}; this.f = tutorPracticeRequest;`, sandbox);
  const req = sandbox.f({ question: 'Mulher com bolhas flácidas', subject: 'Imunologia', topic: 'Pênfigo' }, { data: { ponto_que_errou: 'Tipo II é antígeno fixo', retorno: 'r' }, test: { question: 'O que diferencia II de III?', reference: 'IgG contra desmogleína' }, answer: 'imunocomplexo' });
  assert(req.contexts[0].includes('Tipo II é antígeno fixo'), 'contexto leva o ponto errado');
  assert.strictEqual(req.studentMistake, 'imunocomplexo', 'leva a resposta errada do aluno');
  assert.strictEqual(req.originalQuestion, 'Mulher com bolhas flácidas');
  assert(app.includes("tutorPostJson('/api/quizzes/gerar-derivada'") && app.includes('storeDerivedQuestion(raw'), 'usa a geração de questão derivada e guarda no banco');
  assert(/const storedDerived = storeDerivedQuestion\(newQuestionData/.test(app), 'janela de pergunta com contexto usa a mesma função');
  console.log('  [PASS] Virar treino transforma o erro em caso clínico + flashcard');

  // CSS do tutor fica fora de qualquer @media aberto por engano (senão some no celular).
  const css = fs.readFileSync(path.join(root, 'web', 'design-system.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const before = css.slice(0, css.indexOf('.mt-tutor{'));
  assert.strictEqual((before.match(/\{/g) || []).length, (before.match(/\}/g) || []).length, 'chaves do CSS fechadas antes do tutor');
  console.log('  [PASS] Estilo do tutor vale no celular e no computador');

  // Figuras e links com token não entram no índice, no prompt nem na tela.
  const dirty = 'Viremia ![Figura](https://x.supabase.co/a.png?token=eyJabc) leva o vírus. Veja https://site.com/a?token=1 e [ref](https://pubmed.ncbi.nlm.nih.gov/1/).';
  const stripped = tutor.stripNonText(dirty);
  assert(!/token|https?:|!\[/.test(stripped), 'tira figura e link: ' + stripped);
  assert(stripped.includes('Viremia') && stripped.includes('leva o vírus') && stripped.includes('ref'), 'mantém o texto');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  assert(appSrc.includes('data-text="${escapeHtml(s.text)}"') && appSrc.includes('button.dataset.text'), 'sugestão envia só o texto, sem o nome do ícone');
  assert(appSrc.includes('escapeHtml(tutorStripNonText(excerpt.text).trim())'), 'trecho mostrado sem figura nem link');
  console.log('  [PASS] Tutor tira figuras e links com token e não vaza o nome do ícone');

  // A resposta se adapta à pergunta: resposta direta primeiro, blocos só quando ajudam.
  const svc = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'tutor', 'tutor.service.js'), 'utf8');
  assert(svc.includes("resposta: { type: T.STRING") && svc.includes("'definicao', 'porque', 'clinica', 'comparacao'"), 'schema com tipo e resposta direta');
  const appSrc2 = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  assert(appSrc2.includes('mt-tutor-blk is-answer'), 'resposta direta aparece antes dos blocos');
  assert(/function openQuizExplainPanel[\s\S]{0,200}closeTutorPanel\(\)/.test(appSrc2) && /async function openTutorPanel[\s\S]{0,200}closeQuizExplainPanel\(\)/.test(appSrc2), 'um painel lateral por vez');
  console.log('  [PASS] Tutor responde direto e não abre junto com a explicação completa');

  // No computador o tutor abre por cima, com a tela escurecida (como a Explicação completa).
  const dsTutor = fs.readFileSync(path.join(__dirname, '..', 'web', 'design-system.css'), 'utf8');
  assert(!dsTutor.includes('body.mt-tutor-open .main-viewport{padding-right'), 'tutor não empurra mais o conteúdo');
  // A tecla E abre a Explicação completa quando não há alternativa E a marcar.
  const appSrc3 = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  assert(appSrc3.includes("if (key !== 'e') return;"), 'E segue para a Explicação completa');
  console.log('  [PASS] Tutor sobreposto e atalho E');

  console.log('\n🎉 Testes do chat tutor concluídos!');
})().catch(error => { console.error(error); process.exit(1); });
