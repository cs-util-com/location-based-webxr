# viewer-main.ts

## Purpose

Entry of `splat/view/index.html`: mounts the splat viewer with the real
picture, the page's address, the device and the log.

## Invariants & assumptions

- A device whose first pointer is a finger counts as a phone: it holds fewer
  stretches (`near-stretches.ts`) and draws at most 1.5 real pixels per CSS
  pixel, a computer 2. Neither was measured on a phone.
- The log names the browser, the model and the window, never the file.
- It exports nothing and does nothing on a page without `#viewer-root`.

- **Error reports:** `./monitor-start` is the first import, so that an error in
  any later module is reported (`monitor-start.ts.md`).

## Tests

`playwright-tests/splat-viewer.spec.js`.
