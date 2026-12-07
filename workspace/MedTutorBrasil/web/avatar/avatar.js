/* MedTutor – avatar pixel art modular (estilo "hotel": peças em camadas + cor livre).
   As peças ficam num único atlas (avatar-atlas.png + avatar-atlas.json). Cada peça é
   um mapa de tons (R = tom 1..5 da cor escolhida) ou de códigos (olhos, boca…), ou
   já vem colorida (óculos, estetoscópio, crachá). Este arquivo monta o personagem num
   canvas 64×72 e cuida do editor "Meu personagem". O visual é salvo como um texto curto. */
(function (root) {
  'use strict';

  // ---------- cor (porta exata do gerador em Python) ----------
  function hex(c) { c = String(c || '#000000').replace('#', ''); return [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16) / 255); }
  function rgbToHls(r, g, b) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, l, 0];
    const d = mx - mn, s = l <= 0.5 ? d / (mx + mn) : d / (2 - mx - mn);
    const rc = (mx - r) / d, gc = (mx - g) / d, bc = (mx - b) / d;
    let h = r === mx ? bc - gc : g === mx ? 2 + rc - bc : 4 + gc - rc;
    h = ((h / 6) % 1 + 1) % 1; return [h, l, s];
  }
  function hlsToRgb(h, l, s) {
    if (s === 0) return [l, l, l];
    const m2 = l <= 0.5 ? l * (1 + s) : l + s - l * s, m1 = 2 * l - m2;
    const v = (hh) => { hh = ((hh % 1) + 1) % 1; if (hh < 1 / 6) return m1 + (m2 - m1) * hh * 6; if (hh < 0.5) return m2; if (hh < 2 / 3) return m1 + (m2 - m1) * (2 / 3 - hh) * 6; return m1; };
    return [v(h + 1 / 3), v(h), v(h - 1 / 3)];
  }
  const clamp = (v) => Math.max(0, Math.min(1, v));
  function toward(h, t, a) { const d = ((t - h + 0.5) % 1 + 1) % 1 - 0.5; return ((h + d * a) % 1 + 1) % 1; }
  function tones5(c) {
    const [r, g, b] = hex(c); const [h, l, s] = rgbToHls(r, g, b);
    return [[0.50, 0.06], [0.76, 0.03], [1, 0], [1.25, -0.04], [1.5, -0.07]].map(([lm, ha]) => {
      const hh = toward(h, ha > 0 ? 0.70 : 0.13, Math.abs(ha));
      const ll = lm <= 1 ? l * lm : l + (1 - l) * (lm - 1) * 1.6;
      const ss = Math.min(1, s * (lm < 1 ? 0.85 : 0.95));
      return hlsToRgb(hh, Math.min(1, ll), ss);
    });
  }
  function skinRamp(c) {
    const b = hex(c); const [h, l, s] = rgbToHls(b[0], b[1], b[2]);
    const mk = (hh, ll, ss) => hlsToRgb(((hh % 1) + 1) % 1, clamp(ll), clamp(ss));
    return [mk(h - 0.035, l * 0.66, s), mk(h - 0.02, l * 0.86, s * 1.05), b, mk(h + 0.01, l + (1 - l) * 0.35, s)];
  }

  // ---------- catálogo ----------
  const SKINS = ['#FFD9B8', '#FFC288', '#F0B98F', '#E8A877', '#C98A5B', '#A0663E', '#7A4A2E', '#4E2E1E'];
  const HAIR_COLORS = ['#1A120D', '#3B2A20', '#7A4A2E', '#C2452F', '#F2D16B', '#E8E8F0', '#F47FB0', '#4FC3E8', '#5A3A9A', '#2E9E5B'];
  const EYE_COLORS = ['#3FA7D6', '#2E9E5B', '#8A5A2B', '#3B2A20', '#C060F0', '#E04848', '#F2A33A', '#5A6B7C'];
  const CLOTH_COLORS = ['#5BB8F0', '#2B8FD6', '#53C29B', '#1FA39A', '#E85D5D', '#F2B635', '#8E6CE0', '#F47FB0', '#3B3F4F', '#F5F8FC'];
  const HAIRS = [
    ['rabo', 'Rabo de cavalo'], ['chanel', 'Chanel'], ['coque', 'Coque'], ['liso_longo', 'Liso longo'], ['cacheado_longo', 'Cacheado longo'],
    ['trancas', 'Tranças'], ['black_power', 'Black power'], ['afro_puffs', 'Afro puffs'], ['afro_curto', 'Afro curto'], ['raspado', 'Raspado'], ['longo', 'Longo'], ['franja', 'Franja de lado'],
    ['presilha', 'Presilha'], ['tigela', 'Tigela'], ['espetado', 'Espetado'], ['volumoso', 'Volumoso'], ['curto', 'Curto'], ['', 'Sem cabelo'],
    // Cultura pop: só com moedas (ganhas estudando, nunca vendidas por dinheiro).
    ['anime_espetado', 'Anime espetado', { coins: 120 }], ['maria_chiquinha', 'Maria-chiquinha anime', { coins: 120 }],
    ['topete', 'Topete anos 50', { coins: 80 }], ['moicano', 'Moicano punk', { coins: 100 }], ['viking', 'Viking', { coins: 150 }],
    ['samurai', 'Coque samurai', { coins: 100 }], ['mullet', 'Mullet', { coins: 80 }], ['hime', 'Franja reta (hime)', { coins: 100 }],
    ['cientista', 'Cientista maluco', { coins: 150 }]
  ];
  const BEARDS = [['', 'Sem barba'], ['cavanhaque', 'Cavanhaque'], ['cheia', 'Cheia'], ['bigode', 'Bigode'], ['bigode_cav', 'Bigode e cavanhaque'], ['circular', 'Circular'], ['pinta', 'Só o queixo']];
  const FACES = [['A', 'Rosto 1'], ['B', 'Rosto 2'], ['C', 'Rosto 3'], ['D', 'Rosto 4']];
  const EXPRS = [['normal', 'Normal'], ['feliz', 'Feliz'], ['surpreso', 'Surpreso'], ['bravo', 'Concentrado']];
  const OUTFITS = [['camiseta', 'Camiseta', null], ['pijama', 'Pijama cirúrgico', { level: 3 }], ['jaleco', 'Jaleco', { level: 5 }]];
  // Identidade (rosto, pele, cabelos básicos, barba) é sempre livre. Só peças médicas e enfeites têm desbloqueio.
  const ACCESSORIES = [
    ['badge', 'Crachá', { level: 2 }], ['steth', 'Estetoscópio', { level: 10 }], ['mask', 'Máscara', { level: 15 }],
    ['glasses_A', 'Óculos redondos', null], ['glasses_B', 'Óculos grossos', null], ['glasses_C', 'Óculos finos', null],
    ['cap', 'Gorro estampado', { coins: 80 }]
  ];
  const DEFAULT = { b: 'A', s: '#E8A877', h: 'curto', hc: '#3B2A20', bd: '', e: '#3FA7D6', x: 'normal', o: 'camiseta', oc: '#5BB8F0', a: [] };

  // ---------- texto do visual ----------
  // Ex.: "b-A.s-e8a877.h-rabo-c2452f.e-2e9e5b.x-feliz.o-jaleco-5bb8f0.a-steth+badge"
  const HEXRE = /^[0-9a-f]{6}$/i;
  function cleanHex(v, fb) { v = String(v || '').replace('#', ''); return HEXRE.test(v) ? '#' + v.toUpperCase() : fb; }
  function serialize(f) {
    f = normalize(f);
    const p = [`b-${f.b}`, `s-${f.s.slice(1)}`, `h-${f.h || 'nenhum'}-${f.hc.slice(1)}`, `e-${f.e.slice(1)}`, `x-${f.x}`, `o-${f.o}-${f.oc.slice(1)}`];
    if (f.bd) p.push(`bd-${f.bd}`);
    if (f.a.length) p.push(`a-${f.a.join('+')}`);
    return p.join('.').toLowerCase();
  }
  function parse(str) {
    const f = JSON.parse(JSON.stringify(DEFAULT));
    String(str || '').split('.').forEach(seg => {
      const [k, ...r] = seg.split('-');
      if (k === 'b') f.b = (r[0] || '').toUpperCase();
      else if (k === 's') f.s = cleanHex(r[0], f.s);
      else if (k === 'h') { f.h = r[0] === 'nenhum' ? '' : r[0]; f.hc = cleanHex(r[1], f.hc); }
      else if (k === 'e') f.e = cleanHex(r[0], f.e);
      else if (k === 'x') f.x = r[0];
      else if (k === 'o') { f.o = r[0]; f.oc = cleanHex(r[1], f.oc); }
      else if (k === 'bd') f.bd = r[0];
      else if (k === 'a') f.a = (r.join('-') || '').split('+').map(v => v.replace(/^glasses_([a-c])$/, (m, g) => 'glasses_' + g.toUpperCase()));
    });
    return normalize(f);
  }
  function normalize(f) {
    const d = DEFAULT, o = Object.assign({}, d, f || {});
    if (!FACES.some(([k]) => k === o.b)) o.b = d.b;
    if (!HAIRS.some(([k]) => k === (o.h || ''))) o.h = d.h;
    if (!BEARDS.some(([k]) => k === (o.bd || ''))) o.bd = '';
    if (!EXPRS.some(([k]) => k === o.x)) o.x = d.x;
    if (!OUTFITS.some(([k]) => k === o.o)) o.o = d.o;
    o.s = cleanHex(o.s, d.s); o.hc = cleanHex(o.hc, d.hc); o.e = cleanHex(o.e, d.e); o.oc = cleanHex(o.oc, d.oc);
    const accs = Array.isArray(o.a) ? o.a : [];
    const seen = new Set(); let glasses = false;
    o.a = accs.filter(a => ACCESSORIES.some(([k]) => k === a)).filter(a => {
      if (seen.has(a)) return false; seen.add(a);
      if (a.startsWith('glasses_')) { if (glasses) return false; glasses = true; }
      return true;
    });
    return o;
  }

  // ---------- desbloqueio ----------
  function unlockOf(cat, id) {
    const list = cat === 'o' ? OUTFITS : cat === 'a' ? ACCESSORIES : cat === 'h' ? HAIRS : null;
    const it = list && list.find(([k]) => k === id);
    return (it && it[2]) || null;
  }
  function isUnlocked(rule, ctx) {
    if (!rule) return true;
    if (rule.level) return (ctx.level || 1) >= rule.level;
    if (rule.coins) return ctx.coinsEnabled === true && (ctx.coins || 0) >= rule.coins;
    return true;
  }
  // Mantém só o que o aluno pode usar: peça bloqueada volta para o padrão.
  function enforceUnlocks(f, ctx) {
    f = normalize(f);
    if (!isUnlocked(unlockOf('o', f.o), ctx)) f.o = 'camiseta';
    if (!isUnlocked(unlockOf('h', f.h), ctx)) f.h = DEFAULT.h;
    f.a = f.a.filter(a => isUnlocked(unlockOf('a', a), ctx));
    return f;
  }

  // ---------- atlas ----------
  let atlas = null, atlasPromise = null;
  function base() { const s = document.querySelector('script[src*="/avatar/avatar.js"]'); return s ? s.src.replace(/avatar\.js.*$/, '') : '/avatar/'; }
  function load() {
    if (atlas) return Promise.resolve(atlas);
    if (atlasPromise) return atlasPromise;
    const b = base(), v = (document.querySelector('script[src*="/avatar/avatar.js"]')?.src.match(/\?v=([^&]+)/) || [])[1] || '1';
    atlasPromise = Promise.all([
      fetch(`${b}avatar-atlas.json?v=${v}`).then(r => r.json()),
      new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = `${b}avatar-atlas.png?v=${v}`; })
    ]).then(([meta, img]) => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const data = g.getImageData(0, 0, c.width, c.height).data;
      atlas = { meta, data, W: c.width };
      return atlas;
    }).catch(err => { atlasPromise = null; throw err; });
    return atlasPromise;
  }
  function tile(name) {
    const t = atlas.meta.tiles[name]; if (!t) return null;
    const cols = atlas.meta.cols, x0 = (t.i % cols) * 64, y0 = Math.floor(t.i / cols) * 96;
    return { t, get(x, y) { const o = ((y0 + y) * atlas.W + x0 + x) * 4; return atlas.data.subarray(o, o + 4); } };
  }

  // ---------- montagem ----------
  const W = 64, H = 96, TOP = 24;
  function composeRaw(fig) {
    const f = normalize(fig);
    const out = new Float32Array(W * H * 3), alpha = new Uint8Array(W * H);
    const set = (x, y, c) => { const i = y * W + x; out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2]; alpha[i] = 1; };
    const S = skinRamp(f.s), HT = tones5(f.hc), OT = tones5(f.oc), CT = tones5('#F5F8FC'), MT = tones5('#9FD6EA'), GT = tones5('#25B5A5');
    const ramps = { skin: S, hair: HT, shirt: OT, coat: CT, mask: MT, cap: GT };
    const paintTone = (name, rampOverride, filter) => {
      const tl = tile(name); if (!tl) return;
      const R = rampOverride || ramps[tl.t.s];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const p = tl.get(x, y); if (!p[3]) continue;
        let lv = p[0] - 1; if (filter) lv = filter(x, y, lv); set(x, y, R[Math.max(0, Math.min(R.length - 1, lv))]);
      }
    };
    const paintRGBA = (name) => {
      const tl = tile(name); if (!tl) return;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = tl.get(x, y); if (p[3]) set(x, y, [p[0] / 255, p[1] / 255, p[2] / 255]); }
    };
    const hairName = f.h ? `hair_${f.h}` : null, beardName = f.bd ? `beard_${f.bd}` : null;
    const hairMask = new Uint8Array(W * H);
    [hairName, beardName].forEach(n => { const tl = n && tile(n); if (!tl) return; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (tl.get(x, y)[3]) hairMask[y * W + x] = 1; });
    if (f.h) paintTone(`hairback_${f.h}`);
    paintTone(`head_${f.b}`, S, (x, y, lv) => (y > 0 && hairMask[(y - 1) * W + x] && !hairMask[y * W + x]) ? Math.min(lv, 1) : lv);
    paintTone(`neck_${f.b}`, S);
    // rosto
    const ft = tile(`face_${f.x}`);
    if (ft) {
      const IR = hex(f.e), L = S[0].map(v => v * 0.45), brow = f.h || f.bd ? HT[0] : S[0].map(v => v * 0.6);
      const codes = { 10: L, 11: [1, 1, 1], 12: IR, 13: IR.map(v => v * 0.55), 14: S[1], 15: S[0], 16: S[2], 20: [0.72, 0.30, 0.33], 21: [0.95, 0.55, 0.55], 23: brow };
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const p = ft.get(x, y); if (!p[3]) continue;
        const i = y * W + x;
        if (p[0] === 22) { if (alpha[i]) set(x, y, [0, 1, 2].map(k => out[i * 3 + k] * 0.45 + [1, 0.55, 0.55][k] * 0.55)); continue; }
        if (codes[p[0]]) set(x, y, codes[p[0]]);
      }
    }
    paintTone(`body_${f.b}`, OT);
    if (f.o === 'jaleco') paintTone(`coat_${f.b}`, CT);
    if (f.o === 'pijama') paintTone(`scrubv_${f.b}`, S);
    if (f.a.includes('steth')) paintRGBA('steth');
    if (f.a.includes('badge') && f.o === 'jaleco') paintRGBA('badge');
    if (hairName) paintTone(hairName);
    if (beardName) paintTone(beardName);
    const g = f.a.find(a => a.startsWith('glasses_')); if (g) paintRGBA(g);
    if (f.a.includes('mask')) paintTone('mask');
    if (f.a.includes('cap')) { paintTone('cap'); paintRGBA('cap_dots'); }
    // contorno colorido por fora (cor da peça vizinha, escurecida)
    const ring = new Uint8Array(W * H), rc = new Float32Array(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (alpha[i]) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const sx = x - dx, sy = y - dy; if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
        const j = sy * W + sx; if (!alpha[j]) continue;
        ring[i] = 1; rc[i * 3] = out[j * 3] * 0.35; rc[i * 3 + 1] = out[j * 3 + 1] * 0.35; rc[i * 3 + 2] = out[j * 3 + 2] * 0.35; break;
      }
    }
    for (let i = 0; i < W * H; i++) if (ring[i]) { out[i * 3] = rc[i * 3]; out[i * 3 + 1] = rc[i * 3 + 1]; out[i * 3 + 2] = rc[i * 3 + 2]; alpha[i] = 1; }
    return { out, alpha };
  }
  // Devolve um canvas 64×72 (busto). crop: {x,y,w,h} opcional, em pixels do busto.
  function render(fig, canvas, crop) {
    const { out, alpha } = composeRaw(fig);
    const cr = crop || { x: 0, y: 0, w: W, h: H - TOP };
    const c = canvas || document.createElement('canvas'); c.width = cr.w; c.height = cr.h;
    const g = c.getContext('2d'), img = g.createImageData(cr.w, cr.h);
    for (let y = 0; y < cr.h; y++) for (let x = 0; x < cr.w; x++) {
      const sx = x + cr.x, sy = y + cr.y + TOP, i = sy * W + sx, o = (y * cr.w + x) * 4;
      if (sx < 0 || sx >= W || sy < 0 || sy >= H || !alpha[i]) continue;
      img.data[o] = Math.round(clamp(out[i * 3]) * 255); img.data[o + 1] = Math.round(clamp(out[i * 3 + 1]) * 255); img.data[o + 2] = Math.round(clamp(out[i * 3 + 2]) * 255); img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0); c.classList.add('mt-avatar-canvas');
    return c;
  }

  // ---------- progresso do aluno ----------
  // app.js declara "const MedTutorGamification" no topo: fica no escopo global pelo nome solto, não em window.
  function gamification() {
    try { if (typeof MedTutorGamification !== 'undefined' && MedTutorGamification) return MedTutorGamification; } catch (e) { /* sem app */ }
    return root.MedTutorGamification || null;
  }
  function progress() {
    let level = 1;
    const g = gamification(), st = g && g.state;
    try {
      if (st && root.MedTutorGamificationRules) level = root.MedTutorGamificationRules.getLevel(st.totalXp || 0).level;
      else { const t = document.getElementById('gamificationLevelLabel'); const m = t && t.textContent.match(/(\d+)/); if (m) level = parseInt(m[1], 10); }
    } catch (e) { /* mantém nível 1 */ }
    const coinsEnabled = !!(st && typeof st.coins === 'number');
    return { level, coins: coinsEnabled ? st.coins : 0, coinsEnabled };
  }

  // ---------- salvar ----------
  const KEY = 'medtutor_avatar_v1';
  function getSaved() { try { const s = localStorage.getItem(KEY); return s ? parse(s) : null; } catch (e) { return null; } }
  function currentUid() { try { const u = root.firebase && root.firebase.auth && root.firebase.auth().currentUser; return u ? u.uid : null; } catch (e) { return null; } }
  function save(fig) {
    const str = serialize(fig);
    try { localStorage.setItem(KEY, str); } catch (e) { /* sem espaço: segue só na nuvem */ }
    const uid = currentUid();
    if (uid && root.firebase.firestore) root.firebase.firestore().collection('users').doc(uid).update({ avatar: str, avatarUpdatedAt: Date.now() }).catch(() => {});
    decorateTopbar();
    return str;
  }
  function pullFromCloud() {
    const uid = currentUid(); if (!uid || !root.firebase.firestore) return Promise.resolve(null);
    return root.firebase.firestore().collection('users').doc(uid).get().then(d => {
      const s = d.exists && d.data().avatar; if (!s) return null;
      try { localStorage.setItem(KEY, s); } catch (e) { /* ok */ }
      decorateTopbar(); return parse(s);
    }).catch(() => null);
  }

  // ---------- topo: troca as iniciais pelo rosto ----------
  const FACE_CROP = { x: 12, y: 10, w: 40, h: 40 };
  function decorateTopbar() {
    const fig = getSaved(); if (!fig) return;
    load().then(() => {
      ['topbarUserAvatarInitials', 'dropdownUserAvatar'].forEach(id => {
        const el = document.getElementById(id); if (!el) return;
        el.classList.add('has-pixel-avatar'); el.setAttribute('aria-label', 'Seu personagem');
        el.textContent = ''; el.appendChild(render(fig, null, FACE_CROP));
      });
    }).catch(() => {});
  }
  function watchTopbar() {
    ['topbarUserAvatarInitials', 'dropdownUserAvatar'].forEach(id => {
      const el = document.getElementById(id); if (!el || !root.MutationObserver) return;
      new MutationObserver(() => { if (getSaved() && !el.querySelector('canvas')) decorateTopbar(); }).observe(el, { childList: true, characterData: true, subtree: true });
    });
  }

  // ---------- editor ----------
  const TABS = [['b', 'Rosto'], ['s', 'Pele'], ['h', 'Cabelo'], ['bd', 'Barba'], ['e', 'Olhos'], ['x', 'Expressão'], ['o', 'Roupa'], ['a', 'Acessórios']];
  let state = null;
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function lockLabel(rule, ctx) {
    if (!rule || isUnlocked(rule, ctx)) return '';
    if (rule.level) return `<span class="mt-av-lock">Nível ${rule.level}</span>`;
    return `<span class="mt-av-lock coin">${ctx.coinsEnabled ? rule.coins + ' moedas' : 'Em breve'}</span>`;
  }
  function optionsFor(tab) {
    const f = state.fig;
    const variant = (patch) => Object.assign({}, f, patch);
    switch (tab) {
      case 'b': return FACES.map(([k, n]) => ({ id: k, name: n, fig: variant({ b: k }), on: f.b === k }));
      case 'h': return HAIRS.map(([k, n, r]) => ({ id: k, name: n, rule: r, fig: variant({ h: k }), on: f.h === k }));
      case 'bd': return BEARDS.map(([k, n]) => ({ id: k, name: n, fig: variant({ bd: k }), on: f.bd === k }));
      case 'x': return EXPRS.map(([k, n]) => ({ id: k, name: n, fig: variant({ x: k }), on: f.x === k }));
      case 'o': return OUTFITS.map(([k, n, r]) => ({ id: k, name: n, rule: r, fig: variant({ o: k }), on: f.o === k }));
      case 'a': return ACCESSORIES.map(([k, n, r]) => {
        const has = f.a.includes(k);
        let a = has ? f.a.filter(v => v !== k) : f.a.filter(v => !(k.startsWith('glasses_') && v.startsWith('glasses_'))).concat(k);
        return { id: k, name: n, rule: r, fig: variant({ a: has ? f.a : a }), on: has, toggle: a };
      });
      default: return [];
    }
  }
  function colorsFor(tab) {
    if (tab === 's') return { key: 's', list: SKINS, label: 'Tom de pele' };
    if (tab === 'h' || tab === 'bd') return { key: 'hc', list: HAIR_COLORS, label: 'Cor do cabelo e da barba' };
    if (tab === 'e') return { key: 'e', list: EYE_COLORS, label: 'Cor dos olhos' };
    if (tab === 'o') return { key: 'oc', list: CLOTH_COLORS, label: 'Cor da roupa' };
    return null;
  }
  function draw() {
    const root_ = document.getElementById('mtAvatarEditor'); if (!root_) return;
    const ctx = state.ctx, f = state.fig;
    const stage = root_.querySelector('.mt-av-stage'); stage.textContent = ''; stage.appendChild(render(f));
    root_.querySelectorAll('.mt-av-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === state.tab));
    const grid = root_.querySelector('.mt-av-grid'), colors = root_.querySelector('.mt-av-colors');
    const opts = optionsFor(state.tab);
    grid.parentElement.hidden = !opts.length;
    grid.textContent = '';
    opts.forEach(o => {
      const locked = !isUnlocked(o.rule, ctx);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'mt-av-opt' + (o.on ? ' on' : '') + (locked ? ' locked' : '');
      b.setAttribute('aria-pressed', o.on ? 'true' : 'false'); b.title = o.name;
      b.appendChild(render(enforceUnlocks(o.fig, { level: 99, coinsEnabled: true, coins: 1e9 }), null, state.tab === 'h' ? { x: 3, y: 0, w: 58, h: 58 } : { x: 8, y: 6, w: 48, h: 48 }));
      b.insertAdjacentHTML('beforeend', `<span class="mt-av-optname">${esc(o.name)}</span>${lockLabel(o.rule, ctx)}`);
      b.disabled = locked;
      b.onclick = () => {
        if (state.tab === 'a') f.a = o.toggle; else Object.assign(f, { [state.tab]: o.id });
        state.fig = normalize(f); draw();
      };
      grid.appendChild(b);
    });
    const cs = colorsFor(state.tab);
    colors.hidden = !cs;
    if (cs) {
      colors.querySelector('h3').textContent = cs.label;
      const wrap = colors.querySelector('.mt-av-swatches'); wrap.textContent = '';
      cs.list.forEach(c => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'mt-av-sw' + (f[cs.key] === c ? ' on' : '');
        b.style.background = c; b.setAttribute('aria-label', c); b.onclick = () => { f[cs.key] = c; draw(); };
        wrap.appendChild(b);
      });
      const pick = document.createElement('input'); pick.type = 'color'; pick.className = 'mt-av-pick'; pick.value = f[cs.key].toLowerCase();
      pick.setAttribute('aria-label', 'Outra cor'); pick.oninput = () => { f[cs.key] = cleanHex(pick.value, f[cs.key]); draw(); };
      wrap.appendChild(pick);
    }
    const lvl = root_.querySelector('.mt-av-level'); lvl.textContent = `Nível ${ctx.level}`;
    const next = [...OUTFITS, ...ACCESSORIES].filter(([, , r]) => r && r.level && r.level > ctx.level).sort((a, b) => a[2].level - b[2].level)[0];
    root_.querySelector('.mt-av-next').textContent = next ? `Próxima peça: ${next[1].toLowerCase()} no nível ${next[2].level}` : 'Você já liberou todas as peças de nível.';
  }
  function randomize() {
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const f = state.fig;
    f.b = pick(FACES)[0]; f.s = pick(SKINS); f.h = pick(HAIRS.filter(([k, , r]) => k && isUnlocked(r, state.ctx)))[0]; f.hc = pick(HAIR_COLORS); f.e = pick(EYE_COLORS);
    f.x = pick(EXPRS)[0]; f.bd = Math.random() < 0.25 ? pick(BEARDS.slice(1))[0] : ''; f.oc = pick(CLOTH_COLORS);
    state.fig = enforceUnlocks(f, state.ctx); draw();
  }
  function close() { const el = document.getElementById('mtAvatarEditor'); if (el) el.remove(); document.removeEventListener('keydown', onKey); }
  function onKey(e) { if (e.key === 'Escape') close(); }
  function openEditor() {
    close();
    const ctx = progress();
    state = { ctx, tab: 'h', fig: enforceUnlocks(getSaved() || DEFAULT, ctx) };
    const el = document.createElement('div');
    el.id = 'mtAvatarEditor'; el.className = 'mt-av-overlay'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Meu personagem');
    el.innerHTML = `
      <div class="mt-av-panel">
        <header class="mt-av-head"><strong>Meu personagem</strong><span class="mt-av-level"></span>
          <button type="button" class="mt-av-x" aria-label="Fechar"><span class="material-symbol-font" aria-hidden="true">close</span></button></header>
        <div class="mt-av-body">
          <section class="mt-av-preview"><div class="mt-av-stage"></div><p class="mt-av-next"></p>
            <div class="mt-av-actions"><button type="button" class="mt-av-btn sec" data-act="rand">Aleatório</button><button type="button" class="mt-av-btn pri" data-act="save">Salvar</button></div></section>
          <section class="mt-av-edit">
            <nav class="mt-av-tabs">${TABS.map(([k, n]) => `<button type="button" class="mt-av-tab" data-tab="${k}">${n}</button>`).join('')}</nav>
            <div><h3>Modelo</h3><div class="mt-av-grid"></div></div>
            <div class="mt-av-colors"><h3></h3><div class="mt-av-swatches"></div></div>
            <p class="mt-av-note">Rosto, pele, cabelos básicos e barba são sempre livres. Peças médicas abrem ao subir de nível. Cabelos de cultura pop e outras peças especiais custam moedas, que só se ganham estudando e nunca são vendidas.</p>
          </section>
        </div>
      </div>`;
    el.addEventListener('click', (e) => { if (e.target === el) close(); });
    el.querySelector('.mt-av-x').onclick = close;
    el.querySelectorAll('.mt-av-tab').forEach(b => { b.onclick = () => { state.tab = b.dataset.tab; draw(); }; });
    el.querySelector('[data-act="rand"]').onclick = randomize;
    el.querySelector('[data-act="save"]').onclick = () => { save(state.fig); close(); if (root.showToast) try { root.showToast('Personagem salvo.'); } catch (e) { /* ok */ } };
    document.body.appendChild(el); document.addEventListener('keydown', onKey);
    const stage = el.querySelector('.mt-av-stage'); stage.textContent = 'Carregando…';
    load().then(draw).catch(() => { stage.textContent = 'Não consegui carregar as peças. Verifique a conexão e tente de novo.'; });
  }

  const api = { load, render, parse, serialize, normalize, enforceUnlocks, isUnlocked, unlockOf, tones5, skinRamp, getSaved, save, pullFromCloud, openEditor, closeEditor: close, DEFAULT,
    catalog: { SKINS, HAIR_COLORS, EYE_COLORS, CLOTH_COLORS, HAIRS, BEARDS, FACES, EXPRS, OUTFITS, ACCESSORIES } };
  root.MedTutorAvatar = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document !== 'undefined') {
    const boot = () => { watchTopbar(); decorateTopbar(); setTimeout(() => { if (!getSaved()) pullFromCloud(); }, 4000); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
