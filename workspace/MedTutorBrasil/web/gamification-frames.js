(function attachMedTutorFrameCatalog(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MedTutorFrameCatalog = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createMedTutorFrameCatalog() {
  // Catálogo das molduras de perfil conquistáveis. Cada moldura é SVG puro e
  // anima apenas por classes CSS (pf-*) definidas em styles.css; nenhuma
  // depende de JavaScript para se mover.
  const MAX_TRACKED_IDS = 1200;
  const MAX_TRACKED_DAYS = 400;

  const f2 = value => Number(value).toFixed(2);
  const polar = (radius, degrees) => [
    80 + radius * Math.cos((degrees - 90) * Math.PI / 180),
    80 + radius * Math.sin((degrees - 90) * Math.PI / 180)
  ];
  const ring = (radius, stroke, width = 3, extra = '') =>
    `<circle cx="80" cy="80" r="${radius}" fill="none" stroke="${stroke}" stroke-width="${width}" ${extra}/>`;
  const gem = (c, angle, radius = 74, size = 6) => {
    const [x, y] = polar(radius, angle);
    return `<path class="pf-twinkle" d="M${f2(x)} ${f2(y - size)} l${size * 0.75} ${size} -${size * 0.75} ${size} -${size * 0.75} -${size}z" fill="${c[0]}" stroke="${c[1]}" stroke-width="1"/>`;
  };

  // --- Desenhos -------------------------------------------------------------

  function ecgRingPath(radius = 66) {
    const bump = (u, start, end, height) => (u > start && u < end ? height * Math.sin(Math.PI * (u - start) / (end - start)) : 0);
    const offset = u => bump(u, -34, -22, 4) + bump(u, -8, -4, -3) + bump(u, -4, 1.5, 15) + bump(u, 1.5, 6, -7) + bump(u, 14, 30, 6);
    const points = [];
    for (let degree = -180; degree < 180; degree += (Math.abs(degree) < 40 ? 0.5 : 4)) points.push(polar(radius + offset(degree), degree));
    return 'M' + points.map(point => point.map(f2).join(' ')).join(' L') + 'Z';
  }
  const ECG_PATH = ecgRingPath();

  // Coroa de louros no mesmo desenho da tela de subir de nível (L2): caule em
  // arco, pares de folhas em elipse com degradê claro→principal e uma folha
  // na ponta. A rotação fica no <g> e a animação (pf-leaf) na elipse, para a
  // animação não apagar a rotação. pairs: 1 a 10 nós por ramo, de baixo para cima.
  function laurelWreath(c, { pairs = 10, radius = 73, leafRy = 9.5, leafRx = 3.8, ribbon = false } = {}) {
    const id = `pflw${++svgInstance}`;
    const step = 14.5;
    const startDeg = 198;
    const endDeg = startDeg + (pairs - 1) * step + 4;
    const pointAt = deg => polar(radius, deg);
    const arc = (from, to, sweep) => { const [x1, y1] = pointAt(from); const [x2, y2] = pointAt(to); return `<path d="M${f2(x1)} ${f2(y1)} A${radius} ${radius} 0 0 ${sweep} ${f2(x2)} ${f2(y2)}" fill="none" stroke="${c[0]}" stroke-width="1.8" stroke-linecap="round"/>`; };
    let s = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[0]}"/></linearGradient></defs>` +
      arc(startDeg - 2, endDeg, 1) + arc(360 - startDeg + 2, 360 - endDeg, 0);
    for (let index = 0; index < pairs; index++) {
      [-1, 1].forEach(side => {
        const deg = side < 0 ? startDeg + index * step : 360 - startDeg - index * step;
        const rad = deg * Math.PI / 180;
        const [px, py] = pointAt(deg);
        const nx = Math.sin(rad), ny = -Math.cos(rad);
        const tx = side < 0 ? Math.cos(rad) : -Math.cos(rad), ty = side < 0 ? Math.sin(rad) : -Math.sin(rad);
        [1, -1].forEach(outward => {
          if (index === pairs - 1 && outward < 0) return;
          const spread = index === pairs - 1 ? 0.25 : 0.62;
          const dx = tx * Math.cos(spread) + nx * Math.sin(spread) * outward;
          const dy = ty * Math.cos(spread) + ny * Math.sin(spread) * outward;
          const x = px + dx * leafRy * 0.95, y = py + dy * leafRy * 0.95;
          const rotation = Math.atan2(dx, -dy) * 180 / Math.PI;
          s += `<g transform="rotate(${f2(rotation)} ${f2(x)} ${f2(y)})"><ellipse class="pf-leaf" style="animation-delay:-${(index * 0.12 + (outward < 0 ? 0.06 : 0)).toFixed(2)}s" cx="${f2(x)}" cy="${f2(y)}" rx="${leafRx}" ry="${leafRy}" fill="url(#${id})" stroke="${c[2]}" stroke-width=".7" stroke-opacity=".85"/></g>`;
        });
      });
    }
    if (ribbon) s += `<path d="M69 150 l-7 11 7 -2 3 6 5 -13z M91 150 l7 11 -7 -2 -3 6 -5 -13z" fill="#C8102E"/><circle cx="80" cy="150" r="4" fill="${c[1]}" stroke="${c[0]}" stroke-width="1"/>`;
    return s;
  }

  // Bastão de Asclépio e Selo da Curadoria: brasão com escudo e fita na base.
  // O SVG fica por cima do círculo das iniciais (classe pf-crest), então o
  // escudo sobe sobre a borda do círculo, como uma medalha presa ao avatar.
  const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
  const asclepioRod = (h, color, w = 1) =>
    `<line x1="0" y1="${-h}" x2="0" y2="${h}" stroke="${color}" stroke-width="${3 * w}" stroke-linecap="round"/>` +
    `<circle cx="0" cy="${-h}" r="${2 * w}" fill="${color}"/>` +
    `<path d="M${f2(-h * .1)} ${f2(h * .62)} C${f2(-h * .55)} ${f2(h * .52)} ${f2(-h * .5)} ${f2(h * .22)} 0 ${f2(h * .16)} C${f2(h * .5)} ${f2(h * .1)} ${f2(h * .55)} ${f2(-h * .2)} 0 ${f2(-h * .26)} C${f2(-h * .48)} ${f2(-h * .32)} ${f2(-h * .42)} ${f2(-h * .58)} ${f2(-h * .02)} ${f2(-h * .6)}" fill="none" stroke="${color}" stroke-width="${1.7 * w}" stroke-linecap="round"/>` +
    `<ellipse cx="${f2(h * .16)}" cy="${f2(-h * .6)}" rx="${2.4 * w}" ry="${1.6 * w}" fill="${color}"/>`;
  const curatorCheck = (size, color, w = 1) => `<path d="M${f2(-size)} 0 L${f2(-size * .3)} ${f2(size * .7)} L${f2(size)} ${f2(-size * .75)}" fill="none" stroke="${color}" stroke-width="${3 * w}" stroke-linecap="round" stroke-linejoin="round"/>`;

  // stage 1 a 5 decide os enfeites; label vai na fita.
  function crestSvg(c, { stage, label, emblem }) {
    const id = `pfcr${++svgInstance}`;
    let s = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c[1]}"/><stop offset=".45" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient></defs>`;
    s += ring(65, c[2], 6) + `<circle cx="80" cy="80" r="65" fill="none" stroke="url(#${id})" stroke-width="3.6"/>` + ring(71, c[0], 1.2, 'opacity=".7"');
    if (stage >= 2) s += laurelWreath(c, { pairs: stage >= 4 ? 10 : 6 });
    if (stage >= 3) s += [-1, 1].map(side => `<g transform="translate(${80 + side * 14} 134) scale(${side} 1)"><path d="M0 0 C10 -10 22 -12 32 -8 C24 -4 18 0 0 7Z" fill="${c[1]}" stroke="${c[2]}" stroke-width="1.1"/><path d="M2 6 C12 2 20 1 28 2 C20 6 12 9 2 11Z" fill="${c[0]}" stroke="${c[2]}" stroke-width=".9"/></g>`).join('');
    s += stage >= 4
      ? `<g class="pf-crown"><path d="M64 20 L67 6 L74 14 L80 3 L86 14 L93 6 L96 20 Z" fill="url(#${id})" stroke="${c[2]}" stroke-width="1.4" stroke-linejoin="round"/><circle cx="80" cy="3.5" r="2.3" fill="${c[1]}" stroke="${c[2]}"/></g>`
      : `<circle cx="80" cy="15" r="4.2" fill="url(#${id})" stroke="${c[2]}" stroke-width="1.3"/>`;
    if (stage >= 5) s += [40, 320, 75, 285].map((angle, index) => { const [x, y] = polar(80, angle); return star4(x, y, 4.5, c[1], 'pf-twinkle', (index * 0.3).toFixed(1)); }).join('');
    s += `<g class="pf-breathe"><path d="M63 112 H97 V130 C97 142 89 148 80 152 C71 148 63 142 63 130Z" fill="${c[2]}" stroke="url(#${id})" stroke-width="3.2" stroke-linejoin="round"/>` +
      `<path d="M67 116 H93 V129 C93 138 87 143 80 146 C73 143 67 138 67 129Z" fill="none" stroke="${c[1]}" stroke-width=".7" opacity=".7"/>` +
      `<g transform="translate(80 128)">${emblem === 'check' ? curatorCheck(6.5, c[1], 1.1) : asclepioRod(10.5, c[1], 1.1)}</g></g>` +
      `<g transform="translate(80 151)"><path d="M-25 -7.5 H25 L20 0 L25 7.5 H-25 L-20 0Z" fill="url(#${id})" stroke="${c[2]}" stroke-width="1.3" stroke-linejoin="round"/>` +
      `<text x="0" y="3.8" text-anchor="middle" font-family="inherit" font-size="${String(label).length > 3 ? 9.5 : 11}" font-weight="900" letter-spacing=".5" fill="${c[2]}">${label}</text></g>`;
    return s;
  }
  // Asclépio: um enfeite novo a cada 4 níveis.
  const asclepioSvg = (c, tier) => crestSvg(c, { stage: Math.ceil(tier / 4), label: ROMAN[tier], emblem: 'rod' });

  function maratonistaSvg(c, tier) {
    return ring(66, c[0], 3) + '<g class="pf-spin-slow">' + Array.from({ length: 60 }, (_, index) => {
      const big = index % 5 === 0;
      const [x1, y1] = polar(70, index * 6);
      const [x2, y2] = polar(big ? 77 : 74, index * 6);
      return `<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${big ? c[1] : c[0]}" stroke-width="${big ? 2.2 : 1}" opacity="${big ? 1 : 0.7}"/>`;
    }).join('') + '</g>' +
      `<g transform="translate(80 146)"><rect x="-10" y="-13" width="20" height="26" rx="2" fill="${c[2]}" stroke="${c[1]}" stroke-width="1.5"/><path d="M-6 -9 H6 L1 0 L6 9 H-6 L-1 0Z" fill="${c[0]}"/></g>` +
      (tier >= 3 ? [70, 290].map(angle => gem(c, angle, 80, 6)).join('') : '');
  }

  // Curadoria: um enfeite novo por nível; a fita mostra quantas questões curadas.
  const curadoriaSvg = (c, tier, min) => crestSvg(c, { stage: tier, label: min, emblem: 'check' });

  const RIBBON_PATH = 'M80 128 C66 112 72 98 80 106 C88 98 94 112 80 128 L68 156 M80 128 L92 156';
  function lacoSvg(c, year) {
    return ring(66, c[0], 3) + ring(72, c[1], 1, 'stroke-dasharray="1 4" class="pf-spin"') +
      `<rect x="61" y="3" width="38" height="15" rx="7.5" fill="${c[0]}" stroke="${c[1]}" stroke-width="1.2"/>` +
      `<text x="80" y="14.2" text-anchor="middle" font-family="inherit" font-size="10.5" font-weight="800" fill="${c[2]}">${Number(year)}</text>` +
      `<g transform="translate(140 136) rotate(-18)"><g class="pf-sway"><g transform="scale(.6) translate(-80 -128)">` +
      `<path d="${RIBBON_PATH}" fill="none" stroke="${c[2]}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="${RIBBON_PATH}" fill="none" stroke="${c[0]}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></g></g></g>`;
  }

  // Cada SVG com <defs> recebe ids únicos: várias molduras iguais podem estar
  // na mesma página (perfil e coleção) e ids repetidos quebrariam gradientes.
  let svgInstance = 0;
  const star4 = (x, y, size, fill, cls = '', delay = 0) => `<path class="${cls}" style="animation-delay:${delay}s" d="M${f2(x)} ${f2(y - size)} L${f2(x + size * 0.28)} ${f2(y - size * 0.28)} L${f2(x + size)} ${f2(y)} L${f2(x + size * 0.28)} ${f2(y + size * 0.28)} L${f2(x)} ${f2(y + size)} L${f2(x - size * 0.28)} ${f2(y + size * 0.28)} L${f2(x - size)} ${f2(y)} L${f2(x - size * 0.28)} ${f2(y - size * 0.28)}Z" fill="${fill}"/>`;

  function anualSvg(c, tier, year) {
    const id = `pfan${tier}x${++svgInstance}`;
    const yearText = attrs => `<text x="80" y="147.6" text-anchor="middle" font-family="inherit" font-size="20.5" font-weight="900" letter-spacing="1.4" ${attrs}>${Number(year)}</text>`;
    let s = `<defs><linearGradient id="${id}p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${tier >= 2 ? c[0] : c[2]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient>` +
      `<linearGradient id="${id}d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[1]}"/><stop offset="${tier >= 4 ? 0.55 : 1}" stop-color="${tier >= 4 ? c[0] : c[1]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient>` +
      `<linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
      `<clipPath id="${id}c"><rect x="38" y="125" width="84" height="31" rx="9"/></clipPath><clipPath id="${id}t">${yearText('')}</clipPath></defs>`;
    if (tier >= 6) s += '<g class="pf-spin-slow">' + Array.from({ length: 24 }, (_, index) => {
      const angle = index * 15 + 7.5;
      const [x1, y1] = polar(75, angle);
      const [x2, y2] = polar(index % 2 ? 78 : 81, angle);
      return `<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${c[1]}" stroke-width="1.2" opacity=".7"/>`;
    }).join('') + '</g>';
    if (tier >= 2) s += ring(69, c[2], 4);
    s += ring(64, c[0], tier >= 3 ? 3.2 : 2.6);
    if (tier >= 3) s += ring(73, c[1], 1, 'stroke-dasharray="2 4" opacity=".7"');
    if (tier >= 4) s += `<circle class="pf-ring-shine" cx="80" cy="80" r="64" fill="none" stroke="${c[1]}" stroke-width="3.6" pathLength="100" stroke-linecap="round"/>`;
    if (tier >= 3) s += [90, 270].map(angle => gem(c, angle, 72, 7)).join('');
    if (tier >= 4) s += [-1, 1].map(side => `<g transform="translate(${80 + side * 48} 140) scale(${side} 1)">` + [0, 1, 2].map(index => `<path class="pf-leaf" style="animation-delay:-${(index * 0.2).toFixed(1)}s" transform="rotate(${-20 - index * 28})" d="M0 0 C3 -3 9 -3 12 0 C9 3 3 3 0 0Z" fill="${c[0]}" stroke="${c[2]}" stroke-width=".7"/>`).join('') + '</g>').join('') +
      `<g class="pf-crown"><path d="M68 15 L72 5 L77 12 L80 2 L83 12 L88 5 L92 15 Z" fill="${c[0]}" stroke="${c[1]}" stroke-width="1.1" stroke-linejoin="round"/><circle cx="80" cy="3" r="1.6" fill="${c[1]}"/></g>`;
    if (tier >= 5) s += [[30, 1], [62, 0.8], [118, 0.7], [300, 0.9], [330, 1], [242, 0.7]].map(([angle, scale], index) => { const [x, y] = polar(80, angle); return star4(x, y, 4.2 * scale, c[1], 'pf-twinkle', (index * 0.27).toFixed(2)); }).join('');
    if (tier >= 6) s += '<g class="pf-orbit">' + [45, 225].map(angle => { const [x, y] = polar(77, angle); return star4(x, y, 4.5, '#ffffff'); }).join('') + '</g>';
    s += `<rect x="38" y="125" width="84" height="31" rx="9" fill="url(#${id}p)" stroke="${c[1]}" stroke-width="${tier >= 4 ? 1.6 : 1.1}"/>` +
      `<rect class="pf-plaque-glint" x="41" y="128" width="78" height="25" rx="7" fill="none" stroke="${c[1]}" stroke-width=".6" opacity="${tier >= 2 ? 0.55 : 0.25}"/>` +
      `<g class="${tier >= 5 ? 'pf-digits-glow' : ''}">${yearText(`fill="url(#${id}d)" stroke="${c[2]}" stroke-width="${tier >= 3 ? 0.9 : 0.5}" paint-order="stroke"`)}</g>`;
    if (tier >= 3) s += `<g clip-path="url(#${id}c)"><rect class="pf-sweep" x="64" y="120" width="18" height="42" fill="url(#${id}s)" opacity="${tier >= 4 ? 0.85 : 0.55}"/></g>`;
    if (tier >= 5) s += `<g clip-path="url(#${id}t)"><rect class="pf-sweep pf-sweep-fast" x="66" y="126" width="12" height="32" fill="url(#${id}s)"/></g>`;
    return s;
  }

  // Louros acadêmicos: coroa que abraça o anel, com selo do período.
  // colors = [profunda, principal, clara], na mesma ordem do app.
  function laurelSvg(period, colors) {
    const [deep, main, light] = colors;
    const pairs = period <= 4 ? 7 : period <= 8 ? 8 : 10;
    let berries = '';
    if (period >= 5) [-1, 1].forEach(side => [0.3, 0.62].forEach(t => {
      const deg = 198 + (pairs - 1) * 14.5 * t;
      const [bx, by] = polar(83, side < 0 ? deg : 360 - deg);
      berries += `<circle class="pf-beat" cx="${f2(bx)}" cy="${f2(by)}" r="2.4" fill="${light}" stroke="${deep}" stroke-width=".7"/>`;
    }));
    const shine = period >= 9 ? `<circle class="pf-shine" cx="80" cy="80" r="63.5" fill="none" stroke="${light}" stroke-width="4" pathLength="100" stroke-linecap="round" opacity=".55"/>` : '';
    const star = period >= 9 ? `<path class="pf-twinkle" d="M80 1.5 l2.6 6.2 6.6.5-5 4.3 1.6 6.4-5.8-3.5-5.8 3.5 1.6-6.4-5-4.3 6.6-.5z" fill="${light}" stroke="${main}" stroke-width=".8"/>` : '';
    return ring(63.5, main, 2.2) + laurelWreath([main, light, deep], { pairs }) + berries + shine +
      `<g class="pf-breathe"><circle cx="80" cy="146" r="12.5" fill="${deep}" stroke="${main}" stroke-width="2"/><text x="80" y="150.6" text-anchor="middle" font-family="inherit" font-size="${period >= 10 ? 10.5 : 12}" font-weight="800" fill="${light}">${period}º</text></g>` + star;
  }

  function neonSvg(colors) {
    const [main, light, deep] = colors;
    const nodes = Array.from({ length: 8 }, (_, index) => {
      const [x, y] = polar(72, index * 45 + 22.5);
      return `<circle class="pf-spark" style="animation-delay:${(index * 0.15).toFixed(2)}s" cx="${f2(x)}" cy="${f2(y)}" r="2.6" fill="${light}"/>`;
    }).join('');
    return ring(64, deep, 7, 'opacity=".55"') + ring(64, main, 2.4) + ring(72, main, 1, 'opacity=".45"') +
      `<circle class="pf-comet" cx="80" cy="80" r="64" fill="none" stroke="${light}" stroke-width="4" pathLength="100" stroke-linecap="round"/>` +
      `<circle class="pf-comet pf-comet-reverse" cx="80" cy="80" r="72" fill="none" stroke="${main}" stroke-width="2.2" pathLength="100" stroke-linecap="round"/>` + nodes +
      `<circle class="pf-halo" cx="80" cy="80" r="76" fill="none" stroke="${main}" stroke-width="1.2"/>`;
  }

  // Iluminação do Pulso Neon aplicada às demais molduras: cometa de luz no
  // anel, cometa fino no sentido contrário e halo pulsando, nas cores da
  // própria moldura. Fica por baixo de tudo, para não cobrir nenhum desenho.
  function lightingLayer(colors, radius = 64) {
    const [main, light] = colors;
    return `<g class="pf-lighting" aria-hidden="true">` +
      `<circle class="pf-comet" cx="80" cy="80" r="${radius}" fill="none" stroke="${light}" stroke-width="7" pathLength="100" stroke-linecap="round" opacity=".9"/>` +
      `<circle class="pf-comet pf-comet-reverse" cx="80" cy="80" r="${radius + 8}" fill="none" stroke="${main}" stroke-width="2.2" pathLength="100" stroke-linecap="round"/>` +
      `<circle class="pf-halo" cx="80" cy="80" r="${radius + 12}" fill="none" stroke="${main}" stroke-width="1.2"/></g>`;
  }
  // Raio do anel principal de cada desenho, para a luz correr exatamente nele.
  const LIGHT_RADIUS = { ecg: 66, chama: 65, raio: 66, desafiador: 65, sinapse: 66, maratonista: 66, laco: 66 };
  const lightRadiusFor = definition => LIGHT_RADIUS[definition.id] || LIGHT_RADIUS[definition.family] || 64;

  // Molduras antigas (Louros e Pulso Neon): regras e cores continuam no app;
  // aqui fica só o desenho novo.
  function buildLegacySvg(id, colors, options = {}) {
    const period = Number(String(id).match(/^laurel-(\d{1,2})$/)?.[1] || 0);
    if (period >= 1 && period <= 12) {
      // colors do app = [profunda, principal, clara]
      const [deep, main, light] = colors;
      return wrapMetal(metalFrameSvg({ family: 'louros', colors: [main, light, deep], sym: 'text', text: `${period}º` }), options);
    }
    if (id === 'neon') return `<svg class="profile-frame-svg pf-catalog pf-glow" viewBox="0 0 160 160" aria-hidden="true">${neonSvg(colors)}</svg>`;
    return '';
  }

  const singleSvgs = {
    ecg: c => `<path d="${ECG_PATH}" fill="none" stroke="${c[0]}" stroke-width="3" stroke-linejoin="round"/>` + ring(73, c[2], 1.5, 'stroke-dasharray="2 5"') +
      `<path class="pf-pulse" pathLength="100" d="${ECG_PATH}" fill="none" stroke="${c[1]}" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>`,
    chama: c => ring(65, c[0], 3) + ring(71, c[2], 1.5) + [[80, 0, 1.15], [55, -14, 0.8], [105, 14, 0.8]].map(([x, rotation, scale], index) =>
      `<g transform="translate(${x} 146) rotate(${rotation}) scale(${scale})"><g class="pf-flicker" style="animation-delay:${(index * -0.27).toFixed(2)}s"><path d="M0 12 C-14 6 -14 -10 -4 -22 C-4 -12 2 -10 4 -16 C14 -6 14 8 0 12Z" fill="${c[0]}"/><path d="M0 9 C-6 6 -6 -2 -1 -8 C0 -3 3 -2 4 -5 C8 0 7 7 0 9Z" fill="${c[1]}"/></g></g>`).join(''),
    raio: c => ring(66, c[0], 2.5) + ring(66, c[2], 7, 'opacity=".35"') + [45, 135, 225, 315].map(angle => {
      const [x, y] = polar(71, angle);
      return `<path class="pf-flash" style="animation-delay:${(angle / 360 * 1.2).toFixed(2)}s" transform="translate(${f2(x)} ${f2(y)}) rotate(${angle}) scale(1.5)" d="M0 -10 L-5 1 H0 L-3 10 L5 -2 H0 L3 -10Z" fill="${c[0]}" stroke="${c[2]}" stroke-width=".8"/>`;
    }).join(''),
    desafiador: c => ring(65, c[0], 3) + ring(71, c[1], 1, 'stroke-dasharray="3 7" class="pf-spin" opacity=".7"') +
      `<g class="pf-beat"><g transform="translate(80 150) scale(.7) translate(-80 -140)"><line x1="56" y1="118" x2="104" y2="160" stroke="${c[1]}" stroke-width="3" stroke-linecap="round"/><line x1="104" y1="118" x2="56" y2="160" stroke="${c[1]}" stroke-width="3" stroke-linecap="round"/><path d="M66 126 H94 V137 C94 146 87 151 80 155 C73 151 66 146 66 137Z" fill="${c[0]}" stroke="${c[1]}" stroke-width="1.8"/><path d="M80 130 V150 M71 138 H89" stroke="${c[2]}" stroke-width="2"/></g></g>`,
    sinapse: c => {
      const points = Array.from({ length: 12 }, (_, index) => polar(index % 2 ? 66 : 72, index * 30));
      return `<path d="M${points.map(point => point.map(f2).join(' ')).join(' L')}Z" fill="none" stroke="${c[0]}" stroke-width="1.6"/>` + ring(62, c[2], 1.5) +
        points.map(([x, y], index) => {
          const [bx, by] = polar(index % 2 ? 76 : 80, index * 30 + 8);
          return `<line x1="${f2(x)}" y1="${f2(y)}" x2="${f2(bx)}" y2="${f2(by)}" stroke="${c[0]}" stroke-width="1.2"/><circle class="pf-spark" style="animation-delay:${(index * 0.1).toFixed(1)}s" cx="${f2(x)}" cy="${f2(y)}" r="${index % 3 === 0 ? 4.5 : 3}" fill="${c[1]}" stroke="${c[0]}" stroke-width="1"/>`;
        }).join('');
    }
  };

  // --- Definições -----------------------------------------------------------

  const FAMILIES = [
    { id: 'anual', title: 'Moldura Anual · conquiste durante o ano' },
    { id: 'asclepio', title: 'Bastão de Asclépio' },
    { id: 'conquistas', title: 'Conquistas' },
    { id: 'maratonista', title: 'Maratonista' },
    { id: 'curadoria', title: 'Selo da Curadoria' },
    { id: 'laco', title: 'Laços das campanhas de saúde' },
    { id: 'momentos', title: 'Momentos especiais' },
    { id: 'selo', title: 'Selos do acerto' },
    { id: 'dominio', title: 'Do zero ao domínio' }
  ];
  // Momentos especiais (Fernando, 2026-12-08): 6 molduras por momento, pelo
  // número de vezes que ele foi vencido. A contagem vem do estado da
  // gamificação (nuvem). O selo e o enfeite em volta mostram o momento.
  const MOMENTS = [
    ['surprise', 'Questão surpresa', 'card', 'Surpresa', 'Vença {n} questões surpresa'],
    ['virada', 'Resgate e Virada', 'buoy', 'Virada', 'Complete {n} viradas depois de um resgate'],
    ['revanche', 'Revanche', 'glove', 'Revanche', 'Vença {n} revanches (nocautes)'],
    ['lembra', 'Lembra dessa?', 'clock', 'Lembra dessa?', 'Acerte de novo {n} questões vistas há 7 dias ou mais'],
    ['chefao', 'Chefão da aula', 'crown', 'Chefão', 'Derrote {n} chefões de aula', 'rare'],
    ['dourada', 'Questão dourada', 'star', 'Dourada', 'Acerte {n} questões douradas', 'rare'],
    ['pausa', 'Pausa premiada', 'cup', 'Pausa', 'Volte a tempo de {n} pausas premiadas'],
    ['reta', 'Reta final', 'flag', 'Reta final', 'Feche a meta do dia {n} vezes'],
    ['diagnostico', 'Diagnóstico certeiro', 'stetho', 'Diagnóstico', 'Acerte 5 casos clínicos seguidos {n} vezes'],
    ['conceito', 'Conceito dominado', 'target', 'Conceito', 'Domine {n} conceitos (todas as questões certas)'],
    ['escrita', 'Escrita de ouro', 'pen', 'Escrita', 'Faça {n} reescritas completas']
  ];
  // Chefão e Dourada são raros: marcos menores (10 a 500) para a moldura ser alcançável.
  const RARE_MOMENT_MINS = [10, 25, 50, 100, 250, 500];
  const MOMENT_TIERS = [
    ['Bronze', 50, ['#cd7f32', '#ffd8b0', '#4a2a10']], ['Prata', 100, ['#c0c8d2', '#ffffff', '#3b4450']],
    ['Ouro', 250, ['#ffc83d', '#fff4cc', '#6b4b00']], ['Esmeralda', 500, ['#34d399', '#d1fae5', '#064e3b']],
    ['Diamante', 1000, ['#7fe7ff', '#ffffff', '#0b4a63']], ['Prisma', 2000, ['#8ef3ff', '#ffffff', '#3b1c6b']]
  ];

  const ASCLEPIO_MATERIALS = [
    ['Carvalho', '#9a6b3f', '#e3c39b', '#3b2512'], ['Cobre', '#c8743f', '#ffd2b3', '#4d2410'],
    ['Bronze', '#b8864b', '#f3d7a6', '#45300f'], ['Latão', '#d4b24c', '#fff0b8', '#4f3f0c'],
    ['Ferro polido', '#8d99a6', '#e6ecf2', '#2a3139'], ['Prata', '#c7d0d9', '#ffffff', '#3b444e'],
    ['Ouro rosé', '#e7a08c', '#ffe3da', '#5c2a20'], ['Ouro', '#ffcc33', '#fff6cc', '#6b4b00'],
    ['Jade', '#5fbf8f', '#d8f5e6', '#17402b'], ['Esmeralda', '#1fbf73', '#c9ffe3', '#064126'],
    ['Turmalina', '#2ec4b6', '#d4fbf7', '#06433e'], ['Água-marinha', '#5fd3f3', '#e3f9ff', '#0b4357'],
    ['Safira', '#3d7bf0', '#d8e5ff', '#0d2559'], ['Ametista', '#a66cf0', '#efe2ff', '#33155c'],
    ['Rubi', '#e53958', '#ffd6de', '#55091b'], ['Ônix e ouro', '#d9a521', '#fff3c4', '#000000'],
    ['Platina', '#e4e7f0', '#ffffff', '#4c5161'], ['Opala', '#9fe3e0', '#fff4fb', '#3d4f6b'],
    ['Diamante', '#bff3ff', '#ffffff', '#1d5a73'], ['Celestial', '#ffd76a', '#ffffff', '#2a1b5c']
  ];
  const MARATONISTA_TIERS = [
    ['Bronze', 100, ['#cd7f32', '#ffd8b0', '#4a2a10']], ['Prata', 500, ['#c0c8d2', '#ffffff', '#3b4450']],
    ['Ouro', 1000, ['#ffc83d', '#fff4cc', '#6b4b00']], ['Ametista', 2500, ['#b388ff', '#ede7f6', '#311b92']],
    ['Diamante', 5000, ['#7fe7ff', '#ffffff', '#0b4a63']]
  ];
  const CURADORIA_TIERS = [
    ['Cobre', 25, ['#d9774a', '#ffd9c4', '#5a2410']], ['Prata', 100, ['#b8c4cf', '#ffffff', '#38424d']],
    ['Ouro', 250, ['#f5c518', '#fff6cf', '#6a5000']], ['Turquesa', 500, ['#26c6da', '#e0f7fa', '#004d55']],
    ['Platina', 1000, ['#e5e4f0', '#ffffff', '#5b5470']]
  ];
  const LACO_MONTHS = [
    ['Janeiro Branco', 'saúde mental', ['#f2f4f3', '#ffffff', '#5f6b66']],
    ['Fevereiro Roxo', 'Alzheimer, lúpus e fibromialgia', ['#7e57c2', '#e3d7ff', '#2b1655']],
    ['Março Lilás', 'câncer do colo do útero', ['#ce93d8', '#f6e3fa', '#5b2a63']],
    ['Abril Azul', 'autismo (TEA)', ['#4fc3f7', '#e1f5fe', '#0b4660']],
    ['Maio Amarelo', 'segurança no trânsito', ['#ffb300', '#ffe9b0', '#5c3f00']],
    ['Junho Vermelho', 'doação de sangue', ['#e53935', '#ffd0cf', '#5c0d0b']],
    ['Julho Verde', 'câncer de cabeça e pescoço', ['#43a047', '#d4f2d5', '#123d14']],
    ['Agosto Dourado', 'aleitamento materno', ['#c9a227', '#f7e7b3', '#4f3d05']],
    ['Setembro Amarelo', 'prevenção do suicídio', ['#fff176', '#fffde7', '#5e5600']],
    ['Outubro Rosa', 'câncer de mama', ['#ff4f9a', '#ffd6e8', '#6d0f3a']],
    ['Novembro Azul', 'câncer de próstata', ['#1e63d6', '#cfe0ff', '#0a2457']],
    ['Dezembro Laranja', 'câncer de pele', ['#ff7043', '#ffe0d6', '#5c1a07']]
  ];
  const LACO_MIN_ANSWERS = 30;
  const ANUAL_TIERS = [
    ['Grafite', 15, ['#8a9399', '#dfe4e8', '#2b3135']], ['Bronze', 45, ['#c9803f', '#ffd6ad', '#4a2a10']],
    ['Prata', 90, ['#c9d3dc', '#ffffff', '#3a434c']], ['Ouro', 130, ['#ffc83d', '#fff4c2', '#6b4600']],
    ['Rubi', 200, ['#ff4d7d', '#ffd6e2', '#5a0a24']], ['Prisma', 500, ['#8ef3ff', '#ffffff', '#3b1c6b']]
  ];

  // Coleções do domínio (2026-12-10): saem do estudo "Do zero ao domínio". Cada
  // marco dá a moldura e o badge no mesmo estilo (o badge é o medalhão da moldura).
  // [chave, nome, símbolo, tema, marcos, frase, cores dos 6 marcos, nomes dos marcos]
  const DOMAIN_COLLECTIONS = [
    ['dominio', 'Domínio', 'summit', 'laurel', [5, 15, 40, 100, 250, 500], 'Domine {n} pontos da aula', null, ['Bronze', 'Prata', 'Ouro', 'Esmeralda', 'Diamante', 'Prisma']],
    ['memoria', 'Memória longa', 'moon', 'celestial', [10, 25, 50, 100, 250, 500], 'Acerte {n} questões vistas há 14 dias ou mais', [['#f6c97a', '#fff3d6', '#1b1446'], ['#dfe6ff', '#ffffff', '#141a4a'], ['#ffd76a', '#fff6cc', '#12123f'], ['#9ec5ff', '#ffffff', '#0d1440'], ['#d59bff', '#f6e6ff', '#1d0f45'], ['#f0c3ff', '#ffffff', '#120a3a']], ['Crepúsculo', 'Lua', 'Estrela', 'Constelação', 'Nebulosa', 'Galáxia']],
    ['inesquecivel', 'Inesquecível', 'constel', 'constellation', [5, 15, 40, 100, 250, 500], 'Acerte {n} questões vistas há 30 dias ou mais', [['#b9c6ff', '#ffffff', '#10154a'], ['#ffe08a', '#fffbe6', '#1a1440'], ['#8fe3ff', '#ffffff', '#0a1c44'], ['#ffb3e6', '#fff0fa', '#2a0f40'], ['#c4f5ff', '#ffffff', '#101a3e'], ['#ffe9a8', '#ffffff', '#0a0724']], ['Órion', 'Plêiades', 'Cruzeiro', 'Andrômeda', 'Via Láctea', 'Cosmos']],
    ['sempista', 'Sem pista', 'quill', 'quill', [25, 50, 100, 250, 500, 1000], 'Acerte {n} flashcards escrevendo a resposta', [['#b08155', '#f3dcc0', '#3a2414'], ['#5f6b7a', '#dfe6ee', '#151a22'], ['#4c6fd1', '#dbe5ff', '#0f1f4f'], ['#9c3b56', '#ffd9e3', '#3b0d1c'], ['#d9a521', '#fff3c4', '#3b2a00'], ['#e6b422', '#fff5cf', '#2b1a5a']], ['Sépia', 'Grafite', 'Índigo', 'Bordô', 'Ouro', 'Iluminura']],
    ['porque', 'Porquê', 'bulb', 'synapse', [10, 25, 50, 100, 250, 500], 'Acerte {n} questões de explicar o porquê', [['#f48fb1', '#fde4ee', '#4a1030'], ['#ce93d8', '#f6e3fa', '#3e1450'], ['#9fa8ff', '#e6e8ff', '#1c2266'], ['#4dd0e1', '#e0fbff', '#073f47'], ['#ffd54f', '#fff8dd', '#4a3a00'], ['#ff80ab', '#fff0f6', '#2a0a3d']], ['Faísca', 'Ligação', 'Rede', 'Circuito', 'Insight', 'Gênio']],
    ['casonovo', 'Caso novo', 'clip', 'monitor', [10, 25, 50, 100, 250, 500], 'Acerte de primeira {n} casos novos', [['#00e676', '#b9ffd9', '#0a4d2c'], ['#26c6da', '#e0f7fa', '#004d55'], ['#ffd740', '#fff8d6', '#4d3d00'], ['#7c4dff', '#e6dcff', '#24105c'], ['#ff6e9c', '#ffe0ea', '#5a0f2c'], ['#00bfa5', '#d7fff8', '#002b26']], ['Plantão', 'Enfermaria', 'Emergência', 'UTI', 'Centro cirúrgico', 'Lenda']],
    ['olhoclinico', 'Olho clínico', 'eye', 'lens', [10, 25, 50, 100, 250, 500], 'Acerte {n} questões de diferenciar irmãos', [['#90a4ae', '#eceff1', '#263238'], ['#80deea', '#e0f7fa', '#0b3d47'], ['#a5d6a7', '#e8f5e9', '#1b3d1d'], ['#b39ddb', '#ede7f6', '#2a1a52'], ['#bff3ff', '#ffffff', '#1d5a73'], ['#e0f7ff', '#ffffff', '#0a2a3a']], ['Lupa', 'Lente', 'Óculos', 'Microscópio', 'Cristal', 'Raio X']],
    ['voltaporcima', 'Volta por cima', 'stairs', 'stairs', [5, 15, 40, 100, 250, 500], 'Faça {n} pontos voltarem a subir depois de cair', [['#7fe0cf', '#e0fbf6', '#0b4a40'], ['#3fd0b8', '#d6fff8', '#06433a'], ['#1fbfae', '#c9fff6', '#053d36'], ['#14b8a6', '#ccfbf1', '#0b3b37'], ['#2dd4bf', '#f0fdfa', '#042f2e'], ['#5eead4', '#ffffff', '#022c22']], ['1º degrau', '2º degrau', '3º degrau', '4º degrau', '5º degrau', 'Topo']],
    ['aulaemdia', 'Aula em dia', 'calcheck', 'stamp', [3, 10, 25, 50, 100, 250], 'Deixe {n} aulas em dia (fila zerada)', [['#9cc8e8', '#eef7ff', '#1d3c55'], ['#a5d6c4', '#edfaf4', '#1d4536'], ['#c5b6e8', '#f4effe', '#35295a'], ['#e8c59c', '#fff6ea', '#553a1d'], ['#9ee3e8', '#effdff', '#1d5055'], ['#f5d68a', '#fffaf0', '#3a2c10']], ['Calmo', 'Sereno', 'Leve', 'Firme', 'Pleno', 'Mestre']],
    ['palpite', 'Primeiro palpite', 'sun', 'sun', [10, 25, 50, 100, 250, 500], 'Arrisque o primeiro palpite em {n} pontos novos', [['#ffc79a', '#fff4ea', '#c8703a'], ['#ffd27a', '#fff8e6', '#c98a1c'], ['#ffdc5c', '#fffbea', '#c99a12'], ['#ffd23a', '#fffdf0', '#d08f00'], ['#ffcf26', '#ffffff', '#d88a00'], ['#ffe066', '#ffffff', '#e09a00']], ['Aurora', 'Alvorada', 'Manhã', 'Meio-dia', 'Zênite', 'Sol pleno']]
  ];
  function domainDefinition(key, tier) {
    const entry = DOMAIN_COLLECTIONS.find(item => item[0] === key);
    if (!entry) return null;
    const [, name, sym, theme, mins, verb, palette, names] = entry;
    const colors = (palette && palette[tier - 1]) || MOMENT_TIERS[tier - 1][2];
    return { id: `dominio-${key}-${tier}`, family: 'dominio', collection: key, title: `${name} · ${names[tier - 1]}`, colors, sym, theme, tier, verb, glow: tier >= 4, rule: { type: 'domain', key, min: mins[tier - 1] } };
  }
  // Selos do acerto ganham moldura (antes eram só badge): moeda serrilhada, mesmo metal e marco do badge.
  function seloFrameDefinition(key, tier) {
    const selo = SELOS.find(item => item.key === key);
    if (!selo) return null;
    return { id: `selo-${key}-${tier}`, family: 'selo', selo: key, title: `${selo.title} · ${BADGE_TIERS[tier - 1][0]}`, colors: BADGE_TIERS[tier - 1][1], icon: selo.icon, tier, rule: { type: 'selo', key, min: selo.mins[tier - 1] } };
  }

  // [nome, batimentos, dias de estudo (no total, não precisam ser seguidos), cores]
  // Regra própria (Fernando, 2026-12-10: nenhuma moldura repete a regra de outra):
  // o nível de XP é do Asclépio; o Ritmo Cardíaco conta a constância em dias.
  const ECG_TIERS = [
    ['Repouso', 60, 7, ['#00e676', '#b9ffd9', '#0a4d2c']], ['Caminhada', 80, 15, ['#1de9b6', '#ccfff2', '#004d40']],
    ['Trote', 100, 30, ['#18e0ff', '#e0ffff', '#004a55']], ['Corrida', 120, 60, ['#448aff', '#e0ebff', '#0d2a66']],
    ['Sprint', 150, 100, ['#b388ff', '#f0e6ff', '#2e1366']], ['Maratona', 180, 200, ['#ffd740', '#fffbe0', '#5c4600']]
  ];
  const STATIC_DEFINITIONS = [
    ...ASCLEPIO_MATERIALS.map(([name, ...colors], index) => ({
      id: `asclepio-${index + 1}`, family: 'asclepio', title: `Asclépio · ${name}`, colors,
      glow: index + 1 >= 14, iridescent: index + 1 === 20,
      rule: { type: 'level', min: (index + 1) * 5 }, svg: c => asclepioSvg(c, index + 1)
    })),
    // Ritmo Cardíaco em 6 níveis (Fernando, 2026-12-10): o 1º continua sendo o 'ecg' (nível 10), para ninguém perder.
    ...ECG_TIERS.map(([name, bpm, min, colors], index) => ({
      id: index ? `ecg-${index + 1}` : 'ecg', family: 'conquistas', title: index ? `Ritmo Cardíaco · ${name}` : 'Ritmo Cardíaco', colors, ecgTier: index + 1, bpm,
      rule: { type: 'activeDays', min }, svg: singleSvgs.ecg
    })),
    { id: 'chama', family: 'conquistas', title: 'Chama da Constância', colors: ['#ff7043', '#ffe0b2', '#7a1f00'], rule: { type: 'streak', min: 7 }, svg: singleSvgs.chama },
    { id: 'raio', family: 'conquistas', title: 'Combo Relâmpago', colors: ['#ffee58', '#fffde7', '#5d4b00'], rule: { type: 'combo', min: 25 }, svg: singleSvgs.raio },
    { id: 'desafiador', family: 'conquistas', title: 'Escudo do Desafiador', colors: ['#ef5350', '#ffebee', '#5b0f0f'], rule: { type: 'challengerVotes', min: 10 }, svg: singleSvgs.desafiador },
    { id: 'sinapse', family: 'conquistas', title: 'Sinapse', colors: ['#f06292', '#fce4ec', '#5a1033'], rule: { type: 'neuroAnswered', min: 100 }, svg: singleSvgs.sinapse },
    ...MARATONISTA_TIERS.map(([name, min, colors], index) => ({
      id: `maratonista-${index + 1}`, family: 'maratonista', title: `Maratonista · ${name}`, colors, glow: index + 1 >= 4,
      rule: { type: 'answered', min }, svg: c => maratonistaSvg(c, index + 1)
    })),
    ...CURADORIA_TIERS.map(([name, min, colors], index) => ({
      id: `curadoria-${index + 1}`, family: 'curadoria', title: `Curadoria · ${name}`, colors, glow: index + 1 >= 4,
      rule: { type: 'curatedAnswered', min }, svg: c => curadoriaSvg(c, index + 1, min)
    })),
    // Na Coleção o cartão mostra o fim do título: "Surpresa 50", "Virada 100"...
    ...MOMENTS.flatMap(([key, name, sym, short, verb, rare]) => MOMENT_TIERS.map(([tierName, baseMin, colors], index) => ({ tierName, colors, index, min: rare ? RARE_MOMENT_MINS[index] : baseMin })).map(({ tierName, min, colors, index }) => ({
      id: `momento-${key}-${index + 1}`, family: 'momentos', title: `${name} ${tierName} · ${short} ${min}`, colors, glow: index + 1 >= 4,
      moment: key, sym, tier: index + 1, verb, rule: { type: 'moment', key, min }
    })))
  ];

  function anualDefinition(year, tier) {
    const [name, min, colors] = ANUAL_TIERS[tier - 1];
    return {
      id: `anual-${year}-${tier}`, family: 'anual', title: `Anual ${year} · ${name}`, colors, year, tier,
      glow: tier >= 5, iridescent: tier === 6,
      rule: { type: 'yearAnswered', year, min }, svg: c => anualSvg(c, tier, year)
    };
  }
  function parseAnualId(id) {
    const match = /^anual-(\d{4})-([1-6])$/.exec(String(id || ''));
    if (!match) return null;
    const year = Number(match[1]);
    return year >= 2026 && year <= 2200 ? { year, tier: Number(match[2]) } : null;
  }

  function lacoDefinition(year, month) {
    const [name, theme, colors] = LACO_MONTHS[month - 1];
    return {
      id: `laco-${year}-${String(month).padStart(2, '0')}`, family: 'laco', title: `${name} ${year}`, theme, colors, year, month,
      rule: { type: 'monthAnswered', year, month, min: LACO_MIN_ANSWERS }, svg: c => lacoSvg(c, year)
    };
  }
  function parseLacoId(id) {
    const match = /^laco-(\d{4})-(\d{2})$/.exec(String(id || ''));
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    return year >= 2026 && year <= 2200 && month >= 1 && month <= 12 ? { year, month } : null;
  }

  // Molduras do ano corrente + laços conquistados em anos anteriores.
  function getDefinitions({ now = new Date(), unlockedIds = [] } = {}) {
    const year = now.getFullYear();
    const lacos = Array.from({ length: 12 }, (_, index) => lacoDefinition(year, index + 1));
    const previous = [...new Set(unlockedIds)]
      .map(parseLacoId)
      .filter(item => item && item.year < year)
      .sort((a, b) => b.year - a.year || a.month - b.month)
      .map(item => lacoDefinition(item.year, item.month));
    const anuais = Array.from({ length: ANUAL_TIERS.length }, (_, index) => anualDefinition(year, index + 1));
    const previousAnuais = [...new Set(unlockedIds)]
      .map(parseAnualId)
      .filter(item => item && item.year < year)
      .sort((a, b) => b.year - a.year || a.tier - b.tier)
      .map(item => anualDefinition(item.year, item.tier));
    return [...anuais, ...previousAnuais, ...STATIC_DEFINITIONS, ...lacos, ...previous];
  }
  function getDefinition(id) {
    const fixed = STATIC_DEFINITIONS.find(item => item.id === id);
    if (fixed) return fixed;
    const laco = parseLacoId(id);
    if (laco) return lacoDefinition(laco.year, laco.month);
    const anual = parseAnualId(id);
    return anual ? anualDefinition(anual.year, anual.tier) : null;
  }
  function isCatalogFrame(id) { return Boolean(getDefinition(id)); }

  const CONQUEST_SYMBOLS = { ecg: 'ecg', chama: 'flame', raio: 'bolt', desafiador: 'shield', sinapse: 'neuron' };
  const MONTH_ABBR = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
  const shortCount = value => (value >= 1000 ? `${String(value / 1000).replace('.', ',')} mil` : String(value));
  // Traduz a definição da moldura para o desenho em metal.
  function metalItem(definition) {
    const { family, colors } = definition;
    // Louros acadêmicos e Pulso Neon (molduras antigas, desenhadas no app): badge no mesmo estilo.
    if ((!family || family === 'louros') && Array.isArray(colors) && colors.length >= 3) {
      if (definition.type === 'laurel') return { family: 'louros', colors: [colors[1], colors[2], colors[0]], sym: 'text', text: `${definition.period}º`, pips: 0 };
      if (definition.type === 'neon') return { family: 'conquistas', colors, sym: 'ecg' };
      return null;
    }
    if (!definition.rule && family !== 'laco') return null;
    if (family === 'anual') return { family, colors, prism: definition.tier === 6, sym: 'text', text: String(definition.year).slice(2), ribbonLabel: String(definition.year), pips: definition.tier };
    if (family === 'asclepio') { const tier = Number(definition.id.split('-')[1]); return { family, colors, prism: false, theme: tier === 20 ? 'celestial' : '', sym: 'rod', ribbonLabel: ROMAN[tier], pips: tier === 20 ? 5 : ((tier - 1) % 4) + 1 }; }
    if (family === 'dominio') return { family, colors, prism: definition.tier === 6 && definition.collection === 'dominio', sym: definition.sym, theme: definition.theme, ribbonLabel: shortCount(definition.rule.min), pips: Math.min(5, definition.tier) };
    if (family === 'selo') { const ic = definition.icon || {}; return { family, colors, prism: definition.tier === 6, sym: ic.emoji ? 'emoji' : ic.text ? 'text' : ic.sym, text: ic.emoji || ic.text || '', ribbonLabel: shortCount(definition.rule.min), pips: Math.min(5, definition.tier) }; }
    if (family === 'conquistas' && definition.ecgTier) return { family, colors, sym: 'ecg', ecgTier: definition.ecgTier, bpm: definition.bpm, ribbonLabel: definition.ecgTier > 1 ? `${definition.bpm} BPM` : '', pips: definition.ecgTier };
    if (family === 'conquistas') return { family, colors, sym: CONQUEST_SYMBOLS[definition.id] || 'check' };
    if (family === 'maratonista' || family === 'curadoria') { const tier = Number(definition.id.split('-')[1]); return { family, colors, sym: family === 'maratonista' ? 'hourglass' : 'check', ribbonLabel: shortCount(definition.rule.min), pips: tier }; }
    if (family === 'laco') return { family, colors, sym: 'ribbon', ribbonLabel: `${MONTH_ABBR[definition.month - 1]} ${definition.year}` };
    if (family === 'momentos') return { family, colors, prism: definition.tier === 6, sym: definition.sym, ribbonLabel: shortCount(definition.rule.min), pips: Math.min(5, definition.tier) };
    return null;
  }
  // Locked = sem animação (a Coleção tem dezenas de molduras bloqueadas).
  const stripAnimation = svg => svg
    .replace(/<animateMotion\b[\s\S]*?<\/animateMotion>/g, '')
    .replace(/<animate(Transform)?\b[^>]*\/>/g, '');
  // O selo da base e a fita ficam num segundo <svg> (pf-front) acima da foto/iniciais.
  const FRONT_MARK = '<!--pf-front-->';
  function wrapMetal(art, { animate = true } = {}) {
    const body = animate ? art : stripAnimation(art);
    const at = body.indexOf(FRONT_MARK);
    const open = extra => `<svg class="profile-frame-svg pf-catalog pf-metal${extra}" viewBox="0 0 160 160" overflow="visible" aria-hidden="true">`;
    if (at < 0) return `${open('')}${body}</svg>`;
    return `${open('')}${body.slice(0, at)}</svg>${open(' pf-front')}${body.slice(at + FRONT_MARK.length)}</svg>`;
  }
  function buildSvg(id, options = {}) {
    const definition = getDefinition(id);
    if (!definition) return '';
    const item = metalItem(definition);
    return item ? wrapMetal(metalFrameSvg(item), options) : '';
  }

  // --- Molduras em metal (2026-12-07) --------------------------------------
  // Desenho único para todas as famílias: anel de metal em faixas com reflexo
  // girando, silhueta própria por família, selo com o símbolo na base e fita
  // com o rótulo. Quanto maior o nível (1 a 5), mais enfeites: gravação e
  // pedras, louros na frente do anel e brilhos, coroa, filigrana e órbita,
  // halo pulsando. As conquistas têm a moldura no tema (monitor, chamas,
  // raios, neurônios). Animação em SMIL (<animate>), que roda igual no Safari.
  const metalFrameSvg = (function createMetalFrames() {
    const F = f2;
    const P = (r, d, cx = 80, cy = 80) => [cx + r * Math.cos((d - 90) * Math.PI / 180), cy + r * Math.sin((d - 90) * Math.PI / 180)];
    let uid = 0;
    const ROM = ROMAN;
    const SYM = {
      rod: (c, w = 1) => `<line x1="0" y1="-20" x2="0" y2="20" stroke="${c}" stroke-width="${3.4 * w}" stroke-linecap="round"/><circle cx="0" cy="-20" r="${2.6 * w}" fill="${c}"/>` +
        `<path d="M-2 12 C-11 10 -10 4 0 3 C10 2 11 -4 0 -5 C-10 -6 -8 -12 0 -12" fill="none" stroke="${c}" stroke-width="${2.4 * w}" stroke-linecap="round"/><ellipse cx="3" cy="-12" rx="${3 * w}" ry="${2 * w}" fill="${c}"/>`,
      check: (c, w = 1) => `<path d="M-13 1 L-4 10 L14 -10" fill="none" stroke="${c}" stroke-width="${5 * w}" stroke-linecap="round" stroke-linejoin="round"/>`,
      ecg: (c, w = 1) => `<path d="M-22 2 H-11 L-7 -6 L-3 2 L1 -17 L6 16 L10 2 H22" fill="none" stroke="${c}" stroke-width="${3.4 * w}" stroke-linecap="round" stroke-linejoin="round"/>`,
      flame: (c, w = 1, c2) => `<path d="M0 20 C-16 15 -16 -4 -4 -20 C-4 -8 3 -6 6 -13 C17 -1 16 15 0 20Z" fill="${c}"/>` + (c2 ? `<path d="M0 16 C-7 13 -7 4 -1 -3 C0 2 4 3 5 0 C9 5 8 13 0 16Z" fill="${c2}"/>` : ''),
      bolt: (c) => `<path d="M4 -22 L-12 3 H-1 L-5 22 L12 -4 H1 Z" fill="${c}" stroke-linejoin="round"/>`,
      shield: (c, w = 1, c2) => `<path d="M-14 -16 H14 V0 C14 11 7 17 0 21 C-7 17 -14 11 -14 0Z" fill="${c}"/><path d="M0 -10 V13 M-8 -1 H8" stroke="${c2 || '#fff'}" stroke-width="${3.4 * w}" stroke-linecap="round"/>`,
      neuron: (c, w = 1) => `<circle r="7" fill="${c}"/>` + [0, 60, 120, 180, 240, 300].map((d, i) => { const [x, y] = P(19, d + 15, 0, 0); const [x2, y2] = P(i % 2 ? 23 : 21, d + 40, 0, 0); return `<path d="M0 0 L${F(x)} ${F(y)} L${F(x2)} ${F(y2)}" stroke="${c}" stroke-width="${2.4 * w}" fill="none" stroke-linecap="round"/><circle cx="${F(x)}" cy="${F(y)}" r="2.6" fill="${c}"/>`; }).join(''),
      hourglass: (c, w = 1) => `<path d="M-11 -18 H11 M-11 18 H11" stroke="${c}" stroke-width="${3.4 * w}" stroke-linecap="round"/><path d="M-8 -16 H8 C8 -6 2 -3 0 0 C2 3 8 6 8 16 H-8 C-8 6 -2 3 0 0 C-2 -3 -8 -6 -8 -16Z" fill="none" stroke="${c}" stroke-width="${2.4 * w}" stroke-linejoin="round"/><path d="M-5 13 H5 L0 6Z" fill="${c}"/>`,
      ribbon: (c, w = 1) => `<path d="M0 2 C-12 -12 -6 -22 0 -15 C6 -22 12 -12 0 2 L-10 22 M0 2 L10 22" fill="none" stroke="${c}" stroke-width="${5.2 * w}" stroke-linecap="round" stroke-linejoin="round"/>`,
      // Momentos especiais (2026-12-08)
      card: (c) => `<g transform="rotate(-10)"><rect x="-13" y="-19" width="26" height="38" rx="5" fill="none" stroke="${c}" stroke-width="3.4"/><text x="0" y="9" text-anchor="middle" font-family="Inter, Arial" font-size="24" font-weight="900" fill="${c}">?</text></g>`,
      buoy: (c) => `<circle r="16" fill="none" stroke="${c}" stroke-width="8"/>` + [45, 135, 225, 315].map(a => `<path d="M0 -20 V-12" transform="rotate(${a})" stroke="#000" stroke-opacity=".45" stroke-width="5"/>`).join('') + `<circle r="21" fill="none" stroke="${c}" stroke-width="1.6"/>`,
      // Revanche (2026-12-09): explosão com "KO", como o selo do Nocaute (a luva antiga não lia bem).
      glove: (c) => `<path d="M${Array.from({ length: 24 }, (_, i) => { const r = i % 2 ? 13 : 21; const a = (i * 15 - 90) * Math.PI / 180; return `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`; }).join(' L')}Z" fill="${c}"/><text x="0" y="6.5" text-anchor="middle" font-family="Sora, 'Arial Black', Arial, sans-serif" font-weight="900" font-size="17" fill="#000" fill-opacity=".38" letter-spacing="-1">KO</text>`,
      crown: (c) => `<path d="M-18 12 L-20 -10 L-9 0 L0 -16 L9 0 L20 -10 L18 12Z" fill="${c}" stroke-linejoin="round"/><rect x="-18" y="13" width="36" height="6" rx="2" fill="${c}"/>`,
      star: (c) => `<path d="M0 -21 L6 -7 L21 -6 L9 4 L13 19 L0 11 L-13 19 L-9 4 L-21 -6 L-6 -7Z" fill="${c}" stroke-linejoin="round"/>`,
      cup: (c) => `<path d="M-15 -4 H11 V8 C11 15 6 19 -2 19 C-10 19 -15 15 -15 8Z" fill="${c}"/><path d="M11 0 C19 0 19 10 11 10" fill="none" stroke="${c}" stroke-width="3.4"/><path d="M-8 -9 C-11 -13 -5 -15 -8 -20 M0 -9 C-3 -13 3 -15 0 -20" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`,
      flag: (c) => `<line x1="-14" y1="-20" x2="-14" y2="21" stroke="${c}" stroke-width="3.4" stroke-linecap="round"/>` + [0, 1, 2, 3].map(r => [0, 1, 2, 3].map(k => ((r + k) % 2 ? '' : `<rect x="${-12 + k * 7.5}" y="${-19 + r * 6}" width="7.5" height="6" fill="${c}"/>`)).join('')).join('') + `<rect x="-12" y="-19" width="30" height="24" fill="none" stroke="${c}" stroke-width="1.6"/>`,
      stetho: (c) => `<path d="M-12 -20 V-6 C-12 4 12 4 12 -6 V-20" fill="none" stroke="${c}" stroke-width="3.4" stroke-linecap="round"/><path d="M0 2 V8 C0 16 12 18 14 10" fill="none" stroke="${c}" stroke-width="3.4" stroke-linecap="round"/><circle cx="14" cy="8" r="6" fill="${c}"/>`,
      target: (c) => `<circle r="19" fill="none" stroke="${c}" stroke-width="3.4"/><circle r="11" fill="none" stroke="${c}" stroke-width="3.4"/><circle r="4" fill="${c}"/>`,
      pen: (c) => `<path d="M-16 18 L-12 6 L10 -16 C13 -19 18 -14 15 -11 L-7 11Z" fill="${c}"/><path d="M-16 18 L-12 6 L-7 11Z" fill="#000" fill-opacity=".35"/><path d="M-4 20 H18" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`,
      clock: (c) => `<circle r="17" fill="none" stroke="${c}" stroke-width="3.6"/><path d="M0 -10 V0 L8 6" fill="none" stroke="${c}" stroke-width="3.6" stroke-linecap="round"/><path d="M-20 -12 A23 23 0 0 1 -12 -20" stroke="${c}" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M-21 -20 L-12 -20 L-19 -12" fill="${c}"/>`,
      // Coleções do domínio (2026-12-10)
      summit: (c) => `<path d="M-21 17 L-6 -5 L0 3 L7 -9 L21 17Z" fill="${c}" stroke-linejoin="round"/><path d="M7 -9 V-22 L17 -18.5 L7 -15" fill="${c}" stroke="${c}" stroke-width="2" stroke-linejoin="round"/><path d="M-6 -5 L-2 1 L-9 1Z M7 -9 L11 -2 L3 -2Z" fill="#fff" fill-opacity=".55"/>`,
      moon: (c) => `<path d="M5 -19 A19.5 19.5 0 1 0 5 19 A15 15 0 1 1 5 -19Z" fill="${c}"/><path d="M15 -13 L16.6 -9.4 L20.5 -9 L17.5 -6.4 L18.4 -2.5 L15 -4.6 L11.6 -2.5 L12.5 -6.4 L9.5 -9 L13.4 -9.4Z" fill="${c}"/>`,
      constel: (c) => `<path d="M-17 13 L-6 -2 L4 -15 L15 -4 L9 14" fill="none" stroke="${c}" stroke-width="1.8" stroke-opacity=".75"/>` + [[-17, 13, 4], [-6, -2, 5], [4, -15, 5.5], [15, -4, 4.5], [9, 14, 4]].map(([x, y, r]) => `<path d="M${x} ${y - r} L${x + r * .28} ${y - r * .28} L${x + r} ${y} L${x + r * .28} ${y + r * .28} L${x} ${y + r} L${x - r * .28} ${y + r * .28} L${x - r} ${y} L${x - r * .28} ${y - r * .28}Z" fill="${c}"/>`).join(''),
      quill: (c) => `<path d="M-15 21 C-9 5 2 -11 19 -21 C17 -6 7 7 -9 15Z" fill="${c}"/><path d="M-15 21 L13 -15" stroke="#000" stroke-opacity=".35" stroke-width="1.4"/><path d="M-20 21 C-18 18 -15 18 -13 21" stroke="${c}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
      bulb: (c) => `<path d="M0 -21 C12 -21 18 -12 18 -4 C18 5 10 9 9 15 H-9 C-10 9 -18 5 -18 -4 C-18 -12 -12 -21 0 -21Z" fill="${c}"/><rect x="-8" y="16.5" width="16" height="3" rx="1.5" fill="${c}"/><rect x="-6" y="21" width="12" height="2.6" rx="1.3" fill="${c}"/><text x="0" y="5" text-anchor="middle" font-family="Sora, Inter, Arial" font-size="20" font-weight="900" fill="#000" fill-opacity=".38">?</text>`,
      clip: (c) => `<rect x="-14" y="-17" width="28" height="38" rx="4" fill="${c}"/><rect x="-7" y="-21" width="14" height="8" rx="2.5" fill="${c}" stroke="#000" stroke-opacity=".35" stroke-width="1.4"/><path d="M0 -4 V12 M-8 4 H8" stroke="#000" stroke-opacity=".38" stroke-width="4" stroke-linecap="round"/>`,
      eye: (c) => `<path d="M-22 0 C-12 -15 12 -15 22 0 C12 15 -12 15 -22 0Z" fill="none" stroke="${c}" stroke-width="3.4" stroke-linejoin="round"/><circle r="8.5" fill="${c}"/><circle r="3.6" fill="#000" fill-opacity=".45"/><circle cx="-3" cy="-3" r="2" fill="#fff"/>`,
      stairs: (c) => `<path d="M-20 19 V9 H-9 V-1 H2 V-11 H13 V19Z" fill="${c}"/><path d="M-17 2 L4 -19 M4 -19 H-5 M4 -19 V-10" fill="none" stroke="${c}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`,
      calcheck: (c) => `<rect x="-18" y="-15" width="36" height="34" rx="5" fill="none" stroke="${c}" stroke-width="3.4"/><path d="M-18 -5 H18" stroke="${c}" stroke-width="3.4"/><path d="M-9 -20 V-11 M9 -20 V-11" stroke="${c}" stroke-width="3.4" stroke-linecap="round"/><path d="M-8 7 L-2 13 L9 1" fill="none" stroke="${c}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`,
      sun: (c) => `<circle r="9.5" fill="${c}"/>` + Array.from({ length: 12 }, (_, i) => `<path d="M0 -13 L${i % 2 ? 2 : 3} ${i % 2 ? -18 : -21} L0 ${i % 2 ? -20 : -24} L${i % 2 ? -2 : -3} ${i % 2 ? -18 : -21}Z" fill="${c}" transform="rotate(${i * 30})"/>`).join(''),
      spark: (c) => `<path d="M-3 -21 L1 -5 L17 -1 L1 3 L-3 19 L-7 3 L-23 -1 L-7 -5Z" fill="${c}"/><path d="M15 -19 L16.5 -14.5 L21 -13 L16.5 -11.5 L15 -7 L13.5 -11.5 L9 -13 L13.5 -14.5Z" fill="${c}"/><circle cx="15" cy="13" r="2.6" fill="${c}"/>`,
      emoji: (c, t) => `<text x="0" y="9" text-anchor="middle" font-size="26" font-family="'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif">&#8203;${t}</text>`,
      text: (c, t, size = 22) => `<text x="0" y="${F(size * .36)}" text-anchor="middle" font-family="Sora, Inter, Arial" font-size="${size}" font-weight="800" fill="${c}" letter-spacing="-.5">${t}</text>`,
    };
    const polygon = (n, r, rot = 0) => 'M' + Array.from({ length: n }, (_, i) => P(r, i * 360 / n + rot).map(F).join(' ')).join(' L') + 'Z';
    const scallop = (r, n, depth) => { let s = ''; for (let i = 0; i <= n * 4; i++) { const d = i * 360 / (n * 4); const rr = r + (i % 2 ? 0 : depth) * (i % 4 === 0 ? 1 : 0.4); const [x, y] = P(rr, d); s += (i ? 'L' : 'M') + F(x) + ' ' + F(y); } return s + 'Z'; };
    function symFor(it, color) {
      const k = it.sym;
      if (k === 'flame') return SYM.flame(color, 1, it.colors[0]);
      if (k === 'shield') return SYM.shield(color, 1, it.colors[2]);
      if (k === 'text') return SYM.text(color, it.text, it.text.length > 2 ? 15 : 22);
      if (k === 'emoji') return SYM.emoji(color, it.text);
      return SYM[k](color, 1);
    }
    // Direção A detalhada: metal com reflexo, brilho e animação (SVG + SMIL).
    function rankOf(it) {
      const f = it.family;
      if (f === 'anual') return [1, 2, 2, 3, 4, 5][it.pips - 1];
      if (f === 'asclepio') { const t = ROM.indexOf(it.ribbonLabel); return Math.min(5, Math.ceil(t / 4)); }
      if (f === 'maratonista' || f === 'curadoria' || f === 'momentos' || f === 'dominio' || f === 'selo') return it.pips;
      if (f === 'conquistas') return it.ecgTier ? [3, 3, 3, 4, 4, 5][it.ecgTier - 1] : 3;
      if (f === 'laco') return 2;
      if (f === 'louros') { const n = parseInt(it.text); return n <= 3 ? 2 : n <= 8 ? 3 : n <= 11 ? 4 : 5; }
      return 2;
    }
    const star = (x, y, s, fill, delay, dur = 2.4) => `<g transform="translate(${F(x)} ${F(y)})"><path d="M0 ${-s} L${s * .22} ${-s * .22} L${s} 0 L${s * .22} ${s * .22} L0 ${s} L${-s * .22} ${s * .22} L${-s} 0 L${-s * .22} ${-s * .22}Z" fill="${fill}" opacity="0"><animate attributeName="opacity" values="0;1;0;0" keyTimes="0;.15;.35;1" dur="${dur}s" begin="${delay}s" repeatCount="indefinite"/><animateTransform attributeName="transform" type="scale" values=".2;1.15;.2;.2" keyTimes="0;.15;.35;1" dur="${dur}s" begin="${delay}s" repeatCount="indefinite"/></path></g>`;
    function lux(it) {
      const c = it.colors, id = 'l' + (++uid), R = rankOf(it), fam = it.family, pr = it.prism;
      // metal em faixas: claro, principal, escuro, claro, principal (dá a sensação de metal polido)
      const band = pr
        ? `<linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e9fdff"/><stop offset=".2" stop-color="#8ef3ff"/><stop offset=".4" stop-color="#c9a7ff"/><stop offset=".6" stop-color="#ffb3d9"/><stop offset=".8" stop-color="#ffe28a"/><stop offset="1" stop-color="#8ef3ff"/>${'<animateTransform attributeName="gradientTransform" type="rotate" values="0 .5 .5;360 .5 .5" dur="8s" repeatCount="indefinite"/>'}</linearGradient>`
        : `<linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c[1]}"/><stop offset=".28" stop-color="${c[0]}"/><stop offset=".48" stop-color="${c[2]}"/><stop offset=".62" stop-color="${c[1]}"/><stop offset=".8" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient>`;
      const defs = `<defs>${band}
       <linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></linearGradient>
       <linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="0"><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".95"/><stop offset=".65" stop-color="#fff" stop-opacity="0"/>
         <animateTransform attributeName="gradientTransform" type="rotate" values="0 .5 .5;360 .5 .5" dur="${R >= 4 ? 3.2 : 4.5}s" repeatCount="indefinite"/></linearGradient>
       <radialGradient id="${id}g" cx=".5" cy=".5" r=".5"><stop offset=".6" stop-color="${pr ? '#c9a7ff' : c[0]}" stop-opacity=".55"/><stop offset="1" stop-color="${pr ? '#c9a7ff' : c[0]}" stop-opacity="0"/></radialGradient>
       <linearGradient id="${id}x" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
       <clipPath id="${id}rc"><path d="M8 0 H152 V170 H8Z"/></clipPath></defs>`;
      const M = `url(#${id}m)`;
      let s = defs;
      // halo pulsando (nível 5)
      if (R >= 5) s += `<circle cx="80" cy="82" r="80" fill="url(#${id}g)"><animate attributeName="opacity" values=".35;.9;.35" dur="2.6s" repeatCount="indefinite"/><animate attributeName="r" values="74;82;74" dur="2.6s" repeatCount="indefinite"/></circle>`;
      // anel externo de marcas girando (nível 4+)
      const th = it.theme || '';
      if (th === 'celestial' || th === 'constellation') s += outerHalo('estrelas', c, pr, id);
      else if (R >= 4 && th !== 'sun') s += outerHalo('filigrana', c, pr, id);
      // silhueta da família
      let shape;
      if (fam === 'anual') shape = polygon(6, 72, 0);
      else if (fam === 'laco') shape = scallop(68, 16, 6);
      else if (fam === 'conquistas' && (it.sym === 'shield')) shape = scallop(69, 12, 5);
      else if (fam === 'selo') shape = scallop(69, 18, 3.4);
      else if (it.theme === 'stamp') shape = scallop(68, 22, 2.6);
      else shape = `M80 12 A68 68 0 1 1 79.99 12Z`;
      if (fam === 'laco') s += `<path d="M62 126 L48 158 L60 153 L66 165 L78 132Z M98 126 L112 158 L100 153 L94 165 L82 132Z" fill="${M}" stroke="${c[2]}" stroke-width="1.4" stroke-linejoin="round"/>`;
      s += `<path d="${shape}" fill="${c[2]}" stroke="${M}" stroke-width="5" stroke-linejoin="round"/>`;
      s += `<path d="${shape}" fill="none" stroke="url(#${id}b)" stroke-width="1.4" stroke-linejoin="round" transform="translate(80 80) scale(.93) translate(-80 -80)" opacity=".8"/>`;
      const bandMode = (fam === 'conquistas' && (it.sym === 'ecg' || it.sym === 'neuron')) || ['celestial', 'constellation', 'synapse', 'monitor'].includes(th);
      if (bandMode) {
        // faixa escura (monitor / tecido / céu) entre dois aros de metal
        s += `<circle cx="80" cy="80" r="52.5" fill="none" stroke="${th === 'celestial' || th === 'constellation' ? '#070a2a' : '#071018'}" stroke-width="14"/><circle cx="80" cy="80" r="52.5" fill="none" stroke="${c[2]}" stroke-width="14" opacity=".55"/>`;
        s += `<circle cx="80" cy="80" r="45.5" fill="none" stroke="${M}" stroke-width="3"/><circle cx="80" cy="80" r="59.5" fill="none" stroke="${M}" stroke-width="3"/><circle cx="80" cy="80" r="59.5" fill="none" stroke="url(#${id}s)" stroke-width="3"/>`;
      } else {
      // anel principal metálico, grosso, com chanfro e reflexo correndo
      s += `<circle cx="80" cy="80" r="52" fill="none" stroke="${c[2]}" stroke-width="12"/>`;
      s += `<circle cx="80" cy="80" r="52" fill="none" stroke="${M}" stroke-width="9"/>`;
      s += `<circle cx="80" cy="80" r="52" fill="none" stroke="url(#${id}b)" stroke-width="9" opacity=".55"/>`;
      s += `<circle cx="80" cy="80" r="52" fill="none" stroke="url(#${id}s)" stroke-width="9" opacity="${R >= 3 ? .95 : .7}" style="mix-blend-mode:screen"/>`;
      // marcas gravadas no anel (nível 2+)
      if (R >= 2) s += `<g opacity=".55">` + Array.from({ length: 48 }, (_, i) => { const [x1, y1] = P(48.5, i * 7.5); const [x2, y2] = P(55.5, i * 7.5); return `<line x1="${F(x1)}" y1="${F(y1)}" x2="${F(x2)}" y2="${F(y2)}" stroke="${c[2]}" stroke-width=".7"/>`; }).join('') + `</g>`;
      }
      if (!bandMode) s += `<circle cx="80" cy="80" r="46.5" fill="none" stroke="${c[2]}" stroke-width="1.6"/><circle cx="80" cy="80" r="57.5" fill="none" stroke="${c[1]}" stroke-width=".8" opacity=".8"/>`;
      // louros na frente do anel (nível 3+ e Louros acadêmicos)
      if ((R >= 3 && fam !== 'conquistas' && fam !== 'dominio') || fam === 'louros' || th === 'laurel') s += laurelWreath(pr ? ['#c9a7ff', '#ffffff', '#3b1c6b'] : [c[0], c[1], c[2]], { pairs: R >= 4 ? 10 : 7, radius: 56, leafRy: 7, leafRx: 3 });
      // pedras lapidadas nas laterais (nível 2+)
      const gemAt = (ang, sz) => { const [x, y] = P(52, ang); return `<g transform="translate(${F(x)} ${F(y)})"><path d="M0 ${-sz} L${sz * .8} 0 L0 ${sz} L${-sz * .8} 0Z" fill="${pr ? '#ffffff' : c[1]}" stroke="${c[2]}" stroke-width="1"/><path d="M0 ${-sz} L${sz * .8} 0 L0 0Z" fill="#fff" opacity=".7"/><path d="M0 ${sz} L${-sz * .8} 0 L0 0Z" fill="${c[2]}" opacity=".35"/></g>`; };
      if (R >= 2 && !bandMode) s += gemAt(90, 6) + gemAt(270, 6);
      if (R >= 4) s += gemAt(45, 4.5) + gemAt(315, 4.5) + gemAt(135, 4.5) + gemAt(225, 4.5);
      // asas (Asclépio/Curadoria nível 3+)
      if ((fam === 'asclepio' || fam === 'curadoria') && R >= 3) s += [-1, 1].map(sd => `<g transform="translate(${80 + sd * 56} 96) scale(${sd} 1)"><path d="M0 0 C10 -14 24 -17 32 -13 C25 -9 21 -4 15 0 C22 -1 26 1 28 3 C19 8 9 8 0 6Z" fill="${M}" stroke="${c[2]}" stroke-width="1.1" stroke-linejoin="round"/></g>`).join('');
      // coroa (nível 4+)
      if (R >= 4) {
        const gemC = pr ? '#ff7ac3' : (fam === 'anual' && it.pips === 5 ? '#ffd6e2' : '#e53958');
        const gemB = pr ? '#7fe7ff' : '#3d7bf0';
        s += `<g>` +
          // pontas da coroa (5), com recorte interno e sombra
          `<path d="M58 27 L56 9 L65 16 L70 4 L76 14 L80 0 L84 14 L90 4 L95 16 L104 9 L102 27 Z" fill="${M}" stroke="${c[2]}" stroke-width="1.4" stroke-linejoin="round"/>` +
          `<path d="M61 24 L60 14 L66 19 L70 9 L75 18 L80 6 L85 18 L90 9 L94 19 L100 14 L99 24 Z" fill="none" stroke="url(#${id}b)" stroke-width="1" opacity=".8"/>` +
          // arcos internos
          `<path d="M66 26 Q70 16 76 15 M94 26 Q90 16 84 15 M80 26 V8" stroke="${c[2]}" stroke-width=".8" fill="none" opacity=".55"/>` +
          // pérolas nas pontas
          [[56, 9, 2.3], [70, 4, 2.6], [80, 0, 3], [90, 4, 2.6], [104, 9, 2.3]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="${c[2]}" stroke-width=".8"/><circle cx="${x - r * .35}" cy="${y - r * .35}" r="${r * .35}" fill="#fff"/>`).join('') +
          // faixa da base com pedras
          `<rect x="56" y="24" width="48" height="8" rx="2.5" fill="${M}" stroke="${c[2]}" stroke-width="1.3"/>` +
          `<rect x="56" y="24" width="48" height="8" rx="2.5" fill="url(#${id}s)" opacity=".8"/>` +
          `<path d="M58 26 H102" stroke="#fff" stroke-width=".7" opacity=".7"/>` +
          `<g transform="translate(80 28)"><path d="M0 -4.2 L3.2 0 L0 4.2 L-3.2 0Z" fill="${gemC}" stroke="${c[2]}" stroke-width=".7"/><path d="M0 -4.2 L3.2 0 L0 0Z" fill="#fff" opacity=".6"/></g>` +
          [-1, 1].map(d => `<g transform="translate(${80 + d * 12} 28)"><circle r="2.6" fill="${gemB}" stroke="${c[2]}" stroke-width=".6"/><circle cx="-.8" cy="-.8" r=".9" fill="#fff"/></g>`).join('') +
          [-1, 1].map(d => `<circle cx="${80 + d * 20}" cy="28" r="1.4" fill="#fff" stroke="${c[2]}" stroke-width=".5"/>`).join('') +
          // cruz no topo e brilho piscando
          `<path d="M80 -9 V-1 M76.5 -5.5 H83.5" stroke="${M}" stroke-width="2.4" stroke-linecap="round"/>` +
          star(80, -5, 6, '#ffffff', .2, 2) +
          `</g>`;
      }
      else if (fam !== 'anual' && !bandMode) s += gemAt(0, 6).replace(/translate\([^)]*\)/, 'translate(80 28)');
      if (fam === 'conquistas') s += themeLayer(it, id);
      if (fam === 'momentos') s += momentLayer(it);
      if (th) s += themeExtra(it, id);
      // Daqui para baixo (selo e fita) vai numa camada por cima da foto (pedido do Fernando, 2026-12-10).
      s += FRONT_MARK;
      // miolo vazio: as iniciais ficam no HTML, por baixo do furo
      // selo da família na base + fita com rótulo
      s += `<g transform="translate(80 132)"><circle r="14" fill="${c[2]}" stroke="${M}" stroke-width="3"/><circle r="14" fill="none" stroke="url(#${id}s)" stroke-width="3"/><g transform="scale(.52)">${symFor(it, pr ? '#ffffff' : c[1])}</g></g>`;
      const lab = it.ribbonLabel || '';
      const W = Math.max(28, lab.length * 3.4 + 9), RB = `M${-W} -8.5 H${W} L${W - 6} 0 L${W} 8.5 H${-W} L${-W + 6} 0Z`;
      if (lab) s += `<g transform="translate(80 155)"><path d="${RB}" fill="${M}" stroke="${c[2]}" stroke-width="1.3" stroke-linejoin="round"/>` +
        `<clipPath id="${id}rb"><path d="${RB}"/></clipPath><g clip-path="url(#${id}rb)"><rect x="-60" y="-9" width="14" height="18" fill="url(#${id}x)" opacity="${R >= 2 ? .85 : .5}" transform="skewX(-20)"><animate attributeName="x" values="-70;60;60" keyTimes="0;.4;1" dur="${R >= 4 ? 2.6 : 3.8}s" repeatCount="indefinite"/></rect></g>` +
        `<g stroke="${pr ? '#3b1c6b' : c[2]}" stroke-width="2.6" paint-order="stroke" stroke-linejoin="round">${SYM.text('#ffffff', lab, 10.5)}</g></g>`;
      // brilhos (nível 3+) e órbitas (nível 4+)
      if (R >= 3) s += [[28, 1], [64, .7], [300, .9], [332, .75], [118, .6], [242, .65]].slice(0, R >= 4 ? 6 : 3).map(([a, k], i) => { const [x, y] = P(77, a); return star(x, y, 6 * k, '#ffffff', (i * .45).toFixed(2)); }).join('');
      if (R >= 4) s += `<g><circle cx="80" cy="${80 - 64}" r="2.6" fill="#fff"/><circle cx="80" cy="${80 - 64}" r="5" fill="#fff" opacity=".35"/><animateTransform attributeName="transform" type="rotate" values="0 80 80;360 80 80" dur="5s" repeatCount="indefinite"/></g>`;
      if (R >= 5) s += `<g><circle cx="80" cy="${80 + 64}" r="2.2" fill="${pr ? '#ffe28a' : c[1]}"/><animateTransform attributeName="transform" type="rotate" values="360 80 80;0 80 80" dur="7s" repeatCount="indefinite"/></g>`;
      return s;
    }
    // Enfeite dos momentos especiais em volta do anel: cartas, boia, luvas, relógio.
    function momentLayer(it) {
      const [m, l, d] = it.prism ? ['#c9a7ff', '#ffffff', '#3b1c6b'] : it.colors;
      const k = it.sym, R = it.pips;
      const at = (r, deg, inner, rot = deg, sc = 1) => { const [x, y] = P(r, deg); return `<g transform="translate(${F(x)} ${F(y)}) rotate(${rot}) scale(${sc})">${inner}</g>`; };
      const sway = i => `<animateTransform attributeName="transform" additive="sum" type="rotate" values="-8;8;-8" dur="${(2 + i * .3).toFixed(1)}s" repeatCount="indefinite"/>`;
      let s = '';
      if (k === 'card') [40, 320, 140, 220].slice(0, R >= 3 ? 4 : 2).forEach((a, i) => {
        s += at(70, a, `<g>${sway(i)}<rect x="-8" y="-11" width="16" height="22" rx="3" fill="${l}" stroke="${d}" stroke-width="1.6"/><text x="0" y="5" text-anchor="middle" font-family="Inter, Arial" font-size="13" font-weight="900" fill="${d}">?</text></g>`, a + (i % 2 ? -18 : 18));
      });
      if (k === 'buoy') s += `<circle cx="80" cy="80" r="52" fill="none" stroke="#fff" stroke-width="9" stroke-dasharray="20.4 61.3" stroke-dashoffset="10" opacity=".9"/><circle cx="80" cy="80" r="64" fill="none" stroke="${l}" stroke-width="2" stroke-dasharray="6 5" opacity=".9"/>`;
      // Luvas em emoji 🥊 (pedido do Fernando, 2026-12-10), uma de cada lado, socando para dentro.
      if (k === 'glove') [[90, -1], [270, 1]].forEach(([a, f], i) => {
        s += at(69, a, `<g transform="scale(${f} 1)">${sway(i)}<text x="0" y="8" text-anchor="middle" font-size="22" font-family="'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif">&#8203;🥊</text></g>`, 0);
      });
      if (k === 'clock') {
        for (let i = 0; i < 12; i++) { const [x1, y1] = P(61, i * 30); const [x2, y2] = P(i % 3 ? 65 : 68, i * 30); s += `<line x1="${F(x1)}" y1="${F(y1)}" x2="${F(x2)}" y2="${F(y2)}" stroke="${i % 3 ? l : '#fff'}" stroke-width="${i % 3 ? 1.6 : 3}" stroke-linecap="round"/>`; }
        s += `<g><circle cx="80" cy="14" r="3" fill="${l}"/><animateTransform attributeName="transform" type="rotate" values="0 80 80;360 80 80" dur="6s" repeatCount="indefinite"/></g>`;
      }
      const miniCrown = `<path d="M-9 6 L-10 -5 L-4 0 L0 -8 L4 0 L10 -5 L9 6Z" fill="${m}" stroke="${d}" stroke-width="1.2" stroke-linejoin="round"/>`;
      if (k === 'crown') [62, 118, 242, 298].forEach(a => { s += at(70, a, miniCrown, a); });
      if (k === 'star') for (let i = 0; i < 8; i++) s += at(69, i * 45 + 22.5, `<path d="M0 -7 L2 -2 L7 -2 L3 1.5 L4.5 7 L0 3.5 L-4.5 7 L-3 1.5 L-7 -2 L-2 -2Z" fill="#FFE27A" stroke="${d}" stroke-width=".8"><animate attributeName="opacity" values="1;.35;1" dur="${(1.6 + i * .2).toFixed(1)}s" repeatCount="indefinite"/></path>`, 0);
      if (k === 'cup') [[-10, 0], [0, .4], [10, .8]].forEach(([dx, dl]) => { s += `<path d="M${80 + dx} 22 C${74 + dx} 16 ${86 + dx} 12 ${80 + dx} 6" fill="none" stroke="${l}" stroke-width="2.4" stroke-linecap="round" opacity=".9"><animate attributeName="opacity" values="0;.9;0" dur="2.4s" begin="${dl}s" repeatCount="indefinite"/></path>`; });
      if (k === 'flag') s += `<circle cx="80" cy="80" r="63" fill="none" stroke="#111" stroke-width="5"/><circle cx="80" cy="80" r="63" fill="none" stroke="#fff" stroke-width="5" stroke-dasharray="4.95 4.95"/>`;
      if (k === 'stetho') {
        const [ax, ay] = P(66, 235), [bx, by] = P(66, 125);
        s += `<path d="M${F(ax)} ${F(ay)} A66 66 0 0 1 ${F(bx)} ${F(by)}" fill="none" stroke="${d}" stroke-width="5" stroke-linecap="round"/><path d="M${F(ax)} ${F(ay)} A66 66 0 0 1 ${F(bx)} ${F(by)}" fill="none" stroke="${m}" stroke-width="3" stroke-linecap="round"/>` + at(66, 125, `<circle r="7" fill="${m}" stroke="${d}" stroke-width="1.6"/><circle r="3.5" fill="${l}"/>`, 0);
      }
      if (k === 'target') s += `<circle cx="80" cy="80" r="63" fill="none" stroke="${l}" stroke-width="1.6" stroke-dasharray="2 4"/><circle cx="80" cy="80" r="68" fill="none" stroke="${m}" stroke-width="1.4"/>` + at(70, 45, `<path d="M0 -16 V10 M-4 -10 L0 -16 L4 -10 M-4 10 L0 6 L4 10" stroke="${l}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`, 225);
      if (k === 'pen') [[115, 1], [245, -1]].forEach(([a, f]) => { s += at(70, a, `<path d="M0 -14 C6 -6 6 6 0 14 C-6 6 -6 -6 0 -14Z" fill="${l}" stroke="${d}" stroke-width="1.2"/><path d="M0 -12 V12" stroke="${d}" stroke-width="1"/>`, a + f * 20); });
      return s;
    }
    // Camadas temáticas das Conquistas: a moldura inteira lembra o tema.
    function jag(x1, y1, x2, y2, n, amp, seed) {
      let d = `M${F(x1)} ${F(y1)}`; const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
      for (let i = 1; i < n; i++) { const t = i / n, o = (((i * 7 + seed * 13) % 5) - 2) / 2 * amp; d += ` L${F(x1 + dx * t + nx * o)} ${F(y1 + dy * t + ny * o)}`; }
      return d + ` L${F(x2)} ${F(y2)}`;
    }
    function themeLayer(it, id) {
      const c = it.colors, k = it.sym; let s = '';
      if (k === 'bolt') {
        const arc = seed => { let d = ''; for (let i = 0; i <= 48; i++) { const a = i * 7.5, r = 52 + (((i * 5 + seed * 3) % 7) - 3) * 1.4; const [x, y] = P(r, a); d += (i ? 'L' : 'M') + F(x) + ' ' + F(y); } return d; };
        s += `<path d="${arc(1)}" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"><animate attributeName="d" values="${arc(1)};${arc(2)};${arc(3)};${arc(1)}" dur=".4s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;.35;1;.6;1" dur=".8s" repeatCount="indefinite"/></path>`;
        s += `<path d="${arc(4)}" fill="none" stroke="${c[1]}" stroke-width="1.2"><animate attributeName="d" values="${arc(4)};${arc(5)};${arc(6)};${arc(4)}" dur=".55s" repeatCount="indefinite"/></path>`;
        // raios grandes que nascem fora e atravessam o anel, um de cada vez
        [25, 95, 160, 220, 290, 335].forEach((a, i) => {
          const [x1, y1] = P(84, a - 8), [x2, y2] = P(48, a + 6);
          const main = jag(x1, y1, x2, y2, 7, 7, i), [bx, by] = P(76, a - 2), [bx2, by2] = P(90, a + 16);
          const begin = (i * 0.42).toFixed(2);
          s += `<g opacity="0"><path d="${main}" fill="none" stroke="${c[0]}" stroke-width="9" stroke-linejoin="round" opacity=".35"/><path d="${main}" fill="none" stroke="${c[1]}" stroke-width="4.5" stroke-linejoin="round"/><path d="${main}" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="${jag(bx, by, bx2, by2, 4, 4, i + 2)}" fill="none" stroke="#fff" stroke-width="1.5"/>` +
            `<circle cx="${F(x2)}" cy="${F(y2)}" r="7" fill="#fff" opacity=".6"/>` +
            `<animate attributeName="opacity" values="0;1;.15;1;0;0" keyTimes="0;.04;.08;.13;.22;1" dur="2.5s" begin="${begin}s" repeatCount="indefinite"/></g>`;
        });
        s += `<circle cx="80" cy="80" r="52" fill="none" stroke="#fff" stroke-width="10" opacity="0"><animate attributeName="opacity" values="0;.55;0;0" keyTimes="0;.04;.14;1" dur="1.25s" begin=".42s" repeatCount="indefinite"/></circle>`;
      }
      if (k === 'neuron') {
        // a faixa vira um tecido neural: 6 neurônios na faixa, axônios ondulados ligando um ao outro,
        // dendritos ramificados para fora e sinais elétricos correndo; a sinapse acende quando o sinal chega
        const N = 6, soma = [];
        for (let i = 0; i < N; i++) soma.push(i * 60 + 30);
        let net = '', sig = '';
        soma.forEach((a, i) => {
          const [x, y] = P(52.5, a);
          // dendritos em árvore para fora
          [-1, 0, 1].forEach(j => {
            const [x2, y2] = P(66, a + j * 9), [x3, y3] = P(74, a + j * 9 - 5), [x4, y4] = P(75, a + j * 9 + 5);
            net += `<path d="M${F(x)} ${F(y)} L${F(x2)} ${F(y2)} M${F(x2)} ${F(y2)} L${F(x3)} ${F(y3)} M${F(x2)} ${F(y2)} L${F(x4)} ${F(y4)}" stroke="${c[0]}" stroke-width="${j ? 1.3 : 1.8}" stroke-linecap="round" fill="none"/><circle cx="${F(x3)}" cy="${F(y3)}" r="1.3" fill="${c[1]}"/><circle cx="${F(x4)}" cy="${F(y4)}" r="1.3" fill="${c[1]}"/>`;
          });
          // axônio ondulado dentro da faixa até o próximo neurônio
          let d = ''; for (let t = 0; t <= 20; t++) { const aa = a + 8 + t * (44 / 20); const rr = 52.5 + Math.sin(t * Math.PI / 5) * 3; const [px, py] = P(rr, aa); d += (t ? 'L' : 'M') + F(px) + ' ' + F(py); }
          net += `<path id="${id}ax${i}" d="${d}" fill="none" stroke="${c[0]}" stroke-width="2" stroke-linecap="round"/>`;
          // botão sináptico + fenda + receptor
          const [bx, by] = P(52.5, a + 53), [rx, ry] = P(52.5, a + 57.5);
          net += `<circle cx="${F(bx)}" cy="${F(by)}" r="3.4" fill="${c[1]}" stroke="${c[2]}" stroke-width=".8"/>`;
          const delay = (i * 0.35).toFixed(2);
          sig += `<circle r="2.4" fill="#fff" opacity="0"><animateMotion dur="1.6s" begin="${delay}s" repeatCount="indefinite"><mpath href="#${id}ax${i}"/></animateMotion><animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.08;.9;1" dur="1.6s" begin="${delay}s" repeatCount="indefinite"/></circle>`;
          sig += `<circle cx="${F((bx + rx) / 2)}" cy="${F((by + ry) / 2)}" r="1" fill="#fff" opacity="0"><animate attributeName="opacity" values="0;0;1;0" keyTimes="0;.85;.92;1" dur="1.6s" begin="${delay}s" repeatCount="indefinite"/><animate attributeName="r" values="1;1;5;1" keyTimes="0;.85;.95;1" dur="1.6s" begin="${delay}s" repeatCount="indefinite"/></circle>`;
        });
        s += net;
        s += soma.map((a, i) => { const [x, y] = P(52.5, a); const begin = ((i * 0.35 + 1.6 - 0.35 * 0) % 1.6 + (i ? 0 : 0)).toFixed(2); return `<g><circle cx="${F(x)}" cy="${F(y)}" r="6.5" fill="${c[0]}" stroke="${c[1]}" stroke-width="1.2"/><circle cx="${F(x - 1)}" cy="${F(y - 1)}" r="2.5" fill="${c[2]}"/><circle cx="${F(x - 1.6)}" cy="${F(y - 1.6)}" r=".9" fill="#fff"/><circle cx="${F(x)}" cy="${F(y)}" r="7" fill="none" stroke="#fff" stroke-width="2" opacity="0"><animate attributeName="opacity" values="0;.9;0;0" keyTimes="0;.06;.3;1" dur="1.6s" begin="${begin}s" repeatCount="indefinite"/><animate attributeName="r" values="7;12;7;7" keyTimes="0;.15;.3;1" dur="1.6s" begin="${begin}s" repeatCount="indefinite"/></circle></g>`; }).join('');
        s += sig;
      }
      if (k === 'ecg') {
        // traçado de monitor dentro da faixa escura, com o pulso correndo (mais rápido a cada nível)
        const ecgDur = (2.4 * 60 / (it.bpm || 60)).toFixed(2);
        let d = '';
        for (let deg = 0; deg <= 360; deg += 1) {
          const b = (u, a, e, h) => (u > a && u < e ? h * Math.sin(Math.PI * (u - a) / (e - a)) : 0);
          const per = 360 / (4 + (it.ecgTier || 1)), u = ((deg % per) / per) * 72 - 36;
          const off = b(u, -26, -16, 1.6) + b(u, -5, -2.5, -1.6) + b(u, -2.5, 1, 6) + b(u, 1, 4, -3.2) + b(u, 12, 24, 2);
          const [x, y] = P(52.5 + off, deg); d += (deg ? 'L' : 'M') + F(x) + ' ' + F(y);
        }
        s += `<path d="${d}" fill="none" stroke="${c[0]}" stroke-width="1.2" opacity=".45"/>`;
        s += `<path d="${d}" fill="none" stroke="${c[0]}" stroke-width="5" stroke-linecap="round" pathLength="100" stroke-dasharray="20 80" opacity=".45"><animate attributeName="stroke-dashoffset" values="100;0" dur="${ecgDur}s" repeatCount="indefinite"/></path>`;
        s += `<path d="${d}" fill="none" stroke="${c[1]}" stroke-width="2" stroke-linecap="round" pathLength="100" stroke-dasharray="20 80"><animate attributeName="stroke-dashoffset" values="100;0" dur="${ecgDur}s" repeatCount="indefinite"/></path>`;
        // grade do monitor
        s += Array.from({ length: 36 }, (_, i) => { const [x1, y1] = P(46.5, i * 10), [x2, y2] = P(58.5, i * 10); return `<line x1="${F(x1)}" y1="${F(y1)}" x2="${F(x2)}" y2="${F(y2)}" stroke="${c[0]}" stroke-width=".4" opacity=".35"/>`; }).join('');
      }
      if (k === 'flame') {
        s += Array.from({ length: 14 }, (_, i) => { const a = i * (360 / 14); const [x, y] = P(64, a); const k2 = i % 2 ? .75 : 1; return `<g transform="translate(${F(x)} ${F(y)}) rotate(${a})"><g><path d="M0 2 C-7 -1 -7 -9 -2 -16 C-2 -10 2 -9 3 -13 C8 -6 7 0 0 2Z" fill="${c[0]}" transform="scale(${k2})"/><path d="M0 0 C-3 -2 -3 -6 0 -9 C1 -6 3 -6 3 -7 C5 -4 4 -1 0 0Z" fill="${c[1]}" transform="scale(${k2})"/><animateTransform attributeName="transform" type="scale" values="1 1;.9 1.18;1.05 .92;1 1" dur="${(0.7 + (i % 3) * 0.15).toFixed(2)}s" repeatCount="indefinite"/></g></g>`; }).join('');
      }
      return s;
    }

    // Temas das coleções do domínio (2026-12-10). O badge herda o mesmo desenho.
    function themeExtra(it, id) {
      const th = it.theme, R = it.pips || 1;
      const [m, l, d] = it.prism ? ['#c9a7ff', '#ffffff', '#3b1c6b'] : it.colors;
      const at = (r, deg, inner, rot = deg) => { const [x, y] = P(r, deg); return `<g transform="translate(${F(x)} ${F(y)}) rotate(${rot})">${inner}</g>`; };
      const tw = (i, dur = 2.2) => `<animate attributeName="opacity" values="1;.25;1" dur="${(dur + (i % 5) * .37).toFixed(2)}s" begin="${((i * .29) % 2).toFixed(2)}s" repeatCount="indefinite"/>`;
      const spark4 = (r, fill) => `<path d="M0 ${-r} L${F(r * .25)} ${F(-r * .25)} L${r} 0 L${F(r * .25)} ${F(r * .25)} L0 ${r} L${F(-r * .25)} ${F(r * .25)} L${-r} 0 L${F(-r * .25)} ${F(-r * .25)}Z" fill="${fill}"/>`;
      let s = '';
      if (th === 'celestial' || th === 'constellation') {
        // céu noturno na faixa: via láctea, estrelas piscando e, no Inesquecível, a constelação inteira
        s += `<circle cx="80" cy="80" r="52.5" fill="none" stroke="${m}" stroke-width="5" opacity=".22"/>`;
        const n = th === 'constellation' ? 22 : 8 + R * 3;
        for (let i = 0; i < n; i++) { const a = (i * 137.5) % 360, r = 47 + ((i * 53) % 11); const [x, y] = P(r, a); s += `<circle cx="${F(x)}" cy="${F(y)}" r="${i % 4 ? .8 : 1.3}" fill="#fff">${tw(i)}</circle>`; }
        if (th === 'constellation') {
          const pts = Array.from({ length: 12 }, (_, i) => P(52.5 + (i % 2 ? 3.5 : -3.5), i * 30 + 15));
          s += `<path d="M${pts.map(([x, y]) => `${F(x)} ${F(y)}`).join(' L')}Z" fill="none" stroke="${l}" stroke-width=".9" opacity=".75"/>`;
          s += pts.map(([x, y], i) => `<g transform="translate(${F(x)} ${F(y)})">${spark4(i % 3 ? 2.6 : 3.8, i % 3 ? l : '#fff')}${tw(i, 1.8)}</g>`).join('');
        } else {
          // constelação parcial (cresce com o marco) e a lua crescente
          const k = Math.min(6, 2 + R), pts = Array.from({ length: k }, (_, i) => P(52.5 + (i % 2 ? 3 : -3), 20 + i * 16));
          s += `<path d="M${pts.map(([x, y]) => `${F(x)} ${F(y)}`).join(' L')}" fill="none" stroke="${l}" stroke-width=".9" opacity=".8"/>`;
          s += pts.map(([x, y], i) => `<g transform="translate(${F(x)} ${F(y)})">${spark4(i % 2 ? 2.4 : 3.4, '#fff')}${tw(i, 1.9)}</g>`).join('');
          s += at(71, 312, `<path d="M4 -11 A11.5 11.5 0 1 0 4 11 A8.5 8.5 0 1 1 4 -11Z" fill="${l}" stroke="${d}" stroke-width="1"/>`, 15);
        }
      }
      if (th === 'synapse') s += themeLayer({ ...it, colors: [m, l, d], sym: 'neuron' }, id);
      if (th === 'monitor') s += themeLayer({ ...it, colors: [m, l, d], sym: 'ecg' }, id);
      if (th === 'quill') {
        // pena e tinta: duas penas cruzando na base, gotas de tinta e um traço caligráfico no alto
        // penas deitadas ao longo do anel (como louros), três de cada lado, subindo da base
        const feather = `<path d="M0 -12 C5 -6 5 6 0 12 C-5 6 -5 -6 0 -12Z" fill="${l}" stroke="${d}" stroke-width="1"/><path d="M0 -11 V13" stroke="${d}" stroke-width=".9"/>` + [-6, -2, 2, 6].map(y => `<path d="M0 ${y} L3.2 ${y - 2.6} M0 ${y} L-3.2 ${y - 2.6}" stroke="${d}" stroke-width=".55"/>`).join('');
        [[150, 1], [118, 1], [210, -1], [242, -1]].forEach(([a, f]) => { s += at(66, a, `<g transform="scale(1.45)">${feather}</g>`, a + f * 90 + 180); });
        [[38, 3.6], [322, 3.6], [62, 2.4], [298, 2.4]].forEach(([a, r], i) => { s += at(67, a, `<path d="M0 ${-r * 1.6} C${r} ${-r * .2} ${r} ${r} 0 ${r} C${-r} ${r} ${-r} ${-r * .2} 0 ${-r * 1.6}Z" fill="${d}" stroke="${l}" stroke-width=".7"><animate attributeName="opacity" values="1;.55;1" dur="${2.4 + i * .3}s" repeatCount="indefinite"/></path>`, 180); });
        const [x0, y0] = P(64, 330), [x1, y1] = P(64, 30);
        s += `<path d="M${F(x0)} ${F(y0)} C70 4 90 22 ${F(x1)} ${F(y1)}" fill="none" stroke="${d}" stroke-width="2.6" stroke-linecap="round"/><path d="M${F(x0)} ${F(y0)} C70 4 90 22 ${F(x1)} ${F(y1)}" fill="none" stroke="${l}" stroke-width="1.1" stroke-linecap="round" pathLength="100" stroke-dasharray="100" ><animate attributeName="stroke-dashoffset" values="100;0;0" keyTimes="0;.5;1" dur="3.6s" repeatCount="indefinite"/></path>`;
      }
      if (th === 'lens') {
        // lente dividida: dois lados espelhados (um claro, um escuro) e o reflexo do vidro
        s += `<path d="M80 22 A58 58 0 0 1 80 138" fill="none" stroke="${l}" stroke-width="3" opacity=".9"/><path d="M80 22 A58 58 0 0 0 80 138" fill="none" stroke="${d}" stroke-width="3" opacity=".9"/>`;
        s += `<path d="M80 18 V30 M80 130 V142" stroke="#fff" stroke-width="1.6" opacity=".85"/>`;
        s += at(66, 90, `<g transform="scale(.42)">${SYM.eye(l)}</g>`, 0) + at(66, 270, `<g transform="scale(-.42 .42)">${SYM.eye(m)}</g>`, 0);
        s += `<path d="M44 54 A44 44 0 0 1 70 36" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".55"><animate attributeName="opacity" values=".2;.7;.2" dur="3.2s" repeatCount="indefinite"/></path>`;
      }
      if (th === 'stairs') {
        // degraus subindo pela lateral (nunca vermelho): quem caiu e voltou a subir
        for (let i = 0; i < 7; i++) { const a = 215 + i * 22, h = 4 + i * 1.6; s += at(65 + h / 2, a, `<rect x="-5" y="${F(-h / 2)}" width="10" height="${F(h)}" rx="1.4" fill="${i % 2 ? m : l}" stroke="${d}" stroke-width=".9"/>`, a); }
        s += at(68, 0, `<path d="M0 -9 L7 0 H3 V8 H-3 V0 H-7Z" fill="${l}" stroke="${d}" stroke-width="1"><animateTransform attributeName="transform" type="translate" values="0 2;0 -2;0 2" dur="1.8s" repeatCount="indefinite"/></path>`, 0);
      }
      if (th === 'stamp') {
        // carimbo do dia: borda picotada e marcas de calendário, parado e calmo
        s += `<circle cx="80" cy="80" r="64" fill="none" stroke="${l}" stroke-width="1.2" stroke-dasharray="3 3" opacity=".8"/>`;
        [45, 135, 225, 315].forEach(a => { s += at(64, a, `<circle r="5.5" fill="${d}" stroke="${l}" stroke-width="1"/><path d="M-2.6 .2 L-.6 2.2 L2.8 -1.8" fill="none" stroke="${l}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`, 0); });
      }
      if (th === 'sun') {
        const n = 12 + R * 2, len = 7 + R * 3.2, last = it.tier === 6;
        if (last) s += `<defs><radialGradient id="${id}sun" cx=".5" cy=".5" r=".5"><stop offset=".55" stop-color="#fff6c2" stop-opacity=".95"/><stop offset=".8" stop-color="${m}" stop-opacity=".45"/><stop offset="1" stop-color="${m}" stop-opacity="0"/></radialGradient></defs><circle cx="80" cy="80" r="92" fill="url(#${id}sun)"><animate attributeName="r" values="86;96;86" dur="2.4s" repeatCount="indefinite"/><animate attributeName="opacity" values=".7;1;.7" dur="2.4s" repeatCount="indefinite"/></circle>`;
        const ray = (a, L, w) => { const [x1, y1] = P(62, a - w), [x2, y2] = P(62, a + w), [x3, y3] = P(62 + L, a); return `<path d="M${F(x1)} ${F(y1)} L${F(x3)} ${F(y3)} L${F(x2)} ${F(y2)}Z"/>`; };
        s += `<g fill="${last ? '#fff3b0' : l}" stroke="${d}" stroke-width=".7" stroke-linejoin="round">${Array.from({ length: n }, (_, i) => ray(i * 360 / n, i % 2 ? len * .6 : len, i % 2 ? 2.6 : 3.6)).join('')}<animateTransform attributeName="transform" type="rotate" values="0 80 80;360 80 80" dur="${last ? 30 : 60}s" repeatCount="indefinite"/></g>`;
        // reflexo de luz varrendo os raios e brilho de lente piscando (cresce com o marco)
        s += `<g fill="#ffffff" opacity=".85">${Array.from({ length: n }, (_, i) => i % 3 ? '' : ray(i * 360 / n, (i % 2 ? len * .6 : len) * .8, 1.4)).join('')}<animateTransform attributeName="transform" type="rotate" values="0 80 80;360 80 80" dur="${last ? 6 : 9}s" repeatCount="indefinite"/></g>`;
        const [fx, fy] = P(70, 45);
        s += `<g transform="translate(${F(fx)} ${F(fy)})"><circle r="${3 + R * 1.4}" fill="#fff" opacity=".55"/>${spark4(5 + R * 2.2, '#ffffff')}<animate attributeName="opacity" values=".35;1;.35" dur="1.8s" repeatCount="indefinite"/></g>`;
        if (R >= 3) s += [[.55, 2.2], [.3, 1.4]].map(([t, r]) => `<circle cx="${F(fx + (80 - fx) * t * 2)}" cy="${F(fy + (80 - fy) * t * 2)}" r="${r}" fill="#fff" opacity=".5"><animate attributeName="opacity" values=".15;.6;.15" dur="1.8s" repeatCount="indefinite"/></circle>`).join('');
        if (last) s += [0, 90, 180, 270].map((a, i) => { const [x, y] = P(64 + len + 6, a + 45); return `<g transform="translate(${F(x)} ${F(y)})">${spark4(6, '#ffffff')}<animate attributeName="opacity" values="1;.2;1" dur="${1.6 + i * .3}s" repeatCount="indefinite"/></g>`; }).join('');
      }
      if (th === 'spark') {
        // faíscas estourando em volta: premia tentar
        [20, 70, 110, 160, 200, 250, 290, 340].forEach((a, i) => { s += at(i % 2 ? 67 : 72, a, `<g>${spark4(i % 2 ? 4.6 : 7, i % 3 ? l : '#fff')}<animateTransform attributeName="transform" type="scale" values=".3;1.15;.3" dur="1.6s" begin="${(i * .2).toFixed(1)}s" repeatCount="indefinite"/></g>`, 0); });
      }
      return s;
    }

    // Opções para o enfeite externo (no lugar dos tracinhos).
    function outerHalo(kind, c, pr, id) {
      const light = pr ? '#ffffff' : c[1], main = pr ? '#c9a7ff' : c[0];
      const spin = (dur, rev) => `<animateTransform attributeName="transform" type="rotate" values="${rev ? '360' : '0'} 80 80;${rev ? '0' : '360'} 80 80" dur="${dur}s" repeatCount="indefinite"/>`;
      if (kind === 'raios') {
        // feixes de luz afinando para fora, girando devagar e respirando
        const ray = (a, len, w) => { const [x1, y1] = P(70, a - w), [x2, y2] = P(70, a + w), [x3, y3] = P(70 + len, a); return `<path d="M${F(x1)} ${F(y1)} L${F(x3)} ${F(y3)} L${F(x2)} ${F(y2)}Z"/>`; };
        return `<defs><radialGradient id="${id}ry" cx="80" cy="80" r="94" gradientUnits="userSpaceOnUse"><stop offset=".72" stop-color="${main}" stop-opacity=".95"/><stop offset="1" stop-color="${main}" stop-opacity="0"/></radialGradient></defs>` +
          `<g fill="url(#${id}ry)"><g>${Array.from({ length: 16 }, (_, i) => ray(i * 22.5, i % 2 ? 12 : 22, i % 2 ? 2.2 : 3.4)).join('')}${spin(24)}</g><animate attributeName="opacity" values=".55;1;.55" dur="3s" repeatCount="indefinite"/></g>`;
      }
      if (kind === 'perolas') {
        // colar de pérolas em volta, com reflexo próprio em cada uma, girando
        return `<g>${Array.from({ length: 30 }, (_, i) => { const [x, y] = P(76, i * 12); const big = i % 5 === 0; const r = big ? 3.4 : 2.3; return `<circle cx="${F(x)}" cy="${F(y)}" r="${r}" fill="${big ? main : light}" stroke="${c[2]}" stroke-width=".6"/><circle cx="${F(x - r * .35)}" cy="${F(y - r * .35)}" r="${F(r * .35)}" fill="#fff"/>`; }).join('')}${spin(40)}</g>`;
      }
      if (kind === 'estrelas') {
        // constelação: estrelas de 4 pontas em órbita, cada uma piscando no seu tempo
        return `<g>${Array.from({ length: 10 }, (_, i) => { const [x, y] = P(i % 2 ? 76 : 80, i * 36); const k = i % 2 ? 3.2 : 5; return `<g transform="translate(${F(x)} ${F(y)})"><path d="M0 ${-k} L${k * .25} ${-k * .25} L${k} 0 L${k * .25} ${k * .25} L0 ${k} L${-k * .25} ${k * .25} L${-k} 0 L${-k * .25} ${-k * .25}Z" fill="${light}" stroke="${c[2]}" stroke-width=".4"><animate attributeName="opacity" values="1;.25;1" dur="${(1.6 + (i % 3) * .5).toFixed(1)}s" begin="${(i * .23).toFixed(2)}s" repeatCount="indefinite"/></path></g>`; }).join('')}${spin(36, true)}</g>`;
      }
      if (kind === 'filigrana') {
        // arabescos de metal (volutas) em volta, parados, com o reflexo passando por eles
        const vol = a => { const [x0, y0] = P(70, a - 14), [xc, yc] = P(82, a), [x1, y1] = P(70, a + 14), [sx, sy] = P(77, a - 5), [ex, ey] = P(77, a + 5); return `<path d="M${F(x0)} ${F(y0)} Q${F(xc)} ${F(yc)} ${F(x1)} ${F(y1)}" /><circle cx="${F(sx)}" cy="${F(sy)}" r="2.2"/><circle cx="${F(ex)}" cy="${F(ey)}" r="2.2"/>`; };
        const parts = Array.from({ length: 12 }, (_, i) => vol(i * 30 + 15)).join('');
        const tips = Array.from({ length: 12 }, (_, i) => { const [x, y] = P(80, i * 30); return `<path d="M${F(x)} ${F(y - 3)} L${F(x + 2)} ${F(y)} L${F(x)} ${F(y + 3)} L${F(x - 2)} ${F(y)}Z" transform="rotate(${i * 30} ${F(x)} ${F(y)})"/>`; }).join('');
        return `<g fill="none" stroke="${c[2]}" stroke-width="4" stroke-linecap="round">${parts}</g><g fill="${light}" stroke="none">${tips}</g><g fill="none" stroke="url(#${id}m)" stroke-width="2.4" stroke-linecap="round">${parts}</g><g fill="none" stroke="url(#${id}s)" stroke-width="2.4" stroke-linecap="round">${parts}</g>`;
      }
      return '';
    }

    lux.SYM = SYM;
    lux.rankOf = rankOf;
    return lux;
  })();

  // --- Badges (Fernando, 2026-12-09) -----------------------------------------
  // Toda coleção junta molduras e badges. Cada moldura tem o seu badge, com o
  // mesmo marco e as mesmas cores (chega junto com ela). Os selos do acerto são
  // coleções só de badges; os Laços das campanhas ficam só com molduras.
  // Formas: moeda serrilhada (selos), hexágono (momentos), escudo (molduras).
  const BADGE_TIERS = [
    ['Bronze', ['#cd7f32', '#ffd8b0', '#4a2a10']], ['Prata', ['#c0c8d2', '#ffffff', '#3b4450']],
    ['Ouro', ['#ffc83d', '#fff4cc', '#6b4b00']], ['Esmeralda', ['#34d399', '#d1fae5', '#064e3b']],
    ['Diamante', ['#7fe7ff', '#ffffff', '#0b4a63']], ['Prisma', ['#c4b5fd', '#ffffff', '#3b1c6b']]
  ];
  const SELO_COMMON_MINS = [50, 100, 250, 500, 1000, 2000];
  const SELO_RARE_MINS = [10, 25, 50, 100, 250, 500];
  const SELOS = [
    { key: 'aprovado', title: 'Aprovado', icon: { sym: 'check' }, mins: SELO_COMMON_MINS, verb: 'Acerte {n} questões com comemoração' },
    { key: 'brilhante', title: 'Acerto brilhante', icon: { sym: 'star' }, mins: SELO_RARE_MINS, verb: 'Tire {n} acertos brilhantes (raros)' },
    { key: 'borda', title: 'Três seguidas', icon: { sym: 'bolt' }, mins: SELO_COMMON_MINS, verb: 'Acenda a borda (3 seguidas) {n} vezes' },
    { key: 'mandou', title: 'Mandou bem!', icon: { emoji: '🙌' }, mins: SELO_RARE_MINS, verb: 'Faça o personagem comemorar {n} vezes (5, 15, 25 seguidas)' },
    { key: 'fogos', title: 'Fogos', icon: { emoji: '🎆' }, mins: SELO_RARE_MINS, verb: 'Solte os fogos {n} vezes (10, 20, 30 seguidas)' },
    { key: 'erro', title: 'Erro vencido', icon: { sym: 'shield' }, mins: SELO_COMMON_MINS, verb: 'Vença {n} erros do Caderno' },
    { key: 'triplo', title: '×3 do dia', icon: { text: '×3' }, mins: SELO_RARE_MINS, verb: 'Ganhe o ×3 do dia {n} vezes (10º, 20º... acerto do dia)' },
    { key: 'sessao', title: 'Meta da sessão', icon: { emoji: '🎉' }, mins: SELO_RARE_MINS, verb: 'Cumpra a meta da sessão {n} vezes' }
  ];
  // Molduras dos selos do acerto e das coleções do domínio entram no catálogo.
  STATIC_DEFINITIONS.push(
    ...SELOS.flatMap(selo => selo.mins.map((min, index) => seloFrameDefinition(selo.key, index + 1))),
    ...DOMAIN_COLLECTIONS.flatMap(([key]) => [1, 2, 3, 4, 5, 6].map(tier => domainDefinition(key, tier)))
  );
  let badgeUid = 0;
  const badgePolar = (r, d) => [60 + r * Math.cos((d - 90) * Math.PI / 180), 60 + r * Math.sin((d - 90) * Math.PI / 180)];
  const badgePoly = (n, r, rot = 0) => 'M' + Array.from({ length: n }, (_, i) => badgePolar(r, i * 360 / n + rot).map(f2).join(' ')).join(' L') + 'Z';
  const badgeScallop = (r, n, depth) => Array.from({ length: n * 2 + 1 }, (_, i) => { const [x, y] = badgePolar(i % 2 ? r - depth : r, i * 360 / (n * 2)); return `${i ? 'L' : 'M'}${f2(x)} ${f2(y)}`; }).join('') + 'Z';
  const badgeShield = k => `M${f2(60 - 40 * k)} ${f2(60 - 44 * k)} H${f2(60 + 40 * k)} V${f2(60 + 2 * k)} C${f2(60 + 40 * k)} ${f2(60 + 30 * k)} ${f2(60 + 18 * k)} ${f2(60 + 44 * k)} 60 ${f2(60 + 52 * k)} C${f2(60 - 18 * k)} ${f2(60 + 44 * k)} ${f2(60 - 40 * k)} ${f2(60 + 30 * k)} ${f2(60 - 40 * k)} ${f2(60 + 2 * k)}Z`;
  function badgeIcon(icon, color) {
    // O zero-width antes do emoji impede o conversor de ícones de trocar o emoji.
    if (icon.emoji) return `<text x="60" y="74" text-anchor="middle" font-size="38" font-family="'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif">&#8203;${icon.emoji}</text>`;
    if (icon.text) return `<text x="60" y="${icon.text.length > 2 ? 69 : 71}" text-anchor="middle" font-family="Sora, Inter, Arial, sans-serif" font-weight="800" font-size="${icon.text.length > 2 ? 24 : 30}" fill="${color}">${escapeXml(icon.text)}</text>`;
    const draw = metalFrameSvg.SYM[icon.sym] || metalFrameSvg.SYM.check;
    const art = icon.sym === 'flame' ? draw(color, 1, '#ffd27a') : icon.sym === 'shield' ? draw(color, 1, '#7a1f1f') : draw(color, 1);
    return `<g transform="translate(60 58) scale(1.3)">${art}</g>`;
  }
  function escapeXml(value) { return String(value).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])); }
  // spec: { shape: 'coin'|'hex'|'shield', icon, colors: [principal, claro, escuro], pips }
  function badgeSvg(spec, { locked = false, size = 56, label = '' } = {}) {
    if (spec && spec.def) return themedBadgeSvg(spec.def, { locked, size, label });
    const id = `bdg${++badgeUid}`;
    const [main, light, deep] = locked ? ['#c7ccd4', '#eef1f5', '#6b7380'] : spec.colors;
    const shape = spec.shape || 'coin';
    const outer = shape === 'hex' ? badgePoly(6, 54, 30) : shape === 'shield' ? badgeShield(1.05) : badgeScallop(55, 18, 4);
    const inner = shape === 'hex' ? badgePoly(6, 43, 30) : shape === 'shield' ? badgeShield(0.82) : 'M60 18 A42 42 0 1 1 59.99 18Z';
    const pips = locked ? 0 : Math.max(0, Math.min(5, Number(spec.pips) || 0));
    const stars = Array.from({ length: pips }, (_, i) => { const x = 60 + (i - (pips - 1) / 2) * 11; return `<path d="M${f2(x)} 97 l2.4 4.6 5 .7 -3.6 3.5 .9 5 -4.7 -2.4 -4.7 2.4 .9 -5 -3.6 -3.5 5 -.7Z" fill="${light}" stroke="${deep}" stroke-width=".8"/>`; }).join('');
    return `<svg class="badge-svg${locked ? ' is-locked' : ''}" data-material-converted="1" viewBox="0 0 120 120" width="${size}" height="${size}" ${label ? `role="img" aria-label="${escapeXml(label)}"` : 'aria-hidden="true"'}>` +
      `<defs><linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}"/><stop offset=".35" stop-color="${main}"/><stop offset=".6" stop-color="${deep}"/><stop offset=".8" stop-color="${main}"/><stop offset="1" stop-color="${light}"/></linearGradient>` +
      `<radialGradient id="${id}d" cx=".5" cy=".35" r=".7"><stop offset="0" stop-color="${locked ? '#eef1f5' : main}" stop-opacity=".55"/><stop offset="1" stop-color="${locked ? '#dfe3e9' : deep}"/></radialGradient>` +
      `<linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
      `<clipPath id="${id}c"><path d="${outer}"/></clipPath></defs>` +
      `<path d="${outer}" fill="url(#${id}m)" stroke="${deep}" stroke-width="1.5"/><path d="${inner}" fill="url(#${id}d)" stroke="${light}" stroke-opacity=".7" stroke-width="1.5"/>` +
      badgeIcon(spec.icon || {}, locked ? '#9aa2ae' : light) + stars +
      (locked
        ? '<g transform="translate(86 86)"><circle r="13" fill="#fff" stroke="#c7ccd4"/><rect x="-6" y="-2" width="12" height="9" rx="2" fill="#7b8494"/><path d="M-3.5 -2 V-5 A3.5 3.5 0 0 1 3.5 -5 V-2" fill="none" stroke="#7b8494" stroke-width="2"/></g>'
        : `<g clip-path="url(#${id}c)"><rect class="badge-shine" x="-60" y="-10" width="40" height="140" fill="url(#${id}s)" transform="rotate(20 60 60)"/></g>`) +
      '</svg>';
  }
  // Badge no estilo da moldura (regra do Fernando, 2026-12-10): o badge é o
  // medalhão da própria moldura, com o miolo cheio e o símbolo grande. Assim
  // Celestial tem badge celestial, Sinapse tem neurônios, Laço tem a fita.
  let medalUid = 0;
  function medalSvgFromItem(item, { locked = false, size = 56, animate = false, label = '' } = {}) {
    if (!item) return '';
    const id = `mdl${++medalUid}`;
    const [main, light, deep] = item.prism ? ['#c9a7ff', '#ffffff', '#3b1c6b'] : item.colors;
    let art = metalFrameSvg(item);
    if (!animate || locked) art = stripAnimation(art);
    const big = item.sym === 'emoji' ? metalFrameSvg.SYM.emoji(light, item.text).replace('font-size="26"', 'font-size="40"').replace('y="9"', 'y="14"')
      : item.sym === 'text' ? metalFrameSvg.SYM.text(light, item.text, item.text.length > 2 ? 24 : 34)
        : `<g transform="scale(1.35)">${(metalFrameSvg.SYM[item.sym] || metalFrameSvg.SYM.check)(light, 1, item.sym === 'flame' ? main : item.sym === 'shield' ? deep : undefined)}</g>`;
    const sky = item.theme === 'celestial' || item.theme === 'constellation';
    const core = `<defs><radialGradient id="${id}c" cx=".5" cy=".38" r=".7"><stop offset="0" stop-color="${sky ? '#2b2f7a' : main}" stop-opacity="${sky ? 1 : .6}"/><stop offset="1" stop-color="${sky ? '#05061f' : deep}"/></radialGradient></defs>` +
      `<circle cx="80" cy="80" r="45.5" fill="url(#${id}c)"/>` +
      (sky ? Array.from({ length: 14 }, (_, i) => { const a = i * 2.39996, r = 8 + (i * 17) % 34; return `<circle cx="${f2(80 + r * Math.cos(a))}" cy="${f2(80 + r * Math.sin(a))}" r="${i % 3 ? .7 : 1.1}" fill="#fff" opacity=".8"/>`; }).join('') : '') +
      `<g transform="translate(80 78)">${big}</g>`;
    const filter = locked ? ` style="filter:grayscale(1) brightness(1.15) opacity(.55)"` : '';
    const lock = locked ? '<g transform="translate(128 128)"><circle r="17" fill="#fff" stroke="#c7ccd4" stroke-width="1.5"/><rect x="-8" y="-3" width="16" height="12" rx="2.5" fill="#7b8494"/><path d="M-4.6 -3 V-7 A4.6 4.6 0 0 1 4.6 -7 V-3" fill="none" stroke="#7b8494" stroke-width="2.6"/></g>' : '';
    const cut = art.indexOf(FRONT_MARK);
    const body = cut < 0 ? art + core : art.slice(0, cut) + core + art.slice(cut + FRONT_MARK.length);
    return `<svg class="badge-svg badge-medal${locked ? ' is-locked' : ''}" data-material-converted="1" viewBox="-14 -14 188 188" width="${size}" height="${size}" ${label ? `role="img" aria-label="${escapeXml(label)}"` : 'aria-hidden="true"'}><g${filter}>${body}</g>${lock}</svg>`;
  }
  function medalSvg(definition, options = {}) { return medalSvgFromItem(definition && metalItem(definition), options); }
  // Badge com cara de badge (Fernando, 2026-12-10): mantém o escudo (ou hexágono
  // nos momentos, moeda nos selos) e traz o tema e os enfeites da moldura para ele:
  // céu, neurônios, monitor, raios, chamas, fita, coroa, louros, asas e pedras.
  let tbUid = 0;
  function themedBadgeSvg(definition, { locked = false, size = 56, label = '' } = {}) {
    const it = definition && metalItem(definition);
    if (!it) return '';
    const id = `tbd${++tbUid}`;
    const R = metalFrameSvg.rankOf(it);
    const pr = it.prism && !locked;
    const [main, light, deep] = locked ? ['#c7ccd4', '#eef1f5', '#6b7380'] : pr ? ['#c9a7ff', '#ffffff', '#3b1c6b'] : it.colors;
    const fam = it.family;
    const theme = it.theme || (fam === 'conquistas' ? ({ ecg: 'monitor', neuron: 'synapse', bolt: 'bolt', flame: 'flame' })[it.sym] || '' : fam === 'laco' ? 'laco' : '');
    const sky = theme === 'celestial' || theme === 'constellation';
    const dark = sky || theme === 'monitor' || theme === 'synapse';
    const shape = fam === 'momentos' ? 'hex' : fam === 'selo' || fam === 'laco' ? 'coin' : 'shield';
    const outer = shape === 'hex' ? badgePoly(6, 50, 30) : shape === 'shield' ? badgeShield(0.98) : badgeScallop(50, 18, 3.6);
    const inner = shape === 'hex' ? badgePoly(6, 40, 30) : shape === 'shield' ? badgeShield(0.78) : 'M60 22 A38 38 0 1 1 59.99 22Z';
    const M = `url(#${id}m)`;
    const P = (r, d) => badgePolar(r, d);
    const metal = pr
      ? `<linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e9fdff"/><stop offset=".25" stop-color="#8ef3ff"/><stop offset=".5" stop-color="#c9a7ff"/><stop offset=".75" stop-color="#ffb3d9"/><stop offset="1" stop-color="#ffe28a"/></linearGradient>`
      : `<linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}"/><stop offset=".3" stop-color="${main}"/><stop offset=".55" stop-color="${deep}"/><stop offset=".75" stop-color="${main}"/><stop offset="1" stop-color="${light}"/></linearGradient>`;
    const fill = dark && !locked
      ? `<radialGradient id="${id}d" cx=".5" cy=".35" r=".75"><stop offset="0" stop-color="${sky ? '#2b2f7a' : '#12202c'}"/><stop offset="1" stop-color="${sky ? '#05061f' : '#05090e'}"/></radialGradient>`
      : `<radialGradient id="${id}d" cx=".5" cy=".35" r=".7"><stop offset="0" stop-color="${locked ? '#eef1f5' : main}" stop-opacity=".6"/><stop offset="1" stop-color="${locked ? '#dfe3e9' : deep}"/></radialGradient>`;
    let back = '', front = '', mid = '';
    // louros por trás do escudo (nível 3+, Domínio e Louros sempre)
    if (!locked && ((R >= 3 && fam !== 'conquistas' && fam !== 'dominio') || theme === 'laurel' || fam === 'louros')) back += `<g transform="translate(60 62) scale(.78) translate(-80 -80)">${laurelWreath(pr ? ['#c9a7ff', '#ffffff', '#3b1c6b'] : [main, light, deep], { pairs: R >= 4 ? 9 : 7, radius: 66, leafRy: 8, leafRx: 3.2 })}</g>`;
    // asas (Asclépio e Curadoria nível 3+)
    if (!locked && (fam === 'asclepio' || fam === 'curadoria') && R >= 3) back += [-1, 1].map(sd => `<g transform="translate(${60 + sd * 36} 58) scale(${sd * 1.05} 1.05)"><path d="M0 0 C10 -14 24 -17 32 -13 C25 -9 21 -4 15 0 C22 -1 26 1 28 3 C19 8 9 8 0 6Z" fill="${M}" stroke="${deep}" stroke-width="1.1" stroke-linejoin="round"/></g>`).join('');
    // sol: raios por trás do badge, mais longos a cada marco; no último, halo de luz
    if (!locked && theme === 'sun') {
      const n = 12 + R * 2, len = 8 + R * 3;
      if (it.pips >= 5 && definition.tier === 6) back += `<defs><radialGradient id="${id}h" cx=".5" cy=".5" r=".5"><stop offset=".45" stop-color="#fff6c2"/><stop offset="1" stop-color="${main}" stop-opacity="0"/></radialGradient></defs><circle cx="60" cy="58" r="66" fill="url(#${id}h)"><animate attributeName="opacity" values=".65;1;.65" dur="2.4s" repeatCount="indefinite"/></circle>`;
      back += `<g fill="${light}" stroke="${deep}" stroke-width=".7" stroke-linejoin="round">${Array.from({ length: n }, (_, i) => { const d = i * 360 / n, L = i % 2 ? len * .6 : len; const [x1, y1] = badgePolar(44, d - 5), [x2, y2] = badgePolar(44, d + 5), [x3, y3] = badgePolar(44 + L, d); return `<path d="M${f2(x1)} ${f2(y1 - 2)} L${f2(x3)} ${f2(y3 - 2)} L${f2(x2)} ${f2(y2 - 2)}Z"/>`; }).join('')}</g>`;
    }
    // fitas do laço
    if (theme === 'laco') back += `<path d="M44 92 L34 120 L44 115 L49 124 L57 98Z M76 92 L86 120 L76 115 L71 124 L63 98Z" fill="${M}" stroke="${deep}" stroke-width="1.2" stroke-linejoin="round"/>`;
    // tema dentro do escudo
    const clip = `clip-path="url(#${id}i)"`;
    if (!locked) {
      if (sky) {
        mid += Array.from({ length: theme === 'constellation' ? 16 : 10 + R * 2 }, (_, i) => { const a = i * 2.39996, r = 6 + (i * 13) % 34; return `<circle cx="${f2(60 + r * Math.cos(a))}" cy="${f2(58 + r * Math.sin(a))}" r="${i % 4 ? .7 : 1.2}" fill="#fff" opacity=".85"/>`; }).join('');
        const pts = [[36, 36], [46, 28], [58, 34], [70, 26], [82, 34]].slice(0, theme === 'constellation' ? 5 : Math.min(5, 2 + R));
        mid += `<path d="M${pts.map(p => p.join(' ')).join(' L')}" stroke="${light}" stroke-width=".8" fill="none" opacity=".8"/>` + pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="#fff"/>`).join('');
        if (theme === 'celestial') mid += `<path d="M86 70 A8 8 0 1 0 86 86 A6 6 0 1 1 86 70Z" fill="${light}" opacity=".9"/>`;
      }
      if (theme === 'monitor') {
        let d = ''; for (let x = 20; x <= 100; x += 1) { const u = ((x - 20) % 40) - 20; const y = u > -2 && u < 0 ? -10 : u >= 0 && u < 2 ? 8 : u > 6 && u < 10 ? -3 : 0; d += (x > 20 ? 'L' : 'M') + x + ' ' + (84 + y); }
        mid += `<g opacity=".35" stroke="${main}" stroke-width=".4">${[30, 45, 60, 75, 90].map(x => `<path d="M${x} 10 V110"/>`).join('')}${[30, 50, 70, 90].map(y => `<path d="M10 ${y} H110"/>`).join('')}</g><path d="${d}" fill="none" stroke="${main}" stroke-width="1.8"/>`;
      }
      if (theme === 'synapse') mid += [[34, 34], [86, 36], [32, 82], [88, 80]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2" fill="${main}"/><path d="M${x} ${y} L${x + (x < 60 ? 10 : -10)} ${y + 6} M${x} ${y} L${x + (x < 60 ? 4 : -4)} ${y - 9}" stroke="${main}" stroke-width="1.2"/>`).join('') + `<path d="M37 36 C50 46 70 46 83 38 M35 80 C50 70 70 70 85 78" fill="none" stroke="${main}" stroke-width="1" opacity=".7"/>`;
      if (theme === 'bolt') mid += `<path d="M24 40 L34 48 L28 54 L40 62 M96 42 L86 50 L92 56 L80 66" fill="none" stroke="#fff" stroke-width="1.4" opacity=".75"/>`;
      if (theme === 'flame') mid += [30, 45, 75, 90].map((x, i) => `<path d="M${x} 104 C${x - 7} 98 ${x - 5} 88 ${x} ${80 - (i % 2) * 6} C${x + 5} 88 ${x + 7} 98 ${x} 104Z" fill="${light}" opacity=".55"/>`).join('');
      if (theme === 'quill') mid += `<path d="M28 92 C40 84 52 98 64 90 S86 86 94 92" fill="none" stroke="${light}" stroke-width="1.4" opacity=".7"/><circle cx="32" cy="36" r="2.4" fill="${light}" opacity=".6"/><circle cx="88" cy="40" r="1.8" fill="${light}" opacity=".6"/>`;
      if (theme === 'lens') mid += `<path d="M60 10 V112" stroke="#fff" stroke-width="1.2" opacity=".5"/><path d="M60 10 H110 V112 H60Z" fill="#fff" opacity=".1"/><path d="M34 34 A30 30 0 0 1 52 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" opacity=".55"/>`;
      if (theme === 'stairs') mid += [0, 1, 2, 3].map(i => `<rect x="${26 + i * 12}" y="${96 - i * 6}" width="12" height="${8 + i * 6}" fill="${light}" opacity="${.25 + i * .1}"/>`).join('');
      if (theme === 'stamp') mid += `<path d="${shape === 'shield' ? badgeShield(0.7) : inner}" fill="none" stroke="${light}" stroke-width="1" stroke-dasharray="2.5 2.5" opacity=".75"/>`;
      if (theme === 'sun') mid += `<circle cx="60" cy="56" r="30" fill="#fff" opacity=".35"/><g transform="translate(84 30)"><path d="M0 -9 L2 -2 L9 0 L2 2 L0 9 L-2 2 L-9 0 L-2 -2Z" fill="#fff"/><animate attributeName="opacity" values=".4;1;.4" dur="1.8s" repeatCount="indefinite"/></g>`;
      if (theme === 'sun') mid += `<g fill="${light}" opacity=".4">${Array.from({ length: 16 }, (_, i) => { const a = i * 22.5 * Math.PI / 180, b = (i * 22.5 + 7) * Math.PI / 180; return `<path d="M60 56 L${f2(60 + 70 * Math.cos(a))} ${f2(56 + 70 * Math.sin(a))} L${f2(60 + 70 * Math.cos(b))} ${f2(56 + 70 * Math.sin(b))}Z"/>`; }).join('')}</g>`;
      if (theme === 'spark') mid += [[32, 36, 4], [88, 40, 3], [34, 84, 3], [86, 82, 4]].map(([x, y, r]) => `<path d="M${x} ${y - r} L${x + r * .3} ${y - r * .3} L${x + r} ${y} L${x + r * .3} ${y + r * .3} L${x} ${y + r} L${x - r * .3} ${y + r * .3} L${x - r} ${y} L${x - r * .3} ${y - r * .3}Z" fill="#fff" opacity=".8"/>`).join('');
    }
    // Revanche: luvas 🥊 em emoji dos dois lados, como na moldura
    if (!locked && it.sym === 'glove') front += [[8, -1], [112, 1]].map(([x, f]) => `<g transform="translate(${x} 62) scale(${-f} 1)"><text x="0" y="7" text-anchor="middle" font-size="20" font-family="'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif">&#8203;🥊</text></g>`).join('');
    // pedras nas laterais (nível 2+)
    const gem = (x, y, z) => `<g transform="translate(${x} ${y})"><path d="M0 ${-z} L${z * .8} 0 L0 ${z} L${-z * .8} 0Z" fill="${pr ? '#fff' : light}" stroke="${deep}" stroke-width=".9"/></g>`;
    if (!locked && R >= 2 && it.sym !== 'glove') front += gem(shape === 'shield' ? 19 : 11, 58, 4.5) + gem(shape === 'shield' ? 101 : 109, 58, 4.5);
    // coroa (nível 4+)
    if (!locked && R >= 4) front += `<g transform="translate(60 ${shape === 'shield' ? 12 : 10}) scale(.62) translate(-80 -30)"><path d="M58 27 L56 9 L65 16 L70 4 L76 14 L80 0 L84 14 L90 4 L95 16 L104 9 L102 27 Z" fill="${M}" stroke="${deep}" stroke-width="1.6" stroke-linejoin="round"/>` +
      [[56, 9, 2.3], [70, 4, 2.6], [80, 0, 3], [90, 4, 2.6], [104, 9, 2.3]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="${deep}" stroke-width=".8"/>`).join('') +
      `<rect x="56" y="24" width="48" height="8" rx="2.5" fill="${M}" stroke="${deep}" stroke-width="1.4"/><path d="M80 24.5 L83 28 L80 31.5 L77 28Z" fill="${pr ? '#ff7ac3' : '#e53958'}"/></g>`;
    // brilhos (nível 5)
    if (!locked && R >= 5) front += [[10, 22], [112, 26], [8, 96], [114, 92]].map(([x, y], i) => `<path d="M${x} ${y - 5} L${x + 1.4} ${y - 1.4} L${x + 5} ${y} L${x + 1.4} ${y + 1.4} L${x} ${y + 5} L${x - 1.4} ${y + 1.4} L${x - 5} ${y} L${x - 1.4} ${y - 1.4}Z" fill="#fff" stroke="${deep}" stroke-width=".5"><animate attributeName="opacity" values="1;.3;1" dur="${2 + i * .4}s" repeatCount="indefinite"/></path>`).join('');
    const pips = locked ? 0 : Math.max(0, Math.min(5, Number(it.pips) || 0));
    const stars = Array.from({ length: pips }, (_, i) => { const x = 60 + (i - (pips - 1) / 2) * 10; return `<path d="M${f2(x)} 96 l2.2 4.2 4.6 .6 -3.3 3.2 .8 4.6 -4.3 -2.2 -4.3 2.2 .8 -4.6 -3.3 -3.2 4.6 -.6Z" fill="${light}" stroke="${deep}" stroke-width=".8"/>`; }).join('');
    const symColor = locked ? '#9aa2ae' : theme === 'sun' ? deep : light;
    const big = it.sym === 'emoji' ? `<text x="60" y="70" text-anchor="middle" font-size="30" font-family="'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif">&#8203;${it.text}</text>`
      : it.sym === 'text' ? `<text x="60" y="${it.text.length > 2 ? 66 : 69}" text-anchor="middle" font-family="Sora, Inter, Arial, sans-serif" font-weight="800" font-size="${it.text.length > 2 ? 20 : 26}" fill="${symColor}">${escapeXml(it.text)}</text>`
        : `<g transform="translate(60 ${shape === 'shield' ? 56 : 60}) scale(1.08)">${(metalFrameSvg.SYM[it.sym] || metalFrameSvg.SYM.check)(symColor, 1, it.sym === 'flame' ? main : it.sym === 'shield' ? deep : undefined)}</g>`;
    const lock = locked ? '<g transform="translate(92 96)"><circle r="13" fill="#fff" stroke="#c7ccd4"/><rect x="-6" y="-2" width="12" height="9" rx="2" fill="#7b8494"/><path d="M-3.5 -2 V-5 A3.5 3.5 0 0 1 3.5 -5 V-2" fill="none" stroke="#7b8494" stroke-width="2"/></g>' : '';
    return `<svg class="badge-svg badge-themed${locked ? ' is-locked' : ''}" data-material-converted="1" viewBox="-6 -10 132 140" width="${size}" height="${size}" ${label ? `role="img" aria-label="${escapeXml(label)}"` : 'aria-hidden="true"'}>` +
      `<defs>${metal}${fill}<linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="${id}c"><path d="${outer}"/></clipPath><clipPath id="${id}i"><path d="${inner}"/></clipPath></defs>` +
      back + `<path d="${outer}" fill="${M}" stroke="${deep}" stroke-width="1.5"/><path d="${inner}" fill="url(#${id}d)" stroke="${light}" stroke-opacity=".7" stroke-width="1.5"/>` +
      `<g ${clip}>${mid}</g>` + big + stars + front + lock +
      (locked ? '' : `<g clip-path="url(#${id}c)"><rect class="badge-shine" x="-60" y="-10" width="40" height="140" fill="url(#${id}s)" transform="rotate(20 60 60)"/></g>`) +
      '</svg>';
  }
  // Badge da moldura: mesmas cores e símbolo da família. Laços não têm badge.
  function frameBadgeSpec(definition) {
    if (!definition) return null;
    // Toda moldura tem badge no estilo dela (Fernando, 2026-12-10), Laços inclusive.
    let item = null;
    try { item = metalItem(definition); } catch (error) { item = null; }
    if (item) return { def: definition, colors: definition.colors };
    if (definition.family === 'laco') return null;
    const family = definition.family || 'louros';
    const colors = family === 'louros' && definition.type === 'laurel' ? [definition.colors[1], definition.colors[2], definition.colors[0]] : definition.colors;
    if (!Array.isArray(colors) || colors.length < 3) return null;
    if (family === 'momentos') return { shape: 'hex', colors, icon: { sym: definition.sym }, pips: Math.min(5, Number(definition.tier) || 0) };
    const tier = Number(String(definition.id).match(/-(\d+)$/)?.[1]) || 0;
    const icon = family === 'louros' ? (definition.type === 'laurel' ? { text: `${definition.period}º` } : { sym: 'ecg' })
      : family === 'anual' ? { text: String(definition.year || '').slice(2) || '★' }
        : family === 'asclepio' ? { sym: 'rod' }
          : family === 'conquistas' ? { sym: CONQUEST_SYMBOLS[definition.id] || 'check' }
            : family === 'maratonista' ? { sym: 'hourglass' }
              : { sym: 'check' };
    const pips = family === 'asclepio' ? ((tier - 1) % 4) + 1 : family === 'anual' ? Math.min(5, Number(definition.tier) || 0) : (family === 'maratonista' || family === 'curadoria') ? tier : 0;
    return { shape: 'shield', colors, icon, pips };
  }
  // Selos: em que degrau cada um está, e quais degraus um acerto acabou de cruzar.
  function seloState(key, count) {
    const selo = SELOS.find(item => item.key === key);
    if (!selo) return null;
    const have = Math.max(0, Math.floor(Number(count) || 0));
    const reached = selo.mins.filter(min => have >= min).length;
    return { selo, have, reached, next: selo.mins[reached] || 0 };
  }
  function seloBadgeSpec(key, tierIndex) {
    const selo = SELOS.find(item => item.key === key);
    if (!selo) return null;
    const index = Math.max(0, Math.min(BADGE_TIERS.length - 1, tierIndex));
    const def = seloFrameDefinition(key, index + 1);
    if (def) return { def, colors: def.colors };
    return { shape: 'coin', colors: BADGE_TIERS[index][1], icon: selo.icon, pips: Math.min(5, index + 1) };
  }
  function crossedSeloBadges(before, after) {
    const out = [];
    SELOS.forEach(selo => {
      const from = Math.max(0, Number(before && before[selo.key]) || 0);
      const to = Math.max(0, Number(after && after[selo.key]) || 0);
      selo.mins.forEach((min, index) => { if (from < min && to >= min) out.push({ key: selo.key, tier: index, min }); });
    });
    return out;
  }

  // --- Progresso e regras ---------------------------------------------------

  function createProgress() {
    return { version: 1, unlocked: {}, answeredIds: [], curatedIds: [], neuroIds: [], monthAnswered: {}, activeDays: [], bestStreak: 0, comboRun: 0, bestCombo: 0, legacySeen: null, retroGiftShown: false, laurelIds: {} };
  }
  const cleanIds = value => (Array.isArray(value) ? [...new Set(value.map(String).filter(Boolean))].slice(-MAX_TRACKED_IDS) : []);
  function normalizeProgress(value) {
    const progress = value && typeof value === 'object' ? value : {};
    const unlocked = {};
    Object.entries(progress.unlocked && typeof progress.unlocked === 'object' ? progress.unlocked : {}).forEach(([id, at]) => {
      if (isCatalogFrame(id)) unlocked[id] = Number(at) || 0;
    });
    const monthAnswered = {};
    Object.entries(progress.monthAnswered && typeof progress.monthAnswered === 'object' ? progress.monthAnswered : {}).forEach(([month, ids]) => {
      if (/^\d{4}-\d{2}$/.test(month)) monthAnswered[month] = cleanIds(ids);
    });
    const days = Array.isArray(progress.activeDays) ? [...new Set(progress.activeDays.map(String).filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day)))].sort().slice(-MAX_TRACKED_DAYS) : [];
    const whole = number => Math.max(0, Math.floor(Number(number) || 0));
    return {
      version: 1, unlocked, monthAnswered, activeDays: days,
      answeredIds: cleanIds(progress.answeredIds), curatedIds: cleanIds(progress.curatedIds), neuroIds: cleanIds(progress.neuroIds),
      bestStreak: whole(progress.bestStreak), comboRun: whole(progress.comboRun), bestCombo: whole(progress.bestCombo),
      // Louros/Pulso Neon já vistos (null = ainda não inicializado) e se o
      // presente retroativo já foi apresentado ao estudante.
      legacySeen: Array.isArray(progress.legacySeen) ? [...new Set(progress.legacySeen.map(String).filter(id => /^(laurel-(?:[1-9]|1[0-2])|neon)$/.test(id)))] : null,
      retroGiftShown: progress.retroGiftShown === true,
      // Questões da curadoria respondidas, por período (louros acadêmicos).
      laurelIds: normalizeLaurelIds(progress.laurelIds)
    };
  }
  const addId = (list, id) => (list.includes(id) ? list : [...list, id].slice(-MAX_TRACKED_IDS));

  function dayNumber(dayKey) {
    const [year, month, day] = String(dayKey).split('-').map(Number);
    return Math.round(Date.UTC(year, month - 1, day) / 86400000);
  }
  function longestStreak(days) {
    let best = 0;
    let run = 0;
    let previous = null;
    [...days].sort().forEach(day => {
      const current = dayNumber(day);
      run = previous !== null && current - previous === 1 ? run + 1 : (previous === current ? run : 1);
      previous = current;
      best = Math.max(best, run);
    });
    return best;
  }
  function recordActiveDay(value, dayKey) {
    const progress = normalizeProgress(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dayKey)) || progress.activeDays.includes(dayKey)) return progress;
    progress.activeDays = [...progress.activeDays, dayKey].sort().slice(-MAX_TRACKED_DAYS);
    progress.bestStreak = Math.max(progress.bestStreak, longestStreak(progress.activeDays));
    return progress;
  }
  // Cada questão conta uma vez por métrica (no mês, para os laços), para que
  // repetir a mesma pergunta não libere molduras.
  function recordQuizAnswer(value, { questionId, correct = false, curated = false, neuro = false, dayKey } = {}) {
    let progress = normalizeProgress(value);
    const id = String(questionId || '');
    if (!id) return progress;
    progress.answeredIds = addId(progress.answeredIds, id);
    if (curated) progress.curatedIds = addId(progress.curatedIds, id);
    if (neuro) progress.neuroIds = addId(progress.neuroIds, id);
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(dayKey))) {
      const month = String(dayKey).slice(0, 7);
      progress.monthAnswered[month] = addId(progress.monthAnswered[month] || [], id);
      progress = recordActiveDay(progress, dayKey);
    }
    progress.comboRun = correct ? progress.comboRun + 1 : 0;
    progress.bestCombo = Math.max(progress.bestCombo, progress.comboRun);
    return progress;
  }

  // Preenche o progresso com o que o estudante já fez antes das molduras:
  // questões respondidas, da curadoria, de Sistema Nervoso e os eventos datados
  // de quiz/flashcard guardados pela gamificação ("AAAA-MM-DD:tipo:id").
  function backfillProgress(value, { answeredIds = [], curatedIds = [], neuroIds = [], eventIds = [], bestCombo = 0 } = {}) {
    let progress = normalizeProgress(value);
    answeredIds.forEach(id => { progress.answeredIds = addId(progress.answeredIds, String(id)); });
    curatedIds.forEach(id => { progress.curatedIds = addId(progress.curatedIds, String(id)); });
    neuroIds.forEach(id => { progress.neuroIds = addId(progress.neuroIds, String(id)); });
    eventIds.forEach(eventId => {
      const match = /^(\d{4}-\d{2}-\d{2}):([a-z]+):(.+)$/.exec(String(eventId));
      if (!match) return;
      const [, dayKey, kind, encodedId] = match;
      progress = recordActiveDay(progress, dayKey);
      if (kind !== 'quiz') return;
      let questionId = encodedId;
      try { questionId = decodeURIComponent(encodedId); } catch (error) {}
      const month = dayKey.slice(0, 7);
      progress.monthAnswered[month] = addId(progress.monthAnswered[month] || [], questionId);
    });
    progress.bestCombo = Math.max(progress.bestCombo, Math.max(0, Math.floor(Number(bestCombo) || 0)));
    return progress;
  }

  const formatNumber = number => Number(number).toLocaleString('pt-BR');
  // Entrega única para quem já usava o app quando as molduras surgiram: os
  // laços de meses já encerrados deste ano podem ser concedidos pelo histórico.
  const RETROACTIVE_YEAR = 2026;
  function evaluate(definition, metrics = {}, progress = createProgress(), now = new Date(), { retroactive = false } = {}) {
    if (!definition) return { unlocked: false, requirement: 'Esta moldura ainda não está disponível.' };
    const alreadyUnlocked = Boolean(progress.unlocked && progress.unlocked[definition.id]);
    const rule = definition.rule;
    const value = key => Math.max(0, Number(metrics[key]) || 0);
    let met = false;
    let requirement = '';
    let have = 0;
    let closed = false;
    switch (rule.type) {
      case 'level':
        have = value('level');
        met = have >= rule.min;
        requirement = `Chegue ao nível ${rule.min} de XP. Você está no nível ${value('level')}.`;
        break;
      case 'activeDays':
        have = value('activeDays');
        met = have >= rule.min;
        requirement = `Estude em ${rule.min} dias diferentes (não precisam ser seguidos). Você estudou em ${value('activeDays')} dia(s).`;
        break;
      case 'streak':
        have = value('bestStreak');
        met = have >= rule.min;
        requirement = `Estude ${rule.min} dias seguidos. Sua melhor sequência: ${value('bestStreak')} dia(s).`;
        break;
      case 'combo':
        have = value('bestCombo');
        met = have >= rule.min;
        requirement = `Acerte ${rule.min} questões seguidas no quiz. Seu recorde: ${value('bestCombo')}.`;
        break;
      case 'challengerVotes':
        have = value('challengerVotes');
        met = have >= rule.min;
        requirement = `Receba ${rule.min} votos positivos como desafiador nos duelos. Você tem ${value('challengerVotes')}.`;
        break;
      case 'neuroAnswered':
        have = value('neuroAnswered');
        met = have >= rule.min;
        requirement = `Responda ${rule.min} questões de Sistema Nervoso. Você respondeu ${value('neuroAnswered')}.`;
        break;
      case 'answered':
        have = value('answered');
        met = have >= rule.min;
        requirement = `Responda ${formatNumber(rule.min)} questões diferentes. Você respondeu ${formatNumber(value('answered'))}.`;
        break;
      case 'curatedAnswered':
        have = value('curatedAnswered');
        met = have >= rule.min;
        requirement = `Responda ${formatNumber(rule.min)} questões da curadoria da sua faculdade. Você respondeu ${formatNumber(value('curatedAnswered'))}.`;
        break;
      case 'yearAnswered': {
        const count = (metrics.yearAnswered && Number(metrics.yearAnswered[rule.year])) || 0;
        const currentYear = now.getFullYear();
        have = count;
        closed = currentYear > rule.year;
        met = currentYear === rule.year && count >= rule.min;
        requirement = currentYear < rule.year
          ? `Disponível em ${rule.year}: responda ${formatNumber(rule.min)} questões diferentes durante o ano.`
          : currentYear === rule.year
            ? `Só em ${rule.year}: responda ${formatNumber(rule.min)} questões diferentes até 31/12. Você respondeu ${formatNumber(count)}.`
            : `Ano encerrado. Esta moldura só podia ser conquistada em ${rule.year}.`;
        break;
      }
      case 'monthAnswered': {
        const monthKey = `${rule.year}-${String(rule.month).padStart(2, '0')}`;
        const count = (metrics.monthAnswered && Number(metrics.monthAnswered[monthKey])) || 0;
        const current = now.getFullYear() * 12 + now.getMonth();
        const target = rule.year * 12 + (rule.month - 1);
        const retroEligible = retroactive && rule.year === RETROACTIVE_YEAR && target <= current;
        have = count;
        closed = current > target && !retroEligible;
        met = (current === target || retroEligible) && count >= rule.min;
        requirement = current < target
          ? `Disponível em ${definition.title}: responda ${rule.min} questões durante o mês da campanha (${definition.theme}).`
          : current === target
            ? `Responda ${rule.min} questões diferentes neste mês da campanha (${definition.theme}). Você respondeu ${count}.`
            : `Campanha encerrada. Este laço era conquistado respondendo ${rule.min} questões no mês.`;
        break;
      }
      case 'selo': {
        have = Math.max(0, Number(metrics.selos && metrics.selos[rule.key]) || 0);
        met = have >= rule.min;
        const selo = SELOS.find(item => item.key === rule.key);
        requirement = `${String(selo ? selo.verb : 'Ganhe este selo {n} vezes').replace('{n}', formatNumber(rule.min))}. Você tem ${formatNumber(have)}.`;
        break;
      }
      case 'domain': {
        have = Math.max(0, Number(metrics.domain && metrics.domain[rule.key]) || 0);
        met = have >= rule.min;
        requirement = `${String(definition.verb || '{n}').replace('{n}', formatNumber(rule.min))}. Você tem ${formatNumber(have)}.`;
        break;
      }
      case 'moment': {
        have = Math.max(0, Number(metrics.moments && metrics.moments[rule.key]) || 0);
        met = have >= rule.min;
        requirement = `${String(definition.verb || 'Vença o momento {n} vezes').replace('{n}', formatNumber(rule.min))}. Você tem ${formatNumber(have)}.`;
        break;
      }
      default:
        requirement = 'Esta moldura ainda não está disponível.';
    }
    // have/goal alimentam a barra de progresso da Coleção.
    return { unlocked: alreadyUnlocked || met, requirement: alreadyUnlocked ? `Conquistada. ${requirement}` : requirement, have, goal: Number(rule.min) || 0, closed, isLevel: rule.type === 'level' };
  }

  // Marca como conquistadas as molduras cujo critério foi atingido agora; a
  // conquista fica gravada mesmo que a métrica caia depois (ex.: XP perdido).
  function collectNewUnlocks(value, metrics, now = new Date(), { retroactive = false } = {}) {
    const progress = normalizeProgress(value);
    const newlyUnlocked = getDefinitions({ now, unlockedIds: Object.keys(progress.unlocked) })
      .filter(definition => !progress.unlocked[definition.id] && evaluate(definition, metrics, progress, now, { retroactive }).unlocked)
      .map(definition => definition.id);
    newlyUnlocked.forEach(id => { progress.unlocked[id] = now.getTime(); });
    return { progress, newlyUnlocked };
  }

  function metricsFromProgress(progress, extra = {}) {
    const normalized = normalizeProgress(progress);
    const monthAnswered = {};
    Object.entries(normalized.monthAnswered).forEach(([month, ids]) => { monthAnswered[month] = ids.length; });
    const yearIds = {};
    Object.entries(normalized.monthAnswered).forEach(([month, ids]) => {
      const year = month.slice(0, 4);
      yearIds[year] = yearIds[year] || new Set();
      ids.forEach(id => yearIds[year].add(id));
    });
    const yearAnswered = {};
    Object.entries(yearIds).forEach(([year, ids]) => { yearAnswered[year] = ids.size; });
    return {
      level: 1, challengerVotes: 0, ...extra,
      answered: Math.max(Number(extra.answered) || 0, normalized.answeredIds.length),
      neuroAnswered: Math.max(Number(extra.neuroAnswered) || 0, normalized.neuroIds.length),
      curatedAnswered: normalized.curatedIds.length,
      bestStreak: normalized.bestStreak,
      bestCombo: normalized.bestCombo,
      activeDays: normalized.activeDays.length,
      monthAnswered,
      yearAnswered
    };
  }

  // Junta o progresso de dois aparelhos (ou do aparelho e da nuvem). Tudo é
  // conjunto ou máximo, então juntar de novo não muda nada e nada se perde.
  function mergeProgress(first, second) {
    const a = normalizeProgress(first);
    const b = normalizeProgress(second);
    const union = (x, y) => [...new Set([...(x || []), ...(y || [])])].slice(-MAX_TRACKED_IDS);
    const unlocked = { ...b.unlocked };
    Object.entries(a.unlocked).forEach(([id, at]) => {
      unlocked[id] = unlocked[id] ? Math.min(unlocked[id] || at, at || unlocked[id]) : at;
    });
    const monthAnswered = { ...b.monthAnswered };
    Object.entries(a.monthAnswered).forEach(([month, ids]) => { monthAnswered[month] = union(monthAnswered[month], ids); });
    const laurelIds = { ...b.laurelIds };
    Object.entries(a.laurelIds).forEach(([period, ids]) => { laurelIds[period] = union(laurelIds[period], ids).slice(-MAX_LAUREL_IDS); });
    const activeDays = [...new Set([...a.activeDays, ...b.activeDays])].sort().slice(-MAX_TRACKED_DAYS);
    return normalizeProgress({
      version: 1, unlocked, monthAnswered, activeDays, laurelIds,
      answeredIds: union(a.answeredIds, b.answeredIds),
      curatedIds: union(a.curatedIds, b.curatedIds),
      neuroIds: union(a.neuroIds, b.neuroIds),
      bestStreak: Math.max(a.bestStreak, b.bestStreak, longestStreak(activeDays)),
      comboRun: a.comboRun,
      bestCombo: Math.max(a.bestCombo, b.bestCombo),
      legacySeen: a.legacySeen === null && b.legacySeen === null ? null : union(a.legacySeen, b.legacySeen),
      retroGiftShown: a.retroGiftShown || b.retroGiftShown
    });
  }

  // Louros acadêmicos: cada louro pede 50 questões únicas da CURADORIA do
  // próprio período, no Quiz ou no flashcard. Só a curadoria conta para que
  // ninguém gere questões de períodos avançados só para colecionar louros
  // melhores. Antes era preciso fechar os períodos em ordem (1º, 2º, ...), e
  // quem começou no 2º período nunca liberava nenhum.
  const LAUREL_MIN_ANSWERS = 50;
  const MAX_LAUREL_IDS = 400;
  function normalizeLaurelIds(value) {
    const out = {};
    Object.entries(value && typeof value === 'object' ? value : {}).forEach(([period, ids]) => {
      const p = Number(period);
      if (Number.isInteger(p) && p >= 1 && p <= 12 && Array.isArray(ids)) {
        const clean = [...new Set(ids.map(String).filter(Boolean))].slice(-MAX_LAUREL_IDS);
        if (clean.length) out[p] = clean;
      }
    });
    return out;
  }
  function recordLaurelAnswer(value, { questionId, period } = {}) {
    const progress = normalizeProgress(value);
    const id = String(questionId || '');
    const p = Number(period);
    if (!id || !Number.isInteger(p) || p < 1 || p > 12) return progress;
    const list = progress.laurelIds[p] || [];
    if (!list.includes(id)) progress.laurelIds[p] = [...list, id].slice(-MAX_LAUREL_IDS);
    return progress;
  }
  function isAnsweredForLaurel(question) {
    if (!question || !question.id) return false;
    const stats = question.quizStats || {};
    const quiz = Number(stats.attempts) > 0 || stats.answered === true || Boolean(stats.lastStatus && stats.lastStatus !== 'unanswered');
    const srs = question.srs || {};
    const flashcard = Boolean(srs.lastReviewed) || Number(srs.reps) > 0;
    return quiz || flashcard;
  }
  function laurelRequirement(period, counts, { alreadyUnlocked = false } = {}) {
    const p = Number(period) || 0;
    if (p < 1 || p > 12) return { unlocked: false, requirement: 'Esta moldura ainda não está disponível.' };
    const done = Math.max(0, Number((counts || [])[p - 1]) || 0);
    if (alreadyUnlocked) return { unlocked: true, requirement: `Conquistada. Vale ${LAUREL_MIN_ANSWERS} questões da curadoria do ${p}º período.`, have: LAUREL_MIN_ANSWERS, goal: LAUREL_MIN_ANSWERS };
    return done >= LAUREL_MIN_ANSWERS
      ? { unlocked: true, requirement: `Conquistada com ${done} questões da curadoria do ${p}º período.`, have: done, goal: LAUREL_MIN_ANSWERS }
      : { unlocked: false, requirement: `Responda ${LAUREL_MIN_ANSWERS} questões diferentes da curadoria do ${p}º período, no Quiz ou no flashcard. Você tem ${done} de ${LAUREL_MIN_ANSWERS}.`, have: done, goal: LAUREL_MIN_ANSWERS };
  }

  return {
    FAMILIES, LACO_MIN_ANSWERS, ANUAL_TIERS, LAUREL_MIN_ANSWERS, isAnsweredForLaurel, laurelRequirement, recordLaurelAnswer, mergeProgress,
    getDefinitions, getDefinition, isCatalogFrame, buildSvg, buildLegacySvg, laurelWreath,
    RETROACTIVE_YEAR,
    createProgress, normalizeProgress, recordActiveDay, recordQuizAnswer, longestStreak, backfillProgress,
    evaluate, collectNewUnlocks, metricsFromProgress,
    DOMAIN_COLLECTIONS, DOMAIN_TITLES: Object.fromEntries(DOMAIN_COLLECTIONS.map(item => [item[0], item[1]])), domainDefinition, seloFrameDefinition, metalItem, medalSvg, medalSvgFromItem, themedBadgeSvg, metalFrameSvg, wrapMetal,
    BADGE_TIERS, SELOS, MOMENT_TITLES: Object.fromEntries(MOMENTS.map(item => [item[0], item[1]])), badgeSvg, frameBadgeSpec, seloState, seloBadgeSpec, crossedSeloBadges
  };
});
