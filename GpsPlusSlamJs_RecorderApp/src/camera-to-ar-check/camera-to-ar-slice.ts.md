# `camera-to-ar-slice.ts`

## Purpose

The Redux state of the camera to AR check and the rules of its list.

## Public API

- `createCheckStore(way)`: the store. `checkActions`: its actions.
- `selectLastTry(state)`: the running or last try, or undefined.
- Types `CheckState`, `Entry`, `Try`, `Way`.

## Invariants

- `entries` holds tries and camera errors in the order they happened. A
  change goes to the last try, also when a camera error came after it.
- Times are milliseconds since the tap; `null` means not reached.
- `tryFailed` keeps the first error of a try: later ones only follow it.
- `tryEnded` leads to the question only when a frame was drawn, else straight
  to the camera.

## Tests

Through `camera-to-ar-flow.test.ts` and `camera-to-ar-page.test.ts`.
