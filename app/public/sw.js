// Keeps a copy of the whole app, so that it opens without a network, and adds the two headers
// that let the page share memory between threads, which static hosts cannot send themselves.
// The build fills in the list of files and a version made from their contents.
const FILES = [];
const VERSION = 'dev';
const CACHE = `spatial-lab-${VERSION}`;

// A new version waits until every page on the old one has closed, or until the only page open
// asks for it, so that a page never asks for files that have been thrown away.
self.addEventListener('install', (event) =>
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))),
  ),
);

self.addEventListener('activate', (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('spatial-lab-') && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  ),
);

self.addEventListener('message', (event) => {
  if (event.data !== 'take over') return;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {
      const open = all.filter((page) => page.url.startsWith(self.registration.scope));
      if (open.length > 1) event.source.postMessage('other pages');
      else return self.skipWaiting();
    }),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  // The Android package is downloaded as it is, never answered with the app.
  if (url.origin !== self.location.origin || url.pathname.endsWith('.apk')) return;
  event.respondWith(answer(request).then(isolate));
});

async function answer(request) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
  if (kept) return kept;
  // Any other address for a page, such as index.html by name, opens the app.
  return (request.mode === 'navigate' && (await cache.match('./', { ignoreVary: true }))) || fetch(request);
}

function isolate(response) {
  if (response.status === 0) return response;
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
