// Tela de fim de sessão do Estudar (Quiz e Flashcards).
// Antes, a fila terminava só com "Parabéns!" e botões desativados. Agora o fim
// mostra o que aconteceu na sessão (respondidas, acertos, XP, aulas com erro) e
// um botão principal para refazer as erradas na hora.
// A contagem é só da sessão aberta neste aparelho e não dá prêmio nenhum: XP,
// sequência e medalhas continuam vindo da nuvem.
(function (root) {
  'use strict';

  const SESSION_IDLE_MS = 60 * 60 * 1000;
  const MAX_TOPICS = 4;
  const modeOf = source => (source === 'flashcard' || source === 'fc' ? 'fc' : 'quiz');

  // ===== Lógica pura (testada em node) =====
  function createSession(now = Date.now()) {
    return { startedAt: now, lastAt: now, startXp: null, entries: new Map(), autoShownAt: { quiz: 0, fc: 0 } };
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

  function headline(summary) {
    if (!summary.answered) return 'Sessão concluída';
    return summary.wrong === 0 ? 'Sessão concluída sem erros' : 'Sessão concluída';
  }

  const api = { createSession, recordAnswer, summarize, headline, SESSION_IDLE_MS, MAX_TOPICS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (!root || typeof root.document === 'undefined') return;

  // ===== Tela =====
  const doc = root.document;
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const icon = name => `<span class="material-symbol-font" aria-hidden="true">${name}</span>`;
  let session = createSession();
  let openMode = '';
  let lastFocus = null;

  // O app.js é script clássico: as funções e variáveis de topo ficam visíveis
  // por nome. Lê com typeof para não quebrar se o app ainda não carregou.
  /* global sharedQuestionsBank, findStudyMaterialForQuestion, MedTutorGamification, setSrsQueueFilter,
     redoQuizSessionMistakes, navigateTab, syncQuizCarouselFinish */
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
    if (now - session.lastAt > SESSION_IDLE_MS) session = createSession(now);
    if (session.startXp == null) session.startXp = totalXp();
    recordAnswer(session, { id: question.id, mode: source, correct, topic: topicOf(question), subject: question.subject || question.disciplina || '' }, now);
    if (typeof syncQuizCarouselFinish === 'function') { try { syncQuizCarouselFinish(); } catch (error) {} }
  }
  function reset() { session = createSession(); }
  function current(mode) { return summarize(session, mode, { isAnnulled }); }
  function hasAnswers(mode) { return current(mode).answered > 0; }

  function render(mode) {
    const summary = current(mode);
    const xp = session.startXp == null ? 0 : Math.max(0, totalXp() - session.startXp);
    const isFc = summary.mode === 'fc';
    const noun = isFc ? (summary.answered === 1 ? 'flashcard' : 'flashcards') : (summary.answered === 1 ? 'questão' : 'questões');
    const pending = summary.pendingIds.length;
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
      <div class="session-end-card" role="dialog" aria-modal="true" aria-labelledby="sessionEndTitle">
        <button type="button" class="session-end-close" data-session-action="close" aria-label="Fechar e continuar estudando">${icon('close')}</button>
        <p class="session-end-eyebrow">${isFc ? 'Flashcards' : 'Quiz'}</p>
        <h2 id="sessionEndTitle">${esc(headline(summary))}</h2>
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

  root.StudySessionSummary = { ...api, record, reset, open, autoOpen, close, hasAnswers, current };
})(typeof window !== 'undefined' ? window : null);
