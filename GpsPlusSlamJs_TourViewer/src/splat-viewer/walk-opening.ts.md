# walk-opening.ts

## Purpose

Opens a splat package into the page's picture and keeps it there: a saved splat, or the
finished pieces of a run.

## Public API

- `createWalkOpening(deps) -> { open, again, show, close, dispose }`.
  - `open(source)` reads the package `source.read()` gives and shows it, `keep` stretches at
    once, from the start of the walk or `from` a metre, walking or not. `bytes` is null for what
    the page made itself: then no new log begins. Never rejects: what
    is wrong is `trouble` in the viewer's state.
  - `again()` makes the picture anew after it was lost, at the same place.
  - `show()` is the walk in motion, null while nothing is shown.
  - `close()` takes the picture away and opens the cover.
- `deps`: the store, what lies over the picture, the hands, the log, how a stage is made, and
  the element whose styles hold the colours.

## Invariants & assumptions

- Opening another walk, or closing, ends the one before; what is still read of it changes
  nothing.
- **A line that claims the same metres twice counts as damaged** and the file is shown
  without one. Nothing is guessed in its place.
- A refused `blob:` worker or refused WebAssembly is noticed by the browser's
  `securitypolicyviolation` event and said at once, but only while no stretch is loaded: after
  that the picture is there. Any other refusal is only logged. A browser that hangs without
  the event runs into the time limit (`stretch-loader.ts`).
- Any trouble is logged once and takes the picture away, so its graphics memory is free.
- The window's size, its colours and a hidden tab reach the picture from here.

## Example

See `../splat-live/live-opening.ts`.

## Tests

`walk-opening.test.ts` and `../splat-live/live-opening.test.ts` (real files through the real
reader), `playwright-tests/splat-open-saved.spec.js`.
