/**
 * Keeps a copy of this one page in the browser, so that it opens again
 * without internet. The worker that answers from the copy is
 * `public/two-phones-check-sw.js`.
 *
 * Sidecar: `offline-copy.ts.md`.
 */

const PAGE = "two-phones-check";
/** The same name as in the worker. */
const CACHE = "two-phones-check";
/** Reserved by the live host for what it adds to a page by itself. */
const HOST_PATH = "/cdn-cgi/";

/** The page's own address without a query, with and without `.html`. */
export function pageAddresses(href: string): string[] {
  const url = new URL(href);
  url.search = "";
  url.hash = "";
  const bare = url.href.replace(/\.html$/, "");
  return [bare, `${bare}.html`];
}

/**
 * What the page has loaded so far from its own site, each once. The host's
 * own additions are no part of the page, and some refuse to be read.
 */
export function loadedFiles(
  entries: readonly { readonly name: string }[],
  href: string,
): string[] {
  const own = new Set(pageAddresses(href));
  const { origin } = new URL(href);
  return [
    ...new Set(
      entries
        .map(({ name }) => name)
        .filter(
          (name) =>
            name.startsWith(`${origin}/`) &&
            !name.startsWith(`${origin}${HOST_PATH}`) &&
            !own.has(name),
        ),
    ),
  ];
}

/**
 * The page came fresh from the network, its files are those of this visit.
 * A version published in between asks for files that nobody loaded.
 */
function assertSameVersion(
  html: string,
  files: readonly string[],
  href: string,
): void {
  for (const [, path] of html.matchAll(
    /(?:src|href)="([^"]*\/assets\/[^"]*)"/g,
  )) {
    if (!files.includes(new URL(path!, href).href)) {
      throw new Error(
        "There is a newer version of it. Load it again and press the button once more.",
      );
    }
  }
}

/** A redirected answer may not open a page, so only its content is kept. */
async function fresh(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`A part of the page did not load (${response.status}).`);
  }
  return new Response(await response.blob(), {
    headers: {
      "Content-Type": response.headers.get("Content-Type") ?? "text/plain",
    },
  });
}

/**
 * Call it when everything the page may need has been loaded once.
 * Resolves when the copy is complete; throws words to show otherwise.
 */
export async function keepOffline(): Promise<void> {
  if (!("serviceWorker" in navigator)) {
    throw new Error("This browser cannot keep a page.");
  }
  const href = location.href;
  const pages = pageAddresses(href);
  const files = loadedFiles(performance.getEntriesByType("resource"), href);
  const page = await fresh(pages[0]!).catch(() => fresh(pages[1]!));
  assertSameVersion(await page.clone().text(), files, href);
  const parts = await Promise.all(
    files.map(async (url) => [url, await fresh(url)] as const),
  );
  // Written only when all of it is here, the page itself last: an older copy
  // stays usable when the phone has no room for this one.
  const cache = await caches.open(CACHE);
  for (const [url, response] of parts) await cache.put(url, response);
  for (const url of pages) await cache.put(url, page.clone());
  const wanted = new Set([...pages, ...files]);
  for (const { url } of await cache.keys()) {
    if (!wanted.has(url)) await cache.delete(url);
  }
  await navigator.serviceWorker.register(
    new URL(`${PAGE}-sw.js`, pages[1]).href,
    { scope: new URL(PAGE, pages[1]).href },
  );
  await navigator.serviceWorker.ready;
}
