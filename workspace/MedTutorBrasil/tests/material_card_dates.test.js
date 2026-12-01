const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Datas no card de cada aula: criação do arquivo original e envio ao MedTutor.
const appSource = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
function extract(name) {
  const match = appSource.match(new RegExp(`function\\s+${name}\\s*\\(`));
  if (!match) throw new Error(`Função ${name} não encontrada em web/app.js`);
  let depth = 0;
  for (let i = appSource.indexOf('{', match.index); i < appSource.length; i++) {
    if (appSource[i] === '{') depth++;
    else if (appSource[i] === '}' && --depth === 0) return appSource.slice(match.index, i + 1);
  }
  throw new Error(`Função ${name} sem fechamento`);
}
const escapeHtml = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const context = vm.createContext({ Date, Number, String, escapeHtml });
vm.runInContext(['materialUploadTimeFromId', 'formatMaterialCardDate', 'renderMaterialCardDates'].map(extract).join('\n'), context);
const { formatMaterialCardDate, renderMaterialCardDates } = context;

// Data só com dia não volta um dia por causa do fuso.
assert.equal(formatMaterialCardDate('2026-03-12'), '12/03/2026');
assert.equal(formatMaterialCardDate(''), '');
assert.equal(formatMaterialCardDate('não é data'), '');

const full = renderMaterialCardDates({ sourceCreatedAt: '2026-03-12', sourceCreatedAtOrigin: 'metadado do PDF', createdAt: '2026-11-28' });
assert.match(full, /Aula de <b[^>]*>12\/03\/2026<\/b>/);
assert.match(full, /Enviado em <b[^>]*>28\/11\/2026<\/b>/);
assert.match(full, /title="Data de criação do arquivo original \(metadado do PDF\)"/);

// Nomes do Firestore e data de envio tirada do id do upload.
const firestore = renderMaterialCardDates({ id: 'upload-mat-1760000000000-ab12c', data_criacao_arquivo: '2025-08-01' });
assert.match(firestore, /Aula de <b[^>]*>01\/08\/2025<\/b>/);
assert.match(firestore, /Enviado em/);

const undated = renderMaterialCardDates({});
assert.match(undated, /Aula sem data/);
assert.doesNotMatch(undated, /Enviado em/);

console.log('material_card_dates: ok');
