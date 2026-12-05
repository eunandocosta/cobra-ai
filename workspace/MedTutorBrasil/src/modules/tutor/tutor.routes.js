// Roteador do chat tutor (MedTutor Brasil)
const express = require('../../shared/express');
const router = express.Router();
const { withAccess } = require('../../shared/access.middleware');
const tutorController = require('./tutor.controller');

router.post('/indexar', withAccess(tutorController.index));
router.post('/consulta', withAccess(tutorController.query));
router.post('/responder', withAccess(tutorController.answer));
router.post('/conferir', withAccess(tutorController.check));

module.exports = router;
