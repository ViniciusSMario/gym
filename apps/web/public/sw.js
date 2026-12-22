// Mostra uma página de aviso quando a internet cai. De propósito, não guarda telas nem dados do
// sistema no aparelho: tudo vem sempre do servidor, então atualização e saída valem na hora.
const CACHE = 'supineiro-sem-conexao-1';
const PAGE = '/sem-conexao.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(new Request(PAGE, { cache: 'reload' }))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key.startsWith('supineiro-') && key !== CACHE).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.mode !== 'navigate' || new URL(request.url).pathname.startsWith('/api/')) return;
  event.respondWith(fetch(request).catch(async () => (await caches.match(PAGE)) ?? Response.error()));
});
