# `zip-write-check.html` - does a zip survive when Chrome is closed while writing?

## Purpose

A test page that answers one question on a real phone: when Chrome is closed in the middle of `appendEntriesToZipFile` (framework, `storage/zip-append.ts`), is the zip on disk still whole? It makes a zip of about 200 MB, adds 1 MB to it with the real function, and after the page is opened again reads the file back and judges it.

It is **linked from nothing** and is reached by typing its URL.

## Where it is served

- Site build and branch previews: `/recorder/zip-write-check.html`.
- Dev server: `/zip-write-check.html`.
- `?mb=` sets the size of the test file made next, a whole number from 1 to 2000 (default 200).

## On the phone

1. Open the page in Chrome on Android (132 or newer) and press **Make the test file**. Choose where to save it: the phone's own storage, as a cloud folder writes in its own way. It takes twice the size of the file for a moment.
2. If the page offers a larger file, take it: the write is too short to be hit by hand otherwise.
3. Press **Add to the file**. When the page says "Close Chrome now", open the app overview and swipe Chrome away. In some rounds the page first says "Wait": then close Chrome only when it tells you to.
4. Open the page again, press **Check the file** and allow access.
5. Press **Next round**. After five rounds press **Copy result**.
6. Delete the test file afterwards. Each closed write can also leave a copy of the file in Chrome's cache; clearing Chrome's cache in the Android settings frees it.

## Why there are three parts, and rounds that wait

A write has three parts: Chrome copies the old file (1), the new entry is added to the copy (2), and the copy takes the old file's place (3). Parts 1 and 2 never touch the old file. Part 3 differs by platform:

- On a desktop and in the origin private file system it is a rename, over at once.
- On Android a file from the save dialog has a content URI. [Chromium's source](https://github.com/chromium/chromium/blob/main/content/browser/file_system_access/file_system_access_file_handle_impl.cc) keeps the copy in Chrome's cache folder and copies it back over the original at the end. That copy takes time, and the original is incomplete while it runs.

Part 3 is therefore the one that can break the file. When making the file showed that part 3 takes 3 s or more, rounds 2, 4 and 5 wait for it. The summary says how many rounds hit it, and "that part is not tested" when none did.

## Limits

- The check says "whole" for the old file only when its size and time stay the same for 5 seconds after it was read. A browser that begins its copy later than that is not seen, and the check always takes those 5 seconds longer, except when the new file is there.
- "Closed during the write" means that the write was noted as begun and never as ended. A reload or a crash of the page alone counts as well; the page cannot tell them apart.
- Swiping Chrome away may leave its browser process running for a moment, and that process does part 3. A good result then shows what a swipe does, not what a power loss does. "Force stop" in the Android settings is the harder test.
- The time of a cut write is the last one noted, up to about half a second old (a second when the page is in the background).

## Structure

- Markup and inline CSS here; the element ids are the contract with `zip-check-page.ts`.
- `src/zip-write-check/`: `zip-check-main.ts` (entry), `zip-check-session.ts` (the three actions), `zip-check-verdict.ts` (the check), `zip-check-slice.ts` (state and counting), `zip-check-view.ts` (words and buttons), `zip-check-page.ts` (DOM), `zip-check-blocks.ts` (content of the test zip).
- A build entry in `config/vite.config.ts`.

## Tests

`src/zip-write-check/*.test.ts`; `zip-check-page.test.ts` reads this markup and asserts that the page is built and linked from nowhere. No e2e spec: a killed browser process is outside what the suite can drive.
