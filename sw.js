'use strict';
// App-Shell für die installierbare PWA. Das Sprachmodell liegt bewusst in einem
// eigenen Cache (handy-web-model-v1) und wird von js/vendor/modelstore.js verwaltet.

const SHELL = 'handy-web-shell-v8';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './js/app.js',
  './js/engine.js',
  './js/engine_worker.js',
  './js/recorder.js',
  './js/capture-processor.js',
  './js/vendor/rpc.js',
  './js/vendor/ort.js',
  './js/vendor/modelstore.js',
  './js/vendor/asr.js',
  './js/vendor/align.js',
  './js/vendor/gpu_decoder.js',
  './js/vendor/pass_merge.js',
  './js/vendor/guard.js',
  './js/vendor/features.js',
  './js/vendor/tokenizer.js',
  './js/vendor/ortlock.js',
  './vendor/ort/ort.webgpu.min.mjs',
  './vendor/ort/ort-wasm-simd-threaded.asyncify.mjs',
  './vendor/ort/ort-wasm-simd-threaded.asyncify.wasm.gz',
  './assets/tokenizer.json',
  './assets/ctc_tokenizer.json',
  './assets/mel_filters.bin',
  './assets/model/manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL)
      .then(async (cache) => {
        // Explizit am HTTP-Cache vorbei: sonst kann ein Update alte App-Dateien
        // in den neuen SW-Cache übernehmen und die Engine startet nicht mehr.
        const responses = await Promise.all(
          ASSETS.map((u) => fetch(new Request(u, { cache: 'reload' }))),
        );
        for (let i = 0; i < ASSETS.length; i++) {
          if (!responses[i].ok) throw new Error(`${ASSETS[i]}: HTTP ${responses[i].status}`);
          await cache.put(ASSETS[i], responses[i]);
        }
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && !k.startsWith('handy-web-model-')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Hugging-Face-Downloads laufen über modelstore.js

  event.respondWith(
    caches.match(request).then((hit) => {
      if (hit) return hit;
      return fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(SHELL).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(() => {
        if (request.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});
