// Marcações de leitura (marca-texto, sublinhado e nota) do Tratado.
//
// Funções puras usadas pelo servidor e pelos testes: validam cada marcação e
// juntam as listas do aparelho e da nuvem. Cada marcação guarda o trecho exato
// com algumas letras antes e depois (como a "citação de texto" do W3C), então
// ela volta ao lugar certo mesmo se o Tratado for gerado de novo.
// Campos extras source, sourceId e page servem ao leitor de PDF.

const MAX_MARKS = 300;
const COLORS = new Set(['y', 'g', 'b', '']);

function clip(value, max) {
  return String(value == null ? '' : value).slice(0, max);
}

function finiteTime(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function sanitizeMark(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = clip(raw.id, 40).trim();
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(id)) return null;
  const updatedAt = finiteTime(raw.updatedAt) || Date.now();
  if (raw.deleted === true) return { id, deleted: true, updatedAt };
  const quote = raw.quote && typeof raw.quote === 'object' ? raw.quote : {};
  const exact = clip(quote.exact, 600);
  if (!exact.trim()) return null;
  const color = COLORS.has(raw.color) ? raw.color : 'y';
  const mark = {
    id,
    color,
    underline: raw.underline === true,
    note: clip(raw.note, 1000),
    quote: { exact, prefix: clip(quote.prefix, 48), suffix: clip(quote.suffix, 48) },
    section: clip(raw.section, 200),
    createdAt: finiteTime(raw.createdAt) || updatedAt,
    updatedAt
  };
  if (!mark.color && !mark.underline) mark.color = 'y';
  if (raw.flashcardId) mark.flashcardId = clip(raw.flashcardId, 128);
  if (raw.source) mark.source = clip(raw.source, 20);
  if (raw.sourceId) mark.sourceId = clip(raw.sourceId, 128);
  if (Number.isInteger(raw.page) && raw.page >= 0 && raw.page <= 100000) mark.page = raw.page;
  return mark;
}

function sanitizeMarks(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    const mark = sanitizeMark(raw);
    if (!mark || seen.has(mark.id)) continue;
    seen.add(mark.id);
    out.push(mark);
  }
  return out;
}

// Junta duas listas pelo id e fica com a versão editada por último. Uma
// remoção é guardada como lápide (deleted) para não voltar de outro aparelho.
function mergeMarks(a, b) {
  const byId = new Map();
  for (const mark of [...sanitizeMarks(a), ...sanitizeMarks(b)]) {
    const current = byId.get(mark.id);
    if (!current || mark.updatedAt > current.updatedAt || (mark.updatedAt === current.updatedAt && mark.deleted && !current.deleted)) {
      byId.set(mark.id, mark);
    }
  }
  const merged = [...byId.values()].sort((x, y) => (x.createdAt || x.updatedAt) - (y.createdAt || y.updatedAt));
  const live = merged.filter(mark => !mark.deleted);
  const tombstones = merged.filter(mark => mark.deleted).sort((x, y) => y.updatedAt - x.updatedAt);
  return [...live.slice(-MAX_MARKS), ...tombstones.slice(0, Math.max(0, MAX_MARKS - Math.min(live.length, MAX_MARKS)))];
}

function validDocId(docId) {
  return typeof docId === 'string' && /^[a-z0-9_-]{4,80}$/.test(docId);
}

module.exports = { MAX_MARKS, sanitizeMark, sanitizeMarks, mergeMarks, validDocId };
