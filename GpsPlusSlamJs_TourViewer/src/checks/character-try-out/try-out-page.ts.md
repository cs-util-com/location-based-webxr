# try-out-page.ts

## Purpose

Wires the page: the store to the markup, and the finger, the phone or the small play to the figure.

## Public API

- `startTryOut(doc, device?, page?)` - starts it once. Throws when the markup lacks an element.

## Invariants & assumptions

- Each frame the head goes on towards where it is asked to be: half of the way in 0.07 s for a finger, 0.03 s for the phone, 0.22 s back to rest. Chosen by eye.
- With `?play=` in the address it only compares: the skeletons are made in 40 ms of each frame while they are waited for, 6 while the other drawing is seen, and then the play begins anew. A word about the chosen character, when it cannot be read or is not here, stays to be seen; one beside it is replaced without a word.
- The phone's zero is its turn when the hold began.
- The hold ends when the thumb slides 40 px, as everywhere in the theater (`hold-area.ts`).
- The Squirrel is 0.65 of a person in the small play. In a real play it is 0.3 m tall.

## Error reporting

`monitor-start.ts` is the first import: errors are reported under the app name `character-try-out` (the framework's `utils/app-monitor.ts.md`).

## Tests

`try-out-page.test.ts` with a stage and a sensor of its own; `playwright-tests/character-try-out.spec.js`.
