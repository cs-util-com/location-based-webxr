# `open-roofs.ts`

## Purpose

`building=roof` and `building=carport` as roofs on posts. The tag means a roof open
at two sides at least; drawn from the ground up, platform roofs, petrol stations and
market halls were solid blocks. The obstacle index already takes `building=roof` as
open (`solidBuildingFootprints`).

## Public API

- `isOpenRoof(tags) -> boolean`: whether the tags name such a roof, whatever its
  height. `facing.ts` asks it: one sees through under it.
- `openRoofHeights(tags, heights) -> BuildingHeights | undefined`: the heights of the
  slab, 0.4 m thick under the eave. `undefined` for any other building, for one with
  `min_height` (the mapper's own answer) and for one with less than 2 m under the
  slab. A slope that would come down lower is made flatter; the top does not move.
- `roofPosts(outline, bottomM, topM) -> MeshData`: posts 0.25 m wide, 0.4 m inside
  the outline, at the corners and at most 7 m apart. Never throws; an outline that
  cannot be moved inwards gets its posts on the edge.

## Invariants and assumptions

- The posts are invented; the map has none. They follow from the outline alone, so a
  reload draws the same ones.
- Without a mapped height such a roof ends at the default 6 m.
- `building:part=roof` is not one of them: of 5 149 in 22 city centres most are the
  solid top storeys of one city's import.
- **Not covered:** the gable ends of a vaulted hall stay closed, a very large hall has
  posts on its outline only, and an agent is stopped by `building=carport`, which the
  obstacle index takes as solid. Platforms: `docs/2026-12-28-1410-platforms-as-a-low-step-followup.md`.

## Tests

`open-roofs.test.ts`: how much of the outline is wall at several heights, slopes,
carports, sloped ground, and what is left alone.

`open-roofs.property.test.ts`: the slab leaves 2 m of room and stays inside the
roof's height, and no post leaves the box of its roof.
