# Follow-up: the replay session carves without the confidence guard

## Context

`src/composition/replay-session.ts` builds its own occupancy grid with
`new OccupancyGrid({ cellSizeM })`, without `carveConfidenceThreshold`. Every
other depth consumer guards carving at the floor it draws from, so that one
deeper reading cannot erase a solid cell. A replay started through
`startReplaySession` can therefore show a room with holes and flicker at
silhouettes that the recorder, the physics demo and the mesh cursor do not show.
This is read from the code, not measured on a recording.

## Why not now

Guarding it, or building it on `createEnvironmentMesh`, changes what an
existing replay draws. That is a behaviour change with its own before and after
comparison, not a part of sharing the wiring.

## Proposed change

- Replay a recording with and without the guard and compare the occupied cells
  and the mesh.
- If the guarded one is better, build the session's grid, mesh and feed with
  `createEnvironmentMesh`; its cubes are refreshed from the same feed.
