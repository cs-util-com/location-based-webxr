# puppet-desk.ts

## Purpose

The made room on the page, and a pointer that leads the hand.

## Public API

- `openPuppetDesk(host, content, onFrame) -> PuppetDesk`: `canvas`, `viewer`, `phone()`, `lead(to)`, `onPage(at)`. Throws when the browser draws no 3D.

## Invariants & assumptions

- The pointer moves the hand at the height it has. The wheel, or a second finger, moves it up and down, from -0.4 to 1.4 m.
- The phone is held level 0.6 m behind the pointed place, so another `ahead` moves the hand away from the pointer.

## Tests

`playwright-tests/theater-puppet.spec.js`.
