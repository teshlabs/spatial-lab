// Keeps a copy of the whole app, so that it opens without a network, and adds the two headers
// that let the page share memory between threads, which static hosts cannot send themselves.
// The build fills in the list of files and a version made from their contents.
const FILES = ["android.html","assets/YesevaOne-Regular-DAnDqHWE.ttf","assets/asphalt-Dhz60X8P.webp","assets/bake.worker-B_F_GT09.js","assets/barlow-condensed-latin-500-normal-BgYH2mbd.woff2","assets/barlow-condensed-latin-600-normal-DepVgxBB.woff2","assets/barlow-condensed-latin-700-normal-v1xN8_Wq.woff2","assets/barlow-condensed-latin-ext-500-normal-yA5ONLQ9.woff2","assets/barlow-condensed-latin-ext-600-normal-18ESti3H.woff2","assets/barlow-condensed-latin-ext-700-normal-CwuXbfVR.woff2","assets/barlow-condensed-vietnamese-500-normal-DjeaNLFD.woff2","assets/barlow-condensed-vietnamese-600-normal-A5AYRdjN.woff2","assets/barlow-condensed-vietnamese-700-normal-DYeBwlKR.woff2","assets/board-sYmVJBBU.webp","assets/brushed-D9ctDWxK.webp","assets/capture.worklet-CBtAchY9.js","assets/charcoal-DuZIpXcj.webp","assets/check-worklet-BHtPOsca.js","assets/clay-DqnfBkyt.webp","assets/clock.worker-DyPZJv70.js","assets/cloth-EwSoTV5j.webp","assets/compressed.worker-JBHyg8sz.js","assets/concrete-DP394PoV.webp","assets/cream-C6kzs3mq.webp","assets/danfo-BJuiHlzn.webp","assets/danfo-latin-400-normal-CVrqDEOj.woff2","assets/eko-D62jmeAk.webp","assets/geist-sans-latin-600-normal-DFOURf8L.woff2","assets/harmattan-Lb-32vC1.webp","assets/index-CMaT1xSf.css","assets/index-DWmPv8nP.js","assets/knob-1IHVaU7V.webp","assets/knob-amber-C9m1eRLi.webp","assets/knob-brass-B7b70DkB.webp","assets/knob-brown-Cp4SUY9C.webp","assets/knob-cream-D11Zr2Ul.webp","assets/knob-crimson-CcSAzHs0.webp","assets/knob-gold-BDmvgLvP.webp","assets/knob-green-U5c42IAq.webp","assets/knob-orange-CXmFTkOM.webp","assets/knob-purple-Bd8vWZrx.webp","assets/knob-red-llnzkxJu.webp","assets/knob-vermilion-D7L7YVjc.webp","assets/lagoon-GqIW_U0-.webp","assets/late.worker-Dj-_0cEo.js","assets/loudness.worker-1jiDlGso.js","assets/measure.worker-BcbAJDAG.js","assets/metal-CyKTOvJr.webp","assets/more.worker-BdxMllPP.js","assets/paint-B3-XLCEY.webp","assets/peaks.worker-BCzl0OmS.js","assets/reader.worker-CmpNOOys.js","assets/worker-C-mlNGGE.js","assets/worker-D1UaE3hf.js","assets/worker-DFdXmTXh.js","assets/worker-DMl4jPzX.js","assets/worker-DdWW4ScJ.js","assets/worker-Dg644qSk.js","assets/worker-ixwcElOF.js","assets/worker-mzAc02dR.js","assets/worklet-CBkMhmrT.js","engine.wasm","filters/3oa_ambient_l.wav","filters/3oa_ambient_r.wav","filters/3oa_direct_l.wav","filters/3oa_direct_r.wav","filters/LICENSE.txt","filters/NOTES.md","filters/PATENTS.txt","fonts/LICENSE.txt","heads/SADIE-LICENSE.txt","heads/SOURCE.txt","heads/directions.f32","heads/field-D1.f32","heads/field-H5.f32","heads/field-H6.f32","heads/field-H8.f32","heads/head-D1.s16","heads/head-H5.s16","heads/head-H6.s16","heads/head-H8.s16","heads/heads.json","icons/192.png","icons/512.png","icons/icon.svg","icons/maskable.png","./","licences/lamejs.txt","licences/rooms.txt","manifest.webmanifest","models/listener.bin","stretch.wasm"];
const VERSION = 'f1c00a9fc6bc';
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
