# `motion.ts`

**Purpose:** the small rules of movement.

## Public API

- `clamp(v, a, b)`, `mix(a, b, t)`.
- `ease(t)`: soft start and end, for `t` from 0 to 1.
- `glide(from, to, dt, speed)`: one step of a movement that arrives softly. `dt`
  is in seconds; a larger `speed` is quicker. Close to the end it returns `to`
  itself.

## Invariants & assumptions

- `glide` never passes its goal, whatever `dt` is, and it does arrive: the
  drawing stops when nothing moves.

## Example

`x = glide(x, 5, 1 / 60, 6);`

## Tests

`motion.property.test.ts`.
