const express = require('../../shared/express');
const { withAccess } = require('../../shared/access.middleware');
const controller = require('./pdfs.controller');
const router = express.Router();

router.get('/', withAccess(controller.list));
router.post('/', withAccess(controller.upload));
router.get('/:id/arquivo', withAccess(controller.download));
router.patch('/:id', withAccess(controller.update));
router.delete('/:id', withAccess(controller.remove));

module.exports = router;
