# photo-poses-spawn.ts

## Purpose

The page's own `LineUp` (`line-up.ts`): the real pose worker and the browser's photo
decoder. `splat-main.ts` imports it at run time, once a sharper version asks for
corrected positions, and the live page (`live-main.ts`) once a recording has no
stored ones, so no other visit loads it or the calculation.

## Public API

- `lineUpPhotos(handheld)` - a `LineUp`; on a phone with the cap on the pixels of all
  photos (the framework's `HANDHELD_PIXELS`).

## Decisions

- **The worker starts from its own address, not from a `blob:`** as the training
  worker does. A `blob:` worker takes the page's security policy along, and that
  policy does not allow WebAssembly; nothing would report it, the search for points
  would only take several times as long. A worker with an address of its own has the
  policy its own response carries, which on this site is none. So the page's
  `script-src` needs no `'wasm-unsafe-eval'`, and `worker-src 'self'` lets the worker
  start. Checked on the built page in Chromium: WebAssembly is refused in the page and
  runs in the worker. The run's log says which it was.
- A site that began to send a policy header with its scripts would change this.

- **Errors of the worker** are reported by the page with the worker's stack
  (`reportWorkerErrors`, the framework's `utils/app-monitor.ts.md`).

## Tests

`photo-poses-spawn.test.ts`: a module worker from an address that is no `blob:`, and
the cap on a phone.
