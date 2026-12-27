# puppet-page.ts

## Purpose

Runs `theater-puppet.html`: wires the hand, the walk, the stage, the replay and AR or the made room.

## Public API

- `startPuppetPage(document, search)` - throws when an element of the page is missing.
- `PuppetProbe` - what the made room puts at `window.__puppet` for the browser test: `lead`, `onPage`, `state`.

## Invariants & assumptions

- A replay stops the leading; after it the figure is led anew and an older path is gone.
- The net is hidden in a replay in AR, where the look of the result is judged. In the made room it stays: it is all there is of the room.
- The person is told when something keeps the figure from the hand by 0.3 m for 0.7 s.

## Tests

`playwright-tests/theater-puppet.spec.js`.
