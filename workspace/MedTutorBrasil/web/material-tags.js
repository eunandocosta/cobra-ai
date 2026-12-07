(function attachMaterialTags(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MaterialTags = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createMaterialTags() {
  'use strict';

  // Tags que o aluno cria (nome até 12 caracteres + cor) e aplica nas aulas.
  // Estado: { catalog: { tagId: { name, color, createdAt, deleted? } },
  //           assign: { materialId: [tagId, ...] } }
  // Fica num campo do perfil (users/{uid}.material_tags), não no documento
  // da aula: aplicar tag em 20 aulas é uma escrita só.

  const MAX_NAME = 12;
  const PALETTE = [
    { id: 'vermelho', hex: '#C23333', label: 'Vermelho' },
    { id: 'laranja', hex: '#A85200', label: 'Laranja' },
    { id: 'amarelo', hex: '#836700', label: 'Amarelo' },
    { id: 'verde', hex: '#127A4A', label: 'Verde' },
    { id: 'turquesa', hex: '#0B7373', label: 'Turquesa' },
    { id: 'azul', hex: '#2563C9', label: 'Azul' },
    { id: 'roxo', hex: '#7A4FD6', label: 'Roxo' },
    { id: 'cinza', hex: '#5B6575', label: 'Cinza' }
  ];
  const PALETTE_IDS = new Set(PALETTE.map(color => color.id));

  function cleanName(value) {
    return Array.from(String(value || '').replace(/\s+/g, ' ').trim()).slice(0, MAX_NAME).join('');
  }

  function nameKey(value) {
    return cleanName(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  function colorHex(colorId) {
    return (PALETTE.find(color => color.id === colorId) || PALETTE[PALETTE.length - 1]).hex;
  }

  // assign: aula → tags; qassign: questão/cartão → tags (marcação de questões soltas).
  const FIELDS = ['assign', 'qassign'];

  function normalizeState(raw) {
    const catalog = {};
    const assign = {};
    const qassign = {};
    Object.entries(raw?.catalog || {}).forEach(([id, tag]) => {
      const name = cleanName(tag?.name);
      if (!id || !name) return;
      catalog[id] = {
        name,
        color: PALETTE_IDS.has(tag?.color) ? tag.color : 'cinza',
        createdAt: String(tag?.createdAt || ''),
        ...(tag?.deleted ? { deleted: true } : {})
      };
    });
    [[raw?.assign, assign], [raw?.qassign, qassign]].forEach(([source, target]) => {
      Object.entries(source || {}).forEach(([itemId, ids]) => {
        const list = [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter(id => catalog[id]);
        if (itemId && list.length) target[itemId] = list;
      });
    });
    return { catalog, assign, qassign };
  }

  function activeTags(state) {
    return Object.entries(state.catalog)
      .filter(([, tag]) => !tag.deleted)
      .map(([id, tag]) => ({ id, ...tag, hex: colorHex(tag.color) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }

  function findByName(state, name) {
    const key = nameKey(name);
    return Object.entries(state.catalog).find(([, tag]) => nameKey(tag.name) === key) || null;
  }

  /** Cria (ou reaproveita, se o nome já existe) e devolve { state, tagId, patch }. */
  function createTag(state, name, color, { now = new Date().toISOString(), makeId } = {}) {
    const clean = cleanName(name);
    if (!clean) throw new Error('Dê um nome para a tag.');
    const existing = findByName(state, clean);
    // Nome que já existe: só reaproveita (não troca nome nem cor sem querer).
    if (existing && !existing[1].deleted) return { state, tagId: existing[0], patch: { catalog: {} } };
    const tagId = existing ? existing[0] : (makeId ? makeId() : `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
    const tag = { name: clean, color: PALETTE_IDS.has(color) ? color : 'azul', createdAt: existing?.[1]?.createdAt || now };
    const next = { ...state, catalog: { ...state.catalog, [tagId]: tag } };
    return { state: next, tagId, patch: { catalog: { [tagId]: tag } } };
  }

  /** Liga (on=true) ou desliga a tag nas aulas (field 'assign') ou questões ('qassign'). Devolve { state, patch } com só o que mudou. */
  function setTagOnItems(state, tagId, materialIds, on, field = 'assign') {
    if (!state.catalog[tagId]) return { state, patch: { [field]: {} } };
    const assign = { ...(state[field] || {}) };
    const patch = {};
    [...new Set((materialIds || []).map(String).filter(Boolean))].forEach(materialId => {
      const current = assign[materialId] || [];
      const has = current.includes(tagId);
      if (on === has) return;
      const next = on ? [...current, tagId] : current.filter(id => id !== tagId);
      if (next.length) assign[materialId] = next;
      else delete assign[materialId];
      patch[materialId] = next;
    });
    return { state: { ...state, [field]: assign }, patch: { [field]: patch } };
  }

  function setTagOnMaterials(state, tagId, materialIds, on) {
    return setTagOnItems(state, tagId, materialIds, on, 'assign');
  }

  function deleteTag(state, tagId) {
    if (!state.catalog[tagId]) return { state, patch: {} };
    const tag = { ...state.catalog[tagId], deleted: true };
    let next = state;
    const patch = { catalog: { [tagId]: tag } };
    FIELDS.forEach(field => {
      const cleared = setTagOnItems(next, tagId, Object.keys(next[field] || {}), false, field);
      next = cleared.state;
      patch[field] = cleared.patch[field];
    });
    return { state: { ...next, catalog: { ...state.catalog, [tagId]: tag } }, patch };
  }

  function tagsOf(state, materialId, field = 'assign') {
    return ((state[field] || {})[String(materialId)] || [])
      .map(id => (state.catalog[id] && !state.catalog[id].deleted ? { id, ...state.catalog[id], hex: colorHex(state.catalog[id].color) } : null))
      .filter(Boolean);
  }

  /** Quantas aulas (que ainda existem) têm cada tag. */
  function countByTag(state, existingIds = null, field = 'assign') {
    const exists = existingIds ? new Set([...existingIds].map(String)) : null;
    const counts = {};
    Object.entries(state[field] || {}).forEach(([materialId, ids]) => {
      if (exists && !exists.has(materialId)) return;
      ids.forEach(id => { counts[id] = (counts[id] || 0) + 1; });
    });
    return counts;
  }

  /** Para a janela de marcar: 'on' (todas têm), 'some' (algumas), 'off'. */
  function selectionState(state, tagId, materialIds, field = 'assign') {
    const ids = (materialIds || []).map(String);
    const withTag = ids.filter(id => ((state[field] || {})[id] || []).includes(tagId)).length;
    return !withTag ? 'off' : withTag === ids.length ? 'on' : 'some';
  }

  function searchTags(state, query) {
    const key = nameKey(query);
    if (!key) return [];
    return activeTags(state).filter(tag => nameKey(tag.name).includes(key));
  }

  // Firestore: num set(..., { merge: true }) um mapa vazio substitui o campo
  // inteiro. Reaproveitar uma tag mandava { catalog: {} } e apagava o catálogo
  // da conta. Antes de gravar, tira todo mapa vazio (listas vazias ficam: elas
  // são "tirei a última tag desta aula").
  function cloudPatch(patch) {
    const prune = value => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      const out = {};
      Object.entries(value).forEach(([key, inner]) => {
        const next = prune(inner);
        if (next && typeof next === 'object' && !Array.isArray(next) && !Object.keys(next).length) return;
        if (next !== undefined) out[key] = next;
      });
      return out;
    };
    return prune(patch || {});
  }

  /**
   * Junta o que veio da nuvem com a cópia do aparelho, para recuperar o que a
   * gravação com mapa vazio apagou: tags do aparelho que faltam na nuvem voltam
   * (com as marcações delas), e marcações da nuvem cuja tag perdeu o nome viram
   * "Recuperada N". Devolve { state, patch } (patch vazio se nada faltava).
   */
  function recoverState(remoteRaw, localRaw, { now = new Date().toISOString() } = {}) {
    const remote = remoteRaw || {};
    const local = normalizeState(localRaw || {});
    const catalog = {};
    Object.entries(remote.catalog || {}).forEach(([id, tag]) => { if (cleanName(tag?.name)) catalog[id] = tag; });
    const patch = { catalog: {} };
    const usedNames = new Set(Object.values(catalog).map(tag => nameKey(tag.name)));
    Object.entries(local.catalog).forEach(([id, tag]) => {
      if (catalog[id] || usedNames.has(nameKey(tag.name))) return;
      catalog[id] = tag;
      patch.catalog[id] = tag;
      usedNames.add(nameKey(tag.name));
    });
    const lists = {};
    FIELDS.forEach(field => {
      lists[field] = {};
      patch[field] = {};
      Object.entries(remote[field] || {}).forEach(([itemId, ids]) => {
        lists[field][itemId] = [...new Set((Array.isArray(ids) ? ids : []).map(String))];
      });
      Object.entries(local[field] || {}).forEach(([itemId, ids]) => {
        const current = lists[field][itemId] || [];
        const add = ids.filter(id => patch.catalog[id] && !current.includes(id));
        if (!add.length) return;
        lists[field][itemId] = [...current, ...add];
        patch[field][itemId] = lists[field][itemId];
      });
    });
    let n = 0;
    FIELDS.forEach(field => Object.values(lists[field]).forEach(ids => ids.forEach(id => {
      if (catalog[id]) return;
      let name;
      do { n += 1; name = `Recuperada ${n}`; } while (usedNames.has(nameKey(name)));
      usedNames.add(nameKey(name));
      const tag = { name, color: 'cinza', createdAt: now };
      catalog[id] = tag;
      patch.catalog[id] = tag;
    })));
    return { state: normalizeState({ catalog, ...lists }), patch: cloudPatch(patch) };
  }

  return {
    cloudPatch, recoverState,
    MAX_NAME, PALETTE, cleanName, nameKey, colorHex, normalizeState, activeTags, createTag,
    setTagOnMaterials, setTagOnItems, deleteTag, tagsOf, countByTag, selectionState, searchTags
  };
});
