const CACHE_NAME = 'acade-quiz-v18';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/manifest.json',
  '/assets/css/style.css?v=5',
  '/assets/js/content-renderer.js?v=2',
  '/assets/js/app.js?v=7',
  '/assets/js/api.js',
  '/assets/js/auth.js',
  '/assets/js/dom.js',
  '/assets/js/math.js',
  '/assets/js/practice.js',
  '/assets/js/quiz.js',
  '/assets/js/state.js',
  '/assets/js/ui.js',
  '/assets/js/utils.js',
  '/assets/vendor/katex/katex.min.css?v=1',
  '/assets/vendor/katex/katex.min.js?v=1',
  '/assets/vendor/katex/contrib/auto-render.min.js?v=1',
  '/politica-de-confidentialitate.html',
  '/SIGLA2.jpg'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return Promise.all(
        ASSETS_TO_CACHE.map(url => cache.add(url).catch(err => console.warn('Cache error for:', url, err)))
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.filter(name => name !== CACHE_NAME).map(name => caches.delete(name))
      );
    })
  );
  self.clients.claim();
});

// Network-First strategy: always loads the freshest code, falls back to cache offline
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.location.origin)) {
    return;
  }
  
  if (event.request.url.includes('/.netlify/functions/')) {
    return;
  }

  try {
    const reqUrl = new URL(event.request.url);
    if (
      reqUrl.pathname.startsWith('/admin') ||
      reqUrl.pathname.startsWith('/assets/js/admin') ||
      reqUrl.pathname.startsWith('/assets/css/admin')
    ) {
      return;
    }
  } catch (e) {}

  // Cache-First for immutable local vendor assets (KaTeX JS/CSS and .woff2 fonts)
  if (event.request.url.includes('/assets/vendor/katex/')) {
    event.respondWith(
      caches.match(event.request).then(cached => {
        if (cached) return cached;
        return fetch(event.request).then(response => {
          if (response && response.status === 200 && response.type === 'basic') {
            const responseToCache = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseToCache));
          }
          return response;
        });
      })
    );
    return;
  }

  // Network-First with 3.5s timeout so weak mobile connections fall back to cache quickly
  event.respondWith(
    (async () => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);
      try {
        const response = await fetch(event.request, { signal: controller.signal });
        clearTimeout(timeoutId);
        if (response && response.status === 200 && response.type === 'basic') {
          const responseToCache = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseToCache));
        }
        return response;
      } catch (err) {
        clearTimeout(timeoutId);
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (event.request.mode === 'navigate') {
          return caches.match('/index.html', { ignoreSearch: true });
        }
        throw err;
      }
    })()
  );
});
