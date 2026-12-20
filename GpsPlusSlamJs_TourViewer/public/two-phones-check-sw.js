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
  // The page is kept without a query; a file beside it may differ only there.
  const kept =
    request.mode === "navigate" ? request.url.replace(/[?#].*$/, "") : request;
  const copy = await cache.match(kept, { ignoreVary: true });
  if (copy === undefined) return fetch(request);
  if (copyFirst) return copy;
  const late = new Promise((resolve) =>
    setTimeout(() => resolve(copy), PATIENCE_MS),
  );
  // The host sends ".html" on to the address without it. That answer is not
  // "ok", yet the copy in its place would hide every later version.
  const online = fetch(request).then(
    (fetched) =>
      fetched.ok || fetched.type === "opaqueredirect" ? fetched : copy,
    () => copy,
  );
  return Promise.race([online, late]);
}
