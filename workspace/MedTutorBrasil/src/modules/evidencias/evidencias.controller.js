const { clientErrorMessage } = require('../../shared/http-error');
const { resolveBetaAccess } = require('../../shared/beta-access');
const evidencias = require('./evidencias.service');

class EvidenciasController {
  async validate(req, res) {
    try {
      const access = await resolveBetaAccess(req);
      if (!access.isDeveloper) {
        return res.status(403).json({ error: 'A validação em bases científicas está disponível em beta apenas para desenvolvedores.', code: 'BETA-ROLE-REQUIRED' });
      }
      const payload = req.body || {};
      const text = String(payload.text || '');
      if (text.trim().length < 40) {
        return res.status(400).json({ error: 'Texto insuficiente para buscar evidências.', code: 'EVIDENCE-TEXT-SHORT' });
      }
      const result = await evidencias.loadEvidence({ text, title: String(payload.title || ''), subject: String(payload.subject || '') });
      return res.json({ query: result.query, articles: result.articles });
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: clientErrorMessage(error) || 'Não foi possível consultar as bases científicas.', code: error.code || 'EVIDENCE-SEARCH-FAILED' });
    }
  }
}

module.exports = new EvidenciasController();
