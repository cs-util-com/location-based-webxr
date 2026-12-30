# `wall-fronts.ts`

## Purpose

Where the windows of every wall are: twelve bytes per vertex, for the finished
meshes of the building volumes, that `three/wall-windows.ts` turns into windows.

## Public API

- `wallFronts({ known, drawn, tagsByKey, latitudeDeg }) -> Map<BuildingVolume, Uint8Array>`:
  the packed fronts of every drawn volume that has a window. `known` holds every
  volume of the build, also one that is not drawn, since it still hides its
  neighbour's wall. Never throws; a volume without an entry is smooth.
- `cutFronts(fronts, positions, corners)`: the fronts of a mesh whose faces
  `doubled-faces.ts` cut; a new corner takes its bay and floor from its place on the
  whole wall.
- `solveFront(choice, free, heightM, levels, onGround) -> SolvedFront | undefined`: a
  front type fitted into a free stretch of wall as whole bays and floors, or
  `undefined` when no whole window fits.
- `WallFronts`: the byte layout, described at the type. `WALL_FRONT_BYTES` (12),
  `FRONT_STEPS` (64 per bay and floor), `GROUND_RATIO_STEPS` (32), `FRONT_DOOR` (the
  door's bit in the style byte).

## Invariants and assumptions

- **After the meshers.** Both meshers write a wall through `addWalls`, four vertices in
  a fixed order from the volume's lowest height. This file finds those quads in the
  mesh; a wall with two different top corners (under a one-sided roof) belongs to the
  roof and stays smooth. If `addWalls` changes its order, no wall is found and the
  tests here fail.
- **Whole windows only**, with 0.45 m of wall at each end.
- **One front per straight run**: walls that turn by less than 20 degrees go on as one.
- **Floors count down from the eave.** On a slope the walls go down to the lowest
  ground, and what lies below the first floor is a smooth base.
- **Mapped floors** are used when each is 2.2 to 7 m high.
- **Blank walls:** a stretch where another building stands within 0.5 m, unless this
  one is more than 12 m higher; windows go into the longest stretch left free.
- **Narrow ends** (less than 55 % of the longest free front and less than 14 m, in a
  plan of at most 6 fronts) get no shop front and no gates, and no windows where the
  type has bare ends. Without the limit on fronts, stepped and courtyard walls went
  blank.
- **One door**, in the longest free front of a volume that stands on the ground.
- **A pillar** mapped as a part (less than 5 m2 of ground) stays smooth.
- At most 255 bays and floors per front, and 511 in the packed coordinate.

## Cost

12 bytes per vertex of the building chunks, nothing without the option. Build time
without and with it, in Node, median of 7 runs on a shared 4-core machine, about
700 m of dense city each:

- Barcelona, 3 711 volumes: 466 and 606 ms, 2.0 MB.
- Kyoto, 2 875 volumes: 750 and 823 ms, 2.4 MB.
- Paris, 595 volumes: 228 and 248 ms, 0.9 MB.
- New York, 1 124 volumes: 79 and 125 ms, 0.6 MB.

## Tests

`wall-fronts.test.ts`: mapped floors, the corner margin over random sizes, shared
walls, a tower over a low neighbour, a kink and a round tower, the door, narrow ends,
stepped fronts, slopes, one-sided roofs, and nothing on roofs on posts, plates and
lattice towers. `doubled-faces.test.ts`: cut walls. `front-rules.test.ts` runs `solveFront` over the whole table.
