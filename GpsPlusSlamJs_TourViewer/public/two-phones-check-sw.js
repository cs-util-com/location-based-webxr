/**
 * Opens `two-phones-check.html` without internet, from the copy the page
 * kept (`src/checks/two-phones/offline-copy.ts`). Its scope is that one
 * page; it never writes and answers nothing but files of the copy.
 */

const CACHE = "two-phones-check";
/** A hotspot without internet may leave a request hanging. */
const PATIENCE_MS = 3000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  event.respondWith(answer(request, url.pathname.includes("/assets/")));
});

/** Built files carry their content in their name, so the copy is as good. */
async function answer(request, copyFirst) {
  const cache = await caches.open(CACHE);
  const copy = await cache.match(request, {
    ignoreVary: true,
    ignoreSearch: request.mode === "navigate",
  });
  if (copy === undefined) return fetch(request);
  if (copyFirst) return copy;
  const late = new Promise((resolve) =>
    setTimeout(() => resolve(copy), PATIENCE_MS),
  );
  const online = fetch(request).then(
    (fetched) => (fetched.ok ? fetched : copy),
    () => copy,
  );
  return Promise.race([online, late]);
}
