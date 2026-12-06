const scope = self.registration.scope;
const prefix = 'gh900-study-lab:' + scope + ':';
const cacheName = prefix + 'v1';
const files = [
  './', './index.html', './css/style.css', './js/app.js', './js/quiz.js',
  './js/storage.js', './data/questions.json', './manifest.webmanifest',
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

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !files.includes(event.request.url)) return;
  event.respondWith(caches.open(cacheName)
    .then(cache => cache.match(event.request))
    .then(cached => cached ?? fetch(event.request)));
});
