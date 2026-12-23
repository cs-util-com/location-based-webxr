# `page-balls.ts`

**Purpose:** balls that fall out of the picture, down the page and over the
words of the headline.

## Public API

- `PageBalls(headline)`: `add(ball)` with window pixels and pixels per second.
  **Throws** where there is no 2D canvas.
- `fall(ball, dt, words)`: one moment of such a ball, without a browser.
- `drawBall(g, x, y, r, turn)`.

## Invariants & assumptions

- The canvas takes no clicks and is hidden from screen readers.
- Every landing nudges a ball on, so that the drawing comes to an end.

## Example

```ts
new PageBalls(splitWords(heading)).add({
  x: 90,
  y: 400,
  vx: 20,
  vy: 300,
  r: 12,
});
```

## Tests

`heap.test.ts`.
