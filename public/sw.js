// Service worker FanTravel : l'app s'ouvre sans réseau, avec les dernières données connues.
// - Page et code : la version en ligne d'abord, sinon celle en cache.
// - Fichiers compilés (/assets/…, noms uniques) : depuis le cache, téléchargés une seule fois.
// - Quelques lectures d'API utiles au stade : réseau d'abord, cache en secours.
// Jamais en cache : connexion (/api/auth), temps réel (/socket.io), écritures (POST, PUT…).
const VERSION = 'v4';
const SHELL = `ft-shell-${VERSION}`;
const ASSETS = `ft-assets-${VERSION}`;
const API = 'ft-api';

const SHELL_URLS = ['/', '/icon.svg', '/manifest.webmanifest'];
const API_CACHEABLE = [
  /^\/api\/config$/,
  /^\/api\/me$/,
  /^\/api\/clubs\/[^/]+$/,
  /^\/api\/clubs\/[^/]+\/next-match$/,
  /^\/api\/clubs\/[^/]+\/posts$/,
  /^\/api\/matches\/[^/]+\/(room|stadium)$/,
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(SHELL_URLS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => ![SHELL, ASSETS, API].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Déconnexion : l'app demande d'effacer les données mises en cache.
self.addEventListener('message', (event) => {
  if (event.data === 'clear-api') event.waitUntil(caches.delete(API));
});

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(fallbackUrl ?? request, response.clone());
    return response;
  } catch {
    const cached = await cache.match(fallbackUrl ?? request);
    if (cached) return cached;
    throw new Error('Hors-ligne et rien en cache');
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(ASSETS);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/auth') || url.pathname.startsWith('/socket.io')) return;

  // Téléchargement de « Mes données » et autres réponses d'API ouvertes directement : jamais mises en cache.
  if (request.mode === 'navigate' && url.pathname.startsWith('/api/')) return;
  // Pages sans l'app (légales, fiche publique d'un déplacement) : les garder ici remplacerait l'app hors-ligne.
  if (request.mode === 'navigate' && (/\.(html|txt|xml)$/.test(url.pathname) || url.pathname.startsWith('/deplacement/'))) return;
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, SHELL, '/'));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request));
  } else if (API_CACHEABLE.some((re) => re.test(url.pathname))) {
    event.respondWith(networkFirst(request, API));
  }
});

// ---------- Notifications ----------

self.addEventListener('push', (event) => {
  let data;
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'FanTravel', body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'FanTravel', {
      body: data.body || '',
      icon: '/icon.svg',
      badge: '/icon.svg',
      tag: data.tag,
      renotify: Boolean(data.tag),
      data: { url: data.url || '/' },
    }),
  );
});

// Toucher la notification : revient sur l'app déjà ouverte, sinon l'ouvre, sur la bonne page.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const existing = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (existing) return existing.navigate(target).then((w) => (w ?? existing).focus());
      return self.clients.openWindow(target);
    }),
  );
});
