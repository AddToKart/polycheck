/* PolyCheck service worker (offline-first web, M1).
 *
 * Hand-rolled instead of a build-time SW plugin: Next 16 + Turbopack does not
 * need to participate in caching, and this file stays auditable. Bump VERSION
 * whenever the caching policy changes so clients replace old caches.
 *
 * Policy:
 * - App shell (document navigations): network-first, cached per URL, so a page
 *   that was opened before still opens when the connection is gone (a refresh
 *   offline used to land on the error page). This includes the signed-in
 *   pages. That is safe because the server renders NOTHING account-specific
 *   into these documents: every signed-in page is a client-rendered shell that
 *   reads its data from the encrypted, owner-scoped IndexedDB or from the API
 *   (the only per-request value is the CSP nonce, and the cached response keeps
 *   the header that matches it). The documents are still purged on sign-out and
 *   account switch (CLEAR_API_CACHE). A page never opened on this device falls
 *   back to /offline.
 * - VERSION bumped to v6: a page load waits at most NAVIGATION_TIMEOUT_MS for the network when this page is
 *   already saved, then opens the saved copy (weak Wi-Fi used to hang until the browser gave up).
 * - VERSION bumped to v5: signed-in documents are cached again (see above), and
 *   an offline reload also matches the page without its query string.
 * - Immutable assets (/_next/static, icons, fonts): cache-first.
 * - Public, credential-free API reads (the `/health` probe only): network-first
 *   with timeout -> cache.
 * - Everything else under /api, API auth routes, writes (non-GET) and
 *   Socket.IO: never intercepted and never cached.
 * - VERSION bumped to v4 for the new logo, so installed apps drop the old icons.
 * - VERSION bumped to v3: authenticated app-route documents are no longer
 *   cached, and CLEAR_API_CACHE now also purges cached documents.
 * - VERSION bumped to v2 for the PII purge: v1 caches (which held authenticated
 *   /api/users, /api/attendance and /api/dashboard bodies keyed by URL only)
 *   are deleted on activate.
 *
 * IndexedDB is the only offline data store: it is encrypted and owner-scoped,
 * while the Cache API is keyed by URL alone and ignores the session cookie. A
 * cached authenticated body would therefore be served to whichever account
 * opens the browser next — which is why no authenticated read may be cached.
 */
const VERSION = 'polycheck-v6'
const SHELL_CACHE = `${VERSION}-shell`
const API_CACHE = `${VERSION}-api`
const OFFLINE_URL = '/offline'
const PRECACHE_URLS = [
  OFFLINE_URL,
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/manifest.webmanifest',
]

const API_READ_PREFIXES = ['/api/health']
// Responses under these prefixes carry no account data, so they may be cached
// even when the request was credentialed. Everything else must stay out.
const API_SAFE_CACHE_PREFIXES = ['/api/health']
const API_NEVER_CACHE = ['/api/auth']
const API_READ_TIMEOUT_MS = 4000
// With a saved copy of the page, a slow network is not waited on longer than this.
const NAVIGATION_TIMEOUT_MS = 5000

// Never stored as a document: API routes and the Next data endpoints.
const NEVER_CACHE_DOCUMENT_PREFIXES = ['/api/', '/_next/data/']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !key.startsWith(VERSION))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type
  if (type === 'SKIP_WAITING') {
    self.skipWaiting()
    return
  }
  if (type === 'CLEAR_API_CACHE') {
    // Sent by the client on logout and account switch (see register-sw.ts).
    // WEB-09: cached documents are account data too, so the shell cache's
    // document entries are purged alongside the API bodies. Precache entries
    // and immutable assets stay (they carry no account data).
    event.waitUntil(
      Promise.all([caches.delete(API_CACHE), clearShellDocuments()]),
    )
  }
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.pathname.startsWith('/socket.io')) return

  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith(handleNavigation(request))
    return
  }

  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/fonts/') ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/brand-mark.png'
  ) {
    event.respondWith(cacheFirst(request))
    return
  }

  // A cached health timestamp must never calibrate the attendance clock.
  if (request.cache !== 'no-store' && isCacheableApiRead(request, url.pathname)) {
    event.respondWith(networkFirstApi(request))
  }
})

