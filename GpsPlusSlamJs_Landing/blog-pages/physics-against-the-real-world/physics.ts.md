# `physics.ts`

**Purpose:** a grid of cubes that collects distance readings, and a ball that
can hit it.

## Public API

- `Grid(cell, origin, dims)`, `roomGrid(cell, offsetX?, offsetZ?)`:
  `indexAt(p)`, `center(i)`, `addReading(from, d)`, `cubeSeen(from, d)`,
  `clear()`, `contact(p, r, out)`. An index is -1 outside of the grid.
- `newBall`, `stepBall(ball, surface, onHit?)`, `bump(a, b)`,
  `aim(from, to, time)`, `STEP`, `RADIUS`.
- `Surface`: anything a ball can hit; `restless` ones let no ball sleep.

Nothing here throws.

## Invariants & assumptions

- **Same grid and same throw give the same path to the last digit:** fixed
  steps, no clock, no random numbers. The desk scene shows this to the reader.
- `addReading` only counts. The caller decides when a cube becomes `solid`.
- A ball inside a cube leaves by the nearest free side.
- Air resistance and spin are left out.

## Example

```ts
const ball = newBall(from, aim(from, to, 0.5), 0.6);
while (!ball.asleep) stepBall(ball, grid);
```

## Tests

`physics.test.ts`: repeatable paths, rest, falling through what was not scanned.
`physics.property.test.ts`: points and cubes, rays, aim, bumping balls.
