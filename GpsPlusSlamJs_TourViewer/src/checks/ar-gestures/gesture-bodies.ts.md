# gesture-bodies.ts

## Purpose

Builds the three things of `ar-gestures.html` in code: a statue with a nose, a framed landscape, a post with a sign.

## Public API

- `gestureBody(id)` -> `{ body, halfWidth, height }`. Throws where the browser has no 2D canvas.

## Invariants & assumptions

- One metre at the largest side, base at the origin, front to +z: the stage scales by the item's size in metres and turns by its heading.
- Each has a front and a back that differ, as turning is judged by it.

## Tests

Looked at in the screenshots of `playwright-tests/ar-gestures.spec.js`.
