// Controlador HTTP do Domínio Quizzes & Flashcards (MedTutor Brasil)
const { clientErrorMessage } = require('../../shared/http-error');
const quizzesService = require('./quizzes.service');
const { creditExternalConceptItems } = require('./external-evidence');
const { resolveBetaAccess } = require('../../shared/beta-access');
const { loadEvidence, creditQuestion } = require('../evidencias/evidencias.service');
const { getFirebaseAuth, getFirebaseFirestore } = require('../../shared/firebase-admin');
const clinicalCaseQuota = require('./clinical-case-quota');
const clinicalCaseExamples = require('./clinical-case-examples');
const generationJobs = require('./generation-jobs');
const catalogService = require('../banco/catalog.service');

function curatedScopeId(value, prefix = '') {
  const normalized = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 100) || 'sem_nome';
  return `${prefix}${normalized}`;
}

// Papel e faculdade do perfil ficam guardados por alguns minutos para o foguete
// da curadoria não reler o perfil no Firestore a cada clique. Uma mudança de
// papel ou de faculdade leva no máximo esse tempo para valer aqui.
const CURATION_PROFILE_TTL_MS = 2 * 60 * 1000;
const curationProfileCache = new Map();

async function readCurationProfile(uid) {
  const cached = curationProfileCache.get(uid);
  if (cached && cached.expiresAt > Date.now()) return cached.profile;
  const profileSnapshot = await getFirebaseFirestore().collection('users').doc(uid).get();
  if (!profileSnapshot.exists) {
    curationProfileCache.delete(uid);
    return null;
  }
  const data = profileSnapshot.data() || {};
  const profile = { role: data.role, faculdade: data.faculdade };
  if (curationProfileCache.size > 2000) curationProfileCache.clear();
  curationProfileCache.set(uid, { profile, expiresAt: Date.now() + CURATION_PROFILE_TTL_MS });
  return profile;
}

async function getCuratedUserContext(req, requireCurator = false) {
  const token = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
  if (!token) throw Object.assign(new Error('Entre na sua conta para acessar a curadoria.'), { statusCode: 401, code: 'CURATION-AUTH-REQUIRED' });
  const decoded = await getFirebaseAuth().verifyIdToken(token);
  const profile = await readCurationProfile(decoded.uid);
  if (!profile) throw Object.assign(new Error('Perfil de estudante não encontrado.'), { statusCode: 403, code: 'CURATION-PROFILE-MISSING' });
  const role = profile.role === 'admin' ? 'admin' : (profile.role === 'partner' ? 'partner' : 'user');
  if (requireCurator && !['partner', 'admin'].includes(role)) {
    throw Object.assign(new Error('A seleção de questões é restrita a Partner e Administradores.'), { statusCode: 403, code: 'CURATION-ROLE-REQUIRED' });
  }
  const institution = String(profile.faculdade || '').trim();
  if (!institution) throw Object.assign(new Error('Informe a faculdade/universidade no perfil antes de usar a curadoria.'), { statusCode: 400, code: 'CURATION-INSTITUTION-MISSING' });
  return { uid: decoded.uid, role, institution, db: getFirebaseFirestore() };
}

function curatedQuestionsRef(context, discipline) {
  const institutionId = curatedScopeId(context.institution);
  const disciplineId = curatedScopeId(discipline, 'disciplina_');
  return context.db.collection('instituicoes').doc(institutionId)
    .collection('disciplinas').doc(disciplineId).collection('questoes_curadas');
}

