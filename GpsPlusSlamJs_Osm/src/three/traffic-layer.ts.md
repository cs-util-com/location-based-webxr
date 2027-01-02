# `traffic-layer.ts`

## Purpose

Draws the traffic round the camera: what drives, what stands at the kerb, their shadows, and their lamps at night.

## Public API

- `createTrafficLayer() -> TrafficLayer`
  - `object`: add it where the city's frame is.
  - `show(traffic)`: undefined draws none; the same again does nothing.
  - `follow({ camera, atMs, isStill?, withRoads? })`: once per frame before the draw.
  - `setSun(x, y, z)`: the direction to the sun in the scene; lamps go on when it is low.
  - `setGain(gain)`: the brightening of the city's surfaces.
  - `moves`: whether something in the picture just drawn moves: only then a resting view needs another frame.
  - `drawn`, `dispose()`.

A shader part that three.js renamed throws when the material is compiled.

## Invariants & assumptions

- **Three draws for any street:** near vehicles, far ones, and what they put on the ground. At most 64 near (95 m) and 420 far (430 m).
- One small vertex texture for each of the two tables, none in the fragment shader.
- **Each wheel stands on the road:** a vehicle is tilted by shearing it along the two slopes of its place.
- Nothing pops: vehicles dissolve in a sieve at the end of their reach and when they come and go.
- Parked cars have no lamps on. By night about half of the traffic drives.
- **The light on the road is part of the ground plate,** not a light of the scene: it costs nothing per pixel elsewhere, and does not light walls.
- It receives the city's shadows and casts none into its maps: the shadow maps are not drawn again for what moves. Its own shadow is a soft plate that leans away from the sun.
- `isStill`: the traffic is there and stands, for who asked for no movement.

## Tests

`traffic-layer.test.ts`: draws, triangles, when it moves, lamps, roads off, freed buffers.
