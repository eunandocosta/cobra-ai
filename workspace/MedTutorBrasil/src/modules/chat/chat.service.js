const { GoogleGenerativeAI } = require('@google/generative-ai');
const { runWithAiLimit } = require('../../shared/ai-limiter');
const { sendChatMessageWithFallback, modelChain, providerFor } = require('../../shared/gemini-model-fallback');
const { ensureSessionCache, materialTurns } = require('./chat-context-cache');

// Opção "Automático" do seletor do chat: segue a cadeia econômica modelChain('chat').
const CHAT_AUTO_MODEL = 'auto';

const MAX_USER_PROMPTS_PER_SESSION = 100;
const MAX_MESSAGE_CHARS = 6_000;
const MAX_MATERIAL_CHARS = 120_000;
const CHAT_MODEL_FALLBACKS = Object.freeze([
  'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash',
  'gemini-3.5-flash', 'gemini-3.5-flash-lite'
]);
const CHAT_MODEL_CACHE_MS = 15 * 60 * 1000;
// Modelo padrão fixo: escolher sempre "o mais novo" mudava o preço sem aviso a
// cada lançamento do Google. O aluno ainda pode escolher outro no seletor.
const CHAT_DEFAULT_MODEL = String(process.env.CHAT_DEFAULT_MODEL || 'gemini-3.8-flash').trim();
// Só as últimas trocas vão completas para o modelo; o histórico longo de
// respostas reenviado a cada mensagem era o maior custo do chat.
const CHAT_CONTEXT_EXCHANGES = 3;
let chatModelCatalogCache = { expiresAt: 0, models: [] };

function compareGeminiVersions(left, right) {
  const a = left.match(/gemini-(\d+(?:\.\d+)+)-flash(-lite)?/i) || [];
  const b = right.match(/gemini-(\d+(?:\.\d+)+)-flash(-lite)?/i) || [];
  const av = (a[1] || '0').split('.').map(Number);
  const bv = (b[1] || '0').split('.').map(Number);
  for (let i = 0; i < Math.max(av.length, bv.length); i += 1) {
    if ((av[i] || 0) !== (bv[i] || 0)) return (bv[i] || 0) - (av[i] || 0);
  }
  if (Boolean(a[2]) !== Boolean(b[2])) return a[2] ? 1 : -1;
  return left.localeCompare(right);
}

function normalizeChatModelCatalog(models) {
  return [...new Set((models || []).map(model => String(model || '').replace(/^models\//, '').trim())
    .filter(model => /^gemini-\d+(?:\.\d+)*-flash(?:-lite)?$/i.test(model)))].sort(compareGeminiVersions);
}

function getGenAI() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn('⚠️ [ChatService] GEMINI_API_KEY não foi encontrada nas variáveis de ambiente!');
  }
  return new GoogleGenerativeAI(apiKey || '');
}

class ChatService {
  constructor({ sessionRepository = null } = {}) {
    this.repository = sessionRepository;
    // Fallback local caso não haja repositório injetado
    this.sessions = new Map();
  }

  async listAvailableModels() {
    if (chatModelCatalogCache.expiresAt > Date.now() && chatModelCatalogCache.models.length) {
      return chatModelCatalogCache.models;
    }
    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey && typeof fetch === 'function') {
      try {
        const models = [];
        let pageToken = '';
        for (let page = 0; page < 4; page += 1) {
          const url = new URL('https://generativelanguage.googleapis.com/v1beta/models');
          url.searchParams.set('key', apiKey);
          url.searchParams.set('pageSize', '100');
          if (pageToken) url.searchParams.set('pageToken', pageToken);
          const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
          if (!response.ok) throw new Error(`Gemini models.list respondeu HTTP ${response.status}`);
          const payload = await response.json();
          for (const model of payload.models || []) {
            if (!(model.supportedGenerationMethods || []).includes('generateContent')) continue;
            const modelId = String(model.baseModelId || model.name || '').replace(/^models\//, '');
            if (/\b(preview|exp|experimental|latest|tts|image|live|embedding|robotics|computer-use|deprecated)\b/i.test(modelId)) continue;
            models.push(modelId);
          }
          pageToken = payload.nextPageToken || '';
          if (!pageToken) break;
        }
        const currentCatalog = normalizeChatModelCatalog(models);
        if (currentCatalog.length) {
          chatModelCatalogCache = { models: currentCatalog, expiresAt: Date.now() + CHAT_MODEL_CACHE_MS };
          return currentCatalog;
        }
      } catch (error) {
        console.warn('[ChatService] Não foi possível atualizar o catálogo Gemini; usando catálogo de contingência:', error.message);
      }
    }
    const cached = chatModelCatalogCache.models;
    const catalog = cached.length ? cached : CHAT_MODEL_FALLBACKS;
    chatModelCatalogCache = { models: catalog, expiresAt: Date.now() + 60_000 };
    return catalog;
  }

