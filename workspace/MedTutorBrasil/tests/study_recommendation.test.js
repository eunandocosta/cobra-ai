require('dotenv').config();
const assert = require('assert');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const quizzesService = require('../src/modules/quizzes/quizzes.service');
const quizzesController = require('../src/modules/quizzes/quizzes.controller');

(async () => {
  console.log('🧪 Testando sugestão pedagógica de geração...');
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalGetModel = GoogleGenerativeAI.prototype.getGenerativeModel;
  let capturedPrompt = '';
  let mockedCount = 12;

  try {
    process.env.GEMINI_API_KEY = 'test-api-key';
    GoogleGenerativeAI.prototype.getGenerativeModel = function (options) {
      assert.strictEqual(options.model, 'gemini-3.5-flash-lite');
      return {
        generateContent: async prompt => {
          capturedPrompt = prompt;
          return { response: { text: () => JSON.stringify({
            generationMode: 'science_based',
            examStyle: 'bloom',
            difficulty: 'balanced',
            suggestedCount: mockedCount,
            confidence: 84,
            contentProfile: 'basico',
            rationale: 'O material enfatiza estruturas e relações conceituais.'
          }) } };
        }
      };
    };

    const result = await quizzesService.recommendStudyGeneration({ materials: [
      { name: 'Anatomia do tronco', text: 'Conteúdo real distribuído ao longo da aula. '.repeat(20) }
    ] });
    assert.strictEqual(result.generationMode, 'science_based');
    assert.strictEqual(result.suggestedCount, 12);
    assert.strictEqual(result.difficulty, 'balanced');
    assert.strictEqual(result.model, 'gemini-3.5-flash-lite');
    assert(capturedPrompt.includes('Conteúdo real distribuído'));
    console.log('  [PASS] Serviço prioriza Flash-Lite para recomendação e valida saída estruturada');

    // Sem teto de 30: a sugestão acompanha o material, com teto só de segurança em 100.
    mockedCount = 45;
    const larger = await quizzesService.recommendStudyGeneration({ materials: [
      { name: 'Aula longa', text: 'Conteúdo real distribuído ao longo da aula. '.repeat(20) }
    ] });
    assert.strictEqual(larger.suggestedCount, 45);
    mockedCount = 400;
    const capped = await quizzesService.recommendStudyGeneration({ materials: [
      { name: 'Aula longa', text: 'Conteúdo real distribuído ao longo da aula. '.repeat(20) }
    ] });
    assert.strictEqual(capped.suggestedCount, 100);
    console.log('  [PASS] Quantidade sugerida passa de 30 e fica limitada a 100');

    // A IA vê só amostras: o tamanho real e o número de aulas entram no prompt e dão um piso.
    mockedCount = 8;
    const wholeSubject = await quizzesService.recommendStudyGeneration({
      totalMaterials: 12,
      materials: [
        { name: 'Aula 1', text: 'Conteúdo real distribuído ao longo da aula. '.repeat(20), totalChars: 20000 },
        { name: 'Aula 7', text: 'Outro conteúdo real ao longo da aula. '.repeat(20), totalChars: 20000 }
      ]
    });
    assert(capturedPrompt.includes('O pedido cobre 12 materiais'));
    assert(capturedPrompt.includes('texto completo: 20.000 caracteres'));
    assert.strictEqual(wholeSubject.suggestedCount, 100);
    const oneLesson = await quizzesService.recommendStudyGeneration({ materials: [
      { name: 'Aula 1', text: 'Conteúdo real distribuído ao longo da aula. '.repeat(20), totalChars: 24000 }
    ] });
    assert.strictEqual(oneLesson.suggestedCount, 12);
    console.log('  [PASS] Tamanho real do material entra no prompt e define um piso para a sugestão');
    mockedCount = 12;

    await assert.rejects(
      () => quizzesService.recommendStudyGeneration({ materials: [{ name: 'Aula', text: 'curto' }] }),
      error => error.statusCode === 400
    );
    await assert.rejects(
      () => quizzesService.recommendStudyGeneration({ materials: [{ name: 'Aula', text: 'x'.repeat(12001) }] }),
      error => error.statusCode === 413
    );
    console.log('  [PASS] Serviço recusa amostras ausentes/curtas e excedentes');

    let status = 0;
    let body = null;
    await quizzesController.recommendStudyGeneration({ body: { materials: [{ name: 'Aula', text: 'curto' }] } }, {
      status(code) { status = code; return this; },
      json(value) { body = value; return this; }
    });
    assert.strictEqual(status, 400);
    assert(body.error);
    console.log('  [PASS] Controller responde com erro de validação explícito');
  } finally {
    GoogleGenerativeAI.prototype.getGenerativeModel = originalGetModel;
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalApiKey;
  }
  console.log('🎉 Testes de sugestão pedagógica concluídos.');
})().catch(error => {
  console.error('❌ Testes de sugestão pedagógica falharam:', error);
  process.exit(1);
});
