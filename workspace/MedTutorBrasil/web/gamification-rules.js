(function attachMedTutorGamificationRules(root, factory) {
  const rules = factory();
  if (typeof module === 'object' && module.exports) module.exports = rules;
  if (root) root.MedTutorGamificationRules = rules;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createMedTutorGamificationRules() {
  // Regra de XP (Fernando, 2026-12-06, opção A): quiz vale mais que flashcard,
  // revisão que fixa (prata/ouro) e meta do dia pagam XP.
  const FLASHCARD_XP = { easy: 4, medium: 5, hard: 6 };
  const QUIZ_XP = { easy: 5, medium: 7, hard: 10 };
  const MEDAL_XP = { 2: 5, 3: 15 };
  const GOAL_DAY_XP = 20;
  // Errar não tira XP (2026-12-06): o erro só zera o combo.
  const WRITING_XP = 5;
  const WRITING_MIN_WORDS = 8;
  const MISTAKE_WON_MULTIPLIER = 2;
  // Resposta mais rápida que isso é chute ou pulo: não rende XP nem conta no combo.
  const MIN_ANSWER_MS = 3000;
  // Bônus pago só ao chegar no degrau do combo (e a cada 10 depois do 10).
  const COMBO_MILESTONES = { 3: 2, 5: 4, 10: 8 };
  const DAILY_QUIZ_XP_MULTIPLIERS = [
    { questions: 80, multiplier: 2 },
    { questions: 40, multiplier: 1.5 },
    { questions: 30, multiplier: 1.3 },
    { questions: 20, multiplier: 1.2 },
    { questions: 10, multiplier: 1.1 }
  ];
  const OVERDUE_MULTIPLIER = 0.7;
  const DAILY_DECK_BONUS = { today: 8, overdue: 4 };
  const DAILY_COMBO_BONUS_CAP = 40;
  // Multiplicador da sequência (Fernando, 2026-12-07): substitui o bônus fixo
  // dos degraus. 3 seguidas ×1,5; 5 ×1,75; 10 ou mais ×2.
  const COMBO_XP_MULTIPLIERS = [
    { combo: 10, multiplier: 2 },
    { combo: 5, multiplier: 1.75 },
    { combo: 3, multiplier: 1.5 }
  ];
  // A cada 10 acertos no mesmo dia (10º, 20º, 30º...) o acerto vale ×3.
  // No lugar do multiplicador da sequência (vale o maior), não somado a ele.
  const DAILY_CORRECT_JACKPOT_EVERY = 10;
  const DAILY_CORRECT_JACKPOT_MULTIPLIER = 3;
  // Resgate e Virada (Fernando, 2026-12-08, opção B + C): no 2º erro seguido
  // entra uma questão já acertada e começa a Virada. Com 3 acertos seguidos a
  // sequência que o erro zerou volta, com +3. Errar no meio cancela. No 4º
  // erro seguido o app sugere o Tutor em vez de outro resgate.
  const RESCUE_AFTER_MISSES = 2;
  const VIRADA_STEPS = 3;
  const TUTOR_HINT_AFTER_MISSES = 4;
  // Virada só quando a sequência perdida vale a pena (Fernando, 2026-12-08: 5 ou mais).
  // Abaixo disso o 2º erro ainda traz a questão de resgate, sem a faixa da Virada.
  const VIRADA_MIN_LOST = 5;
  function normalizeVirada(value) {
    if (!value || typeof value !== 'object') return null;
    if (Math.floor(Number(value.lost) || 0) < VIRADA_MIN_LOST) return null;
    const step = Math.max(0, Math.min(VIRADA_STEPS - 1, Math.floor(Number(value.step) || 0)));
    return { lost: Math.max(0, Math.floor(Number(value.lost) || 0)), step, at: Math.max(0, Math.floor(Number(value.at) || 0)) };
  }
  // Questão surpresa (Fernando, 2026-12-08, opção A): a cada 15 questões do
  // Quiz ou 30 min de estudo, o que vier primeiro, entra uma questão sorteada
  // da disciplina. A contagem fica na nuvem e zera a cada surpresa. Acertar
  // vale XP ×2; moedas continuam as de sempre.
  const SURPRISE_EVERY_ANSWERS = 15;
  const SURPRISE_EVERY_STUDY_SECONDS = 30 * 60;
  const SURPRISE_XP_MULTIPLIER = 2;
  function normalizeSurprise(value) {
    const raw = value && typeof value === 'object' ? value : {};
    return {
      answers: Math.max(0, Math.floor(Number(raw.answers) || 0)),
      studyMark: raw.studyMark === undefined || raw.studyMark === null ? null : Math.max(0, Math.floor(Number(raw.studyMark) || 0)),
      count: Math.max(0, Math.floor(Number(raw.count) || 0))
    };
  }
  // Momentos especiais (Fernando, 2026-12-08): cada um conta quantas vezes foi
  // vencido (na nuvem). As contagens liberam as molduras de 50 a 2000 da Coleção.
  const MOMENT_KEYS = ['surprise', 'virada', 'revanche', 'lembra', 'chefao', 'dourada', 'pausa', 'reta', 'diagnostico', 'conceito', 'escrita'];
  // Chefão da aula vale XP ×2; Questão dourada (rara, ~1 em 40) vale XP ×3.
  const CHEFAO_XP_MULTIPLIER = 2;
  const GOLDEN_XP_MULTIPLIER = 3;
  const GOLDEN_ONE_IN = 40;
  // Diagnóstico certeiro: 5 casos clínicos certos seguidos.
  const DIAGNOSTICO_STREAK = 5;
  // Pausa premiada: convite a cada 45 min de estudo; voltar de 5 a 15 min depois vale +10 XP.
  const PAUSE_EVERY_STUDY_SECONDS = 45 * 60;
  const PAUSE_MIN_MS = 5 * 60 * 1000;
  const PAUSE_MAX_MS = 15 * 60 * 1000;
  const PAUSE_XP = 10;
  // ---- Pomodoro (Fernando, 2026-12-08) ----
  // A Pausa premiada passa a ser a pausa do Pomodoro: no fim de cada foco abre a
  // pausa; voltar depois que ela acaba (até 10 min a mais) vale +10 XP, e a pausa
  // longa (a cada N focos) vale +25. Só vale se o foco teve 60% de estudo de
  // verdade (o mesmo contador de tempo de estudo do app). Tudo fica na nuvem, no
  // estado da gamificação, então o relógio continua igual em outro aparelho.
  const POMODORO_LIMITS = { focusMin: [10, 90], pauseMin: [5, 30], longMin: [10, 45], longEvery: [2, 8] };
  const POMODORO_PRESETS = {
    curto: { focusMin: 15, pauseMin: 5, longMin: 15, longEvery: 4 },
    classico: { focusMin: 25, pauseMin: 5, longMin: 15, longEvery: 4 },
    longo: { focusMin: 50, pauseMin: 10, longMin: 20, longEvery: 4 }
  };
  const POMODORO_DEFAULTS = { ...POMODORO_PRESETS.classico, showMinutes: true, sound: true };
  const POMODORO_LATE_MS = 10 * 60 * 1000;
  const POMODORO_EARLY_MS = 5000;
  const POMODORO_PAUSE_XP = 10;
  const POMODORO_LONG_XP = 25;
  const POMODORO_FOCUS_STUDY_SHARE = 0.6;
  const POMODORO_PHASES = ['off', 'focus', 'pause'];
  const clampInt = (value, [min, max], fallback) => {
    const n = Math.round(Number(value));
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };
  function normalizePomodoroSettings(value) {
    const raw = value && typeof value === 'object' ? value : {};
    return {
      focusMin: clampInt(raw.focusMin, POMODORO_LIMITS.focusMin, POMODORO_DEFAULTS.focusMin),
      pauseMin: clampInt(raw.pauseMin, POMODORO_LIMITS.pauseMin, POMODORO_DEFAULTS.pauseMin),
      longMin: clampInt(raw.longMin, POMODORO_LIMITS.longMin, POMODORO_DEFAULTS.longMin),
      longEvery: clampInt(raw.longEvery, POMODORO_LIMITS.longEvery, POMODORO_DEFAULTS.longEvery),
      showMinutes: raw.showMinutes !== false,
      sound: raw.sound !== false
    };
  }
  function normalizePomodoro(value) {
    const raw = value && typeof value === 'object' ? value : {};
    const phase = POMODORO_PHASES.includes(raw.phase) ? raw.phase : 'off';
    const num = key => Math.max(0, Number(raw[key]) || 0);
    return {
      settings: normalizePomodoroSettings(raw.settings),
      phase,
      startedAt: num('startedAt'),
      endsAt: num('endsAt'),
      heldMs: phase === 'focus' ? num('heldMs') : 0,
      cycle: Math.floor(num('cycle')),
      long: phase === 'pause' && Boolean(raw.long),
      focusStudyStart: Math.floor(num('focusStudyStart')),
      focusOk: Boolean(raw.focusOk),
      day: DAY_RE_POMO.test(String(raw.day || '')) ? String(raw.day) : '',
      focusToday: Math.floor(num('focusToday')),
      pausesToday: Math.floor(num('pausesToday')),
      updatedAt: num('updatedAt')
    };
  }
  const DAY_RE_POMO = /^\d{4}-\d{2}-\d{2}$/;
  // Muda o Pomodoro por uma ação. Puro: devolve o novo estado e o prêmio (XP) da pausa.
  function applyPomodoroAction(value, action, now, { studySeconds = 0, settings = null, dayKey = '' } = {}) {
    const p = normalizePomodoro(value);
    const s = p.settings;
    const day = DAY_RE_POMO.test(String(dayKey)) ? String(dayKey) : new Date(now).toISOString().slice(0, 10);
    if (p.day !== day) { p.day = day; p.focusToday = 0; p.pausesToday = 0; }
    const study = Math.max(0, Math.floor(Number(studySeconds) || 0));
    const startFocus = () => {
      p.phase = 'focus';
      p.startedAt = now;
      p.endsAt = now + p.settings.focusMin * 60000;
      p.heldMs = 0;
      p.long = false;
      p.focusStudyStart = study;
      p.focusOk = false;
    };
    const endFocus = counts => {
      const neededSeconds = POMODORO_FOCUS_STUDY_SHARE * s.focusMin * 60;
      p.focusOk = counts && study - p.focusStudyStart >= neededSeconds;
      p.cycle += 1;
      p.focusToday += 1;
      p.long = p.cycle % s.longEvery === 0;
      p.phase = 'pause';
      p.startedAt = now;
      p.endsAt = now + (p.long ? s.longMin : s.pauseMin) * 60000;
      p.heldMs = 0;
    };
    let xp = 0;
    let ok = true;
    let long = false;
    let changed = true;
    if (action === 'settings') {
      p.settings = normalizePomodoroSettings({ ...s, ...(settings || {}) });
    } else if (action === 'start') {
      if (settings) p.settings = normalizePomodoroSettings({ ...s, ...settings });
      p.cycle = 0;
      startFocus();
    } else if (action === 'stop') {
      p.phase = 'off';
      p.heldMs = 0;
      p.long = false;
    } else if (action === 'hold') {
      if (p.phase !== 'focus' || p.heldMs > 0) ok = false;
      else p.heldMs = Math.max(1000, p.endsAt - now);
    } else if (action === 'unhold') {
      if (p.phase !== 'focus' || !p.heldMs) ok = false;
      else { p.endsAt = now + p.heldMs; p.heldMs = 0; }
    } else if (action === 'focus-end') {
      if (p.phase !== 'focus' || p.heldMs > 0 || now < p.endsAt - POMODORO_EARLY_MS) ok = false;
      else endFocus(true);
    } else if (action === 'skip') {
      // Pular o foco vai para a pausa sem prêmio; pular a pausa começa o próximo foco.
      if (p.phase === 'focus') endFocus(false);
      else if (p.phase === 'pause') { if (p.long) p.cycle = 0; startFocus(); }
      else ok = false;
    } else if (action === 'pause-done') {
      if (p.phase !== 'pause') { ok = false; changed = false; }
      else {
        long = p.long;
        ok = p.focusOk && now >= p.endsAt - POMODORO_EARLY_MS && now <= p.endsAt + POMODORO_LATE_MS;
        if (ok) { xp = long ? POMODORO_LONG_XP : POMODORO_PAUSE_XP; p.pausesToday += 1; }
        if (long) p.cycle = 0;
        startFocus();
      }
    } else {
      ok = false;
    }
    if (!ok && action !== 'pause-done') changed = false;
    if (changed) p.updatedAt = now;
    return { pomodoro: changed ? p : normalizePomodoro(value), ok, xp, long, changed };
  }
  // Convite do Pomodoro (Fernando, 2026-12-08): a cada 30 min de estudo ativo.
  // Ativo = respostas seguidas com no máximo 5 min entre uma e outra; passou de
  // 5 min sem responder, esse intervalo não conta e a contagem só volta na próxima resposta.
  const POMODORO_INVITE_ACTIVE_MS = 30 * 60 * 1000;
  const ACTIVE_STUDY_MAX_GAP_MS = 5 * 60 * 1000;
  function advanceActiveStudy(value, now) {
    const raw = value && typeof value === 'object' ? value : {};
    let activeMs = Math.max(0, Number(raw.activeMs) || 0);
    const last = Math.max(0, Number(raw.lastAnswerAt) || 0);
    const gap = now - last;
    if (last && gap > 0 && gap <= ACTIVE_STUDY_MAX_GAP_MS) activeMs += gap;
    const due = activeMs >= POMODORO_INVITE_ACTIVE_MS;
    if (due) activeMs = 0;
    return { activeMs, lastAnswerAt: now, due };
  }
  const MAX_DONE_KEYS = 3000;
  const normalizeDoneKeys = value => (Array.isArray(value) ? [...new Set(value.map(item => String(item).slice(0, 160)).filter(Boolean))].slice(-MAX_DONE_KEYS) : []);
  // Selos do acerto (Fernando, 2026-12-09): cada selo é uma coleção de badges.
  // Contagem na nuvem (estado da gamificação), juntada pelo maior valor.
  const SELO_KEYS = ['aprovado', 'brilhante', 'borda', 'mandou', 'fogos', 'erro', 'triplo', 'sessao'];
  function normalizeSelos(value) {
    const raw = value && typeof value === 'object' ? value : {};
    return Object.fromEntries(SELO_KEYS.map(key => [key, Math.max(0, Math.floor(Number(raw[key]) || 0))]));
  }
  // Coleções do domínio (Fernando, 2026-12-10): contagem na nuvem, juntada pelo maior valor.
  // O app decide pela questão e pelo tutor por ponto quais contam (event.domainUp).
  const DOMAIN_KEYS = ['dominio', 'memoria', 'inesquecivel', 'sempista', 'porque', 'casonovo', 'olhoclinico', 'voltaporcima', 'aulaemdia', 'palpite'];
  // Contam mesmo com erro: arriscar o primeiro palpite e deixar a aula em dia.
  const DOMAIN_ANY_OUTCOME = ['palpite', 'aulaemdia'];
  function normalizeDomain(value) {
    const raw = value && typeof value === 'object' ? value : {};
    return Object.fromEntries(DOMAIN_KEYS.map(key => [key, Math.max(0, Math.floor(Number(raw[key]) || 0))]));
  }
  // Sorteio do selo preso ao evento: o mesmo acerto dá o mesmo selo em qualquer aparelho.
  function seededRandom(seed) {
    let h = 2166136261;
    const text = String(seed || '');
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return () => {
      h = (h + 0x6D2B79F5) | 0;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // Quais selos um acerto conta: o carimbo (Aprovado) conta todo acerto comemorado;
  // os outros seguem o efeito que saiu na tela.
  function selosForCelebration(award, pick) {
    if (!pick) return [];
    const up = ['aprovado'];
    if (pick.effect === 'rare') up.push('brilhante');
    if (pick.effect === 'edge') up.push('borda');
    if (pick.effect === 'buddy' && !award.mistakeWon) up.push('mandou');
    if (pick.effect === 'fireworks') up.push('fogos');
    if (award.jackpot) up.push('triplo');
    if (award.mistakeWon) up.push('erro');
    return up;
  }
  function normalizeMoments(value) {
    const raw = value && typeof value === 'object' ? value : {};
    return Object.fromEntries(MOMENT_KEYS.map(key => [key, Math.max(0, Math.floor(Number(raw[key]) || 0))]));
  }
  // "Lembra dessa?": a cada 10 questões do Quiz volta uma que você acertou há 7 dias ou mais.
  const LEMBRA_EVERY_ANSWERS = 10;
  const LEMBRA_MIN_DAYS = 7;
  const MAX_STORED_DECKS = 20;
  const MAX_RECENT_EVENTS = 500;
  const MAX_STUDY_SESSIONS = 250;

  // Moedas (Fernando, 2026-12-07): cada acerto de questão vale 1 a 4 moedas,
  // do nível iniciante ao super difícil (ENARE). Sem multiplicador. Moeda só se
  // ganha estudando e só se gasta na loja do personagem; nada é sorteado.
  const COINS_BY_LEVEL = { iniciante: 1, intermediario: 2, avancado: 3, super: 4 };
  const COIN_EVENT_KINDS = ['quiz', 'flashcard', 'mistake-won'];
  const MAX_PURCHASES = 400;
  const ITEM_KEY_RE = /^[a-z]{1,2}:[A-Za-z0-9_]{1,40}$/;
  function coinsForDifficulty(value) {
    const normalized = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (/super|enare|enamed/.test(normalized)) return COINS_BY_LEVEL.super;
    if (/avanc|dificil|hard|advanced/.test(normalized)) return COINS_BY_LEVEL.avancado;
    if (/inter|medium|moderad/.test(normalized)) return COINS_BY_LEVEL.intermediario;
    return COINS_BY_LEVEL.iniciante;
  }
  function normalizePurchases(value) {
    const out = {};
    if (!value || typeof value !== 'object') return out;
    Object.keys(value).filter(key => ITEM_KEY_RE.test(key)).slice(0, MAX_PURCHASES).forEach(key => {
      const price = Math.max(0, Math.floor(Number(value[key]) || 0));
      out[key] = price;
    });
    return out;
  }
  function normalizeWish(value) {
    if (!value || typeof value !== 'object' || !ITEM_KEY_RE.test(String(value.item || ''))) return null;
    return { item: String(value.item), price: Math.max(0, Math.floor(Number(value.price) || 0)), name: String(value.name || '').slice(0, 60), at: Math.max(0, Number(value.at) || 0) };
  }
  // Saldo = tudo que já ganhou menos o que já comprou. Os dois só crescem,
  // então dois aparelhos se juntam sem perder moeda nem compra.
  function coinBalance(state) {
    const s = state && typeof state === 'object' ? state : {};
    const spent = Object.values(normalizePurchases(s.purchases)).reduce((sum, price) => sum + price, 0);
    return Math.max(0, Math.floor(Number(s.coinsEarned) || 0) - spent);
  }

  // Missões do dia (Fernando, 2026-12-07): 3 por dia, 5 moedas cada; as 3
  // feitas abrem o baú do dia (+15). Prêmio fixo, sem sorteio. A escolha das
  // missões sai da data, então todo aparelho vê as mesmas.
  const MISSION_COINS = 5;
  const CHEST_COINS = 15;
  const MISSION_POOL = {
    acertos: { label: 'Acerte 20 questões', target: 20, counter: 'correct' },
    flashcards: { label: 'Acerte 10 flashcards', target: 10, counter: 'flashcard' },
    quiz: { label: 'Responda 15 questões de quiz', target: 15, counter: 'quiz' },
    seguidas: { label: 'Faça 5 acertos seguidos', target: 5, counter: 'bestCombo' },
    avancadas: { label: 'Acerte 3 questões avançadas', target: 3, counter: 'hard' }
  };
  const MISSION_ROTATION = ['flashcards', 'quiz', 'seguidas', 'avancadas'];
  function dayHash(day) {
    let h = 2166136261;
    for (const ch of String(day)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    return h;
  }
  function missionsForDay(day) {
    const h = dayHash(day);
    const first = h % MISSION_ROTATION.length;
    let second = Math.floor(h / 7) % (MISSION_ROTATION.length - 1);
    if (second >= first) second += 1;
    return ['acertos', MISSION_ROTATION[first], MISSION_ROTATION[second]];
  }
  function emptyMissions(day) { return { day: String(day || ''), counts: { correct: 0, flashcard: 0, quiz: 0, bestCombo: 0, hard: 0, run: 0 }, paid: [], chest: false }; }
  function normalizeMissions(value) {
    const v = value && typeof value === 'object' ? value : {};
    const base = emptyMissions(DAY_RE.test(String(v.day || '')) ? v.day : '');
    Object.keys(base.counts).forEach(key => { base.counts[key] = Math.max(0, Math.floor(Number(v.counts?.[key]) || 0)); });
    base.paid = [...new Set(Array.isArray(v.paid) ? v.paid.map(String).filter(id => id in MISSION_POOL) : [])];
    base.chest = v.chest === true;
    return base;
  }
  function mergeMissions(a, b) {
    if (a.day !== b.day) return a.day > b.day ? a : b;
    const out = emptyMissions(a.day);
    Object.keys(out.counts).forEach(key => { out.counts[key] = Math.max(a.counts[key], b.counts[key]); });
    out.paid = [...new Set([...a.paid, ...b.paid])];
    out.chest = a.chest || b.chest;
    return out;
  }
  // Situação das missões de um dia (para a tela).
  function missionStatus(state, day) {
    const m = normalizeMissions(state?.missions);
    const current = m.day === day ? m : emptyMissions(day);
    const list = missionsForDay(day).map(id => {
      const def = MISSION_POOL[id];
      const value = Math.min(def.target, current.counts[def.counter] || 0);
      return { id, label: def.label, target: def.target, value, done: value >= def.target, paid: current.paid.includes(id), coins: MISSION_COINS };
    });
    return { day, missions: list, doneCount: list.filter(item => item.done).length, chest: current.chest, chestCoins: CHEST_COINS };
  }
  // Conta o evento nas missões de hoje e paga o que fechou (moedas e baú).
  // "Seguidos" conta só a sequência feita hoje (a do app atravessa dias).
  function applyMissionProgress(state, day, { kind, countsAsCorrect, isQuizLike, answered, incorrect, difficulty }) {
    let m = normalizeMissions(state.missions);
    if (m.day !== day) m = emptyMissions(day);
    if (countsAsCorrect) {
      m.counts.correct += 1;
      if (kind === 'flashcard') m.counts.flashcard += 1;
      if (coinsForDifficulty(difficulty) >= 3) m.counts.hard += 1;
    }
    if (isQuizLike && answered) m.counts.quiz += 1;
    if (countsAsCorrect) m.counts.run += 1;
    else if (incorrect) m.counts.run = 0;
    m.counts.bestCombo = Math.max(m.counts.bestCombo, m.counts.run);
    const completed = [];
    missionsForDay(day).forEach(id => {
      const def = MISSION_POOL[id];
      if (!m.paid.includes(id) && m.counts[def.counter] >= def.target) { m.paid.push(id); completed.push(id); }
    });
    let chest = false;
    if (!m.chest && missionsForDay(day).every(id => m.paid.includes(id))) { m.chest = true; chest = true; }
    state.missions = m;
    const coins = completed.length * MISSION_COINS + (chest ? CHEST_COINS : 0);
    state.coinsEarned += coins;
    return { completed: completed.map(id => ({ id, label: MISSION_POOL[id].label })), chest, coins };
  }

  function normalizeDifficulty(value) {
    const normalized = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (/avanc|dificil|hard|advanced/.test(normalized)) return 'hard';
    if (/inter|medium|moderad/.test(normalized)) return 'medium';
    return 'easy';
  }

  function comboMilestoneBonus(combo) {
    const value = Math.floor(Number(combo) || 0);
    if (COMBO_MILESTONES[value]) return COMBO_MILESTONES[value];
    return value > 10 && value % 10 === 0 ? COMBO_MILESTONES[10] : 0;
  }

  function comboXpMultiplier(combo) {
    const value = Math.floor(Number(combo) || 0);
    return COMBO_XP_MULTIPLIERS.find(tier => value >= tier.combo)?.multiplier || 1;
  }

  function isDailyCorrectJackpot(correctToday) {
    const value = Math.floor(Number(correctToday) || 0);
    return value > 0 && value % DAILY_CORRECT_JACKPOT_EVERY === 0;
  }

  function countWords(text) {
    return String(text || '').trim().split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
  }

  // Comemoração do acerto (Fernando, 2026-12-08): um efeito por acerto, que cresce
  // com a sequência. Só visual: não muda XP nem moedas. Prioridade quando coincidem:
  // fogos > personagem > borda acesa > acerto raro > carimbo.
  const CELEBRATION_STAMP_PHRASES = ['CERTO', 'NA MOSCA', 'EXATO', 'APROVADO', 'DIAGNÓSTICO CERTEIRO', 'MANDOU BEM'];
  const CELEBRATION_RARE_CHANCE = 1 / 8;
  function pickCorrectCelebration(award, random = Math.random) {
    if (!award || !(Number(award.earnedXp) > 0) || award.levelUp || award.kind === 'writing') return null;
    const combo = Math.max(0, Math.floor(Number(award.combo) || 0));
    if (award.jackpot || (combo >= 10 && combo % 10 === 0)) return { effect: 'fireworks' };
    // Revanche vencida: Nocaute (desenhado em showRevancheKnockout no app). Vem antes do personagem.
    if (award.revancheWon) return { effect: 'revanche' };
    // Questão surpresa vencida: selo "SURPRESA VENCIDA!" (desenhado em showSurpriseWin no app).
    if (award.surpriseWon) return { effect: 'surprise' };
    if (award.lembraWon) return { effect: 'lembra' };
    if (award.chefaoWon) return { effect: 'chefao' };
    if (award.goldenWon) return { effect: 'dourada' };
    if (award.diagnosticoWon) return { effect: 'diagnostico' };
    if (award.conceitoWon) return { effect: 'conceito' };
    if (award.mistakeWon) return { effect: 'buddy', phrase: 'Erro vencido!' };
    if (combo >= 5 && combo % 10 === 5) return { effect: 'buddy', phrase: `${combo} seguidas!` };
    if (combo === 3) return { effect: 'edge' };
    if (random() < CELEBRATION_RARE_CHANCE) return { effect: 'rare', phrase: 'Acerto brilhante!' };
    const index = Math.min(CELEBRATION_STAMP_PHRASES.length - 1, Math.floor(random() * CELEBRATION_STAMP_PHRASES.length));
    return { effect: 'stamp', phrase: CELEBRATION_STAMP_PHRASES[index] };
  }

  function baseXp({ kind, difficulty, reviewStatus = 'today', sourceKind } = {}) {
    const level = normalizeDifficulty(difficulty);
    if (kind === 'writing') return WRITING_XP;
    if (kind === 'mistake-won') return baseXp({ kind: sourceKind === 'flashcard' ? 'flashcard' : 'quiz', difficulty }) * MISTAKE_WON_MULTIPLIER;
    if (kind === 'flashcard') {
      const base = FLASHCARD_XP[level];
      return reviewStatus === 'overdue' ? Math.round(base * OVERDUE_MULTIPLIER) : base;
    }
    if (kind === 'quiz') return QUIZ_XP[level];
    return 0;
  }

  function getDailyQuizXpMultiplier(answeredQuestions) {
    const count = Math.max(0, Math.floor(Number(answeredQuestions) || 0));
    return DAILY_QUIZ_XP_MULTIPLIERS.find(tier => count >= tier.questions)?.multiplier || 1;
  }

  function createInitialState() {
    return {
      version: 1,
      totalXp: 0,
      totalStudySeconds: 0,
      studySessionProgress: {},
      combo: 0,
      lastActivityAt: null,
      lastActivityDay: '',
      comboBonusDay: '',
      comboBonusAwardedToday: 0,
      quizQuestionsDay: '',
      quizQuestionsAnsweredToday: 0,
      correctDay: '',
      correctToday: 0,
      missStreak: 0,
      lostCombo: 0,
      virada: null,
      surprise: normalizeSurprise(null),
      lembraAnswers: 0,
      clinicalStreak: 0,
      conceptsDone: [],
      chefaoDone: [],
      moments: normalizeMoments(null),
      selos: normalizeSelos(null),
      domain: normalizeDomain(null),
      recentEventIds: [],
      dailyDecks: {},
      goalDays: [],
      coinsEarned: 0,
      purchases: {},
      wish: null,
      missions: emptyMissions(''),
      pomodoro: normalizePomodoro(null),
      levelCurve: LEVEL_CURVE_VERSION,
      levelShift: 0,
      studySession: null
    };
  }

  // ---- Meta da sessão guardada na nuvem (2026-12-10) ----
  // A sessão vivia só na aba: recarregar (atualização do app, Safari, reabrir)
  // zerava a contagem. Agora a última sessão fica aqui; vale a mais nova
  // (lastAt) entre aparelho e nuvem. Firestore não aceita lista dentro de
  // lista, então cada resposta é um mapa curto.
  const MAX_SESSION_ENTRIES = 400;
  const SESSION_GOAL_TYPES = ['questions', 'time'];
  function normalizeStudySession(value) {
    if (!value || typeof value !== 'object') return null;
    const num = key => Math.max(0, Number(value[key]) || 0);
    const lastAt = num('lastAt');
    if (!lastAt) return null;
    const goalRaw = value.goal && typeof value.goal === 'object' ? value.goal : null;
    const goal = goalRaw && SESSION_GOAL_TYPES.includes(goalRaw.type) && Number(goalRaw.target) > 0
      ? { type: goalRaw.type, target: Math.floor(Number(goalRaw.target)), auto: Boolean(goalRaw.auto) }
      : null;
    const text = (raw, max) => String(raw == null ? '' : raw).slice(0, max);
    const entries = (Array.isArray(value.e) ? value.e : [])
      .filter(item => item && typeof item === 'object' && String(item.i || '').trim())
      .slice(-MAX_SESSION_ENTRIES)
      .map(item => ({ m: item.m === 'f' ? 'f' : 'q', i: text(item.i, 120), a: item.a ? 1 : 0, z: item.z ? 1 : 0, n: Math.max(1, Math.floor(Number(item.n) || 1)), t: text(item.t, 80), s: text(item.s, 40) }));
    return {
      startedAt: num('startedAt') || lastAt,
      lastAt,
      lastAnswerAt: num('lastAnswerAt'),
      activeMs: Math.floor(num('activeMs')),
      startXp: value.startXp == null || value.startXp === '' ? null : Math.floor(num('startXp')),
      goal,
      goalReachedAt: num('goalReachedAt'),
      goalLevel: Math.min(3, Math.floor(num('goalLevel'))),
      autoQuiz: Math.floor(num('autoQuiz')),
      autoFc: Math.floor(num('autoFc')),
      e: entries
    };
  }
  function newerStudySession(a, b) {
    const x = normalizeStudySession(a);
    const y = normalizeStudySession(b);
    if (!x) return y;
    if (!y) return x;
    return y.lastAt > x.lastAt ? y : x;
  }

  // ---- Sequência de dias com a meta batida (2026-12-06) ----
  // Conta dias em que a meta do dia foi batida. Hoje ainda sem meta não quebra.
  // Congelamentos (2026-12-07, regra do Fernando): ganha 1 no 1º dia de uma
  // sequência (a primeira ou a que recomeça depois de perder uma) e mais 1 a
  // cada 3 dias de meta (4º, 7º, 10º...). Acumulam sem teto. Cada dia sem
  // meta gasta 1; sem congelamento a sequência quebra. Dia congelado não conta
  // para os 3 em 3. Tudo sai de goalDays, que fica na nuvem.
  const PROTECTOR_EVERY = 3;
  const MAX_GOAL_DAYS = 400;
  const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  function normalizeGoalDays(value) {
    return [...new Set((Array.isArray(value) ? value : []).map(String).filter(day => DAY_RE.test(day)))].sort().slice(-MAX_GOAL_DAYS);
  }
  function dayToUtc(day) { return Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))); }
  function utcToDay(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function addDays(day, delta) { return utcToDay(dayToUtc(day) + delta * 86400000); }
  function weekStart(day) {
    const weekday = (new Date(dayToUtc(day)).getUTCDay() + 6) % 7; // segunda = 0
    return addDays(day, -weekday);
  }
  function computeGoalStreak(goalDays, todayKey) {
    const days = new Set(normalizeGoalDays(goalDays));
    const today = DAY_RE.test(String(todayKey)) ? String(todayKey) : utcToDay(Date.now());
    const sorted = [...days].filter(day => day <= today).sort();
    const earliest = sorted[0] || null;
    const todayDone = days.has(today);
    const protectedDays = [];
    let runProtected = 0; // congelados da sequência atual
    let streak = 0;
    let protectorsLeft = 0;
    for (let cursor = earliest; cursor && cursor <= today; cursor = addDays(cursor, 1)) {
      if (days.has(cursor)) {
        streak += 1;
        if (streak % PROTECTOR_EVERY === 1) protectorsLeft += 1; // 1º, 4º, 7º...
      } else if (cursor === today || !streak) {
        // hoje ainda pode bater a meta; fora de sequência não há o que proteger
      } else if (protectorsLeft > 0) {
        protectorsLeft -= 1;
        protectedDays.push(cursor);
        runProtected += 1;
      } else {
        // quebrou: os congelados dessa ponta não salvaram nada, voltam a ser falta
        protectedDays.splice(protectedDays.length - runProtected, runProtected);
        streak = 0;
      }
      if (days.has(cursor)) runProtected = 0;
    }
    // Faltam quantos dias de meta (contando hoje, se ainda não batida) para o próximo.
    const daysToNextProtector = PROTECTOR_EVERY - ((streak + PROTECTOR_EVERY - 1) % PROTECTOR_EVERY);
    const start = weekStart(today);
    const week = Array.from({ length: 7 }, (_, index) => {
      const day = addDays(start, index);
      const status = days.has(day) ? 'done'
        : protectedDays.includes(day) ? 'protected'
          : day === today ? 'today'
            : day > today ? 'future' : 'missed';
      return { day, status };
    });
    return { streak, todayDone, total: sorted.length, protectedDays, week, protectorAvailable: protectorsLeft > 0, protectorsLeft, daysToNextProtector };
  }



  // Só os baralhos mais recentes importam (o bônus é do dia). A chave começa
  // pela data (AAAA-MM-DD), então a ordem alfabética é a cronológica.
  // Cada baralho guarda a lista de cartões (centenas de ids): 20 deles davam
  // ~290 KB por gravação e o Firestore recusava por excesso de banda. Só os
  // dois dias mais recentes importam (hoje e ontem, por causa do fuso).
  const KEPT_DECK_DAYS = 2;
  function pruneDailyDecks(decks) {
    const keys = Object.keys(decks || {}).sort();
    const days = [...new Set(keys.map(key => key.slice(0, 10)))].slice(-KEPT_DECK_DAYS);
    const keptKeys = keys.filter(key => days.includes(key.slice(0, 10))).slice(-MAX_STORED_DECKS);
    if (keptKeys.length === keys.length) return decks;
    const kept = {};
    keptKeys.forEach(key => { kept[key] = decks[key]; });
    return kept;
  }

  function normalizeState(value) {
    const state = value && typeof value === 'object' ? value : {};
    return {
      ...createInitialState(),
      ...state,
      version: 1,
      totalXp: Math.max(0, Math.floor(Number(state.totalXp) || 0)),
      totalStudySeconds: Math.max(0, Math.floor(Number(state.totalStudySeconds) || 0)),
      studySessionProgress: normalizeStudySessionProgress(state.studySessionProgress),
      combo: Math.max(0, Math.floor(Number(state.combo) || 0)),
      comboBonusAwardedToday: Math.max(0, Math.min(DAILY_COMBO_BONUS_CAP, Math.floor(Number(state.comboBonusAwardedToday) || 0))),
      quizQuestionsDay: String(state.quizQuestionsDay || ''),
      quizQuestionsAnsweredToday: Math.max(0, Math.floor(Number(state.quizQuestionsAnsweredToday) || 0)),
      correctDay: String(state.correctDay || ''),
      correctToday: Math.max(0, Math.floor(Number(state.correctToday) || 0)),
      missStreak: Math.max(0, Math.floor(Number(state.missStreak) || 0)),
      lostCombo: Math.max(0, Math.floor(Number(state.lostCombo) || 0)),
      virada: normalizeVirada(state.virada),
      surprise: normalizeSurprise(state.surprise),
      lembraAnswers: Math.max(0, Math.floor(Number(state.lembraAnswers) || 0)),
      moments: normalizeMoments(state.moments),
      selos: normalizeSelos(state.selos),
      domain: normalizeDomain(state.domain),
      clinicalStreak: Math.max(0, Math.floor(Number(state.clinicalStreak) || 0)),
      conceptsDone: normalizeDoneKeys(state.conceptsDone),
      chefaoDone: normalizeDoneKeys(state.chefaoDone),
      recentEventIds: Array.isArray(state.recentEventIds) ? state.recentEventIds.map(String).slice(-MAX_RECENT_EVENTS) : [],
      dailyDecks: pruneDailyDecks(state.dailyDecks && typeof state.dailyDecks === 'object' ? state.dailyDecks : {}),
      goalDays: normalizeGoalDays(state.goalDays),
      coinsEarned: Math.max(0, Math.floor(Number(state.coinsEarned) || 0)),
      purchases: normalizePurchases(state.purchases),
      wish: normalizeWish(state.wish),
      missions: normalizeMissions(state.missions),
      pomodoro: normalizePomodoro(state.pomodoro),
      studySession: normalizeStudySession(state.studySession),
      ...normalizeLevelCurve(state)
    };
  }

  // Migração única para a curva nova. Estado sem levelCurve é da curva antiga.
  function normalizeLevelCurve(state) {
    const curve = Math.floor(Number(state.levelCurve) || 0);
    if (curve >= LEVEL_CURVE_VERSION) {
      return { levelCurve: curve, levelShift: Math.max(0, Math.floor(Number(state.levelShift) || 0)) };
    }
    return { levelCurve: LEVEL_CURVE_VERSION, levelShift: levelShiftForLegacyXp(state.totalXp) };
  }

  function normalizeStudySessionProgress(value) {
    if (!value || typeof value !== 'object') return {};
    return Object.fromEntries(Object.entries(value)
      .filter(([id, entry]) => /^[a-z0-9-]{8,80}$/i.test(id) && entry && typeof entry === 'object')
      .map(([id, entry]) => [id, {
        seconds: Math.max(0, Math.floor(Number(entry.seconds) || 0)),
        updatedAt: Math.max(0, Number(entry.updatedAt) || 0)
      }])
      .sort((a, b) => a[1].updatedAt - b[1].updatedAt)
      .slice(-MAX_STUDY_SESSIONS));
  }

  function applyStudyTimeProgress(previousState, sessionId, cumulativeSeconds, now = Date.now()) {
    const state = normalizeState(previousState);
    const id = String(sessionId || '').trim();
    const targetSeconds = Math.max(0, Math.floor(Number(cumulativeSeconds) || 0));
    if (!/^[a-z0-9-]{8,80}$/i.test(id) || !targetSeconds) return { state, duplicate: true, deltaSeconds: 0 };

    const previousSeconds = state.studySessionProgress[id]?.seconds || 0;
    const deltaSeconds = Math.max(0, targetSeconds - previousSeconds);
    if (!deltaSeconds) return { state, duplicate: true, deltaSeconds: 0 };

    state.totalStudySeconds += deltaSeconds;
    state.studySessionProgress[id] = { seconds: targetSeconds, updatedAt: Number(now) || Date.now() };
    state.studySessionProgress = normalizeStudySessionProgress(state.studySessionProgress);
    return { state, duplicate: false, deltaSeconds };
  }

  // Medalha por questão (retenção, não volume): bronze no 1º acerto, prata ao
  // acertar de novo 1 dia depois do bronze, ouro 7 dias depois da prata.
  // Errar nunca tira medalha. Nível: 0 nada, 1 bronze, 2 prata, 3 ouro.
  // Desafio semanal da Turma por tag (Fernando, 2026-12-06): conta o XP e os
  // acertos das questões com a tag de segunda a domingo. Entram os amigos que
  // têm uma tag com o mesmo nome. Meta = 250 XP por pessoa. Batendo, quem fez
  // pelo menos 50 XP ganha +100 XP; quem participou e a turma não bateu, +30.
  const TURMA_GOAL_PER_MEMBER = 250;
  const TURMA_MIN_CONTRIBUTION = 50;
  const TURMA_HIT_XP = 100;
  const TURMA_PARTICIPATION_XP = 30;

  function turmaWeekKey(date = new Date()) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const day = (d.getDay() + 6) % 7; // segunda = 0
    d.setDate(d.getDate() - day + 3); // quinta da mesma semana ISO
    const firstThursday = new Date(d.getFullYear(), 0, 4);
    const week = 1 + Math.round(((d - firstThursday) / 86400000 - 3 + ((firstThursday.getDay() + 6) % 7)) / 7);
    return `${d.getFullYear()}-W${String(week).padStart(2, '0')}`;
  }

  function turmaTagKey(name) {
    return String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60);
  }

  function emptyTurmaWeek(week) { return { week, xp: {}, correct: {} }; }

  function normalizeTurmaState(raw, week) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const cleanWeek = value => {
      const w = value && typeof value === 'object' ? value : {};
      const nums = obj => Object.fromEntries(Object.entries(obj && typeof obj === 'object' ? obj : {})
        .map(([k, v]) => [turmaTagKey(k), Math.max(0, Math.floor(Number(v) || 0))]).filter(([k]) => k));
      return { week: String(w.week || ''), xp: nums(w.xp), correct: nums(w.correct) };
    };
    const joined = [...new Set((Array.isArray(src.joined) ? src.joined : []).map(n => String(n || '').trim().slice(0, 60)).filter(Boolean))].slice(0, 12);
    let current = cleanWeek(src.weekly);
    let prev = cleanWeek(src.prev);
    if (week && current.week && current.week !== week) {
      prev = current;
      current = emptyTurmaWeek(week);
    } else if (week && !current.week) current = emptyTurmaWeek(week);
    const won = [...new Set((Array.isArray(src.won) ? src.won : []).map(String))].slice(-30);
    return { joined, weekly: current, prev, won };
  }

  function addTurmaProgress(raw, tagNames, { xp = 0, correct = 0, week = turmaWeekKey() } = {}) {
    const state = normalizeTurmaState(raw, week);
    const keys = new Set(state.joined.map(turmaTagKey));
    [...new Set((tagNames || []).map(turmaTagKey))].filter(key => keys.has(key)).forEach(key => {
      state.weekly.xp[key] = (state.weekly.xp[key] || 0) + Math.max(0, Math.floor(Number(xp) || 0));
      state.weekly.correct[key] = (state.weekly.correct[key] || 0) + Math.max(0, Math.floor(Number(correct) || 0));
    });
    return state;
  }

  // Resumo do grupo de uma tag numa semana. members: [{ name, me, turma }]
  // (turma = estado salvo de cada um). Só conta quem entrou na tag.
  function turmaGroupSummary(tagName, members, week) {
    const key = turmaTagKey(tagName);
    const weekData = turma => {
      const t = normalizeTurmaState(turma, '');
      if (t.weekly.week === week) return t.weekly;
      if (t.prev.week === week) return t.prev;
      return emptyTurmaWeek(week);
    };
    const people = (members || []).filter(m => normalizeTurmaState(m.turma, '').joined.some(n => turmaTagKey(n) === key))
      .map(m => { const w = weekData(m.turma); return { name: String(m.name || ''), uid: m.uid || '', me: !!m.me, xp: w.xp[key] || 0, correct: w.correct[key] || 0 }; });
    const total = people.reduce((sum, p) => sum + p.xp, 0);
    const goal = Math.max(1, people.length) * TURMA_GOAL_PER_MEMBER;
    const sorted = [...people].sort((a, b) => b.xp - a.xp);
    const meIndex = sorted.findIndex(p => p.me);
    const me = meIndex >= 0 ? sorted[meIndex] : null;
    return {
      tag: tagName, key, week, people, total, goal, hit: people.length > 0 && total >= goal,
      myRank: meIndex + 1,
      gapToAbove: meIndex > 0 ? Math.max(0, sorted[meIndex - 1].xp - me.xp + 1) : 0,
      contributors: people.filter(p => p.xp > 0)
    };
  }

  function turmaBonusFor(summary) {
    const me = summary?.people?.find(p => p.me);
    if (!me || me.xp < TURMA_MIN_CONTRIBUTION) return null;
    return summary.hit ? 'hit' : 'participation';
  }

  // Tela de nível especial (pedido do Fernando, 2026-12-06): coroa de louros
  // a cada 10 níveis e estrela dourada a cada 5. O resto usa a tela padrão.
  function levelUpTier(level) {
    const n = Math.floor(Number(level) || 0);
    if (n >= 10 && n % 10 === 0) return 'laurel';
    if (n >= 5 && n % 5 === 0) return 'gold';
    return 'normal';
  }

  const MEDAL_NAMES = ['', 'Bronze', 'Prata', 'Ouro'];
  const MEDAL_WAIT_DAYS = { 1: 1, 2: 7 };
  function dayKeyToUtc(day) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
  }
  function daysBetweenKeys(from, to) {
    const a = dayKeyToUtc(from), b = dayKeyToUtc(to);
    return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86400000) : 0;
  }
  function normalizeMedal(medal) {
    const lv = Math.max(0, Math.min(3, Math.floor(Number(medal?.lv) || 0)));
    return lv && medal?.at ? { lv, at: String(medal.at) } : null;
  }
  function nextQuestionMedal(previous, dayKey, correct) {
    const prev = normalizeMedal(previous);
    if (!correct) return prev;
    if (!prev) return { lv: 1, at: String(dayKey) };
    const wait = MEDAL_WAIT_DAYS[prev.lv];
    if (wait && daysBetweenKeys(prev.at, dayKey) >= wait) return { lv: prev.lv + 1, at: String(dayKey) };
    return prev;
  }
  function medalFromHistory(history) {
    return (Array.isArray(history) ? history : []).reduce((medal, entry) => (entry?.d ? nextQuestionMedal(medal, entry.d, Boolean(entry.ok)) : medal), null);
  }
  // Troféu do conceito: o nível que todas as questões dele já alcançaram.
  function conceptTrophyLevel(levels) {
    const list = (Array.isArray(levels) ? levels : []).map(value => Math.max(0, Math.floor(Number(value) || 0)));
    return list.length ? Math.min(...list) : 0;
  }

  // Junta dois retratos do mesmo progresso (2026-12-06). O XP na nuvem só
  // cresce, então um aparelho com mais XP do que ela guarda ganhos que nunca
  // chegaram lá: fica sempre o maior valor, nunca o do aparelho atrasado.
  // Usa máximo (e não soma) para ser idempotente: rodar de novo não duplica.
  function mergeStates(base, other) {
    const a = normalizeState(base);
    const b = normalizeState(other);
    const newer = (Number(b.lastActivityAt) || 0) > (Number(a.lastActivityAt) || 0) ? b : a;
    const sessions = { ...a.studySessionProgress };
    Object.entries(b.studySessionProgress).forEach(([id, entry]) => {
      const current = sessions[id];
      if (!current || entry.seconds > current.seconds) sessions[id] = entry;
    });
    const eventIds = [...new Set([...a.recentEventIds, ...b.recentEventIds])].slice(-MAX_RECENT_EVENTS);
    return normalizeState({
      ...a,
      combo: newer.combo,
      lastActivityAt: newer.lastActivityAt,
      lastActivityDay: newer.lastActivityDay,
      comboBonusDay: newer.comboBonusDay,
      comboBonusAwardedToday: newer.comboBonusAwardedToday,
      quizQuestionsDay: newer.quizQuestionsDay,
      quizQuestionsAnsweredToday: newer.quizQuestionsAnsweredToday,
      correctDay: newer.correctDay,
      correctToday: newer.correctToday,
      missStreak: newer.missStreak,
      lostCombo: newer.lostCombo,
      virada: newer.virada,
      // A contagem da surpresa segue o aparelho mais recente; o total de surpresas nunca volta.
      surprise: { ...newer.surprise, count: Math.max(a.surprise.count, b.surprise.count) },
      lembraAnswers: newer.lembraAnswers,
      moments: Object.fromEntries(MOMENT_KEYS.map(key => [key, Math.max(a.moments[key], b.moments[key])])),
      selos: Object.fromEntries(SELO_KEYS.map(key => [key, Math.max(a.selos[key], b.selos[key])])),
      domain: Object.fromEntries(DOMAIN_KEYS.map(key => [key, Math.max(a.domain[key], b.domain[key])])),
      clinicalStreak: newer.clinicalStreak,
      conceptsDone: [...a.conceptsDone, ...b.conceptsDone],
      chefaoDone: [...a.chefaoDone, ...b.chefaoDone],
      dailyDecks: { ...a.dailyDecks, ...b.dailyDecks },
      totalXp: Math.max(a.totalXp, b.totalXp),
      totalStudySeconds: Math.max(a.totalStudySeconds, b.totalStudySeconds),
      studySessionProgress: sessions,
      recentEventIds: eventIds,
      goalDays: [...a.goalDays, ...b.goalDays],
      coinsEarned: Math.max(a.coinsEarned, b.coinsEarned),
      purchases: mergePurchases(a.purchases, b.purchases),
      wish: (b.wish?.at || 0) > (a.wish?.at || 0) ? b.wish : a.wish,
      missions: mergeMissions(a.missions, b.missions),
      // O relógio segue a última mudança, de qualquer aparelho.
      pomodoro: b.pomodoro.updatedAt > a.pomodoro.updatedAt ? b.pomodoro : a.pomodoro,
      levelCurve: Math.max(a.levelCurve, b.levelCurve),
      levelShift: Math.max(a.levelShift, b.levelShift),
      // Meta da sessão: vale a sessão mexida por último, de qualquer aparelho.
      studySession: newerStudySession(a.studySession, b.studySession)
    });
  }

  function mergePurchases(a, b) {
    const out = { ...a };
    Object.entries(b || {}).forEach(([key, price]) => { out[key] = Math.max(out[key] || 0, price); });
    return out;
  }

  // O aparelho tem algo que a nuvem não tem? (XP, tempo, dia de meta, moedas, compras)
  function hasProgressBeyond(local, remote) {
    const l = normalizeState(local);
    const r = normalizeState(remote);
    const remoteDays = new Set(r.goalDays);
    return l.totalXp > r.totalXp
      || l.levelShift > r.levelShift
      || l.totalStudySeconds > r.totalStudySeconds
      || l.goalDays.some(day => !remoteDays.has(day))
      || l.coinsEarned > r.coinsEarned
      || Object.keys(l.purchases).some(key => !(key in r.purchases))
      || (l.wish?.at || 0) > (r.wish?.at || 0)
      || MOMENT_KEYS.some(key => l.moments[key] > r.moments[key])
      || SELO_KEYS.some(key => l.selos[key] > r.selos[key])
      || DOMAIN_KEYS.some(key => l.domain[key] > r.domain[key])
      || (l.studySession?.lastAt || 0) > (r.studySession?.lastAt || 0)
      || (l.missions.day > r.missions.day)
      || (l.missions.day === r.missions.day && (l.missions.paid.some(id => !r.missions.paid.includes(id)) || Object.keys(l.missions.counts).some(key => l.missions.counts[key] > r.missions.counts[key])));
  }

  // Curva de níveis (Fernando, 2026-12-08): até o 40 (Asclépio de ouro) cada
  // nível custa 5 XP a mais que o anterior. Do 40 em diante o custo cresce em
  // porcentagem: +15% para sair do 40, caindo devagar até +5,75% no 99, e
  // +5,75% daí em diante. Nenhum nível custa mais de 15% acima do anterior.
  // Com 5 h de estudo por dia (~4.000 XP), o 100 sai em cerca de 1 ano.
  const LEVEL_CURVE_VERSION = 2;
  const STEEP_FROM_LEVEL = 40;
  const STEEP_START_RATE = 0.15;
  const STEEP_END_LEVEL = 99;
  const STEEP_END_RATE = 0.0575;
  const LEVEL_COST_CACHE = [0];
  function legacyXpRequiredForNextLevel(level) {
    const currentLevel = Math.max(1, Math.floor(Number(level) || 1));
    return 80 + (currentLevel - 1) * 5;
  }
  function steepRate(level) {
    if (level >= STEEP_END_LEVEL) return STEEP_END_RATE;
    return STEEP_START_RATE + (STEEP_END_RATE - STEEP_START_RATE) * (level - STEEP_FROM_LEVEL) / (STEEP_END_LEVEL - STEEP_FROM_LEVEL);
  }
  function xpRequiredForNextLevel(level) {
    const currentLevel = Math.max(1, Math.floor(Number(level) || 1));
    if (currentLevel < STEEP_FROM_LEVEL) return legacyXpRequiredForNextLevel(currentLevel);
    for (let n = LEVEL_COST_CACHE.length; n <= currentLevel; n += 1) {
      LEVEL_COST_CACHE[n] = n < STEEP_FROM_LEVEL ? legacyXpRequiredForNextLevel(n) : Math.round(LEVEL_COST_CACHE[n - 1] * (1 + steepRate(n)));
    }
    return LEVEL_COST_CACHE[currentLevel];
  }

  function levelFromXp(totalXp, costOf) {
    const xp = Math.max(0, Math.floor(Number(totalXp) || 0));
    let level = 1;
    let xpAtLevelStart = 0;
    let xpToNextLevel = costOf(level);
    let remaining = xp;
    while (remaining >= xpToNextLevel) {
      remaining -= xpToNextLevel;
      xpAtLevelStart += xpToNextLevel;
      level += 1;
      xpToNextLevel = costOf(level);
    }
    return { level, xpIntoLevel: remaining, xpToNextLevel, xpAtLevelStart, totalXp: xp };
  }

  // XP que conta para o nível: o XP total mais o ajuste único de quem já
  // tinha passado do 40 na curva antiga (ninguém desce de nível).
  function levelXp(stateOrXp) {
    if (stateOrXp && typeof stateOrXp === 'object') {
      return Math.max(0, Math.floor(Number(stateOrXp.totalXp) || 0)) + Math.max(0, Math.floor(Number(stateOrXp.levelShift) || 0));
    }
    return Math.max(0, Math.floor(Number(stateOrXp) || 0));
  }

  // Aceita o estado (usa o ajuste) ou um número de XP já ajustado.
  function getLevel(stateOrXp) {
    const info = levelFromXp(levelXp(stateOrXp), xpRequiredForNextLevel);
    if (stateOrXp && typeof stateOrXp === 'object') info.totalXp = Math.max(0, Math.floor(Number(stateOrXp.totalXp) || 0));
    return info;
  }

  // Quem estava acima do 40 na curva antiga fica no mesmo nível e com a barra
  // na mesma fração; o ajuste é a diferença de XP entre as duas curvas.
  function levelShiftForLegacyXp(totalXp) {
    const old = levelFromXp(totalXp, legacyXpRequiredForNextLevel);
    if (old.level < STEEP_FROM_LEVEL) return 0;
    let xpAtStart = 0;
    for (let n = 1; n < old.level; n += 1) xpAtStart += xpRequiredForNextLevel(n);
    const fraction = old.xpIntoLevel / old.xpToNextLevel;
    const target = xpAtStart + Math.floor(fraction * xpRequiredForNextLevel(old.level));
    return Math.max(0, target - old.totalXp);
  }

  function applyEvent(previousState, event, now = Date.now()) {
    const state = normalizeState(previousState);
    const eventId = String(event?.eventId || '').trim();
    if (!eventId) return { state, duplicate: true, award: null };
    if (state.recentEventIds.includes(eventId)) return { state, duplicate: true, award: null };

    const dateKey = String(event.dayKey || new Date(now).toISOString().slice(0, 10));
    // Loja: comprar gasta moedas (só se o saldo cobre e o item ainda não é seu);
    // marcar o item desejado só guarda a escolha. Nenhum dos dois mexe em XP ou combo.
    if (event.kind === 'purchase' || event.kind === 'wish') {
      const item = String(event.item || '');
      const price = Math.max(0, Math.floor(Number(event.price) || 0));
      const base = { base: 0, comboBonus: 0, deckBonus: 0, xpMultiplier: 1, earnedXp: 0, coins: 0, kind: event.kind, outcome: event.kind, fast: false, mistakeWon: false, combo: state.combo, level: getLevel(state).level, levelUp: false, item, price };
      if (!ITEM_KEY_RE.test(item) && !(event.kind === 'wish' && !item)) return { state, duplicate: false, award: { ...base, ok: false, reason: 'item' } };
      if (event.kind === 'wish') {
        // Sem item = desmarcar. Fica guardado com a hora para o outro aparelho saber qual é o mais novo.
        state.wish = { item: item || 'x:nenhum', price: item ? price : 0, name: item ? String(event.name || '').slice(0, 60) : '', at: Number(event.createdAt) || now };
      } else {
        if (item in state.purchases) return { state, duplicate: false, award: { ...base, ok: false, reason: 'owned', balance: coinBalance(state) } };
        if (coinBalance(state) < price) return { state, duplicate: false, award: { ...base, ok: false, reason: 'balance', balance: coinBalance(state) } };
        state.purchases = { ...state.purchases, [item]: price };
        if (state.wish?.item === item) state.wish = { item: 'x:nenhum', price: 0, name: '', at: Number(event.createdAt) || now };
      }
      state.recentEventIds.push(eventId);
      state.recentEventIds = state.recentEventIds.slice(-MAX_RECENT_EVENTS);
      return { state: normalizeState(state), duplicate: false, award: { ...base, ok: true, balance: coinBalance(state) } };
    }
    // Erro anulado (o Tutor e a conferência cega concordaram que a questão tinha duas
    // respostas): desfaz um erro da sequência atual. Se era o único, a sequência perdida
    // volta; se a Virada nasceu dele, some. Depois de um acerto não há o que desfazer.
    if (event.kind === 'annul-miss') {
      const before = { combo: state.combo, missStreak: state.missStreak };
      if (state.missStreak > 0) {
        state.missStreak -= 1;
        if (state.missStreak < RESCUE_AFTER_MISSES && state.virada && state.virada.step === 0) state.virada = null;
        if (state.missStreak === 0) {
          state.combo = Math.max(state.combo, state.lostCombo);
          state.lostCombo = 0;
          state.virada = null;
        }
        // mergeStates fica com o retrato mais novo: este precisa ser o mais novo.
        state.lastActivityAt = Math.max(now, (Number(state.lastActivityAt) || 0) + 1);
      }
      state.recentEventIds.push(eventId);
      state.recentEventIds = state.recentEventIds.slice(-MAX_RECENT_EVENTS);
      return { state: normalizeState(state), duplicate: false, award: { base: 0, comboBonus: 0, deckBonus: 0, xpMultiplier: 1, earnedXp: 0, coins: 0, kind: event.kind, outcome: 'annulled', fast: false, mistakeWon: false, combo: state.combo, level: getLevel(state.totalXp).level, levelUp: false, annulled: before.missStreak > 0, comboRestored: state.combo > before.combo ? state.combo : 0 } };
    }
    // Pomodoro: ligar, pausar, pular e voltar da pausa. Só a volta da pausa no
    // tempo dá XP e conta para a moldura Pausa premiada; nada mexe no combo.
    if (event.kind === 'pomodoro') {
      const result = applyPomodoroAction(state.pomodoro, String(event.action || ''), now, { studySeconds: Math.max(Number(event.studySeconds) || 0, state.totalStudySeconds), settings: event.settings, dayKey: dateKey });
      const previousLevel = getLevel(state.totalXp).level;
      state.pomodoro = result.pomodoro;
      state.moments = normalizeMoments(state.moments);
      if (result.xp > 0) { state.totalXp += result.xp; state.moments.pausa += 1; }
      state.recentEventIds.push(eventId);
      state.recentEventIds = state.recentEventIds.slice(-MAX_RECENT_EVENTS);
      const level = getLevel(state.totalXp).level;
      const momentUp = result.xp > 0 ? 'pausa' : '';
      return { state, duplicate: false, award: { kind: 'pomodoro', action: String(event.action || ''), ok: result.ok, long: result.long, pomodoro: { ...result.pomodoro }, momentUp, momentsUp: momentUp ? [momentUp] : [], moments: { ...state.moments }, base: result.xp, comboBonus: 0, deckBonus: 0, xpMultiplier: 1, earnedXp: result.xp, outcome: 'bonus', fast: false, mistakeWon: false, combo: state.combo, level, levelUp: level > previousLevel } };
    }
    // Bônus fixos, sem mexer no combo: Turma (100 meta batida, 30 participação),
    // medalha da questão (prata +5, ouro +15) e meta do dia (+20, registra o dia).
    // Meta da sessão cumprida: sem XP, só conta para a coleção do selo.
    if (event.kind === 'session-goal') {
      state.selos = normalizeSelos(state.selos);
      state.selos.sessao += 1;
      state.recentEventIds.push(eventId);
      state.recentEventIds = state.recentEventIds.slice(-MAX_RECENT_EVENTS);
      const level = getLevel(state).level;
      return { state, duplicate: false, award: { kind: event.kind, outcome: 'bonus', base: 0, comboBonus: 0, deckBonus: 0, xpMultiplier: 1, earnedXp: 0, fast: false, mistakeWon: false, combo: state.combo, level, levelUp: false, selosUp: ['sessao'], selos: { ...state.selos } } };
    }
    if (event.kind === 'turma-bonus' || event.kind === 'medal' || event.kind === 'goal-day' || event.kind === 'pause-done') {
      let earnedXp = 0;
      if (event.kind === 'turma-bonus') earnedXp = event.bonus === 'hit' ? TURMA_HIT_XP : event.bonus === 'participation' ? TURMA_PARTICIPATION_XP : 0;
      if (event.kind === 'medal') earnedXp = MEDAL_XP[Math.floor(Number(event.medal) || 0)] || 0;
      let bonusMoment = '';
      if (event.kind === 'goal-day') {
        earnedXp = GOAL_DAY_XP;
        state.goalDays = normalizeGoalDays([...state.goalDays, dateKey]);
        // Reta final: cada meta do dia fechada conta para as molduras do momento.
        bonusMoment = 'reta';
      }
      if (event.kind === 'pause-done') {
        const away = Number(event.awayMs) || 0;
        if (away < PAUSE_MIN_MS || away > PAUSE_MAX_MS) return { state, duplicate: false, award: { base: 0, comboBonus: 0, deckBonus: 0, xpMultiplier: 1, earnedXp: 0, kind: event.kind, outcome: 'bonus', fast: false, mistakeWon: false, combo: state.combo, level: getLevel(state).level, levelUp: false, ok: false } };
        earnedXp = PAUSE_XP;
        bonusMoment = 'pausa';
      }
      state.moments = normalizeMoments(state.moments);
      if (bonusMoment) state.moments[bonusMoment] += 1;
      const previousLevel = getLevel(state).level;
      state.totalXp += earnedXp;
      state.recentEventIds.push(eventId);
      state.recentEventIds = state.recentEventIds.slice(-MAX_RECENT_EVENTS);
      const level = getLevel(state).level;
      const outcome = event.kind === 'goal-day' ? 'goal' : 'bonus';
      return { state, duplicate: false, award: { momentUp: bonusMoment, momentsUp: bonusMoment ? [bonusMoment] : [], moments: { ...state.moments }, base: earnedXp, comboBonus: 0, deckBonus: 0, xpMultiplier: 1, earnedXp, kind: event.kind, outcome, fast: false, mistakeWon: false, combo: state.combo, level, levelUp: level > previousLevel, ...(event.kind === 'goal-day' ? { goalDay: dateKey } : {}) } };
    }
    if (state.quizQuestionsDay !== dateKey) {
      state.quizQuestionsDay = dateKey;
      state.quizQuestionsAnsweredToday = 0;
    }
    const isQuizLike = event.kind === 'quiz' || (event.kind === 'mistake-won' && event.sourceKind !== 'flashcard');
    if (isQuizLike) state.quizQuestionsAnsweredToday += 1;
    // Momentos especiais valem no Quiz e no flashcard (Fernando, 2026-12-09).
    const isFlashLike = event.kind === 'flashcard' || (event.kind === 'mistake-won' && event.sourceKind === 'flashcard');
    const isMomentLike = isQuizLike || isFlashLike;
    const isMomentKind = event.kind === 'quiz' || event.kind === 'flashcard';
    if (state.comboBonusDay !== dateKey) {
      state.comboBonusDay = dateKey;
      state.comboBonusAwardedToday = 0;
    }

    const isWriting = event.kind === 'writing';
    const isIncorrect = !isWriting && event.outcome === 'incorrect';
    const isFast = !isWriting && !isIncorrect && event.fast === true;
    const lastActivityAt = Number(state.lastActivityAt) || 0;
    let rescue = false;
    let tutorHint = false;
    let viradaLost = false;
    let viradaStep = 0;
    let viradaRestored = null;
    // Escrever não mexe no combo; resposta rápida demais também não.
    if (!isWriting && !isFast) {
      // A sequência só zera no erro (2026-12-07): atravessa pausas, dias e aparelhos.
      if (isIncorrect) {
        if (state.missStreak === 0) state.lostCombo = state.combo;
        if (state.virada) { viradaLost = true; state.virada = null; state.lostCombo = state.combo; }
        state.missStreak += 1;
        state.combo = 0;
        if (state.missStreak === RESCUE_AFTER_MISSES) {
          if (state.lostCombo >= VIRADA_MIN_LOST) state.virada = { lost: state.lostCombo, step: 0, at: now };
          rescue = true;
        }
        if (state.missStreak === TUTOR_HINT_AFTER_MISSES) tutorHint = true;
      } else {
        state.missStreak = 0;
        state.combo += 1;
        if (state.virada) {
          viradaStep = state.virada.step + 1;
          if (viradaStep >= VIRADA_STEPS) {
            viradaRestored = state.virada.lost;
            state.combo = Math.max(state.combo, state.virada.lost + VIRADA_STEPS);
            state.virada = null;
            state.lostCombo = 0;
          } else {
            state.virada = { ...state.virada, step: viradaStep };
          }
        }
      }
      state.lastActivityAt = now;
      state.lastActivityDay = dateKey;
    }

    // Questão surpresa: conta as respostas de Quiz e flashcard que valem (nem treino, nem rápida
    // demais, nem prova) e o tempo de estudo desde a última surpresa.
    let surpriseDue = false;
    if (isMomentLike && !isFast && event.noSurprise !== true) {
      const surprise = normalizeSurprise(state.surprise);
      if (surprise.studyMark === null) surprise.studyMark = state.totalStudySeconds;
      surprise.answers += 1;
      const studied = Math.max(0, state.totalStudySeconds - surprise.studyMark);
      if (event.surprise !== true && (surprise.answers >= SURPRISE_EVERY_ANSWERS || studied >= SURPRISE_EVERY_STUDY_SECONDS)) {
        surpriseDue = true;
        surprise.answers = 0;
        surprise.studyMark = state.totalStudySeconds;
        surprise.count += 1;
      }
      state.surprise = surprise;
    }
    const surpriseWon = event.surprise === true && isMomentKind && !isIncorrect && !isFast;
    let lembraDue = false;
    if (isMomentLike && !isFast && event.noSurprise !== true && event.lembra !== true) {
      state.lembraAnswers = Math.max(0, Math.floor(Number(state.lembraAnswers) || 0)) + 1;
      if (state.lembraAnswers >= LEMBRA_EVERY_ANSWERS) { lembraDue = true; state.lembraAnswers = 0; }
    }
    const lembraWon = event.lembra === true && isMomentKind && !isIncorrect && !isFast;
    // Coleções do domínio: acerto que vale (não rápido demais); palpite e aula em dia contam sempre.
    const domainUp = isMomentLike && !isFast && !isWriting && Array.isArray(event.domainUp)
      ? [...new Set(event.domainUp.map(String))].filter(key => DOMAIN_KEYS.includes(key) && (!isIncorrect || DOMAIN_ANY_OUTCOME.includes(key)))
      : [];
    if (domainUp.length) {
      state.domain = normalizeDomain(state.domain);
      domainUp.forEach(key => { state.domain[key] += 1; });
    }
    const quizCorrect = isMomentKind && !isIncorrect && !isFast && !isWriting;
    const chefaoKey = String(event.chefaoKey || '').slice(0, 160);
    const chefaoWon = quizCorrect && event.chefao === true && !!chefaoKey && !state.chefaoDone.includes(chefaoKey);
    const goldenWon = quizCorrect && event.golden === true;
    // Diagnóstico certeiro: só casos clínicos mexem na contagem.
    let diagnosticoWon = false;
    if (isMomentLike && !isFast && event.clinical === true) {
      state.clinicalStreak = isIncorrect ? 0 : Math.max(0, Math.floor(Number(state.clinicalStreak) || 0)) + 1;
      if (state.clinicalStreak >= DIAGNOSTICO_STREAK) { diagnosticoWon = true; state.clinicalStreak = 0; }
    }
    const conceptKey = String(event.conceptDone || '').slice(0, 160);
    const conceitoWon = quizCorrect && !!conceptKey && !state.conceptsDone.includes(conceptKey);
    const escritaWon = isWriting && String(event.kind) === 'writing';

    const earnsXp = !isIncorrect && !isFast;
    const momentMultiplier = goldenWon ? GOLDEN_XP_MULTIPLIER : (surpriseWon ? SURPRISE_XP_MULTIPLIER : (chefaoWon ? CHEFAO_XP_MULTIPLIER : 1));
    const base = earnsXp ? baseXp(event) * momentMultiplier : 0;
    // O bônus fixo dos degraus deu lugar ao multiplicador (2026-12-07).
    const comboBonus = 0;
    const countsAsCorrect = earnsXp && !isWriting;
    if (state.correctDay !== dateKey) {
      state.correctDay = dateKey;
      state.correctToday = 0;
    }
    if (countsAsCorrect) state.correctToday += 1;
    const comboMultiplier = countsAsCorrect ? comboXpMultiplier(state.combo) : 1;
    const jackpot = countsAsCorrect && isDailyCorrectJackpot(state.correctToday);
    const streakMultiplier = jackpot ? Math.max(DAILY_CORRECT_JACKPOT_MULTIPLIER, comboMultiplier) : comboMultiplier;
    const previousComboMultiplier = countsAsCorrect ? comboXpMultiplier(state.combo - 1) : 1;

    let deckBonus = 0;
    let deckCompleted = false;
    if (earnsXp && event.kind === 'flashcard' && event.deck?.subjectKey && event.deck?.bucket && event.deck?.cardId) {
      const deckKey = `${dateKey}:${event.deck.subjectKey}:${event.deck.bucket}`;
      let deck = state.dailyDecks[deckKey];
      if (!deck) {
        const expectedIds = [...new Set((event.deck.expectedCardIds || []).map(String).filter(Boolean))];
        deck = state.dailyDecks[deckKey] = {
          dayKey: dateKey,
          subjectKey: String(event.deck.subjectKey),
          bucket: event.deck.bucket === 'overdue' ? 'overdue' : 'today',
          expectedCardIds: expectedIds,
          completedCardIds: [],
          bonusAwarded: false
        };
      }
      if (!deck.completedCardIds.includes(String(event.deck.cardId))) deck.completedCardIds.push(String(event.deck.cardId));
      deckCompleted = deck.expectedCardIds.length > 0 && deck.expectedCardIds.every(id => deck.completedCardIds.includes(id));
      if (deckCompleted && !deck.bonusAwarded) {
        deck.bonusAwarded = true;
        deckBonus = DAILY_DECK_BONUS[deck.bucket] || 0;
      }
      state.dailyDecks = pruneDailyDecks(state.dailyDecks);
    }

    const xpMultiplier = isQuizLike && earnsXp
      ? getDailyQuizXpMultiplier(state.quizQuestionsAnsweredToday)
      : 1;
    const earnedXp = earnsXp ? Math.round((base + deckBonus) * xpMultiplier * streakMultiplier) : 0;
    // Contagem dos momentos vencidos (molduras da Coleção).
    const revancheWon = event.kind === 'mistake-won' && event.revanche === true && earnsXp;
    // Um acerto pode fechar mais de um momento (ex.: surpresa + virada): conta todos.
    const momentsUp = [
      surpriseWon && 'surprise', viradaRestored !== null && 'virada', revancheWon && 'revanche', lembraWon && 'lembra',
      chefaoWon && 'chefao', goldenWon && 'dourada', diagnosticoWon && 'diagnostico', conceitoWon && 'conceito', escritaWon && earnsXp && 'escrita'
    ].filter(Boolean);
    const momentUp = momentsUp[0] || '';
    state.moments = normalizeMoments(state.moments);
    momentsUp.forEach(key => { state.moments[key] += 1; });
    if (chefaoWon) state.chefaoDone = normalizeDoneKeys([...state.chefaoDone, chefaoKey]);
    if (conceitoWon) state.conceptsDone = normalizeDoneKeys([...state.conceptsDone, conceptKey]);
    const coins = countsAsCorrect && COIN_EVENT_KINDS.includes(String(event.kind)) ? coinsForDifficulty(event.difficulty) : 0;
    state.coinsEarned += coins;
    const missions = isWriting ? { completed: [], chest: false, coins: 0 } : applyMissionProgress(state, dateKey, { kind: String(event.kind || ''), countsAsCorrect, isQuizLike, answered: !isFast, incorrect: isIncorrect, difficulty: event.difficulty });
    const previousLevel = getLevel(state).level;
    state.totalXp += earnedXp;
    const currentLevel = getLevel(state).level;
    state.recentEventIds.push(eventId);
    state.recentEventIds = state.recentEventIds.slice(-MAX_RECENT_EVENTS);

    const award = {
        base,
        comboBonus,
        deckBonus,
        xpMultiplier,
        comboMultiplier,
        streakMultiplier,
        multiplierUp: comboMultiplier > previousComboMultiplier,
        jackpot,
        correctToday: state.correctToday,
        quizQuestionsAnsweredToday: state.quizQuestionsAnsweredToday,
        earnedXp,
        coins,
        missionCoins: missions.coins,
        missionsCompleted: missions.completed,
        chestOpened: missions.chest,
        coinBalance: coinBalance(state),
        kind: String(event.kind || ''),
        outcome: isWriting ? 'writing' : (isIncorrect ? 'incorrect' : 'correct'),
        fast: isFast,
        mistakeWon: event.kind === 'mistake-won',
        // Revanche (2026-12-08): a questão errada voltou na mesma sessão e foi vencida. Só visual.
        revancheWon: event.kind === 'mistake-won' && event.revanche === true,
        lembraDue,
        lembraWon,
        domainUp,
        domain: normalizeDomain(state.domain),
        chefaoWon,
        goldenWon,
        diagnosticoWon,
        conceitoWon,
        clinicalStreak: state.clinicalStreak,
        momentUp,
        momentsUp,
        moments: { ...state.moments },
        // Questão surpresa: surpriseDue pede a próxima; surpriseWon é o acerto dela (XP ×2).
        surpriseDue,
        surpriseWon,
        combo: state.combo,
        missStreak: state.missStreak,
        rescue,
        tutorHint,
        virada: state.virada ? { ...state.virada } : null,
        viradaStep: viradaRestored === null ? viradaStep : VIRADA_STEPS,
        viradaDone: viradaRestored !== null,
        viradaRestored: viradaRestored === null ? 0 : viradaRestored,
        viradaLost,
        deckCompleted,
        level: currentLevel,
        levelUp: currentLevel > previousLevel
    };
    // Selo do acerto decidido aqui (sorteio preso ao evento) para a contagem bater com a tela.
    const celebration = countsAsCorrect ? pickCorrectCelebration(award, seededRandom(eventId)) : null;
    const selosUp = selosForCelebration(award, celebration);
    state.selos = normalizeSelos(state.selos);
    selosUp.forEach(key => { state.selos[key] += 1; });
    award.celebration = celebration;
    award.selosUp = selosUp;
    award.selos = { ...state.selos };
    return { state, duplicate: false, award };
  }

  return {
    COINS_BY_LEVEL,
    MISSION_COINS,
    CHEST_COINS,
    MISSION_POOL,
    missionsForDay,
    missionStatus,
    coinsForDifficulty,
    coinBalance,
    FLASHCARD_XP,
    QUIZ_XP,
    DAILY_QUIZ_XP_MULTIPLIERS,
    DAILY_DECK_BONUS,
    DAILY_COMBO_BONUS_CAP,
    COMBO_MILESTONES,
    COMBO_XP_MULTIPLIERS,
    DAILY_CORRECT_JACKPOT_EVERY,
    DAILY_CORRECT_JACKPOT_MULTIPLIER,
    comboXpMultiplier,
    isDailyCorrectJackpot,
    RESCUE_AFTER_MISSES,
    VIRADA_MIN_LOST,
    VIRADA_STEPS,
    TUTOR_HINT_AFTER_MISSES,
    WRITING_XP,
    MEDAL_XP,
    GOAL_DAY_XP,
    WRITING_MIN_WORDS,
    MISTAKE_WON_MULTIPLIER,
    SURPRISE_EVERY_ANSWERS,
    SURPRISE_EVERY_STUDY_SECONDS,
    SURPRISE_XP_MULTIPLIER,
    MOMENT_KEYS,
    SELO_KEYS,
    normalizeSelos,
    DOMAIN_KEYS,
    normalizeDomain,
    seededRandom,
    selosForCelebration,
    LEMBRA_EVERY_ANSWERS,
    LEMBRA_MIN_DAYS,
    CHEFAO_XP_MULTIPLIER,
    GOLDEN_XP_MULTIPLIER,
    GOLDEN_ONE_IN,
    DIAGNOSTICO_STREAK,
    PAUSE_EVERY_STUDY_SECONDS,
    PAUSE_MIN_MS,
    PAUSE_MAX_MS,
    PAUSE_XP,
    POMODORO_LIMITS,
    POMODORO_PRESETS,
    POMODORO_DEFAULTS,
    POMODORO_LATE_MS,
    POMODORO_PAUSE_XP,
    POMODORO_LONG_XP,
    POMODORO_FOCUS_STUDY_SHARE,
    normalizePomodoro,
    normalizeStudySession,
    newerStudySession,
    normalizePomodoroSettings,
    applyPomodoroAction,
    POMODORO_INVITE_ACTIVE_MS,
    ACTIVE_STUDY_MAX_GAP_MS,
    advanceActiveStudy,
    MIN_ANSWER_MS,
    comboMilestoneBonus,
    CELEBRATION_STAMP_PHRASES,
    CELEBRATION_RARE_CHANCE,
    pickCorrectCelebration,
    countWords,
    computeGoalStreak,
    normalizeGoalDays,
    MEDAL_NAMES,
    nextQuestionMedal,
    medalFromHistory,
    conceptTrophyLevel,
    levelUpTier,
    TURMA_GOAL_PER_MEMBER,
    TURMA_MIN_CONTRIBUTION,
    TURMA_HIT_XP,
    TURMA_PARTICIPATION_XP,
    turmaWeekKey,
    turmaTagKey,
    normalizeTurmaState,
    addTurmaProgress,
    turmaGroupSummary,
    turmaBonusFor,
    xpRequiredForNextLevel,
    baseXp,
    getDailyQuizXpMultiplier,
    createInitialState,
    normalizeState,
    mergeStates,
    hasProgressBeyond,
    applyStudyTimeProgress,
    getLevel,
    levelXp,
    levelShiftForLegacyXp,
    legacyXpRequiredForNextLevel,
    LEVEL_CURVE_VERSION,
    applyEvent
  };
});
