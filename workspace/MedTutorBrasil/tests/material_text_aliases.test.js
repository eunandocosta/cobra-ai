const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const v8 = require('node:v8');

// O IndexedDB guarda cópias separadas de cada campo de texto. As aulas são
// gravadas com o texto uma vez só e voltam idênticas na leitura.
const appSource = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
const start = appSource.indexOf('    const MEDTUTOR_MATERIAL_TEXT_FIELDS');
const end = appSource.indexOf('    const MedTutorLocalDB = {');
assert.ok(start > 0 && end > start, 'funções de texto único ficam antes do banco local');
const ctx = vm.createContext({});
vm.runInContext(appSource.slice(start, end) + '\nthis.pack = packMaterialTextAliases; this.unpack = unpackMaterialTextAliases;', ctx);

// Simula o IndexedDB (mesmo clone estruturado do navegador).
const throughIndexedDB = value => v8.deserialize(v8.serialize(value));

const text = '# Hemostasia\n\nPlaquetas, fibrina e cascata. '.repeat(2000);
const full = {
  id: 'm1', name: 'Hemostasia', subject: 'Hematologia',
  material_md: text, markdownText: text, conteudo_md: text, text,
  clinicalImages: [{ imageUrl: 'https://x/a.jpg' }], relatorio_academico: { conteudo_md: 'rel' }
};
const partial = { id: 'm2', markdownText: 'Aula curta', text: 'Aula curta', conteudo_md: 'outro texto' };
const onlyOne = { id: 'm3', markdownText: 'só um campo' };
const empty = { id: 'm4', markdownText: '', material_md: '', text: '' };
// Objetos criados dentro do contexto do app, como no navegador.
const inApp = value => vm.runInContext('JSON.parse', ctx)(JSON.stringify(value));
const list = inApp([full, partial, onlyOne, empty, null, 'texto solto', 7]);
const snapshot = JSON.parse(JSON.stringify(list));

const packed = ctx.pack(list);
assert.deepEqual(JSON.parse(JSON.stringify(list)), snapshot, 'a lista do app não é alterada ao gravar');
assert.ok(list[0].material_md === text, 'o objeto em uso continua com todos os campos');
assert.ok(packed !== list, 'grava uma cópia quando há texto repetido');
const packedBytes = v8.serialize(packed).length;
const oldBytes = v8.serialize(list).length;
assert.ok(packedBytes < oldBytes * 0.3, `grava menos da metade (${packedBytes} × ${oldBytes} bytes)`);

const back = ctx.unpack(throughIndexedDB(packed));
assert.deepEqual(back, throughIndexedDB(list), 'a leitura devolve exatamente o que foi gravado');
assert.deepEqual([...Object.keys(back[0])], Object.keys(full), 'a ordem dos campos não muda');
assert.equal(back[0].conteudo_md, text);
assert.equal(back[1].conteudo_md, 'outro texto', 'campo com texto diferente fica como está');
assert.equal(back[1].text, 'Aula curta');
assert.ok(!('__mtTextAliases' in back[0]), 'marca interna não aparece no app');

// Dados gravados pela versão anterior (sem marca) são lidos como antes.
const legacy = throughIndexedDB(list);
assert.deepEqual(ctx.unpack(legacy), throughIndexedDB(list), 'cache antigo continua igual');

// Lista sem repetição: grava a mesma lista, sem copiar.
const plain = inApp([onlyOne, partial]);
assert.equal(ctx.pack(plain).length, 2);
const noDup = inApp([{ id: 'a', markdownText: 'x' }]);
assert.ok(ctx.pack(noDup) === noDup, 'sem texto repetido grava a lista original');

// Outros formatos guardados na mesma tabela (cache de revisão) não mudam.
const reviewCache = inApp({ m1: { markdownText: text, text } });
assert.ok(ctx.pack(reviewCache) === reviewCache, 'cache de revisão é gravado como antes');
assert.ok(ctx.unpack(reviewCache) === reviewCache);
assert.equal(ctx.pack(null), null);
assert.equal(ctx.unpack(null), null);

// Objeto que já tinha a chave interna (improvável) não é mexido.
const odd = inApp([{ id: 'z', __mtTextAliases: 1, markdownText: 'a', text: 'a' }]);
assert.ok(ctx.pack(odd) === odd, 'chave interna já existente não é mexida');

// O banco local usa as funções só na tabela de aulas.
assert.match(appSource, /const stored = storeName === 'materials' \? packMaterialTextAliases\(data\) : data;/);
assert.match(appSource, /resolve\(storeName === 'materials' \? unpackMaterialTextAliases\(data\) : data\);/);
assert.match(appSource, /storeName === 'materials' \? unpackMaterialTextAliases\(r\.data\) : r\.data/);

console.log('material_text_aliases ok');
