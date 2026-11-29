/* РемонтСервис — офлайн-кэш */
const CACHE = 'remont-service-v7';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* приём «Поделиться»: formData + файлы → IndexedDB → редирект в приложение */
const SHARE_CACHE_DB = 'remont_service_share_v1';
function shareDBOpen() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SHARE_CACHE_DB, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('pending')) d.createObjectStore('pending');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function shareStore(entry) {
  return shareDBOpen().then((d) => new Promise((resolve, reject) => {
    try {
      const tx = d.transaction('pending', 'readwrite');
      tx.objectStore('pending').put(entry, 'last');
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    } catch (e) { reject(e); }
  }));
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method === 'POST' && req.url.indexOf('http') === 0) {
    let sharePath = '/share';
    try { sharePath = new URL('./share', self.registration.scope).pathname; } catch (err) { /* ignore */ }
    if (new URL(req.url).pathname.replace(/\/+$/, '') === sharePath.replace(/\/+$/, '')) {
      e.respondWith((async () => {
        try {
          const form = await req.formData();
          const files = [];
          const list = form.getAll('files');
          for (let i = 0; i < list.length; i++) {
            const f = list[i];
            if (f && typeof f.arrayBuffer === 'function' && f.size) {
              files.push({ name: f.name || 'вложение', type: f.type || 'application/octet-stream', data: await f.arrayBuffer() });
            }
          }
          await shareStore({
            title: String(form.get('title') || ''),
            text: String(form.get('text') || ''),
            url: String(form.get('url') || ''),
            files, ts: Date.now()
          });
        } catch (err) { /* приём всё равно редиректит */ }
        return Response.redirect(new URL('./#/media?share=1', self.registration.scope), 303);
      })());
      return;
    }
  }
  if (req.method !== 'GET' || req.url.indexOf('http') !== 0) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((resp) => {
          const copy = resp.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
          return resp;
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((resp) => {
        const copy = resp.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        return resp;
      });
    })
  );
});