function isApiRead(pathname) {
  if (API_NEVER_CACHE.some((prefix) => pathname.startsWith(prefix))) return false
  return API_READ_PREFIXES.some((prefix) => pathname.startsWith(prefix))
}

/**
 * A credentialed request (Authorization header, or cross-origin) may only reach
 * the cache for the explicitly safe, account-free prefixes.
 */
function requestCarriesCredentials(request) {
  if (request.headers.get('authorization')) return true
  return new URL(request.url).origin !== self.location.origin
}

function isCacheableApiRead(request, pathname) {
  if (!isApiRead(pathname)) return false
  if (!requestCarriesCredentials(request)) return true
  return API_SAFE_CACHE_PREFIXES.some((prefix) => pathname.startsWith(prefix))
}

async function cacheFirst(request) {
  const cached = await caches.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response && response.ok) {
    const cache = await caches.open(SHELL_CACHE)
    cache.put(request, response.clone())
  }
  return response
}

/** A same-origin page navigation: the signed-in pages are account-free client shells (see the policy above). */
function isCacheableDocument(request, pathname) {
  if (requestCarriesCredentials(request)) return false
  return !NEVER_CACHE_DOCUMENT_PREFIXES.some((prefix) => pathname.startsWith(prefix))
}

/**
 * Removes cached document HTML from the shell cache while keeping the precached
 * offline shell and every immutable asset (static assets caching is unchanged
 * by WEB-09). `cache.keys()` exposes each entry's request; the stored
 * `Request.destination` is not reliably serialized, so match by the same
 * public-route + asset rules the write paths use: anything that is neither a
 * precache entry nor an immutable asset is account-scoped document HTML.
 */
async function clearShellDocuments() {
  try {
    const cache = await caches.open(SHELL_CACHE)
    const requests = await cache.keys()
    await Promise.all(
      requests
        .filter((request) => {
          let pathname
          try {
            pathname = new URL(request.url).pathname
          } catch {
            return true
          }
          if (PRECACHE_URLS.includes(pathname)) return false
          if (pathname.startsWith('/_next/static/')) return false
          if (pathname.startsWith('/icons/') || pathname.startsWith('/fonts/')) return false
          if (pathname === '/brand-mark.png') return false
          return true
        })
        .map((request) => cache.delete(request)),
    )
  } catch {
    // A cache miss/failure must never block sign-out.
  }
}

async function handleNavigation(request) {
  const url = new URL(request.url)
  const cacheable = isCacheableDocument(request, url.pathname)
  const cache = cacheable ? await caches.open(SHELL_CACHE) : null
  // The exact page first, then the same page without its query string (a filter or tab in the address).
  const saved = cache
    ? (await cache.match(request)) || (await cache.match(request, { ignoreSearch: true }))
    : await caches.match(request)

  const network = fetch(request).then((response) => {
    // A redirect (for example to the login page) is not the page that was asked for.
    if (cache && response && response.ok && !response.redirected) {
      cache.put(request, response.clone())
    }
    return response
  })
  // When the saved copy wins the race, a later network failure has nobody waiting on it.
  network.catch(() => undefined)

  try {
    if (!saved) return await network
    // A saved copy exists: give the network a few seconds, then open the saved page. The network answer still
    // refreshes the saved copy when it arrives.
    return await Promise.race([
      network,
      new Promise((resolve) => setTimeout(() => resolve(saved), NAVIGATION_TIMEOUT_MS)),
    ])
  } catch {
    if (saved) return saved
    const offline = await caches.match(OFFLINE_URL)
    if (offline) return offline
    return new Response('Offline', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }
}

async function networkFirstApi(request) {
  const cache = await caches.open(API_CACHE)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), API_READ_TIMEOUT_MS)
  try {
    const response = await fetch(request, { signal: controller.signal })
    if (response && response.ok) {
      cache.put(request, response.clone())
    }
    return response
  } catch {
    const cached = await cache.match(request)
    if (cached) return cached
    return Response.error()
  } finally {
    clearTimeout(timer)
  }
}
