// Tela de fim de sessão do Estudar (Quiz e Flashcards).
// Antes, a fila terminava só com "Parabéns!" e botões desativados. Agora o fim
// mostra o que aconteceu na sessão (respondidas, acertos, XP, aulas com erro) e
// um botão principal para refazer as erradas na hora.
// A contagem é só da sessão aberta neste aparelho e não dá prêmio nenhum: XP,
// sequência e medalhas continuam vindo da nuvem.
// Meta da sessão (2026-12-09): a regra para "cumprir a sessão" é escolhida no
// Hoje. Básicas: sugerida pelo app (padrão), quantidade de questões ou tempo
// ativo. Ao cumprir, o app avisa e oferece o resumo; dá para continuar.
(function (root) {
  'use strict';

  const SESSION_IDLE_MS = 60 * 60 * 1000;
  const MAX_TOPICS = 4;
  const ACTIVE_GAP_MS = 5 * 60 * 1000; // mais de 5 min sem responder não conta como tempo ativo
  const GOAL_QUESTION_OPTIONS = [10, 20, 30, 50];
  const GOAL_MINUTE_OPTIONS = [30, 60, 90, 120];
  const GOAL_DEFAULT = { type: 'auto', questions: 20, minutes: 60 };
  // Três degraus (Fernando, 2026-12-10): meta, supermeta = meta × 2 e
  // hipermeta = supermeta × 4 (meta × 8). Valem para questões e para tempo ativo.
  const GOAL_LEVELS = [
    { level: 1, key: 'meta', name: 'Meta', mult: 1 },
    { level: 2, key: 'super', name: 'Supermeta', mult: 2 },
    { level: 3, key: 'hiper', name: 'Hipermeta', mult: 8 }
  ];
  const MAX_SAVED_ENTRIES = 400;
  const modeOf = source => (source === 'flashcard' || source === 'fc' ? 'fc' : 'quiz');

  // ===== Lógica pura (testada em node) =====
  function createSession(now = Date.now()) {
    return { startedAt: now, lastAt: now, startXp: null, entries: new Map(), autoShownAt: { quiz: 0, fc: 0 }, lastAnswerAt: 0, activeMs: 0, goal: null, goalReachedAt: 0, goalLevel: 0 };
  }

  // Guarda o primeiro resultado (vale para o placar) e o último (vale para o
  // que ainda falta refazer).
  function recordAnswer(session, { id, mode, correct, topic = '', subject = '' } = {}, now = Date.now()) {
    if (!session || id == null || id === '') return null;
    const key = `${modeOf(mode)}:${id}`;
    const previous = session.entries.get(key);
    const entry = previous
      ? { ...previous, last: Boolean(correct), tries: previous.tries + 1 }
      : { id: String(id), mode: modeOf(mode), first: Boolean(correct), last: Boolean(correct), tries: 1, topic: String(topic || '').trim(), subject: String(subject || '').trim() };
    session.entries.set(key, entry);
    // Tempo ativo: soma o intervalo entre duas respostas, se foi de até 5 min.
    const gap = now - (session.lastAnswerAt || 0);
    if (session.lastAnswerAt && gap > 0 && gap <= ACTIVE_GAP_MS) session.activeMs = (session.activeMs || 0) + gap;
    session.lastAnswerAt = now;
    session.lastAt = now;
    return entry;
  }

  function summarize(session, mode, { isAnnulled } = {}) {
    const annulled = typeof isAnnulled === 'function' ? isAnnulled : () => false;
    const wanted = modeOf(mode);
    const entries = session ? [...session.entries.values()].filter(entry => entry.mode === wanted && !(entry.first === false && annulled(entry.id))) : [];
    const correct = entries.filter(entry => entry.first).length;
    const pending = entries.filter(entry => !entry.last);
    const byTopic = new Map();
    entries.forEach(entry => {
      const name = entry.topic || 'Sem aula';
      const row = byTopic.get(name) || { name, total: 0, wrong: 0 };
      row.total += 1;
      if (!entry.first) row.wrong += 1;
      byTopic.set(name, row);
    });
    const topics = [...byTopic.values()].filter(row => row.wrong > 0)
      .sort((a, b) => b.wrong - a.wrong || (b.wrong / b.total) - (a.wrong / a.total) || a.name.localeCompare(b.name, 'pt-BR'));
    return {
      mode: wanted,
      answered: entries.length,
      correct,
      wrong: entries.length - correct,
      accuracy: entries.length ? Math.round((correct / entries.length) * 100) : 0,
      pendingIds: pending.map(entry => entry.id),
      topics
    };
  }

  // ----- Meta da sessão -----
  function normalizeGoal(raw) {
    const type = ['auto', 'questions', 'time'].includes(raw?.type) ? raw.type : GOAL_DEFAULT.type;
    const questions = GOAL_QUESTION_OPTIONS.includes(Number(raw?.questions)) ? Number(raw.questions) : GOAL_DEFAULT.questions;
    const minutes = GOAL_MINUTE_OPTIONS.includes(Number(raw?.minutes)) ? Number(raw.minutes) : GOAL_DEFAULT.minutes;
    return { type, questions, minutes };
  }
  // Sugestão do app: o que falta para a meta do dia, em sessões de 10 a 20
  // questões (curtas o bastante para terminar, longas o bastante para valer).
  function suggestGoal({ dailyGoal, dailyDone } = {}) {
    const missing = Number(dailyGoal) - Number(dailyDone);
    const target = Number.isFinite(missing) ? Math.min(20, Math.max(10, Math.round(missing))) : 20;
    return { type: 'questions', target, auto: true };
  }
  function resolveGoal(preference, daily) {
    const goal = normalizeGoal(preference);
    if (goal.type === 'questions') return { type: 'questions', target: goal.questions, auto: false };
    if (goal.type === 'time') return { type: 'time', target: goal.minutes, auto: false };
    return suggestGoal(daily);
  }
  function formatMinutes(minutes) {
    const total = Math.max(0, Math.round(Number(minutes) || 0));
    if (total < 60) return `${total} min`;
    return total % 60 ? `${Math.floor(total / 60)} h ${total % 60}` : `${total / 60} h`;
  }
  function goalLabel(goal) {
    if (!goal) return '';
    return goal.type === 'time' ? `${formatMinutes(goal.target)} de estudo ativo` : `${goal.target} questões`;
  }
  function goalUnit(goal, amount) {
    return goal?.type === 'time' ? formatMinutes(amount) : `${amount} ${Number(amount) === 1 ? 'questão' : 'questões'}`;
  }
  function goalLevels(goal) {
    return goal ? GOAL_LEVELS.map(step => ({ ...step, target: goal.target * step.mult })) : [];
  }
  function goalProgress(session, goal) {
    const answered = session ? session.entries.size : 0;
    const activeMinutes = Math.floor((session?.activeMs || 0) / 60000);
    if (!goal) return { type: '', target: 0, value: 0, reached: false, answered, activeMinutes, text: '', level: 0, levels: [], next: null, remaining: 0, nextText: '' };
    const value = goal.type === 'time' ? activeMinutes : answered;
    const text = goal.type === 'time'
      ? `${formatMinutes(Math.min(value, goal.target))} de ${formatMinutes(goal.target)} de estudo ativo`
      : `${Math.min(value, goal.target)} de ${goal.target} questões`;
    const levels = goalLevels(goal).map(step => ({ ...step, reached: value >= step.target }));
    const level = levels.filter(step => step.reached).length;
    const next = levels.find(step => !step.reached) || null;
    const remaining = next ? next.target - value : 0;
    const nextText = next ? `${next.name} em mais ${goalUnit(goal, remaining)}` : 'Hipermeta cumprida';
    return { type: goal.type, target: goal.target, value, reached: value >= goal.target, answered, activeMinutes, text, level, levels, next, remaining, nextText };
  }

  // ----- Sessão guardada (aparelho + nuvem), 2026-12-10 -----
  // Antes a sessão vivia só na aba: atualizar o app ou recarregar zerava a
  // contagem. Agora vira um retrato curto (cada resposta é um mapa; o
  // Firestore não aceita lista dentro de lista) e volta ao abrir de novo.
  function toSnapshot(session) {
    return {
      startedAt: session.startedAt,
      lastAt: session.lastAt,
      lastAnswerAt: session.lastAnswerAt || 0,
      activeMs: session.activeMs || 0,
      startXp: session.startXp == null ? null : session.startXp,
      goal: session.goal ? { type: session.goal.type, target: session.goal.target, auto: Boolean(session.goal.auto) } : null,
      goalReachedAt: session.goalReachedAt || 0,
      goalLevel: session.goalLevel || 0,
      autoQuiz: session.autoShownAt?.quiz || 0,
      autoFc: session.autoShownAt?.fc || 0,
      e: [...session.entries.values()].slice(-MAX_SAVED_ENTRIES).map(entry => ({ m: entry.mode === 'fc' ? 'f' : 'q', i: entry.id, a: entry.first ? 1 : 0, z: entry.last ? 1 : 0, n: entry.tries, t: entry.topic.slice(0, 80), s: entry.subject.slice(0, 40) }))
    };
  }
  function fromSnapshot(snapshot) {
    const raw = snapshot && typeof snapshot === 'object' ? snapshot : {};
    const lastAt = Number(raw.lastAt) || 0;
    const session = createSession(Number(raw.startedAt) || lastAt);
    session.lastAt = lastAt;
    session.lastAnswerAt = Number(raw.lastAnswerAt) || 0;
    session.activeMs = Number(raw.activeMs) || 0;
    session.startXp = raw.startXp == null ? null : Number(raw.startXp) || 0;
    const goal = raw.goal && ['questions', 'time'].includes(raw.goal.type) && Number(raw.goal.target) > 0 ? raw.goal : null;
    session.goal = goal ? { type: goal.type, target: Number(goal.target), auto: Boolean(goal.auto) } : null;
    session.goalReachedAt = Number(raw.goalReachedAt) || 0;
    session.goalLevel = Number(raw.goalLevel) || 0;
    session.autoShownAt = { quiz: Number(raw.autoQuiz) || 0, fc: Number(raw.autoFc) || 0 };
    (Array.isArray(raw.e) ? raw.e : []).forEach(item => {
      if (!item || item.i == null || item.i === '') return;
      const mode = item.m === 'f' ? 'fc' : 'quiz';
      session.entries.set(`${mode}:${item.i}`, { id: String(item.i), mode, first: Boolean(item.a), last: Boolean(item.z), tries: Math.max(1, Number(item.n) || 1), topic: String(item.t || ''), subject: String(item.s || '') });
    });
    return session;
  }
  // Sessão guardada que deve substituir a da aba: só se é mais nova e não
  // passou de 60 min parada. Mesma sessão (outro aparelho respondeu depois):
  // junta as respostas dos dois. Devolve null quando a da aba fica.
  function adoptSession(current, snapshot, now = Date.now()) {
    const lastAt = Number(snapshot?.lastAt) || 0;
    if (!lastAt || lastAt <= (current?.lastAt || 0) || now - lastAt > SESSION_IDLE_MS) return null;
    const next = fromSnapshot(snapshot);
    if (current && current.entries.size && current.startedAt === next.startedAt) {
      current.entries.forEach((entry, key) => { if (!next.entries.has(key)) next.entries.set(key, entry); });
      next.activeMs = Math.max(next.activeMs, current.activeMs || 0);
      next.goalLevel = Math.max(next.goalLevel, current.goalLevel || 0);
      next.goalReachedAt = next.goalReachedAt || current.goalReachedAt || 0;
    }
    return next;
  }
  // "19h32": hora em que a sessão começou, no fuso do aparelho.
  function clockLabel(ts) {
    const date = new Date(Number(ts) || 0);
    return `${date.getHours()}h${String(date.getMinutes()).padStart(2, '0')}`;
  }

  function headline(summary, goalReached = false) {
    const level = goalReached === true ? 1 : Number(goalReached) || 0;
    if (level >= 2 && summary.answered) return `${GOAL_LEVELS[level - 1].name} da sessão cumprida${summary.wrong === 0 ? ' sem erros' : ''}`;
    if (goalReached && summary.answered) return summary.wrong === 0 ? 'Meta da sessão cumprida sem erros' : 'Meta da sessão cumprida';
    if (!summary.answered) return 'Sessão concluída';
    return summary.wrong === 0 ? 'Sessão concluída sem erros' : 'Sessão concluída';
  }

  const api = { createSession, recordAnswer, summarize, headline, toSnapshot, fromSnapshot, adoptSession, clockLabel, normalizeGoal, suggestGoal, resolveGoal, goalProgress, goalLabel, goalLevels, goalUnit, formatMinutes,
    GOAL_LEVELS, SESSION_IDLE_MS, MAX_TOPICS, ACTIVE_GAP_MS, GOAL_QUESTION_OPTIONS, GOAL_MINUTE_OPTIONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (!root || typeof root.document === 'undefined') return;

  // ===== Tela =====
  const doc = root.document;
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const icon = name => `<span class="material-symbol-font" aria-hidden="true">${name}</span>`;
  // A sessão da aba começa "vazia e velha" (lastAt 0): a guardada, se ainda
  // vale, toma o lugar dela ao abrir.
  let session = createSession();
  session.lastAt = 0;
  let openMode = '';
  let lastFocus = null;

  // O app.js é script clássico: as funções e variáveis de topo ficam visíveis
  // por nome. Lê com typeof para não quebrar se o app ainda não carregou.
  /* global sharedQuestionsBank, findStudyMaterialForQuestion, MedTutorGamification, setSrsQueueFilter,
     redoQuizSessionMistakes, navigateTab, syncQuizCarouselFinish, getDailyGoalStatus, MedTutorGamificationPreferences */
  // A escolha da meta é uma preferência deste aparelho (não dá prêmio).
  const GOAL_KEY = 'medtutor_session_goal_v1';
  function readGoalPreference() {
    try { return normalizeGoal(JSON.parse(root.localStorage.getItem(GOAL_KEY) || 'null')); } catch (error) { return normalizeGoal(null); }
  }
  function writeGoalPreference(goal) {
    try { root.localStorage.setItem(GOAL_KEY, JSON.stringify(normalizeGoal(goal))); } catch (error) { /* sem armazenamento */ }
  }
  function dailyInfo() {
    try {
      if (typeof getDailyGoalStatus !== 'function') return {};
      const status = getDailyGoalStatus();
      return { dailyGoal: status.goal, dailyDone: status.done };
    } catch (error) { return {}; }
  }
  // Guarda no aparelho na hora e na nuvem alguns segundos depois (ou já,
  // quando um degrau da meta é cumprido e ao sair da aba).
  const LOCAL_SESSION_KEY = 'medtutor_study_session_v1';
  const CLOUD_DEBOUNCE_MS = 8000;
  let cloudTimer = 0;
  function gamification() { return typeof MedTutorGamification !== 'undefined' ? MedTutorGamification : null; }
  function userId() { const uid = gamification()?.uid; return uid && uid !== 'local' ? String(uid) : ''; }
  function persist({ cloudNow = false } = {}) {
    const snapshot = toSnapshot(session);
    const uid = userId();
    try { root.localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify({ uid, ...snapshot })); } catch (error) { /* sem armazenamento */ }
    try { const g = gamification(); if (g?.state && uid) g.state.studySession = snapshot; } catch (error) { /* sem gamificação */ }
    if (!uid) return;
    if (cloudTimer) clearTimeout(cloudTimer);
    cloudTimer = setTimeout(pushCloud, cloudNow ? 0 : CLOUD_DEBOUNCE_MS);
  }
  function pushCloud() {
    if (cloudTimer) clearTimeout(cloudTimer);
    cloudTimer = 0;
    const uid = userId();
    if (!uid || !session.lastAt) return;
    try {
      if (typeof MedTutorFirebaseService === 'undefined') return;
      MedTutorFirebaseService.commitStudySession?.(uid, toSnapshot(session))?.catch?.(() => false);
    } catch (error) { /* tenta de novo na próxima resposta */ }
  }
  function flushCloud() { if (cloudTimer) pushCloud(); }
  // Traz a sessão guardada (deste aparelho ou da nuvem) se for mais nova.
  // A tela chama isto com frequência: no máximo uma leitura a cada 2 s,
  // menos ao responder (force).
  let lastRestoreAt = 0;
  function restore(now = Date.now(), { force = false } = {}) {
    const uid = userId();
    if (!uid) return false;
    if (!force && now - lastRestoreAt < 2000) return false;
    lastRestoreAt = now;
    const candidates = [];
    try {
      const local = JSON.parse(root.localStorage.getItem(LOCAL_SESSION_KEY) || 'null');
      if (local && local.uid === uid) candidates.push(local);
    } catch (error) { /* sem armazenamento */ }
    try { const cloud = gamification()?.state?.studySession; if (cloud) candidates.push(cloud); } catch (error) { /* sem gamificação */ }
    const newest = candidates.sort((a, b) => (Number(b.lastAt) || 0) - (Number(a.lastAt) || 0))[0];
    const adopted = newest ? adoptSession(session, newest, now) : null;
    if (!adopted) return false;
    session = adopted;
    return true;
  }
  function progress() { restore(); return goalProgress(session, session.goal || resolveGoal(readGoalPreference(), dailyInfo())); }
  function bank() { return typeof sharedQuestionsBank !== 'undefined' && Array.isArray(sharedQuestionsBank) ? sharedQuestionsBank : []; }
  function totalXp() {
    try { return typeof MedTutorGamification !== 'undefined' ? Math.max(0, Number(MedTutorGamification.state?.totalXp) || 0) : 0; } catch (error) { return 0; }
  }
  function topicOf(question) {
    let material = null;
    try { material = typeof findStudyMaterialForQuestion === 'function' ? findStudyMaterialForQuestion(question) : null; } catch (error) { material = null; }
    return material?.name || question?.slideName || question?.materialName || question?.topic || question?.disease || '';
  }
  // Erro anulado ("Não concordo" aceito, questão ambígua) não entra na conta.
  function isAnnulled(id) {
    const question = bank().find(item => String(item?.id) === String(id));
    const notebook = question?.errorNotebook;
    return Boolean(notebook && notebook.active === false && (notebook.annulled || notebook.disputed));
  }

  function record(question, correct, source) {
    if (!question?.id) return;
    const now = Date.now();
    restore(now, { force: true });
    if (now - session.lastAt > SESSION_IDLE_MS) { session = createSession(now); hideGoalChip(); }
    if (!session.entries.size) session.startedAt = now;
    if (session.startXp == null) session.startXp = totalXp();
    // A meta vale como estava quando a sessão começou (a sugerida não muda no meio).
    if (!session.goal) { session.goal = resolveGoal(readGoalPreference(), dailyInfo()); preloadApplause(); }
    recordAnswer(session, { id: question.id, mode: source, correct, topic: topicOf(question), subject: question.subject || question.disciplina || '' }, now);
    if (typeof syncQuizCarouselFinish === 'function') { try { syncQuizCarouselFinish(); } catch (error) {} }
    const state = goalProgress(session, session.goal);
    if (!session.goalReachedAt && state.reached) {
      session.goalReachedAt = now;
      // Coleção do selo "Meta da sessão" (contagem na nuvem, um por sessão).
      try { window.MedTutorGamification?.award?.({ eventId: `session-goal:${session.startedAt}`, kind: 'session-goal' }, { quiet: true })?.catch?.(() => null); } catch (error) { /* sem gamificação, sem contagem */ }
    }
    const levelUp = state.level > (session.goalLevel || 0);
    if (levelUp) {
      session.goalLevel = state.level;
      // Espera a comemoração do acerto e a explicação aparecerem.
      setTimeout(() => showGoalChip(modeOf(source), state.level), 1400);
    }
    persist({ cloudNow: levelUp });
  }
  // Encerrar no resumo (Refazer, Voltar para Hoje) guarda a sessão nova e
  // vazia: ao recarregar, a anterior não volta.
  function reset() { session = createSession(); hideGoalChip(); persist({ cloudNow: true }); }

  // Meta cumprida: uma faixa atravessa a tela com confetes e aplausos por uns
  // 3 segundos (não bloqueia o toque) e depois fica só o aviso do topo com
  // "Ver resumo". O som segue a chave de sons do app.
  // Cada degrau comemora mais alto: a meta com a faixa da marca, a supermeta
  // com faixa dourada e fogos, a hipermeta com a tela acesa, faixa prisma,
  // fogos dos dois lados e chuva de confete.
  const LEVEL_FX = {
    1: { ribbonMs: 3200, confetti: 70, title: 'Meta da sessão cumprida', stamp: '', cls: '' },
    2: { ribbonMs: 3800, confetti: 130, title: 'Supermeta!', stamp: '×2', cls: 'is-super' },
    3: { ribbonMs: 5200, confetti: 220, title: 'Hipermeta!', stamp: '×8', cls: 'is-hiper' }
  };
  const fxOf = level => LEVEL_FX[Math.min(3, Math.max(1, Number(level) || 1))];
  function levelLine(level) {
    const step = GOAL_LEVELS[Math.min(3, Math.max(1, level)) - 1];
    const amount = (session.goal?.target || 0) * step.mult;
    const state = goalProgress(session, session.goal);
    const base = level === 1 ? goalLabel(session.goal) : `${goalUnit(session.goal, amount)} · meta × ${step.mult}`;
    return state.next ? `${base} · ${state.nextText}` : base;
  }
  function throwRibbon(level = 1) {
    doc.getElementById('sessionGoalRibbon')?.remove();
    const fx = fxOf(level);
    const ribbon = doc.createElement('div');
    ribbon.id = 'sessionGoalRibbon';
    ribbon.className = `session-goal-ribbon ${fx.cls}`.trim();
    ribbon.setAttribute('aria-hidden', 'true');
    ribbon.innerHTML = `${level >= 3 ? '<div class="session-goal-glow"></div>' : ''}<div class="session-goal-ribbon-wrap"><i class="session-goal-ribbon-tail is-left"></i><i class="session-goal-ribbon-tail is-right"></i>
      <div class="session-goal-ribbon-band">${fx.stamp ? `<b class="session-goal-stamp">${fx.stamp}</b>` : ''}<strong>${esc(fx.title)}</strong><small>${esc(levelLine(level))}</small></div></div>`;
    doc.body.appendChild(ribbon);
    setTimeout(() => ribbon.classList.add('is-leaving'), fx.ribbonMs - 400);
    setTimeout(() => ribbon.remove(), fx.ribbonMs);
  }
  // Fogos (supermeta e hipermeta): estouros em CSS, sem canvas.
  function throwFireworks(level) {
    doc.getElementById('sessionGoalFireworks')?.remove();
    if (level < 2 || root.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const spots = level >= 3 ? [[14, 22, 0], [86, 18, 350], [28, 62, 900], [72, 58, 1300], [50, 14, 1800], [10, 70, 2400], [90, 66, 2800]] : [[18, 24, 200], [82, 20, 700], [50, 12, 1300]];
    const layer = doc.createElement('div');
    layer.id = 'sessionGoalFireworks';
    layer.className = `session-goal-fireworks${level >= 3 ? ' is-hiper' : ''}`;
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = spots.map(([x, y, delay], index) => `<span class="fw f${index % 4}" style="left:${x}%;top:${y}%;animation-delay:${delay}ms">${Array.from({ length: 14 }, (_, ray) => `<i style="--a:${Math.round(ray * 360 / 14)}deg;animation-delay:${delay}ms"></i>`).join('')}</span>`).join('');
    doc.body.appendChild(layer);
    setTimeout(() => layer.remove(), (level >= 3 ? 4600 : 3000));
  }
  const CONFETTI_MS = 3600;
  function sounds() { return typeof MedTutorGamificationPreferences !== 'undefined' ? MedTutorGamificationPreferences : null; }
  // O app só toca som já carregado, então o aplauso é carregado quando a sessão começa.
  function preloadApplause() { try { sounds()?.getAudio('sessionGoalApplause')?.load(); } catch (error) { /* som é opcional */ } }
  function playApplause() { try { sounds()?.play('sessionGoalApplause')?.catch?.(() => false); } catch (error) { /* som é opcional */ } }
  // Supermeta: aplauso + fogos. Hipermeta: aplauso + fogos + prêmio grande.
  function playLevelSounds(level) {
    playApplause();
    const extra = level >= 3 ? ['celFireworks', 'jackpot'] : level >= 2 ? ['celFireworks'] : [];
    extra.forEach((type, index) => setTimeout(() => { try { sounds()?.play(type)?.catch?.(() => false); } catch (error) { /* som é opcional */ } }, 250 + index * 600));
  }
  function throwConfetti(level = 1) {
    doc.getElementById('sessionGoalConfetti')?.remove();
    if (root.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const layer = doc.createElement('div');
    layer.id = 'sessionGoalConfetti';
    layer.className = 'session-goal-confetti';
    layer.setAttribute('aria-hidden', 'true');
    let pieces = '';
    const count = fxOf(level).confetti;
    layer.className = `session-goal-confetti${level >= 2 ? ' is-gold' : ''}`;
    for (let index = 0; index < count; index++) {
      const left = Math.round(Math.random() * 1000) / 10;
      const delay = Math.round(Math.random() * 900);
      const fall = 1700 + Math.round(Math.random() * 1500);
      const drift = Math.round((Math.random() - 0.5) * 160);
      const spin = Math.round(360 + Math.random() * 720) * (index % 2 ? 1 : -1);
      pieces += `<i class="c${index % (level >= 2 ? 7 : 5)}${index % 3 === 0 ? ' is-round' : ''}" style="left:${left}%;animation-delay:${delay}ms;animation-duration:${fall}ms;--dx:${drift}px;--r:${spin}deg"></i>`;
    }
    layer.innerHTML = pieces;
    doc.body.appendChild(layer);
    setTimeout(() => layer.remove(), CONFETTI_MS + 900);
  }
  function hideGoalChip() { ['sessionGoalChip', 'sessionGoalConfetti', 'sessionGoalRibbon', 'sessionGoalFireworks'].forEach(id => doc.getElementById(id)?.remove()); }
  function showGoalChip(mode, level = session.goalLevel || 1) {
    if (!session.goalReachedAt || doc.getElementById('sessionEndOverlay')) return;
    hideGoalChip();
    const fx = fxOf(level);
    const chip = doc.createElement('div');
    chip.id = 'sessionGoalChip';
    chip.className = `session-goal-chip session-goal-banner ${fx.cls}`.trim();
    chip.setAttribute('role', 'status');
    const chipTitle = level >= 2 ? `${GOAL_LEVELS[level - 1].name} cumprida` : 'Meta da sessão cumprida';
    chip.innerHTML = `${icon(level >= 3 ? 'emoji_events' : level >= 2 ? 'rocket_launch' : 'celebration')}<span><strong>${esc(chipTitle)}</strong><small>${esc(`Sessão desde ${clockLabel(session.startedAt)} · ${levelLine(level)}`)}</small></span>
      <button type="button" class="session-goal-chip-open" data-goal-chip="open">Ver resumo</button>
      <button type="button" class="session-goal-chip-close" data-goal-chip="close" aria-label="Continuar estudando">${icon('close')}</button>`;
    chip.addEventListener('click', event => {
      const action = event.target.closest('[data-goal-chip]')?.dataset.goalChip;
      if (action === 'open') open(hasAnswers(mode) ? mode : (mode === 'fc' ? 'quiz' : 'fc'));
      if (action) hideGoalChip();
    });
    throwRibbon(level);
    throwConfetti(level);
    throwFireworks(level);
    playLevelSounds(level);
    // O aviso com "Ver resumo" entra quando a faixa sai.
    const reachedAt = session.goalReachedAt;
    setTimeout(() => {
      if (session.goalReachedAt !== reachedAt || doc.getElementById('sessionEndOverlay') || doc.getElementById('sessionGoalChip')) return;
      doc.body.appendChild(chip);
    }, fx.ribbonMs - 300);
  }

  // Trilha dos três degraus (Hoje): a barra vai até a hipermeta, com um marco
  // em cada degrau. A meta fica no começo de propósito: a hipermeta é longe.
  function levelTrack(goal, state) {
    if (!goal) return '';
    const top = goal.target * 8;
    // Trechos com largura fixa na tela (meta 30%, super 55%, hiper 100%) para
    // os nomes não se encostarem no celular; dentro de cada trecho é proporcional.
    const stops = [[0, 0], [goal.target, 30], [goal.target * 2, 55], [top, 100]];
    const at = value => {
      const v = Math.min(Math.max(0, value), top);
      for (let i = 1; i < stops.length; i++) {
        const [v0, p0] = stops[i - 1], [v1, p1] = stops[i];
        if (v <= v1) return Math.round((p0 + ((v - v0) / (v1 - v0)) * (p1 - p0)) * 10) / 10;
      }
      return 100;
    };
    const fill = at(state.value);
    const marks = state.levels.map(step => {
      return `<li class="sg-mark is-${step.key}${step.reached ? ' is-done' : ''}" style="--at:${at(step.target)}%"><i>${step.reached ? icon('check') : ''}</i><span><b>${esc(step.name)}</b>${esc(goalUnit(goal, step.target))}</span></li>`;
    }).join('');
    return `<div class="sg-track" role="img" aria-label="${esc(`Meta ${goalUnit(goal, goal.target)}, supermeta ${goalUnit(goal, goal.target * 2)}, hipermeta ${goalUnit(goal, top)}`)}"><div class="sg-bar"><span style="clip-path:inset(0 ${Math.round((100 - fill) * 10) / 10}% 0 0)"></span></div><ol>${marks}</ol></div>`;
  }
  // No resumo: os três degraus em pílulas, com o que falta para o próximo.
  function levelPills(state) {
    if (!state.levels.length) return '';
    return `<ol class="sg-pills">${state.levels.map(step => {
      const missing = !step.reached && state.next && state.next.key === step.key ? ` · faltam ${esc(goalUnit({ type: state.type }, state.remaining))}` : '';
      return `<li class="sg-pill is-${step.key}${step.reached ? ' is-done' : ''}">${icon(step.reached ? 'check_circle' : 'flag')}<span><b>${esc(step.name)}</b> ${esc(goalUnit({ type: state.type }, step.target))}${missing}</span></li>`;
    }).join('')}</ol>`;
  }

  // Cartão "Meta da sessão" no Hoje, logo depois da meta do dia.
  function renderHomeCard() {
    const goalCard = doc.getElementById('homeGoalCard');
    if (!goalCard) return;
    restore();
    hideGoalChip();
    let card = doc.getElementById('sessionGoalCard');
    if (!card) {
      card = doc.createElement('section');
      card.id = 'sessionGoalCard';
      card.className = 'pm-home session-goal';
      card.setAttribute('aria-label', 'Meta da sessão');
      card.addEventListener('click', event => {
        const button = event.target.closest('button[data-goal-type], button[data-goal-questions], button[data-goal-minutes]');
        if (!button) return;
        const preference = readGoalPreference();
        if (button.dataset.goalType) preference.type = button.dataset.goalType;
        if (button.dataset.goalQuestions) preference.questions = Number(button.dataset.goalQuestions);
        if (button.dataset.goalMinutes) preference.minutes = Number(button.dataset.goalMinutes);
        writeGoalPreference(preference);
        // Vale já para a sessão aberta; o aviso só sai na próxima resposta.
        if (session.entries.size) {
          session.goal = resolveGoal(preference, dailyInfo());
          const state = goalProgress(session, session.goal);
          session.goalReachedAt = state.reached ? Date.now() : 0;
          session.goalLevel = state.level;
          persist();
        }
        renderHomeCard();
      });
    }
    const missions = doc.getElementById('homeMissionsCard');
    const after = missions && missions.parentElement === goalCard.parentElement ? missions : goalCard;
    if (card.previousElementSibling !== after) after.insertAdjacentElement('afterend', card);
    const preference = readGoalPreference();
    const suggested = suggestGoal(dailyInfo());
    const active = session.entries.size ? (session.goal || resolveGoal(preference, dailyInfo())) : resolveGoal(preference, dailyInfo());
    const typeChip = (type, text) => `<button type="button" class="pm-chip${preference.type === type ? ' sel' : ''}" data-goal-type="${type}" aria-pressed="${preference.type === type}">${text}</button>`;
    const values = preference.type === 'questions'
      ? GOAL_QUESTION_OPTIONS.map(value => `<button type="button" class="pm-chip${preference.questions === value ? ' sel' : ''}" data-goal-questions="${value}" aria-pressed="${preference.questions === value}">${value} questões</button>`).join('')
      : preference.type === 'time'
        ? GOAL_MINUTE_OPTIONS.map(value => `<button type="button" class="pm-chip${preference.minutes === value ? ' sel' : ''}" data-goal-minutes="${value}" aria-pressed="${preference.minutes === value}">${formatMinutes(value)}</button>`).join('')
        : '';
    const live = goalProgress(session, active);
    const since = `Nesta sessão (desde ${clockLabel(session.startedAt)}):`;
    const status = session.entries.size
      ? (live.level ? `${since} ${GOAL_LEVELS[live.level - 1].name} cumprida. ${live.nextText}.`.replace('Hipermeta cumprida. Hipermeta cumprida.', 'Hipermeta cumprida.') : `${since} ${live.text}`)
      : `Sessão cumprida com ${goalLabel(active)}`;
    const note = preference.type === 'auto'
      ? `O app sugere o que falta para a meta do dia, em sessões de 10 a 20 questões. Agora: ${suggested.target} questões.`
      : preference.type === 'time'
        ? 'Conta só o tempo em que você está respondendo. Mais de 5 min sem responder não entra.'
        : 'Quiz e flashcard contam juntos.';
    card.innerHTML = `<header class="pm-home-head"><span class="pm-home-ic" aria-hidden="true">${icon('flag')}</span><span><strong>Meta da sessão</strong><small>${esc(status)}</small></span></header>
      <div class="pm-chips" role="group" aria-label="Como cumprir a sessão">${typeChip('auto', 'Sugerida pelo app')}${typeChip('questions', 'Questões')}${typeChip('time', 'Tempo ativo')}</div>
      ${values ? `<div class="pm-chips" role="group" aria-label="${preference.type === 'time' ? 'Tempo ativo' : 'Quantidade de questões'}">${values}</div>` : ''}
      ${levelTrack(active, live)}
      <p class="pm-home-note">${esc(note)} Ao cumprir, o app avisa e mostra o resumo da sessão. Dá para continuar estudando depois.</p>`;
  }
  function current(mode) { return summarize(session, mode, { isAnnulled }); }
  function hasAnswers(mode) { restore(); return current(mode).answered > 0; }

  function render(mode) {
    const summary = current(mode);
    const xp = session.startXp == null ? 0 : Math.max(0, totalXp() - session.startXp);
    const isFc = summary.mode === 'fc';
    const noun = isFc ? (summary.answered === 1 ? 'flashcard' : 'flashcards') : (summary.answered === 1 ? 'questão' : 'questões');
    const pending = summary.pendingIds.length;
    const goalState = progress();
    const goalReached = Boolean(session.goalReachedAt) || goalState.reached;
    const goalLevel = Math.max(session.goalLevel || 0, goalState.level || 0, goalReached ? 1 : 0);
    const goalLine = goalState.text
      ? `<p class="session-end-goal${goalReached ? ' is-done' : ''}">${icon('flag')}<span>${goalLevel ? `Nesta sessão (desde ${esc(clockLabel(session.startedAt))}): ${esc(goalUnit(goalState, goalState.value))}` : `Meta da sessão: ${esc(goalState.text)}`}${goalState.type !== 'time' && goalState.activeMinutes ? ` · ${esc(formatMinutes(goalState.activeMinutes))} de estudo ativo` : ''}</span></p>${levelPills(goalState)}`
      : '';
    const topicRows = summary.topics.slice(0, MAX_TOPICS).map(topic => `
      <li class="session-end-topic">
        <span class="session-end-topic-name">${esc(topic.name)}</span>
        <span class="session-end-topic-count">${topic.wrong} de ${topic.total}</span>
        <span class="session-end-topic-bar" aria-hidden="true"><span style="width:${Math.round((topic.wrong / topic.total) * 100)}%"></span></span>
      </li>`).join('');
    const moreTopics = summary.topics.length > MAX_TOPICS ? `<p class="session-end-more">e mais ${summary.topics.length - MAX_TOPICS} ${summary.topics.length - MAX_TOPICS === 1 ? 'aula' : 'aulas'} com erro</p>` : '';
    const errorsBlock = summary.wrong
      ? `<section class="session-end-block" aria-label="Onde você errou">
          <h3>Onde você errou</h3>
          <ul class="session-end-topics">${topicRows}</ul>${moreTopics}
        </section>`
      : `<p class="session-end-clean">${icon('verified')}Nenhum erro nesta sessão.</p>`;
    const primary = pending
      ? `<button type="button" class="session-end-primary" data-session-action="redo">${icon('replay')}Refazer ${pending === 1 ? 'a errada' : `as ${pending} erradas`} agora</button>`
      : `<button type="button" class="session-end-primary" data-session-action="generate">${icon('auto_awesome')}Gerar questões novas</button>`;
    const redoHint = pending
      ? `<p class="session-end-hint">${isFc ? 'Abre o Caderno de Erros desta matéria para você reescrever cada resposta.' : 'Abre só as questões que você errou agora, com a reescrita no fim de cada uma.'}</p>`
      : (summary.wrong ? '<p class="session-end-hint">Você já corrigiu todas as erradas desta sessão.</p>' : '');
    return `
      <div class="session-end-card${goalLevel >= 3 ? ' is-hiper' : goalLevel >= 2 ? ' is-super' : ''}" role="dialog" aria-modal="true" aria-labelledby="sessionEndTitle">
        <button type="button" class="session-end-close" data-session-action="close" aria-label="Fechar e continuar estudando">${icon('close')}</button>
        <p class="session-end-eyebrow">${isFc ? 'Flashcards' : 'Quiz'}</p>
        <h2 id="sessionEndTitle">${esc(headline(summary, goalLevel))}</h2>
        ${goalLine}
        <div class="session-end-stats">
          <div class="session-end-stat"><strong>${summary.answered}</strong><span>${noun}</span></div>
          <div class="session-end-stat is-ok"><strong>${summary.correct}</strong><span>${summary.correct === 1 ? 'acerto' : 'acertos'} · ${summary.accuracy}%</span></div>
          <div class="session-end-stat is-bad"><strong>${summary.wrong}</strong><span>${summary.wrong === 1 ? 'erro' : 'erros'}</span></div>
          <div class="session-end-stat is-xp"><strong>+${xp}</strong><span>XP</span></div>
        </div>
        ${errorsBlock}
        <div class="session-end-actions">
          ${primary}
          ${redoHint}
          <div class="session-end-secondary">
            ${pending ? `<button type="button" data-session-action="generate">${icon('auto_awesome')}Gerar questões novas</button>` : ''}
            ${goalReached ? `<button type="button" data-session-action="close">${icon('play_arrow')}Continuar estudando</button>` : ''}
            <button type="button" data-session-action="home">${icon('today')}Voltar para Hoje</button>
          </div>
        </div>
      </div>`;
  }

  function close({ restoreFocus = true } = {}) {
    const overlay = doc.getElementById('sessionEndOverlay');
    if (!overlay) return;
    overlay.remove();
    doc.removeEventListener('keydown', onKey, true);
    openMode = '';
    if (restoreFocus && lastFocus && doc.contains(lastFocus)) { try { lastFocus.focus({ preventScroll: true }); } catch (error) {} }
    lastFocus = null;
  }
  function onKey(event) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
  }

  function runAction(action) {
    const mode = openMode || 'quiz';
    if (action === 'close') { close(); return; }
    if (action === 'generate') {
      // Fecha esta tela antes: os atalhos de gerar abrem janelas que ficariam
      // atrás dela. A sessão continua guardada (no Quiz, "Concluir" reabre).
      close({ restoreFocus: false });
      if (typeof root.openQuickGenerateMenu === 'function') root.openQuickGenerateMenu(mode === 'fc' ? 'fc' : 'qz');
      return;
    }
    const pendingIds = current(mode).pendingIds;
    close({ restoreFocus: false });
    reset();
    if (action === 'redo') {
      if (mode === 'fc') {
        if (typeof setSrsQueueFilter === 'function') setSrsQueueFilter('mistakes');
      } else if (typeof redoQuizSessionMistakes === 'function') {
        redoQuizSessionMistakes(pendingIds);
      }
    } else if (action === 'home') {
      if (typeof navigateTab === 'function') navigateTab('home');
    }
  }

  function open(mode) {
    const wanted = modeOf(mode);
    if (!hasAnswers(wanted)) return false;
    close({ restoreFocus: false });
    hideGoalChip();
    lastFocus = doc.activeElement;
    openMode = wanted;
    session.autoShownAt[wanted] = current(wanted).answered;
    const overlay = doc.createElement('div');
    overlay.id = 'sessionEndOverlay';
    overlay.className = 'session-end-overlay';
    overlay.innerHTML = render(wanted);
    overlay.addEventListener('click', event => {
      const button = event.target.closest('[data-session-action]');
      if (button) { runAction(button.dataset.sessionAction); return; }
      if (event.target === overlay) close();
    });
    doc.body.appendChild(overlay);
    doc.addEventListener('keydown', onKey, true);
    overlay.querySelector('.session-end-primary')?.focus({ preventScroll: true });
    // O XP da última resposta é confirmado pela nuvem um instante depois.
    setTimeout(() => {
      const live = doc.getElementById('sessionEndOverlay');
      if (live && openMode === wanted) {
        const focused = doc.activeElement?.dataset?.sessionAction;
        live.innerHTML = render(wanted);
        (focused ? live.querySelector(`[data-session-action="${focused}"]`) : null)?.focus({ preventScroll: true });
      }
    }, 1500);
    return true;
  }

  // Fim da fila do flashcard: abre sozinha, uma vez para cada leva de respostas.
  function autoOpen(mode) {
    const wanted = modeOf(mode);
    const answered = current(wanted).answered;
    if (!answered || answered <= (session.autoShownAt[wanted] || 0) || doc.getElementById('sessionEndOverlay')) return false;
    session.autoShownAt[wanted] = answered;
    setTimeout(() => { if (!doc.getElementById('sessionEndOverlay')) open(wanted); }, 350);
    return true;
  }

  // Sair da aba (ou o app recarregar para atualizar) leva a sessão para a nuvem já.
  root.addEventListener?.('pagehide', flushCloud);
  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'hidden') flushCloud(); });

  root.StudySessionSummary = { ...api, record, reset, open, autoOpen, close, hasAnswers, current, renderHomeCard, goalStatus: progress };
  try { renderHomeCard(); } catch (error) { /* o Hoje ainda não foi desenhado */ }
})(typeof window !== 'undefined' ? window : null);
