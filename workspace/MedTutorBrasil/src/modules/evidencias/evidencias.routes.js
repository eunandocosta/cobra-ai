// Roteador do domínio Evidências (validação em bases científicas, beta de desenvolvedores)
const express = require('../../shared/express');
const router = express.Router();
const { withAccess } = require('../../shared/access.middleware');
const evidenciasController = require('./evidencias.controller');

router.post('/validar', withAccess((req, res) => evidenciasController.validate(req, res)));

module.exports = router;
