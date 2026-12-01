let updateStatus = {
  type: 'UPDATE_PROGRESS',
  revision: CACHE,
  phase: 'downloading',
  completed: 0,
  total: FILES.length,
  failed: 0,
};
async function report() {
  const clients = await self.clients.matchAll({ includeUncontrolled: true });
  clients.forEach((client) => client.postMessage(updateStatus));
}
self.addEventListener('install', (e) => {
  // Broken optional images must not prevent the vocabulary/app from working offline.
  e.waitUntil(
    caches
      .open(CACHE)
      .then(async (cache) => {
        async function fetchFile(file) {
          try {
            await cache.add(new Request(file, { cache: 'reload' }));
          } catch (error) {
            updateStatus.failed++;
            if (!file.startsWith('visual/images/')) throw error;
          } finally {
            updateStatus.completed++;
            await report();
          }
        }
        // Bound concurrency so large image libraries do not flood mobile connections.
        for (const files of [
          FILES.filter((file) => !file.startsWith('visual/images/')),
          FILES.filter((file) => file.startsWith('visual/images/')),
        ]) {
          let cursor = 0;
          await Promise.all(
            Array.from({ length: 6 }, async () => {
              while (cursor < files.length) await fetchFile(files[cursor++]);
            }),
          );
        }
        updateStatus.phase = 'ready';
        await report();
      })
      .catch(async (error) => {
        updateStatus.phase = 'failed';
        await report();
        throw error;
      }),
  );
});
self.addEventListener('message', (e) => {
  if (e.data?.type === 'ACTIVATE_UPDATE') self.skipWaiting();
  if (e.data?.type === 'UPDATE_STATUS') (e.ports?.[0] || e.source)?.postMessage(updateStatus);
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('vocab-') && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(e.request);
      if (cached) return cached;
      try {
        const response = await fetch(e.request);
        if (response.ok) await cache.put(e.request, response.clone());
        return response;
      } catch (error) {
        if (e.request.mode === 'navigate') return cache.match('index.html');
        throw error;
      }
    }),
  );
});
