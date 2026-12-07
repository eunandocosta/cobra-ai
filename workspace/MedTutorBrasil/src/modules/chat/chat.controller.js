// Controlador HTTP do Domínio Chat & MedCopilot (MedTutor Brasil)
const { clientErrorMessage } = require('../../shared/http-error');
const chatService = require('./chat.service');

class ChatController {
  async listModels(req, res) {
    try {
      const models = [chatService.CHAT_AUTO_MODEL || 'auto', ...await chatService.listAvailableModels()];
      return res.json({ providers: [{ id: 'google', label: 'Google Gemini', icon: 'auto_awesome', models }] });
    } catch (err) {
      return res.status(500).json({ error: 'Não foi possível carregar as versões Gemini disponíveis.' });
    }
  }

  async message(req, res) {
    try {
      const result = await chatService.processMessage(req.body || {});
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: 'Erro ao processar mensagem', details: clientErrorMessage(err) });
    }
  }

  getSession(req, res) {
    try {
      const session = chatService.getSession(req.params.sessionId);
      return res.json(session);
    } catch (err) {
      return res.status(500).json({ error: 'Erro ao buscar sessão', details: clientErrorMessage(err) });
    }
  }

  getEvidence(req, res) {
    try {
      const { topic, subject } = req.body || {};
      const evidence = chatService.getEvidenceUrls(topic || 'Medicina', subject || 'Clínica Médica');
      return res.json(evidence);
    } catch (err) {
      return res.status(500).json({ error: 'Erro ao buscar evidências', details: clientErrorMessage(err) });
    }
  }
}

module.exports = new ChatController();
