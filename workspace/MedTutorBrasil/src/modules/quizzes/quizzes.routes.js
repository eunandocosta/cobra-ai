// Roteador Isolado do Domínio Quizzes & Flashcards (MedTutor Brasil)
const express = require('../../shared/express');
const router = express.Router();
const { withAccess } = require('../../shared/access.middleware');
const quizzesController = require('./quizzes.controller');
const conceptMapsStore = require('./concept-maps.store');
const tutorAnswersStore = require('./tutor-answers.store');

router.post('/gerar', withAccess((req, res) => quizzesController.generate(req, res)));
router.post('/banco/resposta', withAccess((req, res) => quizzesController.recordBankAnswer(req, res)));
router.post('/banco/aviso', withAccess((req, res) => quizzesController.flagBankQuestion(req, res)));
router.post('/banco/avaliacao', withAccess((req, res) => quizzesController.rateBankQuestion(req, res)));
router.get('/banco/painel', withAccess((req, res) => quizzesController.bankPanel(req, res)));
router.post('/banco/decisao', withAccess((req, res) => quizzesController.bankDecision(req, res)));
router.get('/gerar/tarefa/:jobId', withAccess((req, res) => quizzesController.generationStatus(req, res)));
router.post('/sugerir-nomes', withAccess((req, res) => quizzesController.suggestMaterialNames(req, res)));
router.post('/sequenciar-aulas', withAccess((req, res) => quizzesController.sequenceMaterials(req, res)));
router.post('/recomendacao', withAccess((req, res) => quizzesController.recommendStudyGeneration(req, res)));
router.post('/gerar-derivada', withAccess((req, res) => quizzesController.generateDerived(req, res)));
router.post('/analisar-material', withAccess((req, res) => quizzesController.analyzeMaterial(req, res)));
router.post('/responder', withAccess((req, res) => quizzesController.submit(req, res)));
router.get('/flashcards/:subjectId', withAccess((req, res) => quizzesController.getFlashcards(req, res)));
router.post('/flashcards/revisar', withAccess((req, res) => quizzesController.reviewFlashcard(req, res)));
router.post('/flashcards/corrigir', withAccess((req, res) => quizzesController.evaluateFlashcard(req, res)));
router.post('/perfil-professor', withAccess((req, res) => quizzesController.buildProfessorStyleProfile(req, res)));
router.post('/mapa-conceitos', withAccess((req, res) => quizzesController.buildConceptMap(req, res)));
router.get('/mapas-conceitos', withAccess(conceptMapsStore.listMaps));
router.put('/mapas-conceitos/:mapId', withAccess(conceptMapsStore.putMap));
router.post('/respostas-tutor', withAccess(tutorAnswersStore.postAnswers));
router.get('/respostas-tutor/painel', withAccess(tutorAnswersStore.getSummary));
router.post('/explicar', withAccess((req, res) => quizzesController.explainQuestion(req, res)));
router.post('/conferir-ambiguidade', withAccess((req, res) => quizzesController.checkAmbiguity(req, res)));
router.post('/conferir-escrita', withAccess((req, res) => quizzesController.checkWrittenAnswer(req, res)));
router.get('/curadoria', (req, res) => quizzesController.listCuratedQuestions(req, res));
router.put('/curadoria', (req, res) => quizzesController.saveCuratedQuestion(req, res));
router.delete('/curadoria/:questionId', (req, res) => quizzesController.deleteCuratedQuestion(req, res));

module.exports = router;
