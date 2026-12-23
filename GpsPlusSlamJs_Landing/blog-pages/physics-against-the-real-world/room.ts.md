# `room.ts`

**Purpose:** the invented living room: boxes and ellipsoids with their colours.
It is what the phone "measures" and what is really there.

## Public API

- `SOLIDS`, `LAMP`, `isWall(name)`, `AXES`, `Vec3`.
- `castRay(from, d): Hit | null`: the first solid along a direction.
- `solidAt(p): Solid | null`: what is at a point.
- `colorAt(solid, x, y, z)`: colour of its surface, as 0xrrggbb.
- `seeded(seed): () => number`: repeatable random numbers from 0 to below 1.

## Invariants & assumptions

- Metres; x to the right, y up, z towards the reader; the floor is at 0.
- Where solids overlap, the later one in the list counts.
- `d` has length 1.

## Example

```ts
castRay([0, 1.5, 4], [0, -0.2, -0.98])?.solid.name;
```

## Tests

`physics.property.test.ts`: a ray stops at a surface. `physics.test.ts`: the
random numbers repeat.
