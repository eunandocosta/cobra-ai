'use strict';

const consultaService = require('./consulta.service');

function sendError(res, error, fallback) {
  const status = Number(error?.status);
  console.error(`❌ [ConsultaController] ${fallback}:`, error?.message || error);
  return res.status(status >= 400 && status < 500 ? status : 500).json({
    error: fallback,
    details: error?.message || 'Erro inesperado.'
  });
}

class ConsultaController {
  async expand(req, res) {
    try {
      return res.json(await consultaService.expandQuery(req.body || {}));
    } catch (error) {
      return sendError(res, error, 'Não foi possível ampliar a busca.');
    }
  }

  async expandTopics(req, res) {
    try {
      return res.json(await consultaService.expandTopics(req.body || {}));
    } catch (error) {
      return sendError(res, error, 'Não foi possível ampliar os temas.');
    }
  }

  async generate(req, res) {
    try {
      return res.json(await consultaService.generate(req.body || {}));
    } catch (error) {
      return sendError(res, error, 'Não foi possível gerar o relatório por tema.');
    }
  }
}

module.exports = new ConsultaController();