function serializeCuratedQuestion(question, context, discipline, questionId) {
  const prompt = String(question.question || question.pergunta || question.flashcard?.front || question.front || '').trim();
  const answer = String(question.answer || question.referenceAnswer || question.reference_answer || question.correctAnswer || question.resposta_correta || question.gabarito || question.flashcard?.back || question.back || '').trim();
  const options = Array.isArray(question.quizOptions) ? question.quizOptions
    : (Array.isArray(question.options) ? question.options
      : (Array.isArray(question.alternatives) ? question.alternatives
        : (Array.isArray(question.alternativas) ? question.alternativas : [])));
  const requestedType = ['flashcards', 'quizzes'].includes(question.__curationType) ? question.__curationType : '';
  if (prompt.length < 5 || prompt.length > 5000 || !answer || answer.length > 5000) {
    throw Object.assign(new Error('A questão precisa ter enunciado e resposta válidos.'), { statusCode: 400, code: 'CURATION-QUESTION-INVALID' });
  }
  // Curadoria única: a mesma questão vale para Flashcard e Quiz sempre que
  // tiver o que cada modo precisa (resposta de referência / alternativas),
  // não importa em qual tela foi marcada. O tipo pedido só fica registrado.
  const optionCount = options.filter(option => String(option ?? '').trim()).length;
  const contentTypes = {
    flashcards: Boolean(answer),
    quizzes: question.flashcardOnly !== true && optionCount >= 2
  };
  if (requestedType === 'quizzes' && !contentTypes.quizzes) {
    throw Object.assign(new Error('Este conteúdo não tem alternativas suficientes para entrar na curadoria de Quiz.'), { statusCode: 400, code: 'CURATION-QUIZ-OPTIONS-MISSING' });
  }
  const cleanId = String(questionId || question.id || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!cleanId) throw Object.assign(new Error('Identificador de questão inválido.'), { statusCode: 400, code: 'CURATION-QUESTION-ID-INVALID' });
  return {
    id: cleanId,
    question: prompt,
    answer,
    quizOptions: options.slice(0, 8).map(option => String(option).slice(0, 1000)),
    correctAnswerIndex: Number.isInteger(question.correctAnswerIndex) ? question.correctAnswerIndex
      : (Number.isInteger(question.correctIndex) ? question.correctIndex
        : (Number.isInteger(question.correctOptionIndex) ? question.correctOptionIndex : 0)),
    flashcardOnly: question.flashcardOnly === true,
    flashcard: {
      front: String(question.flashcard?.front || question.flashcardFront || '').trim().slice(0, 5000),
      back: String(question.flashcard?.back || question.flashcardBack || '').trim().slice(0, 5000)
    },
    contentTypes,
    curationType: requestedType || (contentTypes.quizzes ? 'quizzes' : 'flashcards'),
    subject: discipline,
    topic: String(question.topic || '').slice(0, 200),
    slideName: String(question.slideName || question.materialName || '').slice(0, 250),
    difficultyLevel: String(question.difficultyLevel || question.nivel_dificuldade || '').slice(0, 40),
    learningAxis: String(question.learningAxis || question.eixo_aprendizagem || '').slice(0, 40),
    explanation: String(question.explanation || question.justification || question.explicacao || '').slice(0, 5000),
    institutionId: curatedScopeId(context.institution),
    institutionDisplay: context.institution,
    disciplineId: curatedScopeId(discipline, 'disciplina_'),
    createdByUid: context.uid,
    curatedAt: new Date().toISOString()
  };
}

