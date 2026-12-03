// =============================================================================
// sw.js — Service Worker de la PWA "Geolocalización Consciente"
// Corre en segundo plano (hilo aparte del navegador).
// Precachea el App Shell (incluido ./geo-helper.js) y responde a peticiones
// con estrategias cache-first (mismo origen) y network-first (externos).
// =============================================================================

// Nombre de la caché estática (App Shell). Sube la versión (v2, v3...) al cambiar archivos.
const CACHE_STATIC = 'geo-consciente-v2';

// Nombre de la caché dinámica (recursos de terceros que se vayan pidiendo).
const CACHE_DYNAMIC = 'geo-consciente-dynamic-v2';

// Lista de archivos propios que deben quedar disponibles offline desde la instalación.
const APP_SHELL = [
  './',                 // Raíz del sitio (sirve index.html en muchos hosts)
  './index.html',       // Página principal
  './styles.css',       // Estilos
  './app.js',           // Lógica de UI / Pre-Permiso
  './geo-helper.js',    // Módulo de geolocalización (REQUISITO del laboratorio)
  './manifest.json',    // Manifiesto PWA
  './icon-192.png',     // Icono pequeño
  './icon-512.png'      // Icono grande
];

// Evento "install": se dispara al registrar el SW por primera vez o al cambiarlo.
self.addEventListener('install', (event) => {
  // waitUntil mantiene el SW en "installing" hasta que termine la promesa.
  event.waitUntil(
    // Abrimos (o creamos) la caché estática...
    caches.open(CACHE_STATIC).then((cacheStatic) =>
      // ...y descargamos TODO el App Shell de una vez.
      cacheStatic.addAll(APP_SHELL)
    )
  );
  // Activa este SW de inmediato, sin esperar a que se cierren pestañas viejas.
  self.skipWaiting();
});

// Evento "activate": se dispara cuando el nuevo SW toma el control.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    // Listamos todas las cachés existentes en este origen.
    caches
      .keys()
      .then((keys) =>
        // Borramos en paralelo las cachés que YA NO coinciden con las versiones actuales.
        Promise.all(
          keys
            // Nos quedamos solo con las claves "viejas".
            .filter((key) => key !== CACHE_STATIC && key !== CACHE_DYNAMIC)
            // Cada clave vieja se elimina.
            .map((key) => caches.delete(key))
        )
      )
      // clients.claim() hace que este SW controle las pestañas abiertas de inmediato.
      .then(() => self.clients.claim())
  );
});

// Evento "fetch": intercepta CADA petición de red de la página.
self.addEventListener('fetch', (event) => {
  // Solo nos interesan peticiones GET (no POST, PUT, etc.).
  if (event.request.method !== 'GET') {
    // Si no es GET, dejamos que el navegador la maneje normalmente.
    return;
  }

  // Parseamos la URL para saber si es del mismo origen o externa.
  const url = new URL(event.request.url);

  // Recursos de NUESTRO sitio → estrategia cache-first (rápido y offline).
  if (url.origin === self.location.origin) {
    event.respondWith(cacheFirst(event.request));
  } else {
    // Recursos externos → network-first (datos frescos, con fallback a caché).
    event.respondWith(networkFirst(event.request));
  }
});

/**
 * Estrategia Cache First:
 * 1) Busca en caché.
 * 2) Si no está, va a red, guarda una copia y la devuelve.
 * @param {Request} request
 * @returns {Promise<Response>}
 */
function cacheFirst(request) {
  // ignoreSearch: true → "index.html?foo=1" y "index.html" comparten la misma entrada.
  return caches.match(request, { ignoreSearch: true }).then((respCache) => {
    // Si ya estaba cacheado, lo devolvemos al instante (incluso offline).
    if (respCache) {
      return respCache;
    }

    // Si no estaba, pedimos a la red.
    return fetch(request).then((respNetwork) => {
      // No guardamos respuestas con error (404, 500...) para no "envenenar" la caché.
      if (!respNetwork.ok) {
        return respNetwork;
      }
      // Abrimos la caché estática para guardar la respuesta nueva.
      return caches.open(CACHE_STATIC).then((cacheStatic) => {
        // clone() porque un Response solo se puede leer una vez.
        cacheStatic.put(request, respNetwork.clone());
        // Devolvemos la respuesta original a la página.
        return respNetwork;
      });
    });
  });
}

/**
 * Estrategia Network First:
 * 1) Intenta red.
 * 2) Si hay red, cachea y responde.
 * 3) Si no hay red, busca en caché o responde 503.
 * @param {Request} request
 * @returns {Promise<Response>}
 */
function networkFirst(request) {
  return fetch(request)
    .then((respNetwork) => {
      // Guardamos una copia en la caché dinámica.
      return caches.open(CACHE_DYNAMIC).then((cacheDynamic) => {
        cacheDynamic.put(request, respNetwork.clone());
        return respNetwork;
      });
    })
    // Si la red falla (offline), caemos a caché.
    .catch(() => {
      return caches.match(request).then((respCache) => {
        // Si había una copia vieja, la usamos.
        if (respCache) {
          return respCache;
        }
        // Sin red y sin caché: respuesta de error controlada.
        return new Response('Sin conexión y sin caché disponible.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      });
    });
}
