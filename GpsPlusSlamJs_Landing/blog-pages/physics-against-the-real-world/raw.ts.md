# `raw.ts`

**Purpose:** the surface you get from a mesh of every single depth picture.

## Public API

- `RawSurface`: a `Surface` for `stepBall`.
  - `look(eye, ray)`: makes the mesh for a viewpoint.
  - `refresh()`: the next picture, with new noise.
  - `triangles`, `corner(k)`, `colorOf(k)` for drawing.

## Invariants & assumptions

- The noise is made up: it shows the effect, it is not measured.
- Its random numbers start from a fixed seed.
- No triangle spans a step in depth of more than 0.42 m.

## Example

```ts
raw.look(view.eye, (u, v) => view.ray(u, v));
raw.refresh();
```

## Tests

`raw.test.ts`: it moves by centimetres and lets no ball sleep.
