# `ground-raycast.ts`

## Purpose

Finds where a click meets the ground without testing its 566,000 triangles:
three's own raycast took 88 ms for that on a desktop.

## Public API

- `raycastGround(ground, raycaster, hits): void` adds the first hit to `hits`,
  with `distance`, `point`, `object` and `faceIndex` as three gives them.

## Invariants & assumptions

- **The mesh is one of `groundGeometryFor`**
  ([`ground-geometry.ts`](./ground-geometry.ts.md)): rows from the north, two
  triangles per square. The spacing is read from the vertices, so a grid with a
  coarse ring needs nothing extra.
- **One hit, not all.** three lists every hill the ray passes through. A click
  needs the nearest, and stopping there is what keeps a long flat ray cheap.
- **The ground is seen from above only**, as its one-sided material draws it. A
  ray from below passes through.
- The ray's `near` and `far` count, as in three.
- The mesh's `matrixWorld` must be current, as for every raycast of three.

## Examples

```ts
ground.raycast = (raycaster, hits) => raycastGround(ground, raycaster, hits);
```

## Tests

`ground-raycast.test.ts`: 3000 rays on random ground with a coarse ring against
three's own raycast; straight down, on a corner and along a grid line; the
ray's own range.
