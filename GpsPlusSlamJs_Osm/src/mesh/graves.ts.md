# `graves.ts`

## Purpose

Rows of small gravestones in the mapped cemeteries, which hardly ever name a grave.

## Public API

- `buildGraves(features, { frame, groundHeightM?, box }) -> Graves`: one record per
  stone (`places`, `looks`) sorted into `blocks`, for one instanced draw.
- `GRAVE_OUTLINES`, `GRAVE_LOOK_FIELDS`, `GRAVE_BLOCK_FIELDS`: how to read them.
- `rowDirection(lines, outline)`: the direction of the rows.

## Invariants & assumptions

- Rows of 3.4 m with a stone every 2.1 m, along most of the cemetery's paths, else
  along its longest side. 92 % of the places within 9 m of a path hold a stone, 62 %
  elsewhere, and one group of 22 m in eight is left as lawn.
- Clear by 1 m of paths, houses, walls of the cemetery, water, woods, car parks, sports
  grounds and playgrounds, and of mapped trees and graves.
- **The map wins:** a mapped grave (`cemetery=grave`) gets its own stone and room.
- **Plain forms, no writing and no symbol:** by `religion` (narrow for `muslim`, a
  square pillar for `buddhist` and `shinto`), all alike in a war cemetery, else an
  upright stone.
- Every stone comes from the cemetery's key and its place in the rows, so it is the
  same at every visit and from every side. The rows are counted from the cemetery's
  own south-west corner, in a frame of its own, never from the scene's origin.
- Where cemeteries overlap, the stones of the first key stay and others keep 1.6 m
  from them, in whatever order the map was loaded.
- **No limit is measured in the scene's metres,** whose length depends on its origin a
  little: the 1.6 m are metres on the ground, and a road is looked at as far as its edge
  reaches. Else a stone or a whole row at the limit comes and goes with the origin.
- The rows are worked out only where `box` is, however far the cemetery reaches.
- A running track keeps only its band free, not the loop inside it (`paintedPolygons`).

## Tests

`graves.test.ts`: clear ground, no cemetery, rows along paths, the same every time
and from every origin, also just at a limit, forms, mapped graves, overlapping cemeteries, blocks, a
cemetery far larger than the box, a running track.
