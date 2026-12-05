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

  function normalizeState(raw) {
    const catalog = {};
    const assign = {};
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
    Object.entries(raw?.assign || {}).forEach(([materialId, ids]) => {
      const list = [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter(id => catalog[id]);
      if (materialId && list.length) assign[materialId] = list;
    });
    return { catalog, assign };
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
    const next = { catalog: { ...state.catalog, [tagId]: tag }, assign: state.assign };
    return { state: next, tagId, patch: { catalog: { [tagId]: tag } } };
  }

  /** Liga (on=true) ou desliga a tag nas aulas. Devolve { state, patch } com só o que mudou. */
  function setTagOnMaterials(state, tagId, materialIds, on) {
    if (!state.catalog[tagId]) return { state, patch: { assign: {} } };
    const assign = { ...state.assign };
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
    return { state: { catalog: state.catalog, assign }, patch: { assign: patch } };
  }

  function deleteTag(state, tagId) {
    if (!state.catalog[tagId]) return { state, patch: {} };
    const tag = { ...state.catalog[tagId], deleted: true };
    const cleared = setTagOnMaterials(state, tagId, Object.keys(state.assign), false);
    return {
      state: { catalog: { ...state.catalog, [tagId]: tag }, assign: cleared.state.assign },
      patch: { catalog: { [tagId]: tag }, assign: cleared.patch.assign }
    };
  }

  function tagsOf(state, materialId) {
    return (state.assign[String(materialId)] || [])
      .map(id => (state.catalog[id] && !state.catalog[id].deleted ? { id, ...state.catalog[id], hex: colorHex(state.catalog[id].color) } : null))
      .filter(Boolean);
  }

  /** Quantas aulas (que ainda existem) têm cada tag. */
  function countByTag(state, existingIds = null) {
    const exists = existingIds ? new Set([...existingIds].map(String)) : null;
    const counts = {};
    Object.entries(state.assign).forEach(([materialId, ids]) => {
      if (exists && !exists.has(materialId)) return;
      ids.forEach(id => { counts[id] = (counts[id] || 0) + 1; });
    });
    return counts;
  }

  /** Para a janela de marcar: 'on' (todas têm), 'some' (algumas), 'off'. */
  function selectionState(state, tagId, materialIds) {
    const ids = (materialIds || []).map(String);
    const withTag = ids.filter(id => (state.assign[id] || []).includes(tagId)).length;
    return !withTag ? 'off' : withTag === ids.length ? 'on' : 'some';
  }

  function searchTags(state, query) {
    const key = nameKey(query);
    if (!key) return [];
    return activeTags(state).filter(tag => nameKey(tag.name).includes(key));
  }

  return {
    MAX_NAME, PALETTE, cleanName, nameKey, colorHex, normalizeState, activeTags, createTag,
    setTagOnMaterials, deleteTag, tagsOf, countByTag, selectionState, searchTags
  };
});
