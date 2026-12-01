const assert = require('node:assert/strict');
const { buildEvidenceQuery, searchEvidence, buildEvidenceBlock } = require('../src/modules/evidencias/evidencias.service');
const { resolveBetaAccess, BETA_ROLES } = require('../src/shared/beta-access');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  // Acesso beta: só desenvolvedor e admin; sem sessão, ninguém.
  assert.deepEqual([...BETA_ROLES], ['developer', 'admin']);
  const anonymous = await resolveBetaAccess({ headers: {} });
  assert.equal(anonymous.isDeveloper, false, 'sem token não há acesso beta');

  // Termos de busca: palavras úteis e frequentes, sem palavras genéricas.
  const query = buildEvidenceQuery({ title: 'Infarto agudo do miocárdio', subject: 'Cardiologia', text: 'O infarto agudo do miocárdio cursa com troponina elevada. A troponina confirma o infarto; o miocárdio isquêmico responde à reperfusão.' });
  assert.match(query, /infarto/);
  assert.match(query, /troponina/);
  assert.doesNotMatch(query, /\b(para|com|slide|aula)\b/);

  // Bloco do prompt: referências numeradas e instrução de não alterar o material.
  const block = buildEvidenceBlock([{ title: 'Troponina no IAM', journal: 'NEJM', year: '2020', url: 'https://pubmed.ncbi.nlm.nih.gov/1/' }]);
  assert.match(block, /Não altere o material original/);
  assert.match(block, /\[1\] TROPONINA\.\.\. \(2020\)\. Troponina no IAM — NEJM/);
  assert.equal(buildEvidenceBlock([]), '', 'sem artigos, nada entra no prompt');

  // Busca: resultado da Europe PMC normalizado (simulado; a rede não é usada no teste).
  const original = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({ resultList: { result: [{ title: '<b>Troponina</b> e IAM', journalTitle: 'Circulation', pubYear: '2021', pmid: '123' }] } }) });
  try {
    const articles = await searchEvidence('infarto troponina', { maxResults: 1 });
    assert.equal(articles[0].title, 'Troponina e IAM', 'remove marcações HTML do título');
    assert.equal(articles[0].url, 'https://pubmed.ncbi.nlm.nih.gov/123/');
  } finally {
    global.fetch = original;
  }

  // Controles de uso: o relatório e o quiz só consultam quando o desenvolvedor pede, e o nível
  // "super difícil" só existe quando escolhido.
  const relatorios = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'relatorios', 'relatorios.controller.js'), 'utf8');
  assert.match(relatorios, /payload\.validateWithEvidence === true[\s\S]*?resolveBetaAccess\(req\)[\s\S]*?access\.isDeveloper/);
  const quizzes = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'quizzes', 'quizzes.service.js'), 'utf8');
  assert.match(quizzes, /\['iniciante', 'intermediario', 'avancado', 'super_dificil'\]\.includes\(payload\.difficulty\)/);
  console.log('  [PASS] Validação em bases científicas: acesso beta, busca, bloco do prompt e níveis');
})().catch(error => { console.error(error); process.exit(1); });

// Interface: botão beta só para desenvolvedores e nível "super difícil" escolhível.
{
  const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  assert.match(html, /<label id="validateModalEvidenceLabel" hidden/, 'opção beta começa oculta');
  assert.match(html, /<option value="super_dificil">⚫ Super difícil \(estilo ENAMED\/ENARE\)<\/option>/, 'nível super difícil disponível para escolha');
  assert.match(appSrc, /function isBetaDeveloperUser\(\) \{[\s\S]*?role === 'developer' \|\| role === 'admin'/, 'acesso beta só para desenvolvedor e admin');
  assert.match(appSrc, /evidenceLabel\.hidden = !isBetaDeveloperUser\(\);/, 'opção beta só aparece para desenvolvedor');
  assert.match(appSrc, /validateWithEvidence: isBetaEvidenceRequested\(\),/, 'questões pedem a validação quando marcada');
  console.log('  [PASS] Interface beta: opção só para desenvolvedores e nível super difícil escolhível');
}
