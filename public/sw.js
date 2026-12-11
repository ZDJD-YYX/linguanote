const CACHE_NAME = 'linguanote-shell-v4'
const APP_SHELL = ['/', '/manifest.webmanifest', '/icons/icon.svg']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)))
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
  )
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api')) return

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME)
        const cached = await cache.match('/')
        const network = fetch(request)
          .then((response) => {
            if (response.ok) event.waitUntil(cache.put('/', response.clone()))
            return response
          })
          .catch(() => null)
        if (cached) {
          event.waitUntil(network)
          return cached
        }
        return (await network) ?? new Response('离线且无缓存', { status: 503 })
      })()
    )
    return
  }

  if (url.pathname.startsWith('/data/ipa/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME)
        const cached = await cache.match(request)
        const network = fetch(request)
          .then((response) => {
            if (response.ok) event.waitUntil(cache.put(request, response.clone()))
            return response
          })
          .catch(() => null)
        if (cached) {
          event.waitUntil(network)
          return cached
        }
        return (
          (await network) ??
          new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
        )
      })()
    )
    return
  }

  event.respondWith(
    caches.match(request).then((hit) => {
      if (hit) return hit
      return fetch(request)
        .then((response) => {
          if (response.ok) {
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()))
            )
          }
          return response
        })
        .catch(() => new Response('', { status: 504, statusText: 'Gateway Timeout' }))
    })
  )
})
