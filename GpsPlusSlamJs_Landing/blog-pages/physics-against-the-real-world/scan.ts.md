# `scan.ts`

**Purpose:** the first scene: sweep the dark room into cubes, throw balls.

## Public API

- `Scan(root, pageBalls, onLost)`: **throws** when the figure lacks a part.
  `onLost` is called for every ball that nothing caught.

## Invariants & assumptions

- A drag of 9 pixels or more scans, anything shorter throws.
- A vertical swipe belongs to the page (`touch-action: pan-y`).
- A ball knows only the solid cubes. The room itself is asked only for words.
- The demonstration ends with the reader's first touch or key.
- With less motion a throw shows its end at once, and "Start dark again" takes
  the balls away, because nobody would see them fall.
- The percentage is that of the cubes in the picture. It is counted again when
  the stage gets another shape.
- At most 14 balls; a sleeping one goes first.

## Example

```ts
new Scan(root, new PageBalls(words), () => lost?.add());
```

## Tests

None of its own; what it decides is in modules with tests.
