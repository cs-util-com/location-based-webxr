# screen-on.ts

## Purpose

Decides when the live page keeps the phone's screen on. The page tells people to put the
phone down; a screen that then goes dark stops the training, and the browser may drop the
page with a splat that is not saved.

## Public API

- `keepScreenOn({ store, guard, log })`: watches the store and returns what stops it.
  `guard` starts the framework's `guardRun`, which holds the browser's screen wake lock and
  asks for it again when it is lost.
- `WAITS_MS`: 10 minutes.

## Invariants & assumptions

- On from the chosen recording to the end of the last piece, a pause included, and
  `WAITS_MS` at most while it asks how much of a long walk is made; not while a run that came back waits for an answer.
- After the run it stays on until the splat, both of two, or the finished pieces of a walk, are saved or exported, `WAITS_MS` at most: a
  phone forgotten on the table must not stay on all night. Nothing to save: off at once.
- The log says when the screen is held, when the device takes that away, and when the page
  is hidden or back. A dark screen without a line before it means that the lock was held
  and did not help.

## Tests

`screen-on.test.ts`.
