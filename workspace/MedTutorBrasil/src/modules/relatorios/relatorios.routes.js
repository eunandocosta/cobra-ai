// Roteador Isolado do Domínio Relatórios & Tratados (MedTutor Brasil)
const express = require('../../shared/express');
const router = express.Router();
const { withAccess } = require('../../shared/access.middleware');
const relatoriosController = require('./relatorios.controller');
const revisionController = require('./revision.controller');
const consultaController = require('./consulta.controller');

router.post('/revisao', withAccess((req, res) => revisionController.generate(req, res)));
router.post('/consulta/termos', withAccess((req, res) => consultaController.expand(req, res)));
router.post('/consulta/temas', withAccess((req, res) => consultaController.expandTopics(req, res)));
router.post('/consulta', withAccess((req, res) => consultaController.generate(req, res)));
router.post('/gerar', withAccess((req, res) => relatoriosController.generate(req, res)));
router.get('/:id', withAccess((req, res) => relatoriosController.getById(req, res)));
router.post('/exportar/pdf', withAccess((req, res) => relatoriosController.exportPdf(req, res)));
router.get('/materiais/:materialId', withAccess((req, res) => relatoriosController.getByMaterial(req, res)));

module.exports = router;
