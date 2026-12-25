# viewer-page.ts

## Purpose

The splat viewer page as a module: it opens a file that is chosen or dropped,
or a walk the trainer page hands over, and ties the parts together.

## Public API

- `mountSplatViewer(root, env) -> { dispose() }`. `env` holds what a test
  replaces: the window, the address's options, the log, whether the browser can
  draw, and how a stage is made.

## Invariants & assumptions

- The file is read by `readSplatPackage` alone, a walk handed over by
  `openSplatParts`. Every refusal has words and one way on
  (`viewer-words.ts`), and a second one where the page that made the walk is
  gone: a phone can drop no file.
- Opening another file ends the one before; what is still read of it changes
  nothing.
- **A line that claims the same metres twice counts as damaged** and the file
  is shown without one. Nothing is guessed in its place.
- A refused `blob:` worker or refused WebAssembly is noticed by the browser's
  `securitypolicyviolation` event and said at once, but only while no stretch is
  loaded: after that the picture is there. Any other refusal is only logged. A
  browser that hangs without the event runs into the time limit
  (`stretch-loader.ts`).
- After a lost graphics context everything is made anew at the same place.
- While a walk is in view its frames show the store, in step with the camera;
  else each change does.
- The log names the ways somebody moved freely.
- The log is offered from the first file on, or when an earlier visit or
  another tab left one, and holds all of them, the newest first.

## Example

See `viewer-main.ts`.

## Tests

`viewer-page.test.ts` (jsdom, real files through the real reader),
`playwright-tests/splat-viewer.spec.js`.
