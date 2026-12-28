// La app abre aunque no haya cobertura. Los datos de las cuentas nunca se guardan aquí.
const SHELL = 'tiqlit-shell-v1';
const FILES = 'tiqlit-files-v1';
const MAX_FILES = 60;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const page = await fetch('/', { cache: 'no-cache' });
    const html = await page.clone().text();
    await (await caches.open(SHELL)).put('/', page);
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    await (await caches.open(FILES)).addAll(assets);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== SHELL && key !== FILES) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') event.respondWith(page(request));
  // Llevan un hash o la versión en la ruta: su contenido no cambia nunca.
  else if (/^\/(assets|ocr)\//.test(url.pathname)) event.respondWith(file(request));
});

async function page(request) {
  try {
    const res = await fetch(request);
    if (res.ok) await (await caches.open(SHELL)).put('/', res.clone());
    return res;
  } catch {
    return (await caches.match('/')) ?? Response.error();
  }
}

async function file(request) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) {
    const cache = await caches.open(FILES);
    await cache.put(request, res.clone());
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_FILES)).map((k) => cache.delete(k)));
  }
  return res;
}
