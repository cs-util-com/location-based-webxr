# ar-pointers.ts

## Purpose

Turns the browser's pointer events into the finger events of `ar-gesture.ts`.

## Public API

- `listenToFingers({ root, targetAt, send })` -> `flush()`, `dispose()`. `targetAt` says what is under a finger that lands (`touchTargetAt`).

## Invariants & assumptions

- Moves are told only by `flush()`, once per frame, all fingers in one event. A finger that lands or lifts flushes first, so nothing arrives out of order.
- `root` covers the screen from its corner (client coordinates are the view's) and has `touch-action: none`; without it the browser takes the fingers for scrolling.
- A press that starts on a button inside `root` is the button's.
- The browser may take fingers without telling that they went. The next first finger (`isPrimary`) cancels them all before it lands: nobody knows where they let go.
- A cancelled finger's last moves are dropped, as the gesture is taken back.

## Tests

`ar-pointers.test.ts`; with real touches in `playwright-tests/ar-gestures.spec.js`.
