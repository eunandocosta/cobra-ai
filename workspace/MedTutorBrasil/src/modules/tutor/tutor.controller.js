'use strict';

const tutorService = require('./tutor.service');
const { clientErrorMessage } = require('../../shared/http-error');

function handle(label, run) {
  return async (req, res) => {
    try {
      return res.json(await run(req.body || {}));
    } catch (error) {
      console.error(`❌ [Tutor] Erro ao ${label}:`, error);
      return res.status(error.statusCode || 500).json({ error: clientErrorMessage(error) || 'O tutor não conseguiu responder agora.' });
    }
  };
}

module.exports = {
  index: handle('indexar a aula', body => tutorService.indexMaterial(body)),
  query: handle('ler a pergunta', body => tutorService.embedQuestion(body)),
  answer: handle('responder', body => tutorService.answer(body)),
  check: handle('conferir o teste rápido', body => tutorService.checkQuickTest(body))
};
