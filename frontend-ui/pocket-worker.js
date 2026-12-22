// The Vite plugin prepends CACHE and FILES for this version of the offline viewer.
const prefix = 'bashgid-viewer-'
const paths = new Set(FILES)
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await cache.addAll(FILES.map(path => new Request(path, { cache: 'reload', credentials: 'omit' })))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const obsolete = (await caches.keys()).filter(name => name.startsWith(prefix) && name !== CACHE)
    await Promise.all(obsolete.map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (paths.has(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(url.pathname)) || fetch(request)))
    return
  }
  // Never cache online pages, API responses, session redirects, or map tiles.
  if (request.mode !== 'navigate' || !/^\/(?:$|discover\/?$|events(?:\/\d+)?\/?$|journeys(?:\/|$)|places\/|regions\/|routes\/)/.test(url.pathname)) return
  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(CACHE)
    return (await cache.match('/pocket.html')) || Response.error()
  }))
})
