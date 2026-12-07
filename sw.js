const scope = self.registration.scope;
const prefix = 'gh900-study-lab:' + scope + ':';
const cacheName = prefix + 'v1.1.0';
const files = [
  './', './index.html', './css/style.css', './js/app.js', './js/quiz.js',
  './js/storage.js', './js/firebase-config.js', './js/firebase-client.js', './js/sync-model.js', './js/sync.js', './data/questions.json', './manifest.webmanifest',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
].map(path => new URL(path, scope).href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(prefix) && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

const sdk = ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js']
  .map(file => 'https://www.gstatic.com/firebasejs/12.6.0/' + file);

self.addEventListener('message', event => {
  if (event.data !== 'cache-firebase-sdk') return;
  event.waitUntil(caches.open(cacheName).then(cache =>
    Promise.allSettled(sdk.map(async url => {
      if (!await cache.match(url)) await cache.add(new Request(url, { mode: 'cors' }));
    }))));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.hash = '';
  if (event.request.mode === 'navigate') url.search = '';
  if (!files.includes(url.href) && !sdk.includes(url.href)) return;
  event.respondWith(caches.open(cacheName)
    .then(cache => cache.match(url.href))
    .then(cached => cached ?? fetch(event.request)));
});
