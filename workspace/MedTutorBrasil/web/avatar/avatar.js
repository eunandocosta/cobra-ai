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
  // Loja: tudo que não é identidade custa moedas (ganhas estudando, nunca vendidas por dinheiro).
  // Camadas: nomes de peças do atlas; "{b}" vira o rosto escolhido (roupas acompanham o corpo).
  const $ = (coins) => ({ coins });
  const OUTFITS = [
    ['camiseta', 'Camiseta simples', null, [], 'shirt'],
    ['pijama', 'Pijama cirúrgico', $(100), ['scrubv_{b}'], 'shirt'],
    ['jaleco', 'Jaleco', $(120), ['coat_{b}'], '#F5F8FC'],
    ['moletom', 'Moletom', $(150), ['o_hoodie_hood_{b}', 'o_hoodie_pocket_{b}', 'o_hoodie_cord_{b}'], 'shirt'],
    ['futebol', 'Uniforme de futebol', $(150), ['o_soccer_collar_{b}', 'o_soccer_stripe_{b}', 'o_soccer_num_{b}'], 'shirt'],
    ['quimono', 'Quimono', $(150), ['o_kimono_{b}', 'o_kimono_skin_{b}'], '#F3EFE6'],
    ['couro', 'Jaqueta de couro', $(180), ['o_leather_{b}'], '#26262C'],
    ['terno', 'Terno', $(200), ['o_suit_jacket_{b}', 'o_suit_shirt_{b}', 'o_suit_tie_{b}'], '#2B2F3A'],
    ['armadura', 'Armadura', $(250), ['o_armor_{b}', 'o_armor_pad_{b}', 'o_armor_trim_{b}'], '#9AA4B2'],
    ['rei', 'Manto de rei', $(300), ['o_king_robe_{b}', 'o_king_fur_{b}', 'o_king_spots_{b}', 'o_king_chain_{b}'], '#B3261E']
  ];
  const NECK = [['badge', 'Crachá', $(40), ['badge']], ['steth', 'Estetoscópio', $(100), ['steth']]];
  const HATS = [
    ['', 'Nenhum', null, []], ['gorro', 'Gorro cirúrgico', $(80), ['cap', 'cap_dots']], ['bone', 'Boné', $(80), ['h_cap', 'h_cap_brim']],
    ['fone', 'Fone de ouvido', $(120), ['h_phones_band', 'h_phones_cups']], ['cauboi', 'Chapéu de caubói', $(150), ['h_cowboy']],
    ['cartola', 'Cartola', $(200), ['h_tophat', 'h_tophat_band']], ['bruxo', 'Chapéu de bruxo', $(200), ['h_wizard', 'h_wizard_stars']],
    ['viking', 'Capacete viking', $(250), ['h_viking_horns', 'h_viking', 'h_viking_rim']], ['coroa', 'Coroa', $(300), ['h_crown', 'h_crown_gems']]
  ];
  const EYEWEAR = [
    ['', 'Nenhum', null, []], ['glasses_A', 'Óculos redondos', $(60), ['glasses_A']], ['glasses_B', 'Óculos grossos', $(60), ['glasses_B']], ['glasses_C', 'Óculos finos', $(60), ['glasses_C']],
    ['3d', 'Óculos 3D', $(80), ['e_3d', 'e_3d_lens']], ['epi', 'Óculos de proteção', $(80), ['e_goggles_strap', 'e_goggles', 'e_goggles_lens']],
    ['escuros', 'Óculos escuros', $(100), ['e_shades']], ['tapa', 'Tapa-olho pirata', $(120), ['e_patch']], ['monoculo', 'Monóculo', $(150), ['e_monocle', 'e_monocle_chain']]
  ];
  const MOUTH = [
    ['', 'Nenhuma', null, []], ['mask', 'Máscara cirúrgica', $(60), ['mask']], ['n95', 'Máscara N95', $(80), ['m_n95']],
    ['bandana', 'Bandana', $(100), ['m_bandana']], ['pirulito', 'Pirulito', $(60), ['m_lollipop_stick', 'm_lollipop']]
  ];
  const HAND_L = [
    ['', 'Nenhum', null, []], ['paz', 'Paz', $(50), ['hl_paz_sleeve', 'hl_paz_skin']], ['joinha', 'Joinha', $(50), ['hl_joinha_sleeve', 'hl_joinha_skin']],
    ['aceno', 'Aceno', $(50), ['hl_aceno_sleeve', 'hl_aceno_skin']], ['punho', 'Punho', $(50), ['hl_punho_sleeve', 'hl_punho_skin']],
    ['ok', 'Tudo certo', $(60), ['hl_ok_sleeve', 'hl_ok_skin']], ['hangloose', 'Hang loose', $(80), ['hl_hangloose_sleeve', 'hl_hangloose_skin']]
  ];
  const GRIP = ['hr_grip_sleeve', 'hr_grip_skin'], PALM = ['hr_palm_sleeve', 'hr_palm_skin'];
  const HAND_R = [
    ['', 'Nenhum', null, []], ['cafe', 'Café', $(60), ['hr_mug', 'hr_mug_coffee', 'hr_mug_steam', ...GRIP]], ['livro', 'Livro de medicina', $(80), ['hr_book', 'hr_book_pages', 'hr_book_cross', ...GRIP]],
    ['bola', 'Bola de futebol', $(120), [...PALM, 'hr_ball', 'hr_ball_patches']], ['taco', 'Taco', $(120), ['hr_bat', ...GRIP]],
    ['cajado', 'Cajado mágico', $(200), ['hr_wand_staff', 'hr_wand_orb', ...GRIP]],
    ['asclepio', 'Bastão de Asclépio', $(250), ['hr_asclepius_staff', 'hr_asclepius_snake', 'hr_asclepius_eye', ...GRIP]]
  ];
  // espaço de cada peça no visual: chave curta -> lista
  const SLOTS = { o: OUTFITS, hd: HATS, ey: EYEWEAR, mo: MOUTH, hl: HAND_L, hr: HAND_R };
  const DEFAULT = { b: 'A', s: '#E8A877', h: 'curto', hc: '#3B2A20', bd: '', e: '#3FA7D6', x: 'normal', o: 'camiseta', oc: '#5BB8F0', n: [], hd: '', ey: '', mo: '', hl: '', hr: '' };
  const find = (list, id) => list.find(([k]) => k === id);

  // ---------- texto do visual ----------
  // Ex.: "b-a.s-e8a877.h-rabo-c2452f.e-2e9e5b.x-feliz.o-jaleco-5bb8f0.n-steth+badge.hd-coroa.hr-asclepio"
  const HEXRE = /^[0-9a-f]{6}$/i;
  function cleanHex(v, fb) { v = String(v || '').replace('#', ''); return HEXRE.test(v) ? '#' + v.toUpperCase() : fb; }
  function serialize(f) {
    f = normalize(f);
    const p = [`b-${f.b}`, `s-${f.s.slice(1)}`, `h-${f.h || 'nenhum'}-${f.hc.slice(1)}`, `e-${f.e.slice(1)}`, `x-${f.x}`, `o-${f.o}-${f.oc.slice(1)}`];
    if (f.bd) p.push(`bd-${f.bd}`);
    if (f.n.length) p.push(`n-${f.n.join('+')}`);
    ['hd', 'ey', 'mo', 'hl', 'hr'].forEach(k => { if (f[k]) p.push(`${k}-${f[k]}`); });
    return p.join('.').toLowerCase();
  }
  const fixCase = (v) => String(v || '').replace(/^glasses_([a-c])$/, (m, g) => 'glasses_' + g.toUpperCase());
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
      else if (k === 'n') f.n = r.join('-').split('+');
      else if (['hd', 'ey', 'mo', 'hl', 'hr'].includes(k)) f[k] = fixCase(r.join('-'));
      else if (k === 'a') (r.join('-') || '').split('+').map(fixCase).forEach(a => {   // formato antigo
        if (a === 'mask') f.mo = 'mask'; else if (a === 'cap') f.hd = 'gorro'; else if (a.startsWith('glasses_')) f.ey = a; else if (a === 'steth' || a === 'badge') f.n.push(a);
      });
    });
    return normalize(f);
  }
  function normalize(f) {
    const d = DEFAULT, o = Object.assign({}, d, f || {});
    if (!FACES.some(([k]) => k === o.b)) o.b = d.b;
    if (!HAIRS.some(([k]) => k === (o.h || ''))) o.h = d.h;
    if (!BEARDS.some(([k]) => k === (o.bd || ''))) o.bd = '';
    if (!EXPRS.some(([k]) => k === o.x)) o.x = d.x;
    Object.keys(SLOTS).forEach(k => { if (!find(SLOTS[k], o[k] || '')) o[k] = d[k]; });
    o.s = cleanHex(o.s, d.s); o.hc = cleanHex(o.hc, d.hc); o.e = cleanHex(o.e, d.e); o.oc = cleanHex(o.oc, d.oc);
    o.n = [...new Set(Array.isArray(o.n) ? o.n : [])].filter(a => find(NECK, a));
    return o;
  }

  // ---------- desbloqueio ----------
  function unlockOf(cat, id) {
    const list = cat === 'h' ? HAIRS : cat === 'n' ? NECK : SLOTS[cat];
    const it = list && find(list, id);
    return (it && it[2]) || null;
  }
  // Peça da loja só vale depois de comprada (ctx.owned guarda "cat:id").
  function isUnlocked(rule, ctx, key) {
    if (!rule || (ctx && ctx.all)) return true;
    if (rule.level) return (ctx.level || 1) >= rule.level;
    if (rule.coins) return !!(key && ctx && ctx.owned && ctx.owned.has(key));
    return true;
  }
  const keyOf = (cat, id) => `${cat}:${id}`;
  function itemInfo(key) {
    const [cat, id] = String(key || '').split(':');
    const list = cat === 'h' ? HAIRS : cat === 'n' ? NECK : SLOTS[cat];
    const it = list && find(list, id);
    return it ? { key, cat, id, name: it[1], rule: it[2] || null, price: (it[2] && it[2].coins) || 0 } : null;
  }
  // Mantém só o que o aluno pode usar: peça bloqueada volta para o padrão.
  function enforceUnlocks(f, ctx) {
    f = normalize(f);
    Object.keys(SLOTS).forEach(k => { if (!isUnlocked(unlockOf(k, f[k]), ctx, keyOf(k, f[k]))) f[k] = DEFAULT[k]; });
    if (!isUnlocked(unlockOf('h', f.h), ctx, keyOf('h', f.h))) f.h = DEFAULT.h;
    f.n = f.n.filter(a => isUnlocked(unlockOf('n', a), ctx, keyOf('n', a)));
    return f;
  }
  // Peças da loja que o visual usa e ainda não são do aluno (provando).
  function unownedIn(f, ctx) {
    const out = [];
    Object.keys(SLOTS).forEach(k => { if (!isUnlocked(unlockOf(k, f[k]), ctx, keyOf(k, f[k]))) out.push(keyOf(k, f[k])); });
    if (!isUnlocked(unlockOf('h', f.h), ctx, keyOf('h', f.h))) out.push(keyOf('h', f.h));
    f.n.forEach(a => { if (!isUnlocked(unlockOf('n', a), ctx, keyOf('n', a))) out.push(keyOf('n', a)); });
    return out;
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
    const outfit = find(OUTFITS, f.o);
    const ramps = { skin: S, hair: HT, shirt: OT, coat: CT, mask: MT, cap: GT };
    ramps.sleeve = outfit[4] === 'shirt' ? OT : tones5(outfit[4]);
    const rampOf = (slot) => ramps[slot] || (ramps[slot] = String(slot).startsWith('#') ? tones5(slot) : OT);
    const paintTone = (name, rampOverride, filter) => {
      const tl = tile(name); if (!tl) return;
      const R = rampOverride || rampOf(tl.t.s);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const p = tl.get(x, y); if (!p[3]) continue;
        let lv = p[0] - 1; if (filter) lv = filter(x, y, lv); set(x, y, R[Math.max(0, Math.min(R.length - 1, lv))]);
      }
    };
    const paintRGBA = (name) => {
      const tl = tile(name); if (!tl) return;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const p = tl.get(x, y); if (!p[3]) continue;
        const a = p[3] / 255, i = y * W + x, c = [p[0] / 255, p[1] / 255, p[2] / 255];
        set(x, y, alpha[i] && a < 1 ? [0, 1, 2].map(k => out[i * 3 + k] * (1 - a) + c[k] * a) : c);
      }
    };
    const paint = (name) => { const tl = tile(name.replace('{b}', f.b)); if (!tl) return; if (tl.t.k === 'rgba') paintRGBA(name.replace('{b}', f.b)); else paintTone(name.replace('{b}', f.b)); };
    const layers = (list, id) => { const it = find(list, id); if (it) it[3].forEach(paint); };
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
    outfit[3].forEach(n => paint(n === 'scrubv_{b}' ? n : n));
    f.n.forEach(k => { if (k === 'badge' && !['jaleco', 'terno', 'couro'].includes(f.o)) return; layers(NECK, k); });
    if (hairName) paintTone(hairName);
    if (beardName) paintTone(beardName);
    layers(EYEWEAR, f.ey);
    layers(MOUTH, f.mo);
    layers(HATS, f.hd);
    layers(HAND_R, f.hr);
    layers(HAND_L, f.hl);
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
      if (st && root.MedTutorGamificationRules) level = root.MedTutorGamificationRules.getLevel(st).level;
      else { const t = document.getElementById('gamificationLevelLabel'); const m = t && t.textContent.match(/(\d+)/); if (m) level = parseInt(m[1], 10); }
    } catch (e) { /* mantém nível 1 */ }
    const rules = root.MedTutorGamificationRules;
    const coinsEnabled = !!(st && g && typeof g.purchase === 'function' && rules && typeof rules.coinBalance === 'function');
    const owned = new Set(coinsEnabled ? Object.keys(st.purchases || {}) : []);
    const wish = coinsEnabled && st.wish && st.wish.item !== 'x:nenhum' && !owned.has(st.wish.item) ? st.wish.item : '';
    return { level, coins: coinsEnabled ? rules.coinBalance(st) : 0, coinsEnabled, owned, wish };
  }

  // ---------- salvar ----------
  const KEY = 'medtutor_avatar_v1';
  // Dono da cópia do aparelho: num aparelho dividido, o personagem de outra conta não vale.
  const OWNER_KEY = 'medtutor_avatar_owner_v1';
  function localOwner() { try { return localStorage.getItem(OWNER_KEY) || ''; } catch (e) { return ''; } }
  function currentUid() { try { const u = root.firebase && root.firebase.auth && root.firebase.auth().currentUser; return u ? u.uid : null; } catch (e) { return null; } }
  function getSaved() {
    try {
      const s = localStorage.getItem(KEY); if (!s) return null;
      const owner = localOwner(), uid = currentUid();
      if (owner && uid && owner !== uid) return null;
      return parse(s);
    } catch (e) { return null; }
  }
  function keepLocal(str, uid) {
    try { localStorage.setItem(KEY, str); if (uid) localStorage.setItem(OWNER_KEY, uid); } catch (e) { /* sem espaço: segue só na nuvem */ }
  }
  // Regra do Fernando: o que vale entre aparelhos fica na nuvem. set+merge cria o campo
  // mesmo se o documento do aluno ainda não existir (update falhava calado).
  function save(fig) {
    const str = serialize(fig), uid = currentUid();
    keepLocal(str, uid);
    let cloud = Promise.resolve(false);
    if (uid && root.firebase.firestore) {
      cloud = root.firebase.firestore().collection('users').doc(uid)
        .set({ avatar: str, avatarUpdatedAt: Date.now() }, { merge: true }).then(() => true).catch(() => false);
    }
    decorateTopbar();
    save.lastCloud = cloud;
    return str;
  }
  function pullFromCloud() {
    const uid = currentUid(); if (!uid || !root.firebase.firestore) return Promise.resolve(null);
    return root.firebase.firestore().collection('users').doc(uid).get().then(d => {
      const s = d.exists && d.data().avatar; if (!s) return null;
      keepLocal(s, uid);
      decorateTopbar(); return parse(s);
    }).catch(() => null);
  }

  // ---------- personagem obrigatório (Fernando, 2026-12-10) ----------
  // Todo aluno sem personagem cria um antes de estudar. Decide pelo que está na nuvem:
  //  'cloud'  = já tem na nuvem (só traz para o aparelho);
  //  'upload' = criou neste aparelho e a nuvem não recebeu (sobe, sem pedir de novo);
  //  'create' = não tem em lugar nenhum (abre o editor obrigatório);
  //  'skip'   = não deu para ler a nuvem (sem rede): não trava o app, tenta no próximo login.
  function firstRunDecision(o) {
    if (!o || !o.uid || o.cloudError) return 'skip';
    if (o.cloud) return 'cloud';
    if (o.local && (!o.owner || o.owner === o.uid)) return 'upload';
    return 'create';
  }
  let ensuring = null;
  function ensureCreated(uid) {
    uid = uid || currentUid();
    if (!uid || !root.firebase || !root.firebase.firestore) return Promise.resolve('skip');
    if (ensuring && ensuring.uid === uid) return ensuring.promise;
    const promise = root.firebase.firestore().collection('users').doc(uid).get({ source: 'server' })
      .then(d => ({ cloud: (d.exists && d.data().avatar) || '' }), () => ({ cloudError: true }))
      .then(r => {
        let local = ''; try { local = localStorage.getItem(KEY) || ''; } catch (e) { /* ok */ }
        const decision = firstRunDecision({ uid, cloud: r.cloud, cloudError: r.cloudError, local, owner: localOwner() });
        if (decision === 'cloud') { keepLocal(r.cloud, uid); decorateTopbar(); }
        else if (decision === 'upload') save(parse(local));
        else if (decision === 'create') {
          try { localStorage.removeItem(KEY); localStorage.removeItem(OWNER_KEY); } catch (e) { /* ok */ }
          openEditor({ required: true });
        }
        return decision;
      });
    ensuring = { uid, promise };
    promise.then(() => { ensuring = null; });
    return promise;
  }

  // ---------- rosto no lugar das iniciais (topo, perfil e molduras) ----------
  // Onde há moldura, o rosto entra no miolo (.profile-frame-initials) e o anel
  // fica. "self" = o próprio elemento pode receber o rosto quando não há miolo.
  const FACE_CROP = { x: 12, y: 10, w: 40, h: 40 };
  const FACE_HOSTS = [
    ['topbarUserAvatarInitials', true], ['dropdownUserAvatar', true], ['sidebarProfileAvatar', true],
    ['gamificationProfileAvatar', true], ['gamificationCollectionEquipped', false], ['gamificationFrameGrid', false]
  ];
  let faceCache = null;
  function faceCanvas(fig) {
    const key = serialize(fig);
    if (!faceCache || faceCache.key !== key) faceCache = { key, canvas: render(fig, null, FACE_CROP) };
    const c = document.createElement('canvas'); c.width = FACE_CROP.w; c.height = FACE_CROP.h;
    c.getContext('2d').drawImage(faceCache.canvas, 0, 0); c.classList.add('mt-avatar-canvas');
    return c;
  }
  function faceSlots(el, self) {
    const inner = Array.from(el.querySelectorAll('.profile-frame-initials'));
    if (inner.length) return inner;
    return self ? [el] : [];
  }
  function decorateTopbar() {
    const fig = getSaved(); if (!fig) return;
    load().then(() => {
      FACE_HOSTS.forEach(([id, self]) => {
        const el = document.getElementById(id); if (!el) return;
        faceSlots(el, self).forEach(slot => {
          if (slot.querySelector('canvas')) return;
          slot.classList.add('has-pixel-avatar'); slot.setAttribute('aria-label', 'Seu personagem');
          slot.textContent = ''; slot.appendChild(faceCanvas(fig));
        });
        if (el.classList.contains('has-pixel-avatar') && !faceSlots(el, self).includes(el)) el.classList.remove('has-pixel-avatar');
      });
    }).catch(() => {});
  }
  function watchTopbar() {
    if (!root.MutationObserver) return;
    let queued = false;
    const check = () => { queued = false; decorateTopbar(); };
    FACE_HOSTS.forEach(([id, self]) => {
      const el = document.getElementById(id); if (!el) return;
      new MutationObserver(() => {
        if (queued || !getSaved()) return;
        if (faceSlots(el, self).some(slot => !slot.querySelector('canvas'))) { queued = true; requestAnimationFrame(check); }
      }).observe(el, { childList: true, characterData: true, subtree: true });
    });
  }

  // ---------- editor ----------
  const TABS = [['b', 'Rosto'], ['s', 'Pele'], ['h', 'Cabelo'], ['bd', 'Barba'], ['e', 'Olhos'], ['x', 'Expressão'], ['o', 'Roupa'], ['hd', 'Chapéu'], ['ey', 'Óculos'], ['mo', 'Boca'], ['n', 'Pescoço'], ['hl', 'Mão esquerda'], ['hr', 'Mão direita']];
  const THUMB = { h: { x: 3, y: 0, w: 58, h: 58 }, hd: { x: 3, y: 0, w: 58, h: 58 }, o: { x: 0, y: 8, w: 64, h: 64 }, n: { x: 8, y: 24, w: 48, h: 48 }, hl: { x: 0, y: 8, w: 64, h: 64 }, hr: { x: 0, y: 8, w: 64, h: 64 }, ey: { x: 12, y: 22, w: 40, h: 40 }, mo: { x: 12, y: 30, w: 40, h: 40 }, _: { x: 8, y: 6, w: 48, h: 48 } };
  const FREE_TABS = ['b', 's', 'h', 'bd', 'e', 'x', 'o'];
  let state = null;
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function lockLabel(rule, ctx, key) {
    if (!rule || isUnlocked(rule, ctx, key)) return '';
    if (rule.level) return `<span class="mt-av-lock">Nível ${rule.level}</span>`;
    if (!ctx.coinsEnabled) return '<span class="mt-av-lock coin">Em breve</span>';
    return `<span class="mt-av-lock coin${ctx.wish === key ? ' wish' : ''}">${ctx.wish === key ? '❤ ' : ''}<i class="mt-av-coin" aria-hidden="true"></i>${rule.coins}</span>`;
  }
  // Na primeira vez só aparecem as peças livres: a loja fica para depois, com as moedas dos acertos.
  function optionsFor(tab) {
    const all = optionsForAll(tab);
    return state.required ? all.filter(o => !o.rule) : all;
  }
  function tabsFor(required) { return required ? TABS.filter(([k]) => FREE_TABS.includes(k)) : TABS; }
  function optionsForAll(tab) {
    const f = state.fig;
    const variant = (patch) => Object.assign({}, f, patch);
    switch (tab) {
      case 'b': return FACES.map(([k, n]) => ({ id: k, name: n, fig: variant({ b: k }), on: f.b === k }));
      case 'h': return HAIRS.map(([k, n, r]) => ({ id: k, key: keyOf('h', k), name: n, rule: r, fig: variant({ h: k }), on: f.h === k }));
      case 'bd': return BEARDS.map(([k, n]) => ({ id: k, name: n, fig: variant({ bd: k }), on: f.bd === k }));
      case 'x': return EXPRS.map(([k, n]) => ({ id: k, name: n, fig: variant({ x: k }), on: f.x === k }));
      case 'n': return NECK.map(([k, n, r]) => {
        const has = f.n.includes(k), next = has ? f.n.filter(v => v !== k) : f.n.concat(k);
        return { id: k, key: keyOf('n', k), name: n, rule: r, fig: variant({ n: has ? f.n : next }), on: has, toggle: next };
      });
      case 'o': case 'hd': case 'ey': case 'mo': case 'hl': case 'hr':
        return SLOTS[tab].map(([k, n, r]) => ({ id: k, key: keyOf(tab, k), name: n, rule: r, fig: variant({ [tab]: k }), on: f[tab] === k }));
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
      const locked = !isUnlocked(o.rule, ctx, o.key);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'mt-av-opt' + (o.on ? ' on' : '') + (locked ? ' locked' : '');
      b.setAttribute('aria-pressed', o.on ? 'true' : 'false'); b.title = o.name;
      b.appendChild(render(enforceUnlocks(o.fig, { all: true }), null, THUMB[state.tab] || THUMB._));
      b.insertAdjacentHTML('beforeend', `<span class="mt-av-optname">${esc(o.name)}</span>${lockLabel(o.rule, ctx, o.key)}`);
      // Sem moedas no app a loja fica fechada; com moedas, peça não comprada dá para provar.
      b.disabled = locked && !ctx.coinsEnabled;
      b.onclick = () => {
        if (state.tab === 'n') f.n = o.toggle; else Object.assign(f, { [state.tab]: o.id });
        state.fig = normalize(f);
        if (locked) state.focus = o.key;
        draw();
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
    const lvl = root_.querySelector('.mt-av-level'); lvl.textContent = state.required ? '' : `Nível ${ctx.level}`;
    root_.querySelector('.mt-av-next').innerHTML = state.required ? ''
      : ctx.coinsEnabled
      ? `<span class="mt-av-balance"><i class="mt-av-coin" aria-hidden="true"></i>${ctx.coins.toLocaleString('pt-BR')} moedas</span>`
      : 'A loja abre quando as moedas chegarem. Por enquanto, monte o visual com as peças livres.';
    drawShop(root_);
  }
  // Barra da loja: aparece quando o visual tem peça ainda não comprada.
  function drawShop(root_) {
    const box = root_.querySelector('.mt-av-shop'), ctx = state.ctx;
    const trying = ctx.coinsEnabled ? unownedIn(state.fig, ctx) : [];
    const saveBtn = root_.querySelector('[data-act="save"]');
    if (saveBtn) saveBtn.textContent = state.required ? 'Salvar e começar' : trying.length ? 'Salvar o que é seu' : 'Salvar';
    if (!trying.length) { box.hidden = true; box.textContent = ''; return; }
    const key = trying.includes(state.focus) ? state.focus : trying[trying.length - 1];
    const info = itemInfo(key); if (!info) { box.hidden = true; return; }
    const missing = Math.max(0, info.price - ctx.coins);
    const pct = info.price ? Math.min(100, Math.round(ctx.coins / info.price * 100)) : 100;
    const wished = ctx.wish === key;
    box.hidden = false;
    box.innerHTML = `<div class="mt-av-shop-head"><strong>Provando: ${esc(info.name)}</strong><span class="mt-av-price"><i class="mt-av-coin" aria-hidden="true"></i>${info.price}</span></div>
      <div class="mt-av-shop-bar"><i style="width:${pct}%"></i></div>
      <p class="mt-av-shop-hint">${missing ? `Faltam ${missing} moedas. Cada acerto rende de 1 a 4.` : 'Você já tem moedas para levar.'}</p>
      <div class="mt-av-shop-actions">
        <button type="button" class="mt-av-btn pri" data-act="buy"${missing ? ' disabled' : ''}>Comprar</button>
        <button type="button" class="mt-av-btn sec mt-av-wish${wished ? ' on' : ''}" data-act="wish" aria-pressed="${wished}">${wished ? '❤ Desejado' : '♡ Quero este'}</button>
      </div>`;
    box.querySelector('[data-act="buy"]').onclick = () => buy(info);
    box.querySelector('[data-act="wish"]').onclick = () => toggleWish(info, wished);
  }
  function notice(text) { try { if (root.showToast) root.showToast(text); } catch (e) { /* ok */ } }
  function toggleWish(info, wished) {
    const g = gamification(); if (!g || !g.setWish) return;
    state.ctx.wish = wished ? '' : info.key; draw();
    Promise.resolve(g.setWish(wished ? '' : info.key, info.price, info.name)).then(() => { state.ctx = progress(); draw(); }).catch(() => notice('Não consegui marcar agora. Tente de novo.'));
  }
  function buy(info) {
    const g = gamification(); if (!g || !g.purchase || state.buying) return;
    state.buying = true;
    const btn = document.querySelector('#mtAvatarEditor [data-act="buy"]'); if (btn) { btn.disabled = true; btn.textContent = 'Comprando…'; }
    Promise.resolve(g.purchase(info.key, info.price)).then(res => {
      state.buying = false;
      const award = res && res.award;
      state.ctx = progress();
      if (award && award.ok) { draw(); celebrate(info); return; }
      if (award && award.reason === 'owned') { draw(); return; }
      draw(); notice(award && award.reason === 'balance' ? 'Moedas insuficientes para esta peça.' : 'Não consegui concluir a compra. Tente de novo.');
    }).catch(() => { state.buying = false; draw(); notice('Não consegui concluir a compra. Tente de novo.'); });
  }
  // Momento da compra (opção D): a peça entra no personagem com raios, brilho e confete.
  function celebrate(info) {
    const host = document.getElementById('mtAvatarEditor'); if (!host) return;
    try { if (typeof MedTutorGamificationPreferences !== 'undefined') MedTutorGamificationPreferences.play('jackpot').catch(() => false); } catch (e) { /* sem som */ }
    const el = document.createElement('div');
    el.className = 'mt-av-buy'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-label', `${info.name} é sua`);
    const conf = Array.from({ length: 36 }, (_, i) => `<i style="--x:${(Math.random() * 100).toFixed(1)}%;--d:${(Math.random() * .8).toFixed(2)}s;--r:${Math.floor(Math.random() * 360)}deg;--c:${i % 5}"></i>`).join('');
    el.innerHTML = `<div class="mt-av-buy-card"><div class="mt-av-buy-rays" aria-hidden="true"></div><div class="mt-av-buy-glow" aria-hidden="true"></div>
      <div class="mt-av-buy-stage"></div><div class="mt-av-buy-conf" aria-hidden="true">${conf}</div>
      <strong class="mt-av-buy-title">${esc(info.name)} é sua!</strong>
      <p class="mt-av-buy-sub"><i class="mt-av-coin" aria-hidden="true"></i>${info.price} moedas · saldo ${state.ctx.coins}</p>
      <div class="mt-av-buy-actions"><button type="button" class="mt-av-btn pri" data-act="equip">Equipar agora</button><button type="button" class="mt-av-btn sec" data-act="more">Continuar na loja</button></div></div>`;
    el.querySelector('.mt-av-buy-stage').appendChild(render(state.fig));
    el.querySelector('[data-act="equip"]').onclick = () => { save(enforceUnlocks(state.fig, progress())); el.remove(); close(); notice('Personagem salvo.'); };
    el.querySelector('[data-act="more"]').onclick = () => el.remove();
    host.appendChild(el);
    el.querySelector('[data-act="equip"]').focus();
  }
  function refreshShop() { if (state && document.getElementById('mtAvatarEditor') && !state.buying) { state.ctx = progress(); draw(); } }
  function randomize() {
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const f = state.fig;
    f.b = pick(FACES)[0]; f.s = pick(SKINS); f.h = pick(HAIRS.filter(([k, , r]) => k && isUnlocked(r, state.ctx, keyOf('h', k))))[0]; f.hc = pick(HAIR_COLORS); f.e = pick(EYE_COLORS);
    f.x = pick(EXPRS)[0]; f.bd = Math.random() < 0.25 ? pick(BEARDS.slice(1))[0] : ''; f.oc = pick(CLOTH_COLORS);
    Object.keys(SLOTS).forEach(k => { const ok = SLOTS[k].filter(([id, , r]) => state.required ? !r : isUnlocked(r, state.ctx, keyOf(k, id))); f[k] = pick(ok)[0]; });
    if (state.required) { f.n = []; if (unlockOf('h', f.h)) f.h = DEFAULT.h; }
    state.fig = enforceUnlocks(f, state.ctx); draw();
  }
  function close() {
    const el = document.getElementById('mtAvatarEditor'); if (el) el.remove();
    document.removeEventListener('keydown', onKey); document.body.classList.remove('mt-av-required-open');
  }
  // O obrigatório não fecha com Esc nem clicando fora: só salvando.
  function onKey(e) { if (e.key === 'Escape' && !(state && state.required)) close(); }
  function openEditor(opts) {
    if (document.getElementById('mtAvatarEditor') && state && state.required) return;  // o obrigatório não é trocado
    close();
    const ctx = progress();
    const required = !!(opts && opts.required);
    state = { ctx, required, tab: required ? 'b' : 'h', fig: enforceUnlocks(getSaved() || DEFAULT, ctx) };
    // Vindo do item desejado: abre na aba da peça, já provando.
    const want = opts && itemInfo(opts.item);
    if (want && ctx.coinsEnabled && !required) {
      state.tab = want.cat; state.focus = want.key;
      if (want.cat === 'n') state.fig.n = state.fig.n.includes(want.id) ? state.fig.n : state.fig.n.concat(want.id); else state.fig[want.cat] = want.id;
      state.fig = normalize(state.fig);
    }
    const el = document.createElement('div');
    const title = required ? 'Crie seu personagem' : 'Meu personagem';
    el.id = 'mtAvatarEditor'; el.className = 'mt-av-overlay' + (required ? ' mt-av-required' : ''); el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title);
    const note = required
      ? 'Ele aparece no seu perfil, dentro da sua moldura, e comemora os seus acertos. Dá para mudar quando quiser em Meu personagem. Roupas, óculos, chapéus e objetos ficam na loja e saem com as moedas dos acertos.'
      : 'Rosto, pele, olhos, cabelos básicos, barba e a camiseta são livres. Roupas, óculos, chapéus, máscaras, gestos, objetos e cabelos de cultura pop ficam na loja: toque para provar e compre com moedas. Cada acerto rende de 1 a 4 moedas, da questão iniciante à super difícil. Moeda não se compra com dinheiro.';
    el.innerHTML = `
      <div class="mt-av-panel">
        <header class="mt-av-head"><strong>${title}</strong><span class="mt-av-level"></span>
          ${required ? '<span class="mt-av-step">Antes de começar</span>' : '<button type="button" class="mt-av-x" aria-label="Fechar"><span class="material-symbol-font" aria-hidden="true">close</span></button>'}</header>
        <div class="mt-av-body">
          <section class="mt-av-preview"><div class="mt-av-stage"></div><p class="mt-av-next"></p><div class="mt-av-shop" hidden></div>
            <div class="mt-av-actions"><button type="button" class="mt-av-btn sec" data-act="rand">Aleatório</button><button type="button" class="mt-av-btn pri" data-act="save">${required ? 'Salvar e começar' : 'Salvar'}</button></div></section>
          <section class="mt-av-edit">
            ${required ? '<p class="mt-av-intro">Monte o seu personagem para entrar no MedTutor. Leva menos de um minuto, e o Aleatório monta um para você.</p>' : ''}
            <nav class="mt-av-tabs">${tabsFor(required).map(([k, n]) => `<button type="button" class="mt-av-tab" data-tab="${k}">${n}</button>`).join('')}</nav>
            <div><h3>Modelo</h3><div class="mt-av-grid"></div></div>
            <div class="mt-av-colors"><h3></h3><div class="mt-av-swatches"></div></div>
            <p class="mt-av-note">${note}</p>
          </section>
        </div>
      </div>`;
    if (!required) {
      el.addEventListener('click', (e) => { if (e.target === el) close(); });
      el.querySelector('.mt-av-x').onclick = close;
    } else document.body.classList.add('mt-av-required-open');
    el.querySelectorAll('.mt-av-tab').forEach(b => { b.onclick = () => { state.tab = b.dataset.tab; draw(); }; });
    el.querySelector('[data-act="rand"]').onclick = randomize;
    el.querySelector('[data-act="save"]').onclick = () => {
      const wasRequired = state.required;
      save(enforceUnlocks(state.fig, state.ctx)); state.required = false; close();
      notice(wasRequired ? 'Personagem criado. Bons estudos!' : 'Personagem salvo.');
    };
    document.body.appendChild(el); document.addEventListener('keydown', onKey);
    const stage = el.querySelector('.mt-av-stage'); stage.textContent = 'Carregando…';
    load().then(draw).catch(() => { stage.textContent = 'Não consegui carregar as peças. Verifique a conexão e tente de novo.'; });
  }

  const api = { load, render, parse, serialize, normalize, enforceUnlocks, isUnlocked, unlockOf, itemInfo, unownedIn, refreshShop, tones5, skinRamp, getSaved, save, pullFromCloud, openEditor, ensureCreated, firstRunDecision, FREE_TABS, closeEditor: close, DEFAULT,
    catalog: { SKINS, HAIR_COLORS, EYE_COLORS, CLOTH_COLORS, HAIRS, BEARDS, FACES, EXPRS, OUTFITS, NECK, HATS, EYEWEAR, MOUTH, HAND_L, HAND_R, SLOTS } };
  root.MedTutorAvatar = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document !== 'undefined') {
    const boot = () => { watchTopbar(); decorateTopbar(); setTimeout(() => { if (!getSaved()) pullFromCloud(); }, 4000); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
