# code-scanner.ts

## Purpose

Reads a QR code from the camera picture: with the browser's own detector where it works, else with a script decoder that is kept with the page.

## Public API

- `createCodeReader(native?, loadScript?)` - reads one picture, gives the code's text or `null`.
- `scanCodes(video, read, onText, signal)` - looks until `onText` takes a code or `signal` ends it.
- `loadScriptDecoder()` - fetches `zxing-wasm` (reader build, about 1 MB, served with the page). The page calls it once while it is online, so that the offline copy holds it.

## Invariants & assumptions

- The browser's detector can be present and never find anything, when the phone has not downloaded its part of it. After 15 pictures without a code the script decoder looks too.
- A picture is at most 1280 px on its longer side.
- `onText` decides whether a code is the right one; until then the search goes on.

## Tests

- `code-scanner.test.ts`: which decoder is asked when; the real script decoder on the longest code, small and pale.
- `playwright-tests/two-phones-check.spec.js`: a code read from a camera stream.
