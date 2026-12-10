// Os testes de geração usam uma IA simulada que não sabe responder à checagem cega
// de duas respostas. Como a geração agora falha fechada (questão não conferida não é
// entregue), estes testes trocam a checagem por uma que aprova tudo. A checagem em si
// é testada em tests/ambiguity_check.test.js.
const ambiguity = require('../src/modules/quizzes/ambiguity-check');
ambiguity.checkAmbiguity = async questions => ({
  results: (questions || []).map((question, indice) => ({ indice, id: String(question?.id || ''), verdict: ambiguity.VERDICTS.ok, alsoFits: [], satisfy: [], checkable: true, checked: true, judges: 2 })),
  usage: []
});

// A revisão também falha fechada (10/12/2026): a IA simulada não devolve vereditos, então
// nestes testes "não revisada" vira "mantida". A revisão de verdade continua em .real e é
// testada em tests/question_quality_fixes.test.js.
const review = require('../src/modules/quizzes/question-review');
const realReview = review.reviewGeneratedQuestions.real || review.reviewGeneratedQuestions;
review.reviewGeneratedQuestions = async (questions, deps) => {
  const out = await realReview(questions, deps);
  return out.dropped.length && out.dropped.every(entry => entry.reason === review.NOT_REVIEWED) ? { kept: questions, dropped: [] } : out;
};
review.reviewGeneratedQuestions.real = realReview;
