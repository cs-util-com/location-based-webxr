# `page-balls.ts`

**Purpose:** balls that fall out of the picture, down the page and over the
words of the headline.

## Public API

- `PageBalls(headline)`: `add(ball)` with window pixels and pixels per second.
  **Throws** where there is no 2D canvas.
- `pageBall(ball)`: such a ball in page pixels.
- `drop(ball, dt, words)`: one moment of it, without a browser.
- `fall(ball, dt, words)`: the same, but the words can hold the ball for ever.
- `drawBall(g, x, y, r, turn)`.

## Invariants & assumptions

- The canvas takes no clicks and is hidden from screen readers.
- **Every ball leaves the page,** so that the drawing comes to an end. Every
  landing nudges it on. One that lies in the gap between two words, for a second
  or for 8 seconds after it left the picture, falls through them.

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
