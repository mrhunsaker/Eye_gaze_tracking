/* Offline cache for the Eye Gaze Study app.
 *
 * Serves previously downloaded CDN assets (MediaPipe model + WASM, MAIDR) and
 * app static files from cache when the network is unavailable, so a laptop
 * without internet can still run sessions after the first online run. App
 * pages themselves are network-first so updates land on the next reload.
 */

const CACHE = "eyegaze-offline-v1";
const CDN = /^https:\/\/(cdn\.jsdelivr\.net|storage\.googleapis\.com)\//i;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  let url;
  try {
    url = new URL(event.request.url);
  } catch (e) {
    return;
  }
  const isCdn = CDN.test(url.href);
  const isApp = url.origin === self.location.origin;
  if (!isCdn && !isApp) return;
  // Never cache server endpoints — they are local and dynamic.
  if (isApp && /^\/(env\.json|save|save-config|sessions|session-file|session-delete|open-folder|llm)/.test(url.pathname)) return;

  if (isApp && !/\.(js|mjs|css|wasm|task|ico|svg|png|jpg|webp)$/.test(url.pathname)) {
    event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(event.request, { ignoreVary: true });
    if (hit) return hit;
    try {
      const res = await fetch(event.request);
      if (res && (res.ok || res.type === "opaque")) cache.put(event.request, res.clone());
      return res;
    } catch (e) {
      return hit || Response.error();
    }
  })());
});
