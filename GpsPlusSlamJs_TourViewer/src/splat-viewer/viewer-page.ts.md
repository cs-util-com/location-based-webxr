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
- What is opened, a line that is damaged, a refused worker and a lost picture:
  `walk-opening.ts`. A dropped file: `file-drop.ts`.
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