  // Últimas trocas completas (pergunta + resposta) que acompanham cada pedido.
  recentHistory(history, exchanges = CHAT_CONTEXT_EXCHANGES) {
    const list = Array.isArray(history) ? history : [];
    return list.slice(Math.max(0, list.length - exchanges * 2));
  }

  limitHistory(history, maximumUserPrompts = MAX_USER_PROMPTS_PER_SESSION) {
    const userIndexes = history.reduce((indexes, item, index) => {
      if (item?.role === 'user') indexes.push(index);
      return indexes;
    }, []);
    if (userIndexes.length <= maximumUserPrompts) return history;
    return history.slice(userIndexes[userIndexes.length - maximumUserPrompts]);
  }

  // Sanitização simplificada focada em extrair palavras-chave médicas limpas
  extractMedicalKeywords(text) {
    if (!text) return '';
    const clean = text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // Remove acentos
      .replace(/[^a-zA-Z0-9\s]/g, ' ') // Remove pontuação
      .toLowerCase();

    const stopWords = new Set([
      'de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'para', 'por', 'com',
      'como', 'qual', 'quais', 'que', 'sobre', 'aula', 'resumo', 'slide', 'pdf',
      'paciente', 'caso', 'duvida', 'explicar', 'o', 'a', 'os', 'as', 'um', 'uma'
    ]);

    const keywords = clean
      .split(/\s+/)
      .filter(w => w.length > 2 && !stopWords.has(w));

    return Array.from(new Set(keywords)).slice(0, 5).join(' ');
  }

  getEvidenceUrls(query, subject = 'Medicina') {
    const rawSearch = `${query} ${subject}`;
    const cleaned = this.extractMedicalKeywords(rawSearch) || 'clinical medicine';

    return {
      query: cleaned,
      urls: {
        pubmed: `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(cleaned)}`,
        scielo: `https://search.scielo.org/?q=${encodeURIComponent(cleaned)}&lang=pt`,
        bvs: `https://pesquisa.bvsalud.org/portal/?q=${encodeURIComponent(cleaned)}`,
        cochrane: `https://www.cochranelibrary.com/search?q=${encodeURIComponent(cleaned)}`,
        elsevier: `https://www.sciencedirect.com/search?qs=${encodeURIComponent(cleaned)}`
      }
    };
  }

