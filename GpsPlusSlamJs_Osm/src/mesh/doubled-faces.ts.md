# `mesh/doubled-faces.ts`

## Purpose

Two faces in one plane that look the same way flicker in both their colours when
the camera moves. This draws such a face in one of the two volumes only.
`buildCity` runs it over the buildings and barriers it draws.

## Public API

- `withoutDoubledFaces(items): T[]` - the items in the same order, each without
  the pieces of its faces that another item covers. An item that loses nothing
  is returned as it is (the same object); one that loses everything has an empty
  mesh. Never throws; a triangle without an area shares nothing.
- `interface DrawnFaces` - `mesh`, `roofVertexRanges` (rewritten for the new
  vertices, as many ranges as it takes), `claim`, and `fronts`, the packed windows
  of `wall-fronts.ts` if it has any: a cut wall keeps them where they were.
- `claim` (`{ tier, areaM2, key }`) - who keeps a shared face: the higher `tier`, then the
  smaller `areaM2`, then the smaller `key`. `buildCity` gives a part 2, a
  building 1 and a barrier 0, and the ground each covers.

## Invariants & assumptions

- **One plane** is within 2 cm and 1 degree, facing the same way. Faces that look
  at each other are left: they are drawn from one side, so only one is ever seen.
- **What is drawn is the union, each spot once.** A hole in a wall is worse than
  the flicker. A winner covers with its whole face even where it loses that to a
  third volume: the claims are a total order, so the highest one on a spot draws
  it. Measured on five dense map cells: 5.9 million points on the walls and roofs,
  none uncovered.
- **The answer does not hang on the order** of the items, nor on their colours. A
  city painted in several looks has one geometry, and it has to be the one each
  look has alone.
- **Overlaps under 0.01 m2 stay**, and pieces under 1 cm2 are dropped as rounding.
- **The meshes are flat-shaded**: a cut piece takes the normal of its face's first
  vertex. Per-vertex `colours` are not carried; no building or barrier has any.
- **Only among the items given.** `buildCity` gives what it draws itself: a
  neighbour that another build draws may stand differently there, so a face
  shared across two builds is still drawn twice.

## Why the face is cut and nothing is moved

- **No depth buffer orders two equal depths.** Measured in three.js over New York,
  the camera moved by 1 to 5 cm, 60 m away: 8 300 pixels changed with the plain
  buffer, 8 000 with a logarithmic and 7 900 with a reversed one, 1 400 after the
  cut, which are the edges that move.
- **Moving one back** by 10 cm changes as few pixels as the cut. By 3 cm it still
  flickers from about 1 km on. It draws both faces and every wall beside a moved
  one has to follow, so the cut does the same for less.
- **A cut costs no triangles**: over 14 dense cells 4.88 million before and after,
  because faces that vanish whole make up for the pieces. It takes 0.3 to 0.6 s
  of a build of 3 to 8 s in the worker, and nothing per picture.

## Examples

```ts
const drawn = withoutDoubledFaces(
  volumes.map((v) => ({
    mesh: v.mesh,
    roofVertexRanges: v.roofVertexRanges,
    claim: { tier: 1, areaM2: footprintArea(v), key: v.feature },
  })),
);
```

## Tests

- `doubled-faces.test.ts` - a tower flush with its podium, a part on its outline,
  a building mapped twice, faces back to back and 5 cm apart, the roof ranges
  after a cut, the union as a property over random walls, and `buildCity` with
  one and two colours and with a skipped neighbour.
- `doubled-faces.test.ts` too - the windows of a cut wall.
- `colour-identity.test.ts` - no volume gets a new colour.
