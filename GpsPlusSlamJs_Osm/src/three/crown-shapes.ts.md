# `three/crown-shapes.ts`

## Purpose

The forest's close-up crown shapes, for the near ring's `detail` crown set (`forest-geometry.ts`, `forest-renderer.ts`):

- stacked conical skirts for conifers;
- clusters of lumpy balls for broadleaf trees.

Each builder lays out its tiers or balls, moves every rim point or ball corner by a seeded jitter, and refits the points to the unit crown.

## Public API

- `tieredFir(seed = 1)`: three stacked skirts, 7 sides, a stepped outline (42 triangles). The `detail` set's mid conifer.
- `detailFir(seed = 1)`: four skirts, 9 sides (72 triangles). The `detail` set's close conifer.
- `clusterCrown(seed = 1)`: three lumpy balls (60 triangles). The `detail` set's mid broadleaf.
- `detailCrown(seed = 1)`: five lumpy balls (100 triangles). The `detail` set's close broadleaf.

Each returns a new non-indexed `BufferGeometry` with `position`, flat `normal` and `color`.

## Invariants & assumptions

- **The renderer's unit crown**, the contract `crownHull` meets:
  - foot at y 0, top at y 1, every point within 0.5 of the y axis (the builders refit their points to this box);
  - a grey `color` shade of 0.86 + 0.18 y, which the tree's tone multiplies;
  - flat normals (`computeVertexNormals` on a non-indexed geometry);
  - closed and wound outward.
- **Skirts**: each tier is a closed cone, a rim of `sides` points, an apex above it and a shallow underside rising to the axis (2 x sides triangles a tier). Each rim point drops by a seeded 0..droop and its radius scales by a seeded 1 +- jitter.
- **Lumps**: each ball is a 20-triangle icosahedron. Each of its corners moves out or in by a seeded 1 +- jitter, once per corner, so a corner shared by faces moves once and no ball opens a crack. The balls overlap; their inner faces are hidden by the depth test.
- **Seeded**: the n-th draw is `stable-jitter.ts` `mixedUnit("crown-<seed>", n)`, so the same seed gives the same crown on every load. Not plain `unit`: over salts that differ only in their last characters its values bunch together, and the jitter would all but vanish. The forest uses seed 1 for every shape (one shared crown per shape).

## Examples

```ts
const close = detailFir(); // 72 triangles, unit sized
```

## Tests

`crown-shapes.test.ts`, per shape:

- its triangle count, non-indexed, with normals and a shade per vertex;
- it fills the unit box;
- the shade is 0.86 + 0.18 y;
- it is closed and wound outward (each edge used once in each direction, a positive enclosed volume);
- the same seed gives the same crown, another seed another.

and for several seeds, that the jitter spreads: `tieredFir`'s first-tier rim radii by over 0.03 of their mean, `clusterCrown`'s first-ball corner factors by at least 0.12.

`crown-shapes.property.test.ts`, per shape and for any seed: the unit box, the shade, closed and wound outward, and for the two skirted conifers every apex face facing up and every underside face facing down (a rim drooped past its underside's centre would fold the skirt while every edge still pairs).