  async processMessage({ sessionId, message, materialContent, subject, model }) {
    if (!message || !message.trim()) {
      throw new Error('A mensagem do usuário não pode estar vazia.');
    }
    if (message.length > MAX_MESSAGE_CHARS) {
      throw new Error(`A mensagem excede o limite de ${MAX_MESSAGE_CHARS} caracteres.`);
    }
    if (materialContent && materialContent.length > MAX_MATERIAL_CHARS) {
      throw new Error(`O material excede o limite de ${MAX_MATERIAL_CHARS} caracteres.`);
    }

    const sId = sessionId || `session_${Date.now()}`;
    const session = this.sessions.get(sId) || { id: sId, history: [] };
    session.history = this.limitHistory(session.history, MAX_USER_PROMPTS_PER_SESSION - 1);

    const isReport = /\b(relat[oó]rio|laudo|parecer|tratado|artigo formal)\b/i.test(message);
    const isBooklet = /\b(apostila\s+de\s+quest[oõ]es|caderno\s+de\s+quest[oõ]es|lista\s+de\s+quest[oõ]es|lista\s+de\s+exerc[ií]cios|exerc[ií]cios|perguntas|quizzes?|flashcards?|simulado|teste|caderno|apostila)\b/i.test(message) &&
      (/\b(ger[ea]|crie|elabore|fa[cç]a|monte|produza|construa|inclua|f[aá]ceis|dif[ií]ceis|casos?\s+cl[ií]nicos?|apostila|caderno|exerc[ií]cios|quest[oõ]es)\b/i.test(message));

    let systemInstruction = `
Você é o MedCopilot, tutor médico inteligente da plataforma MedTutor Brasil.
Seu objetivo principal é fazer o estudante COMPREENDER e recuperar o conteúdo: primeiro estrutura, localização, componentes e função; depois mecanismos, causa, alteração e consequência; por último, aplicação clínica. Conduta prática (PCDT/SUS e ENARE/Revalida) é uma aplicação importante, mas não deve substituir os fundamentos.

REGRAS DE CONDUTA:
1. SE HOUVER MATERIAL FORNECIDO: Suas respostas devem ser 100% ancoradas no conteúdo do material. Se a informação não constar no material, explique o conceito com base nas diretrizes médicas canônicas, de modo direto e integrado à resposta. Nunca abra a resposta com notas sobre o tamanho, cabeçalho, incompletude, ausência ou qualidade do arquivo. Só discuta limitações da fonte se o estudante perguntar explicitamente sobre a cobertura ou a confiabilidade do material.
2. DIDÁTICA: Quando a pergunta permitir uma explicação completa, use a progressão: (a) o que é/onde está/partes e função, (b) mecanismo e relação causa → alteração → consequência, (c) aplicação clínica. Direcione aproximadamente 65% da explicação aos fundamentos, 25% aos mecanismos e consequências e no máximo 10% a conduta/prova, salvo quando o estudante pedir explicitamente uma decisão clínica urgente.
3. DIRETO AO PONTO: Responda diretamente ao que o estudante perguntou, sem rodeios ou saudações excessivas.
4. PROIBIÇÃO ABSOLUTA DE DIAGRAMAS ASCII: É ESTRITAMENTE PROIBIDO desenhar esquemas usando texto, caixas ASCII ("+---+", "|", "--+--"), traços ou setas ("--->", "↓") para representar artérias, vias, lesões ou fluxogramas. Para sínteses anatômicas, relações e síndromes clínicas, utilize EXCLUSIVAMENTE Tabelas Markdown bem estruturadas (| Estrutura / Nível | Relação / Vias Acometidas | Prejuízo / Síndrome Clínica |). A documentação visual oficial será fornecida através de figuras médicas e esquemas anatômicos curados.
5. RETENÇÃO ATIVA: Quando fizer sentido, finalize com uma pergunta curta de evocação e uma "💡 Pérola de compreensão" que conecte estrutura, função e consequência. Use pérola de plantão/prova apenas como complemento clínico.
6. CITAÇÕES CIENTÍFICAS DISCRETAS EM LINHA (OBRIGATÓRIO):
   - Ao finalizar frases ou parágrafos sobre anatomia, fisiopatologia, diagnóstico ou conduta, insira no fim da sentença uma tag discreta de citação médica corroborando a afirmação.
   - Utilize a sintaxe de tag [Base: termo_medico] ou link Markdown [Base 🔬](URL):
     • PubMed: [PubMed: termo_medico_ingles] ou [PubMed 🔬](https://pubmed.ncbi.nlm.nih.gov/?term=termo_medico_ingles)
     • SciELO (Brasil/SUS): [SciELO: termo_medico] ou [SciELO 🇧🇷](https://search.scielo.org/?q=termo_medico&lang=pt)
     • Cochrane (MBE): [Cochrane: termo_medico] ou [Cochrane 📑](https://www.cochranelibrary.com/search?q=termo_medico)
     • BVS / PCDT: [BVS: termo_medico] ou [BVS 📚](https://pesquisa.bvsalud.org/portal/?q=termo_medico)
   - As tags serão formatadas pelo sistema como badges sutis e clicáveis para que o estudante consulte a evidência direta nas bases científicas.
`;

    if (isBooklet) {
      systemInstruction += `
5. DIRETRIZ OBRIGATÓRIA DE APOSTILA / CADERNO DE QUESTÕES COM PROGRESSÃO GRADUAL:
O estudante solicitou expressamente a criação de uma APOSTILA / CADERNO DE QUESTÕES a partir do material de estudo.
Estruture a resposta com rigor pedagógico e progressão cognitiva em 5 MÓDULOS OBRIGATÓRIOS:

# APOSTILA DE QUESTÕES & AVALIAÇÃO FORMATIVA: [TÍTULO DO TEMA]

### MÓDULO 1: FIXAÇÃO BÁSICA E RECONHECIMENTO ANATÔMICO (NÍVEL FÁCIL)
Questões diretas de reconhecimento conceitual e anatômico ("o que é tal estrutura", "onde fica", limites e relações anatômicas essenciais).
- Inclua pelo menos 2 questões de múltipla escolha com opções no formato:
[ ] A) ...
[ ] B) ...
[ ] C) ...
[ ] D) ...
- Inclua 1 questão discursiva com linhas para escrita manual:
Linha 01: __________________________________________________
Linha 02: __________________________________________________
Linha 03: __________________________________________________

### MÓDULO 2: CORRELAÇÃO ANATOMOCLÍNICA E FISIOPATOLOGIA (NÍVEL INTERMEDIÁRIO)
Questões sobre mecanismos de lesão, vias de condução motora e sensitiva, correlações semiológicas e fisiopatologia abordada no material.
- Inclua pelo menos 2 questões de múltipla escolha com opções [ ] A), [ ] B), [ ] C), [ ] D).
- Inclua 1 questão discursiva/semiológica com linhas para escrita manual:
Linha 01: __________________________________________________
Linha 02: __________________________________________________
Linha 03: __________________________________________________

### MÓDULO 3: CASOS CLÍNICOS APROFUNDADOS & CONDUTA ENARE (NÍVEL AVANÇADO)
Casos clínicos complexos e desafiadores diretamente fundamentados no material anexado (vinheta clínica completa com história, exame físico, diagnóstico topográfico e conduta resolutiva SUS / ENARE).
- Inclua pelo menos 2 questões de múltipla escolha com vinheta e opções [ ] A), [ ] B), [ ] C), [ ] D).
- Inclua 1 questão discursiva de conduta resolutiva com linhas para resposta:
Linha 01: __________________________________________________
Linha 02: __________________________________________________
Linha 03: __________________________________________________

### MÓDULO 4: GABARITO COMENTADO & CRITÉRIOS DE CORREÇÃO
Apresente o gabarito detalhado de TODAS as questões dos módulos anteriores:
- Para cada questão de múltipla escolha: indique a alternativa correta (ex: "Questão 1: Alternativa A"), a justificativa fisiopatológica precisa e a análise detalhada de por que cada distrator está incorreto.
- Para as questões discursivas: apresente o espelho de resposta esperado e os critérios de pontuação.
- Pérola prática de retenção (💡 Pérola de Prova / ENARE).

### MÓDULO 5: FLASHCARDS DE REVISÃO ATIVA
Apresente de 4 a 6 flashcards essenciais no formato estrito:
- **Card 1 | Frente:** [Pergunta conceitual, anatômica ou clínica direta]
  **Verso:** [Resposta objetiva com pérola clínica de memorização]
`;
    } else if (isReport) {
      systemInstruction += `
5. DIRETRIZ OBRIGATÓRIA DE RELATÓRIO MÉDICO PARA EMISSÃO EM PDF (A4):
O usuário solicitou explicitamente um RELATÓRIO MÉDICO / ACADÊMICO que será emitido em PDF.
Estruture o documento de forma formal, completa e pronta para impressão/exportação em formato A4:
- Inicie com Título H1 (#) representativo do caso/tema.
- Apresente seções completas e detalhadas (H2: ##) nesta ordem: 1. Fundamentos: definição, localização e organização; 2. Componentes, relações e função; 3. Mecanismos; 4. Causa → alteração → consequência; 5. Recuperação ativa; 6. Aplicação clínica/semiologia; 7. Manejo apenas quando sustentado pela fonte; 8. Referências.
- Reserve aproximadamente 65% do texto aos fundamentos, 25% a mecanismos/consequências e no máximo 10% a manejo/prova, exceto quando o próprio material for predominantemente clínico.
- REGRA VISUAL E EDITORIAL RIGOROSA: É ESTRITAMENTE PROIBIDO desenhar esquemas usando texto, caixas ASCII, traços ou setas (como '|', '--+--', '↓' para representar artérias ou vias). Para sínteses conceituais, utilize EXCLUSIVAMENTE Tabelas Markdown com cabeçalhos bem delineados (| Estrutura | Função / Anastomose | Relevância Clínica |). A documentação visual oficial será integrada diretamente através de figuras médicas de alta definição.
`;
    }

    // Chat segue a cascata econômica de modelos Flash, com fallback quando
    // um endpoint ainda não estiver habilitado para a chave do servidor.
    const genAI = getGenAI();
    const chatOptions = { systemInstruction };
    const requestedModel = String(model || '').trim();
    const availableModels = await this.listAvailableModels();
    // Um Gemini escolhido no seletor é respeitado; "Automático" (ou nada) segue a cadeia do chat.
    const useAutoChain = !availableModels.includes(requestedModel);
    const autoChain = useAutoChain ? modelChain('chat') : [];
    const selectedModel = useAutoChain ? autoChain[0] : requestedModel;
    // Gemini 3.8 Flash usa configuração de geração atualizada; omitir os
    // parâmetros antigos evita incompatibilidade com o endpoint mais recente.
    if (providerFor(selectedModel) === 'gemini' && !/^gemini-3\.8-flash(?:-lite)?$/i.test(selectedModel)) {
      chatOptions.generationConfig = {
        temperature: 0.3,
        topP: 0.8,
        thinkingConfig: {
          thinkingBudget: 1024*1.5 // Pensamento rápido para raciocínio clínico sem travar a interface
        }
      };
    }

    // A aula fica guardada na sessão e acompanha todas as mensagens (antes ia só
    // na primeira, e as perguntas seguintes ficavam sem o material).
    if (materialContent && materialContent.trim().length > 50 && materialContent !== session.materialContent) {
      session.materialContent = materialContent;
      session.contextCache = null;
      session.contextCacheDisabled = false;
    }
    const recentHistory = this.recentHistory(session.history);

    try {
      let result = null;
      let chatModel = selectedModel;
      // Caminho econômico: instruções + aula no cache do Gemini (~90% de desconto).
      // Relatório e apostila mudam as instruções e seguem pelo caminho comum.
      if (session.materialContent && !isReport && !isBooklet && providerFor(selectedModel) === 'gemini') {
        const cache = await ensureSessionCache(session, { model: selectedModel, systemInstruction, materialContent: session.materialContent });
        if (cache) {
          try {
            const cachedModel = genAI.getGenerativeModel({ model: selectedModel, ...(chatOptions.generationConfig ? { generationConfig: chatOptions.generationConfig } : {}) });
            result = await runWithAiLimit(() => cachedModel.generateContent({
              contents: [...recentHistory, { role: 'user', parts: [{ text: message }] }],
              cachedContent: cache.name
            }));
          } catch (cacheError) {
            console.warn('[ChatService] Pedido com cache falhou; repetindo sem cache.', cacheError?.message || cacheError);
            session.contextCache = null;
            result = null;
          }
        }
      }
      if (!result) {
        const historyForCall = session.materialContent ? [...materialTurns(session.materialContent), ...recentHistory] : recentHistory;
        const chatModels = useAutoChain
          ? [...autoChain, ...availableModels]
          : [selectedModel, ...availableModels.filter(candidate => compareGeminiVersions(candidate, selectedModel) > 0)];
        const generated = await sendChatMessageWithFallback(genAI, chatOptions, historyForCall, message, chatModels, (chat, payload) => runWithAiLimit(() => chat.sendMessage(payload)));
        result = generated.result;
        chatModel = generated.modelName;
      }
      const replyText = result.response.text();
      const usage = result.response.usageMetadata || {};

      // Atualiza o histórico no formato esperado pelo SDK do Gemini
      session.history.push({ role: 'user', parts: [{ text: message }] });
      session.history.push({ role: 'model', parts: [{ text: replyText }] });
      session.history = this.limitHistory(session.history);
      this.sessions.set(sId, session);

      const evidence = this.getEvidenceUrls(message, subject);

      // Busca e curadoria inteligente de imagem médica (Open-i NIH / ISIC Archive / Wikimedia)
      let medicalImage = null;
      let medicalImages = [];
      try {
        const imagensService = require('../imagens/imagens.service');
        if (isReport || imagensService.detectImageIntent(message, subject)) {
          const imgResult = await imagensService.getCuratedMedicalImage(message, subject, isReport);
          if (imgResult && imgResult.success) {
            medicalImage = imgResult.image;
            medicalImages = imgResult.images || (imgResult.image ? [imgResult.image] : []);
          }
        }
      } catch (imgErr) {
        console.warn('⚠️ [ChatService] Falha na curadoria de imagem médica:', imgErr.message);
      }

      return {
        sessionId: sId,
        reply: replyText,
        generatorEngine: `backend-${providerFor(chatModel)}`,
        generatorModel: chatModel,
        usage: {
          promptTokens: usage.promptTokenCount || 0,
          outputTokens: usage.candidatesTokenCount || 0,
          cachedTokens: usage.cachedContentTokenCount || 0,
          totalTokens: usage.totalTokenCount || 0
        },
        evidence: evidence.urls,
        isReport,
        reportTitle: isReport ? this.extractReportTitle(message, subject) : null,
        pdfReady: isReport || isBooklet,
        isBooklet,
        bookletTitle: isBooklet ? this.extractBookletTitle(message, subject) : null,
        medicalImage,
        medicalImages
      };

    } catch (error) {
      console.error('❌ [ChatService] Erro ao comunicar com Gemini:', error);
      throw new Error(`Falha no processamento do MedCopilot: ${error.message}`);
    }
  }

