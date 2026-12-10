// Banco de questões compartilhado, etapa 1: âncoras da questão e catálogo
// único de conceitos. Sem IA: embeddings e conferência são simulados.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { extractAnchors, anchorsMatch, lessonIndex } = require('../src/modules/banco/anchors');
const { createCatalog, mapEntries, cosine } = require('../src/modules/banco/concept-catalog');

(async () => {
  // ---------- Âncoras ----------
  const lesson = `As imunoglobulinas são produzidas pelos plasmócitos. A IgA secretora predomina nas secreções
    das mucosas e no colostro. A IgM é a primeira a surgir na resposta primária. Na febre reumática,
    a profilaxia secundária usa penicilina benzatina 1.200.000 UI a cada 21 dias.`;
  const index = lessonIndex(lesson);

  const iga = extractAnchors({ question: 'Qual imunoglobulina predomina nas secreções mucosas?', answer: 'IgA' });
  assert.ok(iga.terms.includes('iga'), 'sigla da resposta entra mesmo com 3 letras');
  assert.ok(iga.terms.includes('imunog') && iga.terms.includes('secrec'), 'termos longos do enunciado entram como raiz');
  assert.strictEqual(anchorsMatch(iga, index), true, 'aula original sustenta a questão');

  const editada = lessonIndex('As imunoglobulinas são produzidas pelos plasmócitos. A IgM é a primeira a surgir.');
  assert.strictEqual(anchorsMatch(iga, editada), false, 'aula que cortou o trecho da IgA não recebe a questão');

  const dose = extractAnchors({ question: 'Qual o intervalo da penicilina benzatina na profilaxia secundária da febre reumática?', answer: 'A cada 21 dias' });
  assert.deepStrictEqual(dose.numbers, ['21'], 'número da resposta vira âncora obrigatória');
  assert.strictEqual(anchorsMatch(dose, index), true);
  const outraVersao = lessonIndex(lesson.replace('21 dias', '28 dias'));
  assert.strictEqual(anchorsMatch(dose, outraVersao), false, 'aula com outro valor não recebe a questão');

  const decimal = extractAnchors({ question: 'Qual o ponto de corte?', answer: '0,5 mg/dL' });
  assert.deepStrictEqual(decimal.numbers, ['0.5'], 'vírgula decimal vira ponto');
  assert.strictEqual(anchorsMatch(decimal, lessonIndex('O ponto de corte é 0,5 mg/dL na criança.')), true);

  assert.strictEqual(anchorsMatch({ numbers: [], terms: [] }, index), false, 'sem âncora não dá para conferir: não entrega');
  assert.strictEqual(anchorsMatch(iga, lesson), true, 'aceita o texto direto além do índice');
  const plural = extractAnchors({ question: 'Onde predominam as secreções mucosas?', answer: 'Mucosas' });
  assert.strictEqual(anchorsMatch(plural, lessonIndex('a mucosa intestinal tem secreção de IgA')), true, 'plural e singular batem pela raiz');

  // Com a aula de quem gerou, palavra inventada pela IA não vira âncora.
  const withSource = extractAnchors({ question: 'Na imunologia humana, qual imunoglobulina predomina nas secreções mucosas?', answer: 'IgA secretora', lessonText: lesson });
  assert.ok(!withSource.terms.includes('imunol'), '"imunologia" não está na aula de quem gerou: fica de fora');
  assert.ok(withSource.terms.includes('iga') && withSource.terms.includes('imunog'));
  const colega = lessonIndex('Nas mucosas, na saliva e no colostro predomina a imunoglobulina A (IgA secretora).');
  assert.strictEqual(anchorsMatch(withSource, colega), true, 'aula do colega escrita de outro jeito ainda recebe');

  // ---------- Catálogo ----------
  const map = {
    theme: 'Imunoglobulinas',
    blocks: [{ id: 'b1', name: 'Classes de imunoglobulinas', concepts: [{ id: 'b1c1', name: 'IgA' }, { id: 'b1c2', name: 'IgM' }] }],
    points: [
      { id: 'p1', statement: 'A IgA secretora predomina nas secreções das mucosas e no colostro.', conceptId: 'b1c1' },
      { id: 'p2', statement: 'Plasmócitos são as células que produzem as imunoglobulinas.', conceptId: '' }
    ]
  };
  const entries = mapEntries(map);
  assert.deepStrictEqual(entries.map(entry => entry.key), ['b:b1', 'c:b1c1', 'c:b1c2', 'p:p1', 'p:p2'], 'blocos, linhas e pontos, com as chaves do Tutor');
  assert.strictEqual(entries.find(entry => entry.key === 'c:b1c1').parentKey, 'b:b1');
  assert.strictEqual(entries.find(entry => entry.key === 'p:p1').parentKey, 'c:b1c1');
  assert.ok(Math.abs(cosine([1, 0], [1, 0]) - 1) < 1e-9 && Math.abs(cosine([1, 0], [0, 1])) < 1e-9);

  // Firestore em memória, só com o que o catálogo usa.
  const store = new Map();
  let autoId = 0;
  const makeRef = (collection, id) => ({ collection, id, path: `${collection}/${id}` });
  const snapshot = (ref) => {
    const data = store.get(ref.path);
    return { exists: Boolean(data), id: ref.id, data: () => data, get: field => data?.[field] };
  };
  const db = {
    collection: name => ({
      doc: id => makeRef(name, id || `auto${++autoId}`),
      where: (field, op, value) => ({
        get: async () => ({ docs: [...store.entries()].filter(([key, data]) => key.startsWith(`${name}/`) && data[field] === value).map(([key, data]) => ({ id: key.split('/')[1], data: () => data })) })
      })
    }),
    getAll: async (...refs) => refs.map(snapshot),
    batch: () => {
      const ops = [];
      return {
        set: (ref, data, options) => ops.push({ ref, data, merge: options?.merge }),
        commit: async () => ops.forEach(({ ref, data, merge }) => {
          const current = store.get(ref.path) || {};
          const next = { ...data };
          if (next.disciplines && next.disciplines.__union) next.disciplines = [...new Set([...(current.disciplines || []), next.disciplines.__union])];
          store.set(ref.path, merge ? { ...current, ...next } : next);
        })
      };
    }
  };

  // Embedding simulado: textos sobre IgA ficam próximos; o resto, longe.
  const vectorFor = text => {
    const t = text.toLowerCase();
    if (/\biga\b/.test(t) && /secretora|mucosa/.test(t) && t.length > 60) return [0, 0, 1, 0.05, 0, 0];
    if (/\biga\b/.test(t)) return [1, 0.08, 0, 0, 0, 0];
    if (/\bigm\b/.test(t)) return [0, 1, 0, 0, 0, 0];
    if (/plasm/.test(t)) return [0, 0, 0, 0, 1, 0];
    if (/anticorpos/.test(t)) return [0, 0, 0, 0, 0, 1];
    return [0, 0, 0, 1, 0, 0];
  };
  let embedded = 0;
  const judged = [];
  const catalog = createCatalog({
    getDb: () => db,
    embed: async texts => { embedded += texts.length; return texts.map(vectorFor); },
    judge: async items => { judged.push(...items); return items.map(() => 1); },
    arrayUnion: value => ({ __union: value }),
    log: { warn() {} }
  });

  const first = await catalog.linkMap(map, { subject: 'Imunologia' });
  assert.strictEqual(first.stats.created, 5, 'catálogo vazio: tudo vira entrada nova');
  assert.strictEqual(Object.keys(first.links).length, 5);
  assert.strictEqual(embedded, 5);

  // O mesmo mapa de novo: tudo pelo texto já ligado, sem embedding.
  const again = await catalog.linkMap(map, { subject: 'Imunologia' });
  assert.strictEqual(again.stats.exact, 5, 'texto igual não gasta embedding');
  assert.strictEqual(embedded, 5);
  assert.deepStrictEqual(again.links, first.links);

  // Outra faculdade, outra aula: "IgA" num bloco com outro nome e outra disciplina.
  const other = {
    theme: 'Imunidade de mucosas',
    blocks: [{ id: 'b1', name: 'Anticorpos nas mucosas', concepts: [{ id: 'b1c1', name: 'IgA' }] }],
    points: [{ id: 'p1', statement: 'Nas mucosas e no colostro predomina a IgA secretora, produzida localmente.', conceptId: 'b1c1' }]
  };
  const second = await catalog.linkMap(other, { subject: 'Pediatria' });
  assert.strictEqual(second.links['c:b1c1'], first.links['c:b1c1'], 'IgA de outra aula cai no mesmo subconceito');
  assert.strictEqual(second.links['p:p1'], first.links['p:p1'], 'o mesmo fato escrito de outro jeito cai no mesmo ponto');
  assert.notStrictEqual(second.links['b:b1'], first.links['b:b1'], 'tema diferente vira outro conceito');
  const igaRecord = store.get(`catalogo_conceitos/${first.links['c:b1c1']}`);
  assert.ok(igaRecord.disciplines.includes('Imunologia') && igaRecord.disciplines.includes('Pediatria'), 'disciplina é só etiqueta, somada');

  // Faixa do meio vai para a conferência; se ela disser "diferente", vira entrada nova.
  const mid = createCatalog({
    getDb: () => db,
    embed: async texts => texts.map(() => [1, 0.5, 0, 0, 0, 0]), // ~0,93 com a IgA: vira candidato
    judge: async items => items.map(() => 0),
    log: { warn() {} }
  });
  const third = await mid.linkMap({ theme: 'X', blocks: [{ id: 'b9', name: 'Outro bloco', concepts: [{ id: 'b9c1', name: 'IgA1 e IgA2' }] }] });
  assert.strictEqual(third.stats.judged >= 1, true, 'candidato parecido passa pela conferência');
  assert.ok(judged.every(item => Array.isArray(item.candidates) && item.candidates.length <= 3), 'no máximo 3 candidatos por item');
  assert.ok(judged.some(item => item.candidates[0] === 'IgA (Classes de imunoglobulinas)'), 'o candidato vai com o contexto, não só o nome');
  assert.notStrictEqual(third.links['c:b9c1'], first.links['c:b1c1'], 'conferência disse diferente: entrada nova');

  // Conferência fora do ar: decide pela semelhança, sem travar.
  const down = createCatalog({
    getDb: () => db,
    embed: async texts => texts.map(() => [1, 0, 0, 0, 0.4, 0]), // ~0,92 com a IgA: vira candidato
    judge: async () => { throw new Error('503'); },
    log: { warn() {} }
  });
  const fourth = await down.linkMap({ theme: 'Y', blocks: [{ id: 'b1', name: 'Mais um', concepts: [{ id: 'b1c1', name: 'IgA de novo' }] }] });
  assert.ok(fourth.links['c:b1c1'] && fourth.links['c:b1c1'] !== first.links['c:b1c1'], 'sem conferência nada é ligado só por semelhança (IgA × IgM dá 0,945): vira entrada nova');

  // ---------- Ligações no código ----------
  const service = fs.readFileSync(path.join(__dirname, '../src/modules/quizzes/quizzes.service.js'), 'utf8');
  assert.ok(service.includes('bankAnchors: questionAnchors.extractAnchors({ question: q.pergunta, answer: correctAnswer, lessonText: materialText })'), 'toda questão gerada leva as âncoras');
  assert.ok(/linkMapInBackground\(map/.test(service) && /linkMapInBackground\(\{ blocks: payload\.pointsFor\.blocks, points \}/.test(service), 'mapa e pontos são ligados ao catálogo');
  assert.ok(!/await catalogService/.test(service), 'a ligação nunca atrasa o aluno');

  console.log('question_bank_stage1: ok');
})().catch(error => { console.error(error); process.exit(1); });
