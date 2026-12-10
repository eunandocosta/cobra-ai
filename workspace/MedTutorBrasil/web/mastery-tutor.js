// Tutor por ponto (Fernando, 2026-12-10, estudo "Do zero ao domínio").
// O app guarda o estado de cada ponto da aula para cada aluno e decide o que
// ainda rende: sobe de degrau com 2 acertos seguidos em questões diferentes,
// desce com 2 erros seguidos, volta em 1, 3, 7, 16 e 35 dias e só dá o ponto
// como dominado com acerto no degrau mais alto, em 3 dias diferentes, o último
// depois de 7 dias ou mais. Regras puras: sem tela, sem rede, testadas no Node.
(function attachMedTutorMastery(root, factory) {
  const rules = factory();
  if (typeof module === 'object' && module.exports) module.exports = rules;
  if (root) root.MedTutorMastery = rules;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createMedTutorMastery() {
  // Degraus que as questões do Conceito por conceito já trazem (conceptStep).
  const STEP_NAMES = { 1: 'Reconhecer', 2: 'Explicar', 3: 'Aplicar', 4: 'Diferenciar' };
  const MAX_STEP = 4;
  // Acertos seguidos, em questões diferentes, para fechar um degrau no mesmo dia.
  const RUN_TO_CLIMB = 2;
  // Erros seguidos para descer um degrau.
  const MISSES_TO_DROP = 2;
  // Depois de 3 acertos no dia o ponto não rende mais (Rawson e Dunlosky, 2011).
  const DAILY_CORRECT_CAP = 3;
  // Dias até a próxima volta, a cada degrau fechado ou revisão acertada.
  const REVIEW_DAYS = [1, 3, 7, 16, 35];
  // Depois de dominado, o ponto só volta para manutenção.
  const MAINTENANCE_DAYS = [30, 60, 120];
  const MASTERY_DISTINCT_DAYS = 3;
  const MASTERY_LAST_GAP_DAYS = 7;
  // Modo prova: com a prova em menos de 7 dias as voltas encurtam para 30% do
  // tempo que falta. Com a prova em até 2 dias a volta é no mesmo dia, 30 min
  // depois, e o teto do dia sobe, porque não há outra noite para esperar.
  const EXAM_WINDOW_DAYS = 7;
  const EXAM_SPRINT_DAYS = 2;
  const EXAM_GAP_SHARE = 0.3;
  const EXAM_SPRINT_GAP_MINUTES = 30;
  const EXAM_SPRINT_DAILY_CAP = 6;
  const STATUS_LABELS = { todo: 'falta', seen: 'visto', rising: 'em subida', firm: 'firme', mastered: 'dominado' };

  function dayKey(value) {
    const date = value instanceof Date ? value : new Date(value || Date.now());
    const safe = Number.isNaN(date.getTime()) ? new Date() : date;
    return `${safe.getFullYear()}-${String(safe.getMonth() + 1).padStart(2, '0')}-${String(safe.getDate()).padStart(2, '0')}`;
  }
  function dayNumber(key) {
    const [year, month, day] = String(key || '').split('-').map(Number);
    if (!year || !month || !day) return NaN;
    return Math.round(Date.UTC(year, month - 1, day) / 86400000);
  }
  function addDays(key, days) {
    const date = new Date(dayNumber(key) * 86400000);
    date.setUTCDate(date.getUTCDate() + days);
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
  }
  function daysBetween(fromKey, toKey) {
    const gap = dayNumber(toKey) - dayNumber(fromKey);
    return Number.isFinite(gap) ? gap : 0;
  }
  function clampStep(step) {
    const value = Math.round(Number(step) || 1);
    return Math.max(1, Math.min(MAX_STEP, value));
  }

  function examInfo(examDay, now) {
    const daysLeft = examDay ? daysBetween(dayKey(now), String(examDay)) : NaN;
    const active = Number.isFinite(daysLeft) && daysLeft >= 0 && daysLeft < EXAM_WINDOW_DAYS;
    return { active, daysLeft: active ? daysLeft : null, sprint: active && daysLeft <= EXAM_SPRINT_DAYS };
  }
  function dailyCap(exam) {
    return exam && exam.sprint ? EXAM_SPRINT_DAILY_CAP : DAILY_CORRECT_CAP;
  }

  // Lembrar sem pista: com event.needFree, firme e dominado só são dados depois
  // de pelo menos um acerto sem alternativas na frente (flashcard). Enquanto ele
  // não vem, o ponto fica "pronto" e o primeiro acerto sem pista entrega o estado.
  function settleFree(point, today, needFree) {
    if (needFree && !(point.free > 0)) return '';
    let change = '';
    if (point.firmReady && !point.firm) { point.firm = true; change = 'firm'; }
    if (point.masterReady && !point.mastered) {
      point.mastered = true;
      point.firm = true;
      point.due = addDays(today, MAINTENANCE_DAYS[0]);
      point.dueAt = '';
      point.level = 1;
      change = 'mastered';
    }
    point.firmReady = false;
    point.masterReady = false;
    return change;
  }

  function emptyPoint() {
    return { step: 0, runs: {}, lastQ: '', misses: 0, day: '', today: 0, days: [], level: 0, due: '', topDay: '', firm: false, mastered: false, attempts: 0, correct: 0, updatedAt: '' };
  }
  function normalizePoint(point) {
    const base = emptyPoint();
    if (!point || typeof point !== 'object') return base;
    return {
      ...base,
      ...point,
      runs: point.runs && typeof point.runs === 'object' ? { ...point.runs } : {},
      days: Array.isArray(point.days) ? point.days.slice(-6) : []
    };
  }

  /**
   * Uma resposta que vale (não é treino, não foi rápida demais).
   * event: { correct, step, maxStep, questionId, at, hinted, runNeeded }
   * Devolve { point, change } onde change diz o que mudou para a tela avisar:
   * 'climbed', 'dropped', 'firm', 'mastered', 'capped', 'lost' ou ''.
   */
  function applyAnswer(current, event = {}) {
    const point = normalizePoint(current);
    if (event.hinted) return { point, change: '' };
    const today = dayKey(event.at);
    const step = clampStep(event.step);
    const maxStep = clampStep(event.maxStep || step);
    const questionId = String(event.questionId || '');
    if (point.day !== today) { point.day = today; point.today = 0; }
    const nowMs = new Date(event.at || Date.now()).getTime();
    const exam = examInfo(event.examDay, event.at);
    const cap = dailyCap(exam);
    const wasDue = Boolean(point.due) && today >= point.due && !(point.dueAt && new Date(point.dueAt).getTime() > nowMs);
    point.attempts += 1;
    point.updatedAt = new Date(event.at || Date.now()).toISOString();

    if (!event.correct) {
      point.misses += 1;
      point.runs[step] = 0;
      point.lastQ = '';
      let change = '';
      // Errar a revisão agendada, ou errar duas seguidas, desce um degrau e a
      // volta fica para amanhã. Ponto dominado deixa de ser.
      if (wasDue || point.misses >= MISSES_TO_DROP) {
        const before = point.step;
        // Só desce quando o erro foi em degrau que o ponto já tinha fechado.
        if (step <= point.step) point.step = Math.max(0, point.step - 1);
        if (point.step < maxStep) point.topDay = '';
        point.level = 0;
        point.due = addDays(today, REVIEW_DAYS[0]);
        point.dueAt = '';
        if (exam.sprint) { point.due = today; point.dueAt = new Date(nowMs + EXAM_SPRINT_GAP_MINUTES * 60000).toISOString(); }
        point.misses = 0;
        // 'stuck': errou duas seguidas num degrau que ainda não tinha fechado.
        change = point.mastered ? 'lost' : before > point.step ? 'dropped' : 'stuck';
        point.mastered = false;
        point.firm = false;
        point.firmReady = false;
        point.masterReady = false;
      }
      return { point, change };
    }

    point.misses = 0;
    const needFree = event.needFree === true;
    // Acerto sem pista vale como prova de lembrança mesmo acima do teto do dia.
    if (event.free) point.free = (Number(point.free) || 0) + 1;
    // Teto do dia: acerto a mais no mesmo dia vale pouco, então não conta.
    if (point.today >= cap) return { point, change: settleFree(point, today, needFree) || 'capped' };
    // A mesma questão repetida no mesmo dia treina a lembrança daquela frase: só
    // conta uma vez. Em outro dia ela vale, porque aí já é lembrar depois de um intervalo.
    const repeated = Boolean(questionId) && questionId === point.lastQ && point.lastQDay === today;
    point.correct += 1;
    point.today += 1;
    if (!point.days.includes(today)) point.days = point.days.concat(today).slice(-6);
    if (repeated) return { point, change: settleFree(point, today, needFree) };
    point.lastQ = questionId;
    point.lastQDay = today;
    point.runs[step] = (point.runs[step] || 0) + 1;

    const previousDay = point.days.length > 1 ? point.days[point.days.length - 2] : '';
    let change = '';
    // Ponto com uma questão só (os "pontos da aula" de hoje) fecha com 1 acerto.
    const runNeeded = Math.max(1, Number(event.runNeeded) || RUN_TO_CLIMB);
    const closesStep = point.runs[step] >= runNeeded || wasDue;
    if (closesStep) {
      const climbed = step > point.step;
      if (climbed) point.step = step;
      if (point.step >= maxStep && step >= maxStep && !point.topDay) { point.topDay = today; point.topAt = new Date(nowMs).toISOString(); }
      point.runs[step] = 0;
      const ladder = point.mastered ? MAINTENANCE_DAYS : REVIEW_DAYS;
      const index = Math.min(point.level, ladder.length - 1);
      point.due = addDays(today, ladder[index]);
      point.dueAt = '';
      if (exam.sprint) {
        point.due = today;
        point.dueAt = new Date(nowMs + EXAM_SPRINT_GAP_MINUTES * 60000).toISOString();
      } else if (exam.active && !point.mastered) {
        point.due = addDays(today, Math.max(1, Math.min(ladder[index], Math.round(exam.daysLeft * EXAM_GAP_SHARE))));
      }
      point.level = Math.min(point.level + 1, ladder.length);
      if (climbed) change = 'climbed';
    }
    // Só conta para firme e dominado o acerto no degrau mais alto do ponto.
    const atTop = point.step >= maxStep && step >= maxStep;
    // Firme: degrau mais alto e acerto em questão nova depois de uma noite.
    // Na reta final (prova em até 2 dias) vale o acerto 30 min depois, sem esperar a noite.
    const sprintGapDone = exam.sprint && point.topAt && nowMs - new Date(point.topAt).getTime() >= EXAM_SPRINT_GAP_MINUTES * 60000;
    if (atTop && !point.firm && point.topDay && (today > point.topDay || sprintGapDone)) point.firmReady = true;
    // Dominado: degrau mais alto, 3 dias diferentes, o último 7 dias ou mais depois do anterior.
    if (atTop && !point.mastered && point.days.length >= MASTERY_DISTINCT_DAYS
      && previousDay && daysBetween(previousDay, today) >= MASTERY_LAST_GAP_DAYS) point.masterReady = true;
    const waitingFree = (point.firmReady && !point.firm) || (point.masterReady && !point.mastered);
    const settled = settleFree(point, today, needFree);
    if (settled) change = settled;
    // Tudo certo para firme ou dominado, falta só lembrar sem pista.
    else if (waitingFree && !change) change = 'needfree';
    if (!change && point.today >= cap) change = 'capped';
    return { point, change };
  }

  function pointStatus(point) {
    if (!point || !point.attempts) return 'todo';
    if (point.mastered) return 'mastered';
    if (point.firm) return 'firm';
    if (point.correct > 0) return 'rising';
    return 'seen';
  }

  // O ponto ainda rende hoje? Não rende se bateu o teto do dia ou se a volta
  // dele está marcada para depois.
  function isDueToday(point, now, options) {
    const today = dayKey(now);
    if (!point || !point.attempts) return true;
    if (point.day === today && point.today >= dailyCap(examInfo(options && options.examDay, now))) return false;
    if (point.due && point.due > today) return false;
    // Volta marcada para daqui a pouco, no mesmo dia (reta final).
    if (point.dueAt && point.due === today && new Date(point.dueAt).getTime() > new Date(now || Date.now()).getTime()) return false;
    return true;
  }
  // Quando o ponto volta: dia e, na reta final, a hora.
  function pointBack(point, now, options) {
    const today = dayKey(now);
    if (point.due && point.due > today) return { day: point.due, at: '' };
    const capped = point.day === today && point.today >= dailyCap(examInfo(options && options.examDay, now));
    if (!capped && point.dueAt && point.due === today) return { day: today, at: point.dueAt };
    return { day: addDays(today, 1), at: '' };
  }

  /**
   * Resumo de uma aula. keys = [{ key, maxStep }] de todos os pontos da aula;
   * points = estado guardado por chave.
   */
  function summarize(points, keys, now, options) {
    const exam = examInfo(options && options.examDay, now);
    let nextDueAt = '';
    let needFree = 0;
    const counts = { todo: 0, seen: 0, rising: 0, firm: 0, mastered: 0 };
    const dueKeys = [];
    let nextDue = '';
    let started = 0;
    (keys || []).forEach(entry => {
      const point = points ? points[entry.key] : null;
      counts[pointStatus(point)] += 1;
      if (point && point.attempts) started += 1;
      if (point && ((point.firmReady && !point.firm) || (point.masterReady && !point.mastered))) needFree += 1;
      if (isDueToday(point, now, options)) dueKeys.push(entry.key);
      else {
        const back = pointBack(point, now, options);
        if (!nextDue || back.day < nextDue) nextDue = back.day;
        if (back.at && (!nextDueAt || back.at < nextDueAt)) nextDueAt = back.at;
      }
    });
    const total = (keys || []).length;
    return {
      total,
      started,
      counts,
      // Pontos prontos para firme ou dominado que só esperam um acerto sem pista.
      needFree,
      dueKeys,
      nextDue,
      // Hora da volta mais próxima, quando ela é ainda hoje (reta final).
      nextDueAt: nextDueAt && nextDue === dayKey(now) ? nextDueAt : '',
      exam,
      // Em dia: a aula já começou e nenhum ponto rende mais hoje.
      upToDate: total > 0 && started > 0 && dueKeys.length === 0,
      lessonMastered: total > 0 && counts.mastered >= Math.ceil(total * 0.9)
    };
  }

  /**
   * Fila da próxima rodada. Diz o que fica de fora (volta marcada para depois
   * ou teto do dia), o que volta hoje como revisão (pede questão inédita) e o
   * degrau já fechado de cada ponto, para a rodada pedir o degrau seguinte.
   */
  function roundQueue(points, keys, now, options) {
    const wait = [];
    const review = [];
    const fresh = [];
    const steps = {};
    let nextDue = '';
    let nextDueAt = '';
    const today = dayKey(now);
    (keys || []).forEach(entry => {
      const point = points ? points[entry.key] : null;
      if (!point || !point.attempts) { fresh.push(entry.key); return; }
      steps[entry.key] = Number(point.step) || 0;
      if (isDueToday(point, now, options)) { review.push(entry.key); return; }
      wait.push(entry.key);
      const back = pointBack(point, now, options);
      if (!nextDue || back.day < nextDue) nextDue = back.day;
      if (back.at && (!nextDueAt || back.at < nextDueAt)) nextDueAt = back.at;
    });
    return { wait, review, fresh, steps, nextDue, nextDueAt: nextDueAt && nextDue === today ? nextDueAt : '' };
  }

  // "amanhã", "12/12" ou, quando a volta é ainda hoje, "às 14:35".
  function formatBack(day, at, now) {
    if (at) {
      const date = new Date(at);
      return `às ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    }
    return formatDay(day, now);
  }
  function formatDay(key, now) {
    const today = dayKey(now);
    const gap = daysBetween(today, key);
    if (gap <= 0) return 'hoje';
    if (gap === 1) return 'amanhã';
    const [, month, day] = String(key).split('-');
    return `${day}/${month}`;
  }

  return {
    STEP_NAMES, MAX_STEP, RUN_TO_CLIMB, MISSES_TO_DROP, DAILY_CORRECT_CAP, REVIEW_DAYS, MAINTENANCE_DAYS,
    MASTERY_DISTINCT_DAYS, MASTERY_LAST_GAP_DAYS, STATUS_LABELS, EXAM_WINDOW_DAYS, EXAM_SPRINT_DAYS, EXAM_SPRINT_GAP_MINUTES, EXAM_SPRINT_DAILY_CAP, examInfo, formatBack,
    dayKey, addDays, daysBetween, emptyPoint, applyAnswer, pointStatus, isDueToday, summarize, roundQueue, formatDay
  };
});
