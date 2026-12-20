# offline-copy.ts

## Purpose

Keeps a copy of `two-phones-check.html` in the browser, so that it opens again in a place without internet. The app has no service worker of its own; this one covers this page only.

## Public API

- `keepOffline()` - copies the page and every file it has loaded from its own site, then starts the worker `public/two-phones-check-sw.js`. Throws words to show when a part is missing or the browser cannot do it.
- `pageAddresses(href)`, `loadedFiles(entries, href)` - what is copied.

## Invariants & assumptions

- Whatever the page may need later must be loaded before the call (the script decoder and its WebAssembly file).
- What the live host adds to a page by itself (`/cdn-cgi/`, for example its measuring script) is left out: it is no part of the page, and its address answers a read with 405. Test hosts add nothing, so only the live site shows such a fault.
- The page is kept under both spellings, with and without `.html`: the site's host forwards one to the other.
- Only the content is kept: a browser refuses to open a page from a forwarded answer.
- The old copy is replaced only when the new one is complete: the files are written first, the page last.
- A page that asks for a built file this visit did not load is of a newer version and is refused, with words to load the page again. Its files would be missing offline.
- The worker answers built files (`/assets/`) from the copy at once and everything else from the network, with the copy after 3 s or a failure. So a new version of the page shows up at the next visit with internet. The host's forward from `.html` is handed on like an answer.
- The worker's scope is the page's own address; no other page of the site is touched.

## Tests

- `offline-copy.test.ts`: the two lists without the host's additions, a newer version, a phone that is full.
- `two-phones-check-sw.test.ts`: what the worker answers when the network forwards, fails or hangs.
- `playwright-tests/two-phones-check.spec.js`: the page opens again offline.
