// Botão "Gerar questões" do Estudar (Quiz e Flashcards).
// Antes, gerar ficava escondido em ⋮ Opções › Material. Este botão abre um
// menu curto com atalhos que já sabem a aula: mais desta aula, reforçar o que
// errei, aulas sem questões e por temas da prova. Cada atalho pula a janela
// longa de configuração e vai direto para a conferência do texto da aula;
// "Escolher quantidade, estilo e nível" abre a janela completa.
(function (root) {
  'use strict';

  const QUICK_LESSON_COUNT = 10;
  const QUICK_MISTAKE_COUNT = 5;
  const MAX_EMPTY_ROWS = 3;
  const MAX_MISTAKE_STEMS = 8;

  const idOf = material => String(material?.id || material?.name || '');

  // Lógica pura (testada em node): decide o que o menu oferece.
  function buildQuickGenerateOptions({ materials = [], questions = [], focusMaterial = null, findMaterial, isMistake } = {}) {
    const counts = new Map();
    const mistakesByMaterial = new Map();
    const find = typeof findMaterial === 'function' ? findMaterial : () => null;
    const mistake = typeof isMistake === 'function' ? isMistake : () => false;
    let mistakeTotal = 0;
    questions.forEach(question => {
      const material = find(question);
      const key = material ? idOf(material) : '';
      if (key) counts.set(key, (counts.get(key) || 0) + 1);
      if (mistake(question)) {
        mistakeTotal += 1;
        if (key) {
          if (!mistakesByMaterial.has(key)) mistakesByMaterial.set(key, { material, items: [] });
          mistakesByMaterial.get(key).items.push(question);
        }
      }
    });

    const lesson = focusMaterial
      ? { id: idOf(focusMaterial), name: focusMaterial.name || idOf(focusMaterial), subject: focusMaterial.subject || focusMaterial.disciplina || '', count: counts.get(idOf(focusMaterial)) || 0 }
      : null;

    // Reforço: a aula em foco, se tiver erros; senão a aula com mais erros.
    let target = lesson && mistakesByMaterial.get(lesson.id);
    if (!target) {
      target = [...mistakesByMaterial.values()].sort((a, b) => b.items.length - a.items.length)[0] || null;
    }
    const mistakes = {
      total: mistakeTotal,
      material: target ? { id: idOf(target.material), name: target.material.name || idOf(target.material), subject: target.material.subject || target.material.disciplina || '' } : null,
      count: target ? target.items.length : 0,
      stems: target ? target.items.map(questionStem).filter(Boolean).slice(0, MAX_MISTAKE_STEMS) : []
    };

    const empty = materials
      .filter(material => material && material.materialType !== 'questions_only' && !counts.get(idOf(material)))
      .map(material => ({ id: idOf(material), name: material.name || idOf(material), subject: material.subject || material.disciplina || '' }));

    return { lesson, mistakes, empty };
  }

  function questionStem(question) {
    const raw = String(question?.question || question?.pergunta || question?.flashcard?.front || '').replace(/\s+/g, ' ').trim();
    return raw.length > 180 ? `${raw.slice(0, 177)}…` : raw;
  }

  function mistakeInstructions(stems) {
    const list = stems.map((stem, index) => `${index + 1}) ${stem}`).join(' ');
    return `Reforço do Caderno de Erros: o aluno errou as questões abaixo. Crie questões NOVAS que treinem os mesmos conceitos por outro ângulo (outra pergunta, outro achado ou comparação), sem repetir estes enunciados. ${list}`;
  }

  const api = { buildQuickGenerateOptions, mistakeInstructions, questionStem, QUICK_LESSON_COUNT, QUICK_MISTAKE_COUNT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (!root || typeof root.document === 'undefined') return;
  root.QuickGenerate = api;

  // ===== Tela =====
  const doc = root.document;
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const icon = name => `<span class="material-symbol-font" aria-hidden="true">${name}</span>`;
  let openState = null;

  // O app.js é script clássico: funções e variáveis de topo (var, let e const)
  // ficam visíveis por nome para este arquivo. Lê com typeof para não quebrar
  // se o app ainda não carregou.
  /* global currentStudySubject, chatDriveMaterials, sharedQuestionsBank, normalizeStudyComparisonText,
     findStudyMaterialForQuestion, currentFlashcardItem, getMaterialsForSubject, isSameCurriculumSubject,
     isInMistakeNotebook, mtLongTaskBusy, openMaterialTextValidationModal, openStudyAiSearch, openGenerateStudyModal */
  const app = {
    currentStudySubject: () => (typeof currentStudySubject !== 'undefined' ? currentStudySubject : ''),
    chatDriveMaterials: () => (typeof chatDriveMaterials !== 'undefined' ? chatDriveMaterials : []),
    sharedQuestionsBank: () => (typeof sharedQuestionsBank !== 'undefined' ? sharedQuestionsBank : []),
    normalizeStudyComparisonText: () => (typeof normalizeStudyComparisonText === 'function' ? normalizeStudyComparisonText : value => String(value || '').toLowerCase().trim()),
    findStudyMaterialForQuestion: () => (typeof findStudyMaterialForQuestion === 'function' ? findStudyMaterialForQuestion : null),
    currentFlashcardItem: () => (typeof currentFlashcardItem === 'function' ? currentFlashcardItem : null),
    getMaterialsForSubject: () => (typeof getMaterialsForSubject === 'function' ? getMaterialsForSubject : null),
    isSameCurriculumSubject: () => (typeof isSameCurriculumSubject === 'function' ? isSameCurriculumSubject : (a, b) => a === b),
    isInMistakeNotebook: () => (typeof isInMistakeNotebook === 'function' ? isInMistakeNotebook : null),
    mtLongTaskBusy: () => (typeof mtLongTaskBusy === 'function' ? mtLongTaskBusy : null),
    openMaterialTextValidationModal: () => (typeof openMaterialTextValidationModal === 'function' ? openMaterialTextValidationModal : null),
    openStudyAiSearch: () => (typeof openStudyAiSearch === 'function' ? openStudyAiSearch : null),
    openGenerateStudyModal: () => (typeof openGenerateStudyModal === 'function' ? openGenerateStudyModal : null)
  };
  function read(name, fallback) {
    const value = app[name] ? app[name]() : undefined;
    return value == null ? fallback : value;
  }

  function currentSubject() { return read('currentStudySubject', '') || ''; }

  function findMaterialByName(name) {
    if (!name || name === 'all') return null;
    const normalize = read('normalizeStudyComparisonText', value => String(value || '').toLowerCase().trim());
    const key = normalize(name);
    return (read('chatDriveMaterials', []) || []).find(material =>
      [material?.name, material?.id, material?.originalFileName].some(value => value && normalize(value) === key)) || null;
  }

  // Aula em foco: a escolhida no seletor; senão a da questão na tela.
  function focusMaterial(tab) {
    const select = doc.getElementById(tab === 'fc' ? 'fcTargetSlideSelect' : 'quizTargetSlideSelect');
    const chosen = findMaterialByName(select?.value);
    if (chosen) return chosen;
    const find = read('findStudyMaterialForQuestion');
    if (typeof find !== 'function') return null;
    let question = null;
    if (tab === 'fc') {
      const current = read('currentFlashcardItem');
      try { question = typeof current === 'function' ? current() : null; } catch (error) { question = null; }
    } else {
      const box = doc.querySelector('#quizDeck .quiz-box.is-carousel-active') || doc.querySelector('#quizDeck .quiz-box');
      const id = box?.id?.startsWith('quizBox_') ? box.id.slice('quizBox_'.length) : '';
      question = id ? (read('sharedQuestionsBank', []) || []).find(item => String(item?.id) === id) : null;
    }
    return question ? find(question) : null;
  }

  function contextFor(tab) {
    const subject = currentSubject();
    const getMaterials = read('getMaterialsForSubject');
    const materials = subject && typeof getMaterials === 'function' ? getMaterials(subject) : [];
    const sameSubject = read('isSameCurriculumSubject', (a, b) => a === b);
    const bank = read('sharedQuestionsBank', []) || [];
    const originals = new Set(bank.map(item => item?.id).filter(Boolean));
    const questions = bank.filter(question => question && !(question.reinforcementOf && originals.has(question.reinforcementOf)) &&
      (!subject || sameSubject(question.subject || question.disciplina, subject)));
    const focus = focusMaterial(tab);
    const options = buildQuickGenerateOptions({
      materials,
      questions,
      focusMaterial: focus,
      findMaterial: read('findStudyMaterialForQuestion'),
      isMistake: read('isInMistakeNotebook')
    });
    return { subject, options };
  }

  // Conceito por conceito é o modo de geração: com mapa salvo da aula, vira uma
  // rodada nova sem pagar o mapa de novo.
  const defaults = () => ({ examStyle: 'bloom', difficulty: 'balanced', generationMode: 'concepts', customInstructions: '' });

  function busy() {
    const check = read('mtLongTaskBusy');
    return typeof check === 'function' && check();
  }

  function startQuick(material, subject, count, extra = {}) {
    closeQuickGenerateMenu();
    if (busy()) return;
    const open = read('openMaterialTextValidationModal');
    if (typeof open !== 'function') return;
    open(material.name, material.subject || subject, count, { ...defaults(), ...extra });
  }

  function renderMenu(tab) {
    const { subject, options } = contextFor(tab);
    const { lesson, mistakes, empty } = options;
    const rows = [];
    if (!subject) {
      rows.push(`<p class="quick-gen-hint">Escolha uma disciplina no seletor acima para gerar questões das aulas dela.</p>`);
    }
    if (lesson) {
      rows.push(row('lesson', 'add', '', 'Mais desta aula', `${esc(lesson.name)} · ${lesson.count ? `${lesson.count} questões hoje; rodada nova por conceito, com mais peso no que você errou` : 'ainda sem questões; a IA monta o mapa da aula'}`, 'quick'));
    } else if (subject) {
      rows.push(row('subject', 'add', '', 'Mais desta disciplina', `${esc(subject)} · escolha a quantidade na próxima tela`));
    }
    if (subject) {
      rows.push(mistakes.material
        ? row('mistakes', 'replay', 'bad', 'Reforçar o que errei', `Questões novas dos conceitos que você errou (${mistakes.count === 1 ? '1 erro' : `${mistakes.count} erros`}) em ${esc(mistakes.material.name)}`)
        : row('', 'replay', 'bad', 'Reforçar o que errei', 'Seu Caderno de Erros desta disciplina está vazio', '', true));
    }
    empty.slice(0, MAX_EMPTY_ROWS).forEach((material, index) => {
      rows.push(row(`empty:${index}`, 'bolt', 'warn', index === 0 ? `Aula sem questões${empty.length > 1 ? ` (${empty.length})` : ''}` : '', `${esc(material.name)} · gerar conceito por conceito`, '', false, index > 0));
    });
    if (empty.length > MAX_EMPTY_ROWS) {
      rows.push(`<p class="quick-gen-more">e mais ${empty.length - MAX_EMPTY_ROWS} aula(s) sem questões em Matérias</p>`);
    }
    rows.push(row('topics', 'search', '', 'Por temas da prova', 'Cole a lista de temas e a IA acha as aulas'));
    openState = { tab, subject, options };
    return `<div class="quick-gen-title">${icon('auto_awesome')}Gerar questões novas<small>valem para Quiz e Flashcards</small></div>
      <div class="quick-gen-rows" role="menu">${rows.join('')}</div>
      <div class="quick-gen-foot"><button type="button" class="quick-gen-adjust" data-quick-action="adjust">${icon('tune')}Escolher quantidade, estilo e nível${icon('chevron_right')}</button></div>`;
  }

  function row(action, iconName, tone, title, detail, badge = '', disabled = false, compact = false) {
    return `<button type="button" role="menuitem" class="quick-gen-row${compact ? ' is-compact' : ''}"${action ? ` data-quick-action="${action}"` : ''}${disabled ? ' disabled' : ''}>
      <span class="quick-gen-ico${tone ? ` is-${tone}` : ''}">${compact ? '' : icon(iconName)}</span>
      <span class="quick-gen-txt">${title ? `<b>${title}</b>` : ''}<small>${detail}</small></span>
      ${badge === 'quick' ? '<span class="quick-gen-badge">direto</span>' : ''}
    </button>`;
  }

  function runAction(action) {
    if (!openState) return;
    const { subject, options, tab } = openState;
    if (action === 'lesson' && options.lesson) return startQuick(options.lesson, subject, QUICK_LESSON_COUNT);
    if (action === 'mistakes' && options.mistakes.material) {
      return startQuick(options.mistakes.material, subject, QUICK_MISTAKE_COUNT, { conceptOnlyMistakes: true, customInstructions: mistakeInstructions(options.mistakes.stems) });
    }
    if (action.startsWith('empty:')) {
      const material = options.empty[Number(action.slice(6))];
      if (material) return startQuick(material, subject, QUICK_LESSON_COUNT);
    }
    closeQuickGenerateMenu();
    if (action === 'topics') { const open = read('openStudyAiSearch'); if (typeof open === 'function') open(); return; }
    const openModal = read('openGenerateStudyModal');
    if (typeof openModal !== 'function') return;
    if (action === 'subject') return openModal('', subject);
    if (action === 'adjust') {
      const lesson = options.lesson;
      return openModal(lesson ? lesson.name : '', (lesson && lesson.subject) || subject);
    }
    void tab;
  }

  function closeQuickGenerateMenu() {
    doc.querySelectorAll('.quick-gen-menu, .quick-gen-backdrop').forEach(node => node.remove());
    doc.querySelectorAll('.quick-gen-btn[aria-expanded="true"]').forEach(button => button.setAttribute('aria-expanded', 'false'));
    doc.removeEventListener('keydown', onKey, true);
    doc.removeEventListener('pointerdown', onOutside, true);
    openState = null;
  }

  function onKey(event) { if (event.key === 'Escape') closeQuickGenerateMenu(); }
  function onOutside(event) {
    if (event.target.closest('.quick-gen-menu') || event.target.closest('.quick-gen-btn')) return;
    closeQuickGenerateMenu();
  }

  function openQuickGenerateMenu(tab, event) {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    // No modo foco do flashcard a barra fica escondida: o menu sai do botão ⋯.
    const focusButton = tab === 'fc' && doc.documentElement.classList.contains('fc-focus') ? doc.querySelector('[data-focus-menu-button]') : null;
    const trigger = (event && event.currentTarget && event.currentTarget.nodeType === 1 ? event.currentTarget : null) || focusButton || doc.getElementById(tab === 'fc' ? 'fcQuickGenerateBtn' : 'qzQuickGenerateBtn');
    const wasOpen = Boolean(openState) && openState.tab === tab;
    closeQuickGenerateMenu();
    if (wasOpen) return;
    if (typeof root.closeStudyMoreOptions === 'function') root.closeStudyMoreOptions();
    const phone = root.innerWidth <= 768;
    const menu = doc.createElement('div');
    menu.className = `quick-gen-menu${phone ? ' is-sheet' : ''}`;
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', 'Gerar questões novas');
    menu.innerHTML = `${phone ? '<div class="quick-gen-grab" aria-hidden="true"></div>' : ''}${renderMenu(tab)}`;
    menu.addEventListener('click', clickEvent => {
      const button = clickEvent.target.closest('[data-quick-action]');
      if (button && !button.disabled) runAction(button.dataset.quickAction);
    });
    if (phone) {
      const backdrop = doc.createElement('div');
      backdrop.className = 'quick-gen-backdrop';
      backdrop.addEventListener('click', closeQuickGenerateMenu);
      doc.body.appendChild(backdrop);
    }
    doc.body.appendChild(menu);
    const rect = trigger && trigger.getBoundingClientRect();
    if (!phone && rect && rect.width) {
      const width = menu.offsetWidth;
      const left = Math.max(12, Math.min(rect.right - width, root.innerWidth - width - 12));
      const below = rect.bottom + 8;
      const top = below + menu.offsetHeight <= root.innerHeight - 8 ? below : Math.max(8, rect.top - menu.offsetHeight - 8);
      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;
    } else if (!phone) {
      // Aberto pelo menu ⋯ do modo foco, onde o botão da barra fica escondido.
      menu.style.left = `${Math.max(12, (root.innerWidth - menu.offsetWidth) / 2)}px`;
      menu.style.top = `${Math.max(12, Math.min(72, root.innerHeight - menu.offsetHeight - 12))}px`;
    }
    trigger?.setAttribute('aria-expanded', 'true');
    doc.addEventListener('keydown', onKey, true);
    doc.addEventListener('pointerdown', onOutside, true);
    menu.querySelector('[data-quick-action]')?.focus({ preventScroll: true });
  }

  root.openQuickGenerateMenu = openQuickGenerateMenu;
  root.closeQuickGenerateMenu = closeQuickGenerateMenu;
  root.addEventListener?.('resize', () => { if (openState) closeQuickGenerateMenu(); });
})(typeof window !== 'undefined' ? window : globalThis);
