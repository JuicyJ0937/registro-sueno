// Service worker: guarda la app en el móvil para que abra sin conexión. Las llamadas al servidor no se tocan.
const VERSION = 'sm-3fc98269d8';
const ARCHIVOS = ['./', 'index.html', 'estilo.css', 'app.js', 'datos.js', 'historial.js', 'derivar.js', 'manifest.webmanifest', 'icono.svg', 'icono-192.png', 'icono-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Red primero (para recibir actualizaciones), y si no hay conexión, la copia guardada.
// Una respuesta de error (p. ej. GitHub caído: 404/502) no se guarda: se usa la copia buena si la hay.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const guardada = () => caches.match(e.request, { ignoreSearch: true });
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (!r.ok) return guardada().then((c) => c || r);
        const copia = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copia)); return r;
      })
      .catch(() => guardada().then((r) => r || caches.match('index.html'))),
  );
});
