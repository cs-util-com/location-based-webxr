# `water-crossings.ts`

## Purpose

How far a bridge has to go over open water at a place on it: what decides whether an
invented pillar may stand there ([`bridge-pillars.ts`](bridge-pillars.ts.md)).

## Public API

Inside `mesh/` only.

- `waterCrossings(features, frame)` returns `(p, along) => Crossing | undefined`: where
  the water begins and ends on the straight line through `p` in the direction `along` (a
  unit vector), metres from `p`, so the first is at most 0. `undefined` where `p` is not
  in open water.

No error modes.

## Invariants and assumptions

- **Along a straight line, not along the mapped ways.** A bridge is cut into ways where
  a tag changes, also in the middle of a river. On a curved bridge the length is that of
  the tangent.
- Open water is what `openWaterAmong` finds: areas, and the sea by its coast line. Areas
  that meet within 1 m are one water. An island ends it.
- **The sea needs a coast on both sides,** each with the sea on its right. With one coast
  the other bank is not in the download, and land lies behind it: near New York a one-sided
  answer put half a borough into the sea. So a long bridge over a bay whose far coast lies
  in another cell counts as on land.
- Each question reads every edge of the water once: under 0.3 s for all bridges of a
  dense cell in Node on a server CPU.

## Example

```ts
const crossingAt = waterCrossings(features, frame);
const crossing = crossingAt(p, { x: 1, y: 0 });
const metres = crossing === undefined ? 0 : crossing[1] - crossing[0];
```

## Tests

`water-crossings.test.ts`: both sides of a place, a slanted bridge, water in pieces, an
island, the sea from two coasts and not from one, water in a tunnel.

`water-crossings.property.test.ts`: a crossing holds its place, and a bridge
mapped the other way round has the same one, mirrored.