class QuizzesController {
  async listCuratedQuestions(req, res) {
    try {
      const context = await getCuratedUserContext(req);
      const discipline = String(req.query.disciplina || '').trim();
      if (discipline.length < 2 || discipline.length > 200) {
        return res.status(400).json({ error: 'Selecione uma disciplina válida.', code: 'CURATION-DISCIPLINE-INVALID' });
      }
      const snapshot = await curatedQuestionsRef(context, discipline).get();
      const questions = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id, subject: discipline, curated: true }));
      return res.json({ institution: context.institution, discipline, questions });
    } catch (error) {
      const status = error.statusCode || (error.code === 'auth/id-token-expired' || error.code === 'auth/argument-error' ? 401 : 500);
      if (status >= 500) console.error('[Curadoria] Falha ao consultar questões:', error);
      return res.status(status).json({ error: clientErrorMessage(error) || 'Não foi possível consultar a curadoria.', code: error.code || 'CURATION-LOAD-FAILED' });
    }
  }

  async saveCuratedQuestion(req, res) {
    try {
      const context = await getCuratedUserContext(req, true);
      const discipline = String(req.body?.discipline || '').trim();
      if (discipline.length < 2 || discipline.length > 200 || !req.body?.question || typeof req.body.question !== 'object') {
        return res.status(400).json({ error: 'Disciplina ou questão inválida.', code: 'CURATION-PAYLOAD-INVALID' });
      }
      const data = serializeCuratedQuestion(req.body.question, context, discipline, req.body.question.id);
      await curatedQuestionsRef(context, discipline).doc(data.id).set(data, { merge: true });
      return res.json({ success: true, question: { ...data, curated: true } });
    } catch (error) {
      const status = error.statusCode || (String(error.code || '').startsWith('auth/') ? 401 : 500);
      if (status >= 500) console.error('[Curadoria] Falha ao salvar questão:', error);
      return res.status(status).json({ error: clientErrorMessage(error) || 'Não foi possível salvar a questão na curadoria.', code: error.code || 'CURATION-SAVE-FAILED' });
    }
  }

  async deleteCuratedQuestion(req, res) {
    try {
      const context = await getCuratedUserContext(req, true);
      const discipline = String(req.query.disciplina || '').trim();
      const questionId = String(req.params.questionId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
      if (discipline.length < 2 || discipline.length > 200 || !questionId) {
        return res.status(400).json({ error: 'Disciplina ou identificador de questão inválido.', code: 'CURATION-PAYLOAD-INVALID' });
      }
      await curatedQuestionsRef(context, discipline).doc(questionId).delete();
      return res.json({ success: true, id: questionId });
    } catch (error) {
      const status = error.statusCode || (String(error.code || '').startsWith('auth/') ? 401 : 500);
      if (status >= 500) console.error('[Curadoria] Falha ao remover questão:', error);
      return res.status(status).json({ error: clientErrorMessage(error) || 'Não foi possível remover a questão da curadoria.', code: error.code || 'CURATION-DELETE-FAILED' });
    }
  }

  async suggestMaterialNames(req, res) {
    try {
      const access = await resolveBetaAccess(req);
      if (!access.isDeveloper) return res.status(403).json({ error: 'Somente desenvolvedor ou admin pode revisar nomes das aulas.' });
      return res.json(await quizzesService.suggestMaterialNames(req.body || {}));
    } catch (err) {
      console.error('❌ [Nomes das aulas] Falha ao sugerir nomes:', err);
      const status = err.statusCode === 400 || err.statusCode === 413 ? err.statusCode : 502;
      return res.status(status).json({ error: 'Não foi possível sugerir nomes com a IA.', details: clientErrorMessage(err) });
    }
  }

  async sequenceMaterials(req, res) {
    try {
      return res.json(await quizzesService.sequenceMaterials(req.body || {}));
    } catch (err) {
      console.error('❌ [Sequenciamento] Falha ao ordenar as aulas:', err);
      const status = err.statusCode === 400 || err.statusCode === 413 ? err.statusCode : 502;
      return res.status(status).json({ error: 'Não foi possível ordenar as aulas com a IA.', details: clientErrorMessage(err) });
    }
  }

  async recommendStudyGeneration(req, res) {
    try {
      const recommendation = await quizzesService.recommendStudyGeneration(req.body || {});
      return res.json(recommendation);
    } catch (err) {
      console.error('❌ [Quiz Recommendation] Falha na sugestão pedagógica:', err);
      const status = err.statusCode === 400 || err.statusCode === 413 ? err.statusCode : 502;
      return res.status(status).json({ error: 'Não foi possível obter a sugestão pedagógica da IA.', details: clientErrorMessage(err) });
    }
  }

  // Pedidos longos (ENARE avançado no modo flex pode levar minutos) rodam em
  // segundo plano: o aplicativo recebe um número de tarefa e consulta o resultado.
  async generate(req, res) {
    const payload = req.body || {};
    if (payload.asyncJob === true) {
      const uid = req.authenticatedUser?.uid || '';
      const jobId = generationJobs.start(uid, () => this.runGeneration(req));
      return res.status(202).json({ jobId });
    }
    const outcome = await this.runGeneration(req);
    Object.entries(outcome.headers || {}).forEach(([name, value]) => res.set(name, value));
    return res.status(outcome.status).json(outcome.body);
  }

  // Resposta a uma questão do banco compartilhado (conta para ela virar testada).
  async recordBankAnswer(req, res) {
    try {
      const uid = req.authenticatedUser?.uid || '';
      const result = await catalogService.getQuestionBank().recordAnswer(uid, String(req.body?.bankId || ''), { correct: req.body?.correct === true, fast: req.body?.fast === true, choice: String(req.body?.choice || '').slice(0, 300) });
      return res.json(result);
    } catch (error) {
      console.warn('[Banco] Resposta não registrada:', String(error?.message || error).slice(0, 200));
      return res.json({ counted: false });
    }
  }

  // Aviso de problema numa questão do banco (vem do próprio app, sem botão novo).
  async flagBankQuestion(req, res) {
    try {
      const uid = req.authenticatedUser?.uid || '';
      return res.json(await catalogService.getQuestionBank().flag(uid, String(req.body?.bankId || ''), String(req.body?.reason || '')));
    } catch (error) {
      console.warn('[Banco] Aviso não registrado:', String(error?.message || error).slice(0, 200));
      return res.json({ flagged: false });
    }
  }

  // "Essa questão ajudou?" numa questão do banco.
  async rateBankQuestion(req, res) {
    try {
      const uid = req.authenticatedUser?.uid || '';
      const helpful = typeof req.body?.helpful === 'boolean' ? req.body.helpful : null;
      return res.json(await catalogService.getQuestionBank().rate(uid, String(req.body?.bankId || ''), { helpful, reason: String(req.body?.reason || '') }));
    } catch (error) {
      console.warn('[Banco] Avaliação não registrada:', String(error?.message || error).slice(0, 200));
      return res.json({ rated: false });
    }
  }

  async requireBankAdmin(req) {
    const uid = req.authenticatedUser?.uid || '';
    const profile = uid ? await getFirebaseFirestore().collection('users').doc(uid).get() : null;
    if (!profile?.exists || profile.get('role') !== 'admin') {
      const error = new Error('Acesso restrito à administração.');
      error.statusCode = 403;
      throw error;
    }
  }

  async bankPanel(req, res) {
    try {
      await this.requireBankAdmin(req);
      return res.json(await catalogService.getQuestionBank().panel());
    } catch (error) {
      const status = error.statusCode || 500;
      if (status >= 500) console.error('❌ [Banco] Erro no painel:', error);
      return res.status(status).json({ error: status >= 500 ? 'Erro ao montar o painel do banco.' : error.message });
    }
  }

  async bankDecision(req, res) {
    try {
      await this.requireBankAdmin(req);
      return res.json(await catalogService.getQuestionBank().decide(String(req.body?.bankId || ''), String(req.body?.action || '')));
    } catch (error) {
      const status = error.statusCode || 500;
      if (status >= 500) console.error('❌ [Banco] Erro na decisão:', error);
      return res.status(status).json({ error: status >= 500 ? 'Não consegui gravar a decisão.' : error.message });
    }
  }

  generationStatus(req, res) {
    const job = generationJobs.get(req.params.jobId, req.authenticatedUser?.uid || '');
    if (!job) return res.status(404).json({ error: 'Tarefa de geração não encontrada (o servidor pode ter reiniciado).', code: 'QUIZ-JOB-NOT-FOUND', retryable: true });
    if (job.state === 'pending') return res.json({ state: 'pending' });
    return res.json({ state: 'done', status: job.outcome.status, headers: job.outcome.headers || {}, body: job.outcome.body });
  }

  async runGeneration(req) {
    const headers = {};
    try {
      const payload = req.body || {};
      // Validação em bases científicas: só para desenvolvedores (beta) que pedirem.
      if (payload.validateWithEvidence === true) {
        const access = await resolveBetaAccess(req);
        if (access.isDeveloper) {
          try {
            const materialText = String(payload.materialText || payload.material_md || payload.markdownText || payload.text || '');
            const evidence = await loadEvidence({ text: materialText, title: payload.title || payload.materialName || '', subject: payload.subject || payload.disciplina || '' });
            payload.evidenceBlock = evidence.block;
            payload.evidenceArticles = evidence.articles;
          } catch (evidenceError) {
            console.warn('[QuizzesController] Validação em bases científicas indisponível; questões seguem sem ela.', evidenceError?.message);
          }
        }
      }
      const candidates = [
        payload.materialText,
        payload.material_md,
        payload.materialMd,
        payload.conteudo_md,
        payload.conteudoMd,
        payload.markdownText,
        payload.text,
        payload.texto,
        payload.conteudo,
        payload.content,
        payload.corpo,
        payload.body
      ].filter(c => typeof c === 'string' && c.trim().length > 0);
      candidates.sort((a, b) => b.length - a.length);
      const materialText = candidates[0] || '';
      if (typeof materialText !== 'string' || materialText.trim().length < 20) {
        return { status: 400, body: { error: 'Texto de estudo insuficiente para gerar questões.', details: 'Envie materialText, material_md, conteudo_md ou text com ao menos 20 caracteres.' } };
      }
      payload.materialText = materialText;
      // Busca em artigos só no modo conceitos e só com a confirmação do aluno.
      const external = payload.generationMode === 'concepts' && payload.conceptExternalEvidence === true
        ? await quizzesService.prepareExternalConceptEvidence(payload)
        : null;
      // Cota do modelo caro: só pesa no ENARE/ENAMED com nível que inclui avançado.
      const uid = req.authenticatedUser?.uid || '';
      const usesPremium = ['enare', 'enamed'].includes(payload.examStyle) &&
        ['avancado', 'super_dificil', 'balanced', undefined, ''].includes(payload.difficulty);
      const quota = usesPremium ? await clinicalCaseQuota.getQuotaStatus(uid, { getDb: getFirebaseFirestore }) : null;
      payload.allowPremiumModel = !quota || quota.remaining > 0;
      // Casos do Hydrogen já aprovados (desta aula ou da disciplina) servem de
      // exemplo quando o avançado tiver de sair no Flash-Lite.
      const examplesContext = { materialId: payload.materialId, materialText, subject: payload.targetSubject || payload.subject || '' };
      const wantsAdvanced = usesPremium && payload.skipAdvanced !== true;
      if (wantsAdvanced) payload.clinicalCaseExamples = await clinicalCaseExamples.loadExamples(examplesContext, { getDb: getFirebaseFirestore });
      // Banco de questões compartilhado: o "já vi" é de cada aluno.
      payload.__uid = uid;
      const data = await quizzesService.generateQuestions(payload);
      if (quota && data?.premiumQuestionCount) {
        await clinicalCaseQuota.recordPremiumQuestions(uid, data.premiumQuestionCount, { getDb: getFirebaseFirestore });
      }
      if (wantsAdvanced && Array.isArray(data)) {
        const premiumItems = data.filter(item => item?.generatorModel === 'gemini-4-hydrogen');
        if (premiumItems.length) await clinicalCaseExamples.saveExamples(examplesContext, premiumItems, { getDb: getFirebaseFirestore });
      }
      if (quota?.limited) {
        headers['X-Premium-Quota-Limit'] = String(quota.limit);
        headers['X-Premium-Quota-Remaining'] = String(Math.max(0, quota.remaining - (Number(data?.premiumQuestionCount) || 0)));
      }
      let items = Array.isArray(data) ? data : (Array.isArray(data?.questions) ? data.questions : []);
      if (external?.byConcept?.size) items = creditExternalConceptItems(items, external.byConcept);
      const evidenceArticles = Array.isArray(payload.evidenceArticles) ? payload.evidenceArticles : [];
      const responseData = items.map(item => creditQuestion(item, evidenceArticles)).map((item, index) => index === 0 && data?.generationDiagnostics
        ? { ...item, __quizGenerationDiagnostics: data.generationDiagnostics }
        : item);
      return { status: 200, headers, body: responseData };
    } catch (err) {
      console.error("❌ Erro capturado no QuizzesController:", err);
      const status = Number.isInteger(err.statusCode) && err.statusCode >= 400 && err.statusCode < 500
        ? err.statusCode : 500;
      return { status, body: {
        error: status === 422 ? 'As questões geradas não passaram pela validação.' : 'Erro ao gerar questões',
        code: err.code || 'QUIZ-GENERATION-FAILED',
        details: clientErrorMessage(err),
        retryable: err.retryable !== false,
        diagnostics: err.diagnostics || undefined
      } };
    }
  }

  submit(req, res) {
    try {
      const result = quizzesService.submitAnswer(req.body || {});
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: 'Erro ao submeter resposta', details: clientErrorMessage(err) });
    }
  }

  getFlashcards(req, res) {
    // Os cards pertencem ao usuário autenticado e são lidos diretamente do
    // Firestore pelo cliente. O endpoint antigo devolvia silenciosamente uma
    // lista vazia, criando a impressão de que o estudante não tinha cards.
    return res.status(410).json({
      error: 'Endpoint de flashcards descontinuado',
      details: 'Use a sincronização autenticada do banco de questões no cliente.'
    });
  }

  async evaluateFlashcard(req, res) {
    try {
      const { question, referenceAnswer, keyConcepts, studentAnswer, contest } = req.body || {};
      const result = await quizzesService.evaluateFlashcardAnswer({
        question,
        referenceAnswer,
        keyConcepts,
        studentAnswer,
        contest: contest === true
      });
      return res.json({
        ...result,
        evaluation: result
      });
    } catch (err) {
      console.error("❌ Erro ao avaliar resposta do flashcard:", err);
      return res.status(500).json({ error: 'Erro ao avaliar resposta com IA', details: clientErrorMessage(err) });
    }
  }

  async buildConceptMap(req, res) {
    try {
      return res.json(await quizzesService.buildConceptMap(req.body || {}));
    } catch (err) {
      console.error('❌ Erro ao montar mapa de conceitos:', err);
      return res.status(err.statusCode || 500).json({ error: clientErrorMessage(err) || 'Não foi possível montar o mapa da aula.', code: err.code || 'CONCEPT-MAP-FAILED' });
    }
  }

  // Estilo "Como meu professor": uma prova enviada vira um perfil de estilo,
  // guardado por disciplina no app, e não um banco de questões copiadas.
  async buildProfessorStyleProfile(req, res) {
    try {
      return res.json(await quizzesService.buildProfessorStyleProfile(req.body || {}));
    } catch (err) {
      console.error('❌ Erro ao ler o estilo da prova:', err);
      return res.status(err.statusCode || 500).json({ error: clientErrorMessage(err) || 'Não foi possível ler o estilo desta prova.', code: err.code || 'PROFESSOR-STYLE-FAILED' });
    }
  }

  async explainQuestion(req, res) {
    try {
      return res.json(await quizzesService.explainQuestion(req.body || {}));
    } catch (err) {
      console.error('❌ Erro ao explicar questão:', err);
      return res.status(err.statusCode || 500).json({ error: clientErrorMessage(err) || 'Não foi possível explicar a questão agora.' });
    }
  }

  async checkAmbiguity(req, res) {
    try {
      return res.json(await quizzesService.checkSavedQuestionsAmbiguity(req.body || {}));
    } catch (err) {
      console.error('❌ Erro ao conferir duas respostas:', err);
      return res.status(err.statusCode || 500).json({ error: clientErrorMessage(err) || 'Não foi possível conferir as questões agora.' });
    }
  }

  async checkWrittenAnswer(req, res) {
    try {
      return res.json(await quizzesService.checkWrittenAnswer(req.body || {}));
    } catch (err) {
      console.error('❌ Erro ao conferir escrita:', err);
      return res.status(err.statusCode || 500).json({ error: clientErrorMessage(err) || 'Não foi possível conferir agora.' });
    }
  }

  async analyzeMaterial(req, res) {
    try {
      const data = await quizzesService.analyzeMaterial(req.body || {});
      return res.json(data);
    } catch (err) {
      console.error("❌ Erro no QuizzesController ao analisar material:", err);
      return res.status(500).json({ error: 'Erro ao analisar material de estudo', details: clientErrorMessage(err) });
    }
  }

  async generateDerived(req, res) {
    try {
      const result = await quizzesService.generateDerivedQuestion(req.body || {});
      return res.json(result);
    } catch (err) {
      console.error("❌ Erro no QuizzesController ao gerar pergunta derivada:", err);
      const status = err.statusCode || (err.status >= 400 && err.status < 600 ? err.status : 500);
      return res.status(status).json({
        error: err.statusCode === 400 ? err.message : 'Erro ao gerar pergunta derivada',
        details: clientErrorMessage(err)
      });
    }
  }
}

module.exports = new QuizzesController();