  extractBookletTitle(message, subject = 'Medicina') {
    const clean = String(message || '')
      .replace(/^(fa[çc]a|gere|emita|crie|quero|monte|elabore|escreva|redija)\s+(um|uma)?\s*(apostila|caderno|lista|banco)\s*(de\s+quest[oõ]es|de\s+exerc[ií]cios)?\s*(de|da|do|sobre)?\s*/i, '')
      .replace(/\s+(em\s+pdf|para\s+pdf|em\s+formato\s+pdf|para\s+impress[aã]o)\s*$/i, '')
      .trim();
    if (clean.length > 3) {
      return 'Apostila de Questões: ' + clean.slice(0, 50).charAt(0).toUpperCase() + clean.slice(1, 50);
    }
    return `Caderno de Questões - ${subject}`;
  }

  extractReportTitle(message, subject = 'Medicina') {
    const clean = String(message || '')
      .replace(/^(fa[çc]a|gere|emita|crie|quero|monte|elabore|escreva|redija)\s+(um|uma)?\s*(relat[oó]rio|laudo|parecer|tratado|resumo)\s*(de|da|do|sobre)?\s*/i, '')
      .replace(/\s+(em\s+pdf|para\s+pdf|em\s+formato\s+pdf)\s*$/i, '')
      .trim();
    if (clean.length > 3) {
      return clean.slice(0, 50).charAt(0).toUpperCase() + clean.slice(1, 50);
    }
    return `Relatório Clínico - ${subject}`;
  }

  getSession(sessionId) {
    return this.sessions.get(sessionId) || { id: sessionId, history: [] };
  }
}

const chatServiceInstance = new ChatService();
module.exports = chatServiceInstance;
module.exports.ChatService = ChatService;
module.exports.CHAT_AUTO_MODEL = CHAT_AUTO_MODEL;
module.exports.default = chatServiceInstance;
