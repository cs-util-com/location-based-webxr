# ar-gesture-player.ts

## Purpose

Test-only: `gesturePlayer({ view, pose, params })` plays finger events (`down`, `move`, `up`, `cancel`, `reset`) into `gestureStep` and keeps the item as a store would: an edit is applied, a preview is not. `shown()` is the pose on the screen; `edits`, `taps` and `last` say what came out. `more` holds what only some scenes have (`groundAt`, `pushesUnseen`), `groundY` the height of the ground.

## Tests

Used by the example, property and sweep tests of `ar-gesture.ts`.
