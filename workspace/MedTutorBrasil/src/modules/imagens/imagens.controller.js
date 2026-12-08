// src/modules/imagens/imagens.controller.js
// Controlador HTTP do Domínio de Imagens Médicas (MedTutor Brasil)

const { clientErrorMessage } = require('../../shared/http-error');
const imagensService = require('./imagens.service');
const ilustracoesService = require('./ilustracoes.service');
const figuraVotos = require('./figura-votos.service');
const bancoImagens = require('./banco-imagens.service');
const { getFirebaseAuth, getFirebaseFirestore } = require('../../shared/firebase-admin');

// Uid do aluno: vem do porteiro de acesso quando ele está ligado; senão, do
// token da sessão (o fetch do app manda o Bearer em toda rota /api/).
async function requestUid(req) {
  if (req.authenticatedUser?.uid) return req.authenticatedUser.uid;
  const token = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
  if (!token) { const error = new Error('Entre na sua conta para continuar.'); error.statusCode = 401; throw error; }
  return (await getFirebaseAuth().verifyIdToken(token)).uid;
}

class ImagensController {
  async search(req, res) {
    try {
      const { query, subject, isReport } = req.body || {};
      if (!query || !query.trim()) {
        return res.status(400).json({ error: 'Parâmetro query é obrigatório.' });
      }

      const result = await imagensService.getCuratedMedicalImage(query, subject, !!isReport);
      return res.json(result);
    } catch (err) {
      console.error('❌ [ImagensController] Erro na busca de imagem:', err);
      return res.status(500).json({ error: 'Erro ao buscar imagem médica', details: clientErrorMessage(err) });
    }
  }

  // Figuras anatômicas para um trecho de texto sem figura (Wikimedia Commons,
  // escolhidas pelo Gemini olhando as imagens).
  async illustrate(req, res) {
    try {
      const { text, subject, maxFigures, existingFigures } = req.body || {};
      if (typeof text !== 'string' || text.trim().length < 80) {
        return res.status(400).json({ error: 'Envie um trecho de texto com pelo menos 80 caracteres.' });
      }
      const result = await ilustracoesService.illustrateText(text.slice(0, 60000), {
        subject: typeof subject === 'string' ? subject : '',
        maxFigures: Number(maxFigures) || 3,
        existingFigures: Array.isArray(existingFigures) ? existingFigures.slice(0, 12) : []
      });
      return res.json({ success: true, ...result });
    } catch (err) {
      console.error('❌ [ImagensController] Erro ao ilustrar o texto:', err);
      return res.status(500).json({ error: 'Erro ao buscar ilustrações anatômicas', details: clientErrorMessage(err) });
    }
  }

  async curate(req, res) {
    try {
      const { candidates, query, subject } = req.body || {};
      if (!Array.isArray(candidates) || candidates.length === 0) {
        return res.status(400).json({ error: 'Array de candidatos é obrigatório.' });
      }

      const curated = await imagensService.verifyAndCurateCandidates(candidates, query || '', subject || '');
      return res.json({ success: !!curated, image: curated });
    } catch (err) {
      console.error('❌ [ImagensController] Erro na curadoria de imagem:', err);
      return res.status(500).json({ error: 'Erro na curadoria pericial', details: clientErrorMessage(err) });
    }
  }

  async analyzeVisualAssociation(req, res) {
    try {
      const { image, fileName, subject, page } = req.body || {};
      if (!image || typeof image.data !== 'string' || typeof image.mimeType !== 'string') {
        return res.status(400).json({ error: 'Imagem visual válida é obrigatória.' });
      }
      const diagnostic = {
        arquivo: String(fileName || 'Material visual').slice(0, 180),
        pagina: Number(page) || 1,
        modelosPrioritarios: ['gemini-3.5-flash', 'gemini-3.6-flash'],
        bytesImagem: Math.round((image.data.length * 3) / 4)
      };
      console.log('🧠 [Gemini Visual] Iniciando análise autorizada:', diagnostic);
      const association = await imagensService.analyzeVisualAssociation({ image, fileName, subject, page });
      console.log('✅ [Gemini Visual] Análise concluída:', { ...diagnostic, materialVisual: association.isVisualStudyMaterial, estruturas: association.visibleStructures.length });
      return res.json({ success: true, association, model: association.model });
    } catch (err) {
      console.error('❌ [ImagensController] Erro na associação visual:', err);
      return res.status(500).json({ error: 'Erro ao interpretar o material visual', details: clientErrorMessage(err) });
    }
  }

