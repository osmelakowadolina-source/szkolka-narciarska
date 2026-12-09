const CACHE_PREFIX = 'szkolka-shell:';
const CACHE_NAME = CACHE_PREFIX + self.registration.scope + ':1.29.9';
const SHELL_FILES = [
  './index.html', './domain.js', './manifest.json', './apple-touch-icon.png',
  './icon-192.png', './icon-512.png', './icon-maskable-192.png', './icon-maskable-512.png'
];
const STATIC_CDN = new Set(['www.gstatic.com', 'fonts.gstatic.com', 'fonts.googleapis.com']);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key === 'szkolka-shell-v3' ||
      key.startsWith(CACHE_PREFIX + self.registration.scope + ':') && key !== CACHE_NAME)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

async function fetchShell(event) {
  const cache = await caches.open(CACHE_NAME);
  const request = event.request;
  const url = new URL(request.url);
  const cdn = url.origin !== self.location.origin;
  const cached = await cache.match(request);
  if(cdn && cached) return cached;
  try {
    const response = await fetch(request, cdn ? undefined : {cache:'no-cache'});
    if((response.ok && response.status===200) || (cdn && response.type==='opaque')){
      await cache.put(request,response.clone()).catch(()=>{});
    }
    return response;
  } catch {
    const fallback = cached || (request.mode==='navigate' ? await cache.match('./index.html') : null);
    return fallback || Response.error();
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if(request.method!=='GET') return;
  const url = new URL(request.url);
  const sameScope = url.origin===self.location.origin && url.href.startsWith(self.registration.scope);
  const shellAsset = SHELL_FILES.some(file => new URL(file,self.registration.scope).href===url.href);
  if(sameScope && (request.mode==='navigate' || shellAsset) || STATIC_CDN.has(url.hostname)){
    event.respondWith(fetchShell(event));
  }
});

