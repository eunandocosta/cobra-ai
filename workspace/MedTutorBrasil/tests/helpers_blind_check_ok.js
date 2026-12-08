// Os testes de geração usam uma IA simulada que não sabe responder à checagem cega
// de duas respostas. Como a geração agora falha fechada (questão não conferida não é
// entregue), estes testes trocam a checagem por uma que aprova tudo. A checagem em si
// é testada em tests/ambiguity_check.test.js.
const ambiguity = require('../src/modules/quizzes/ambiguity-check');
ambiguity.checkAmbiguity = async questions => ({
  results: (questions || []).map((question, indice) => ({ indice, id: String(question?.id || ''), verdict: ambiguity.VERDICTS.ok, alsoFits: [], satisfy: [], checkable: true, checked: true, judges: 2 })),
  usage: []
});
