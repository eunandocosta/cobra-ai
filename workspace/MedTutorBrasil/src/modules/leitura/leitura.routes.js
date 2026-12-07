const express = require('../../shared/express');
const { withAccess } = require('../../shared/access.middleware');
const controller = require('./leitura.controller');
const router = express.Router();

router.get('/marcacoes/:docId', withAccess(controller.getMarks));
router.put('/marcacoes/:docId', withAccess(controller.putMarks));

module.exports = router;
