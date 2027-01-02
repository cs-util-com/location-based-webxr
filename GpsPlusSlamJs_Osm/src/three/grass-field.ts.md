# `three/grass-field.ts`

## Purpose

The grass round the camera: one instanced draw of the patches of `GrassCover` that are
near and in view, chosen anew for every frame that is drawn.

## Public API

- `new GrassField(colourAt)`: `colourAt(into, x, y, kind)` writes the linear colour of the
  ground at a place of the cover.
- `mesh`: to add to the scene; its frame is the cover's (x east, y up, z south).
- `show(cover | undefined)`: what to plant.
- `follow(camera, isWanted)`: once a frame, before it is drawn.
- `advance(atMs)`: the wind's clock. Without calls the grass stands still.
- `moves`: whether blades within 30 m are in view, so that a page asks for frames.
- `drawn`: patches and triangles of the last `follow`.
- `dispose()`.
- `GRASS_LEVELS`, `GRASS_REACH_M` (60), `GRASS_MAX_PATCHES` (312).

## Invariants & assumptions

- **Under 60,000 triangles.** A patch is 0.5 m wide to 4 m from the eye, then 1, 2, 4 and
  8 m, each to twice the distance, always with the same blades. So every level costs
  about the same. Measured at 50 degrees: 142 patches in an upright phone's view (27,000
  triangles), 290 in a wide window's.
- **A view wider than 66 degrees has a shorter reach** (45 m in a window of 3.5 to 1). The
  lens alone decides it, so nothing changes when the camera turns.
- Levels overlap: one thins out while the next one comes.
- From higher than the reach nothing is drawn: a blade is smaller than a pixel there.
- A patch has one kind, its first; a far one leaves out the tufts that would stand on
  bare ground.
- A patch is a plane on the slope of the ground. Over the 8 m of the last level a bump can
  hide blades or lift them a few centimetres.
- Choosing took 0.2 to 0.9 ms a frame on a cloud machine in Node.

## Tests

`grass-field.test.ts`: what is in view, the budget in every direction, the reach of wide
views, no bare ring, slopes, paths, nothing when unwanted, a moved scene, the clock.
