self.addEventListener("install", e => {
  // Broken optional images must not prevent the vocabulary/app from working offline.
  e.waitUntil(caches.open(CACHE).then(async cache => {
    await cache.addAll(FILES.filter(file => !file.startsWith('visual/images/')).map(file => new Request(file, {cache:'reload'})));
    await Promise.allSettled(FILES.filter(file => file.startsWith('visual/images/')).map(file => cache.add(new Request(file, {cache:'reload'}))));
  }));
});
self.addEventListener('message', e => { if(e.data?.type === 'ACTIVATE_UPDATE') self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k.startsWith('vocab-') && k !== CACHE).map(k => caches.delete(k)))
  ).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if(e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(e.request);
    if(cached) return cached;
    try { const response = await fetch(e.request); if(response.ok) await cache.put(e.request,response.clone()); return response; }
    catch(error) { if(e.request.mode === 'navigate') return cache.match('index.html'); throw error; }
  }));
});
