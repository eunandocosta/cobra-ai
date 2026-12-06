'use strict';

// Tarefas de geração em segundo plano, guardadas na memória do servidor por
// até 30 minutos. Servem aos pedidos que podem levar minutos (ENARE avançado no
// modo flex): o navegador, sobretudo o Safari, pode desistir de uma conexão
// parada por muito tempo, então ele consulta o andamento a cada poucos segundos.
// Se o servidor reiniciar, a tarefa some e o aplicativo recebe 404.

const crypto = require('crypto');

const TTL_MS = 30 * 60 * 1000;
const MAX_JOBS = 500;
const jobs = new Map();

function prune(now = Date.now()) {
  for (const [id, job] of jobs) {
    if (now - job.createdAt > TTL_MS) jobs.delete(id);
  }
  while (jobs.size > MAX_JOBS) jobs.delete(jobs.keys().next().value);
}

function start(uid, task, now = Date.now()) {
  prune(now);
  const id = crypto.randomBytes(12).toString('hex');
  const job = { uid: String(uid || ''), state: 'pending', createdAt: now, outcome: null };
  jobs.set(id, job);
  Promise.resolve()
    .then(task)
    .then(outcome => { job.outcome = outcome; })
    .catch(error => {
      job.outcome = { status: 500, body: { error: 'Erro ao gerar questões', code: 'QUIZ-GENERATION-FAILED', details: String(error?.message || error), retryable: true } };
    })
    .finally(() => { job.state = 'done'; });
  return id;
}

// Só o dono da tarefa a consulta.
function get(id, uid) {
  prune();
  const job = jobs.get(String(id || ''));
  if (!job || job.uid !== String(uid || '')) return null;
  return job;
}

module.exports = { start, get, _jobs: jobs };
