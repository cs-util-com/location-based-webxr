# `mesh/on-rises.ts`

## Purpose

More points for flat faces that lie on the ground, only where the ground would
come through them. Streets (`roads.ts`) and pavements (`pavements.ts`) share it.

## Public API

Internal to the library.

- `splitOnRises(triangles, frame, sample, maxRiseM?) -> Triangle[]` - the same area
  in the same turn, with every edge split at the highest rise of the ground over it
  while that is more than `maxRiseM`. No error modes; a height that is not a number
  is 0.
- `MAX_RISE_M` (4 cm, the default), `PROBE_M` (1.5 m): how much the ground may rise,
  and how often an edge looks at it.

## Invariants & assumptions

- **Shared corners are one object.** An edge is known by its two corners, so both
  triangles at it get its point and the strip does not tear.
- **Dips are bridged,** and a slope is no rise: even ground costs nothing.
- Only edges are looked at. A peak inside a triangle that touches no edge stays; the
  strips are a few metres wide and the ground's posts 12 m apart.

## Example

```ts
const finer = splitOnRises(band, frame, groundHeightM, 0.09);
```

## Tests

`on-rises.test.ts`: even ground, slopes, dips, the allowed rise, the whole area
without a crack. `roads.test.ts` and `pavements.test.ts` test it on real strips.
