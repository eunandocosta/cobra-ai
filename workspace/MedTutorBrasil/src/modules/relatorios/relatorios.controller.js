// Controlador HTTP do Domínio Relatórios (MedTutor Brasil)
const { clientErrorMessage } = require('../../shared/http-error');
const relatoriosService = require('./relatorios.service');
const { resolveBetaAccess } = require('../../shared/beta-access');
const { loadEvidence } = require('../evidencias/evidencias.service');

class RelatoriosController {
  async generate(req, res) {
    try {
      const payload = req.body || {};
      if (typeof payload.content !== 'string' || payload.content.trim().length < 80) {
        return res.status(400).json({ error: 'Conteúdo textual insuficiente para gerar o relatório.', details: 'Envie content com ao menos 80 caracteres.' });
      }
      // Validação em bases científicas: só para desenvolvedores (beta) que pedirem.
      if (payload.validateWithEvidence === true) {
        const access = await resolveBetaAccess(req);
        if (access.isDeveloper) {
          try {
            const evidence = await loadEvidence({ text: payload.content, title: payload.title, subject: payload.subject });
            payload.evidenceBlock = evidence.block;
            payload.evidenceArticles = evidence.articles;
          } catch (evidenceError) {
            console.warn('[RelatoriosController] Validação em bases científicas indisponível; relatório segue sem ela.', evidenceError?.message);
          }
        }
      }
      const report = await relatoriosService.generateReport(payload);
      return res.json(report);
    } catch (err) {
      const upstreamStatus = Number(err?.status || err?.statusCode || 0);
      const status = upstreamStatus >= 400 && upstreamStatus < 600 ? 502 : 500;
      const diagnostic = {
        provider: err?.provider || String(process.env.REPORT_AI_PROVIDER || (process.env.OPENAI_API_KEY ? 'openai' : 'gemini')).toLowerCase(),
        model: err?.model || (process.env.OPENAI_REPORT_MODEL || process.env.REPORT_GEMINI_MODEL || 'gemini-3.7-flash'),
        code: String(err?.code || err?.type || 'report-generation-failed'),
        upstreamStatus: upstreamStatus || null
      };
      console.error('❌ [RelatoriosController] Falha ao gerar relatório:', { ...diagnostic, message: err?.message });
      return res.status(status).json({
        error: 'Erro ao gerar relatório',
        details: err?.message || 'O provedor de IA não concluiu a geração.',
        ...diagnostic
      });
    }
  }

  async getById(req, res) {
    try {
      const report = await relatoriosService.getReportById(req.params.id);
      return res.json(report);
    } catch (err) {
      return res.status(500).json({ error: 'Erro ao buscar relatório', details: clientErrorMessage(err) });
    }
  }

  async getByMaterial(req, res) {
    try {
      const list = await relatoriosService.getReportsByMaterial(req.params.materialId);
      return res.json({ count: list.length, reports: list });
    } catch (err) {
      return res.status(500).json({ error: 'Erro ao buscar relatórios do material', details: clientErrorMessage(err) });
    }
  }

  exportPdf(req, res) {
    try {
      const { reportId } = req.body || {};
      const exportInfo = relatoriosService.preparePdfExport(reportId);
      return res.json(exportInfo);
    } catch (err) {
      return res.status(500).json({ error: 'Erro ao preparar exportação', details: clientErrorMessage(err) });
    }
  }
}

module.exports = new RelatoriosController();
