// Roteador de Imagens Médicas & Curadoria Clínica
const express = require('../../shared/express');
const router = express.Router();
const { withAccess } = require('../../shared/access.middleware');
const imagensController = require('./imagens.controller');

router.post('/buscar', withAccess((req, res) => imagensController.search(req, res)));
router.post('/ilustrar', withAccess((req, res) => imagensController.illustrate(req, res)));
router.post('/curar', withAccess((req, res) => imagensController.curate(req, res)));
router.post('/analisar-associacao-visual', withAccess((req, res) => imagensController.analyzeVisualAssociation(req, res)));
router.post('/analisar-associacao-visual-lote', withAccess((req, res) => imagensController.analyzeVisualAssociationBatch(req, res)));
router.post('/tarja-resposta', withAccess((req, res) => imagensController.locateAnswerRevealingRegions(req, res)));
router.post('/analisar-mapeamento-material', withAccess((req, res) => imagensController.analyzeMaterialMapping(req, res)));
router.post('/voto-figura', withAccess((req, res) => imagensController.voteFigure(req, res)));
router.post('/consenso-figura', withAccess((req, res) => imagensController.figureConsensus(req, res)));
router.post('/foto-clinica', withAccess((req, res) => imagensController.clinicalPhoto(req, res)));
router.get('/votos-figura/painel', withAccess((req, res) => imagensController.figureVotesPanel(req, res)));

module.exports = router;
