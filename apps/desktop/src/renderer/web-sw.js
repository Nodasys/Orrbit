/**
 * The web client's service worker (served as /app/sw.js, scope /app/).
 *
 * It only makes the app itself load fast and installable:
 * - /app/assets/* are named by their content and never change: served from the cache
 *   once fetched;
 * - pages go to the network first, so a new version is never hidden; the last page
 *   fetched answers when the network does not.
 * Nothing else goes through it: API calls, sockets, uploads and media are untouched.
 */
const VERSION = "__ORRBIT_VERSION__";
const ASSETS = `orrbit-web-assets-${VERSION}`;
const PAGES = `orrbit-web-pages-${VERSION}`;
const SCOPE = new URL("./", self.location.href).pathname; // "/app/"

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Earlier versions' caches go.
      for (const name of await caches.keys()) {
        if (name.startsWith("orrbit-web-") && name !== ASSETS && name !== PAGES) {
          await caches.delete(name);
        }
      }
      await self.clients.claim();
    })(),
  );
});

async function fromCacheFirst(request) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") await cache.put(request, response.clone());
  return response;
}

async function fromNetworkFirst(request) {
  const cache = await caches.open(PAGES);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") await cache.put(SCOPE, response.clone());
    return response;
  } catch (error) {
    const kept = await cache.match(SCOPE);
    if (kept) return kept;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;
  if (url.pathname.startsWith(`${SCOPE}assets/`)) {
    event.respondWith(fromCacheFirst(request));
  } else if (request.mode === "navigate") {
    event.respondWith(fromNetworkFirst(request));
  }
});
