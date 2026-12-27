// Service worker: permite usar la app sin conexión.
// Estrategia "stale-while-revalidate": responde al instante desde la caché y
// la actualiza en segundo plano, así que los cambios se ven al abrir la app
// por segunda vez. Sube el número de versión para vaciar la caché antigua.

const CACHE = 'microexams-v4';

const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/styles.css',
  'js/app.js',
  'js/exam.js',
  'js/question.js',
  'js/store.js',
  'js/ui.js',
  'js/views/home.js',
  'js/views/quiz.js',
  'js/views/results.js',
  'js/views/session-card.js',
  'js/views/setup.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'exams/index.json',
];

async function precache() {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL);
  // Los bancos incluidos también deben funcionar sin conexión desde la primera visita.
  try {
    const index = await (await fetch('exams/index.json', { cache: 'no-cache' })).json();
    const files = Array.isArray(index) ? index : (index?.exams ?? []);
    const banks = files.filter((file) => typeof file === 'string' && /^[\w-][\w.-]*\.json$/.test(file));
    await cache.addAll(banks.map((file) => `exams/${file}`));
  } catch {
    // Sin índice o sin red: los bancos se guardarán la primera vez que se abran.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      const refresh = fetch(request.url, { cache: 'no-cache' })
        .then((response) => {
          if (response.ok) cache.put(request, response.clone());
          return response;
        })
        .catch(() => null);
      if (cached) {
        event.waitUntil(refresh);
        return cached;
      }
      return (await refresh) ?? new Response('Sin conexión', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }),
  );
});