  async analyzeVisualAssociationBatch(req, res) {
    try {
      const { images, fileName, subject } = req.body || {};
      if (!Array.isArray(images) || images.length < 1 || images.length > 4) {
        return res.status(400).json({ error: 'Envie de 1 a 4 páginas por lote de análise visual.' });
      }
      const totalBytes = images.reduce((sum, item) => sum + Math.ceil(String(item?.image?.data || '').length * 0.75), 0);
      if (totalBytes > 7_000_000) {
        return res.status(413).json({ error: 'O lote de imagens excede o limite seguro de envio.' });
      }
      const result = await imagensService.analyzeVisualAssociationBatch({ images, fileName, subject });
      console.info('✅ [Gemini Visual] Lote analisado:', { arquivo: String(fileName || '').slice(0, 180), paginas: images.length, modelo: result.model });
      return res.json({ success: true, ...result });
    } catch (err) {
      console.error('❌ [ImagensController] Erro no lote de associação visual:', err);
      return res.status(500).json({ error: 'Erro ao interpretar lote visual do material', details: clientErrorMessage(err) });
    }
  }

  async locateAnswerRevealingRegions(req, res) {
    try {
      const { image, question, alternatives, correctIndex, answer } = req.body || {};
      if (!image || typeof image.data !== 'string' || typeof image.mimeType !== 'string') {
        return res.status(400).json({ error: 'Imagem válida é obrigatória.' });
      }
      if (typeof question !== 'string' || (!Array.isArray(alternatives) && typeof answer !== 'string')) {
        return res.status(400).json({ error: 'Pergunta e resposta correta são obrigatórias.' });
      }
      const result = await imagensService.locateAnswerRevealingRegions({ image, question, alternatives, correctIndex, answer });
      return res.json({ success: true, ...result });
    } catch (err) {
      console.error('❌ [ImagensController] Erro ao marcar a tarja da resposta:', err);
      return res.status(500).json({ error: 'Erro ao preparar a figura da questão', details: clientErrorMessage(err) });
    }
  }

  async analyzeMaterialMapping(req, res) {
    try {
      const { text, fileName, subject } = req.body || {};
      if (typeof text !== 'string' || text.trim().length < 40) {
        return res.status(400).json({ error: 'Texto do material insuficiente para mapeamento.' });
      }
      const mapping = await imagensService.analyzeMaterialMapping({ text, fileName, subject });
      return res.json({ success: true, mapping, model: mapping.model });
    } catch (err) {
      console.error('❌ [ImagensController] Erro no mapeamento Gemini:', err);
      return res.status(500).json({ error: 'Erro ao mapear material com Gemini', details: clientErrorMessage(err) });
    }
  }

  // 👍/👎 do aluno numa figura de questão, juntado para a turma.
  async voteFigure(req, res) {
    try {
      const uid = await requestUid(req);
      const { key, vote, answered, meta } = req.body || {};
      const result = await figuraVotos.recordVote({ uid, key, vote, answered: answered === true, meta: meta || {} });
      // A turma reprovou uma foto do banco: ela sai do banco para o assunto.
      if (result.consensus === 'down' && meta?.bankId) await bancoImagens.block(meta.bankId).catch(() => false);
      return res.json(result);
    } catch (err) {
      const status = err.statusCode || 500;
      if (status >= 500) console.error('❌ [ImagensController] Erro ao gravar voto da figura:', err);
      return res.status(status).json({ error: status >= 500 ? 'Erro ao gravar o voto.' : err.message });
    }
  }

  async figureConsensus(req, res) {
    try {
      await requestUid(req);
      const keys = Array.isArray(req.body?.keys) ? req.body.keys : [];
      return res.json({ consensus: await figuraVotos.getConsensus(keys) });
    } catch (err) {
      const status = err.statusCode || 500;
      return res.status(status).json({ error: status >= 500 ? 'Erro ao ler os votos.' : err.message });
    }
  }

  // Painel só do admin: concordância da checagem automática com a turma.
  async figureVotesPanel(req, res) {
    try {
      const uid = await requestUid(req);
      const profile = await getFirebaseFirestore().collection('users').doc(uid).get();
      if (!profile.exists || profile.get('role') !== 'admin') return res.status(403).json({ error: 'Acesso restrito à administração.' });
      return res.json(await figuraVotos.panel());
    } catch (err) {
      const status = err.statusCode || 500;
      if (status >= 500) console.error('❌ [ImagensController] Erro no painel de votos:', err);
      return res.status(status).json({ error: status >= 500 ? 'Erro ao montar o painel.' : err.message });
    }
  }

  // Foto clínica do banco compartilhado (ou busca em segundo plano).
  async clinicalPhoto(req, res) {
    try {
      await requestUid(req);
      const { key, question, answer, discipline } = req.body || {};
      return res.json(await bancoImagens.request({ key, question, answer, discipline }));
    } catch (err) {
      const status = err.statusCode || 500;
      if (status >= 500) console.error('❌ [ImagensController] Erro no banco de fotos clínicas:', err);
      return res.status(status).json({ error: status >= 500 ? 'Erro ao buscar a foto clínica.' : err.message });
    }
  }
}

module.exports = new ImagensController();
