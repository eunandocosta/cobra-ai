const CACHE_NAME = 'medtutor-static-v417';
const APP_SHELL = [
  '/',
  '/index.html',
  '/landing.html',
  '/material-icons.css?v=20261005-material-symbols-v3',
  '/material-icons.js?v=20261210-carteirinha-v1',
  '/landing.css?v=20261209-landing-completa-v2',
  '/styles.css?v=20261210-molduras-novas-v1',
  '/design-system.css?v=20261210-exemplo-resolvido-v1',
  '/reader-mode.css?v=20261209-pdf-leitura-v1',
  '/reader-mode.js?v=20261209-pdf-leitura-v1',
  '/quick-generate.css?v=20261207-busca-previa-v1',
  '/quick-generate.js?v=20261207-busca-previa-v1',
  '/session-summary.css?v=20261210-carteirinha-v1',
  '/session-summary.js?v=20261210-carteirinha-v1',
  '/academic-report-renderer.js?v=20261129-erro-422-v1',
  '/topic-report-search.js?v=20261207-busca-previa-v1',
  '/material-tags.js?v=20261207-tags-recupera-v1',
  '/exam-study-planner.js?v=20260927-sce-review-deck-v2',
  '/gamification-rules.js?v=20261210-colecoes-dominio-v1',
  '/mastery-tutor.js?v=20261210-exemplo-resolvido-v1',
  '/avatar/avatar.js?v=20261210-avatar-obrigatorio-v1',
  '/avatar/avatar.css?v=20261210-avatar-obrigatorio-v1',
  '/gamification-frames.js?v=20261210-molduras-novas-v1',
  '/announcement-prompt.js?v=20261005-consent-prompt-v1',
  '/app.min.js?v=20261210-exemplo-resolvido-v1',
  '/manifest.webmanifest',
  '/icons/medtutor-icon-v2.svg?v=20261209-favicon-v1',
  '/icons/medtutor-icon-180.png?v=20261209-favicon-v1',
  '/icons/medtutor-icon-32.png?v=20261209-favicon-v1',
  '/favicon.ico?v=20261209-favicon-v1'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Conteúdo pessoal e geração por IA nunca são persistidos no cache do PWA.
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match(request)) || caches.match('/index.html'))
    );
    return;
  }

  event.respondWith(
    fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    }).catch(() => caches.match(request))
  );
});

// Lembrete de estudo: tocar na notificação traz o MedTutor para a frente.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
    const open = windows.find(client => 'focus' in client);
    return open ? open.focus() : self.clients.openWindow('/inicio');
  }));
});
