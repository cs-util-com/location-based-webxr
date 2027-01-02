# `near-view.ts`

## Purpose

Draws the city's details near the camera: one draw for lines, steps and decks, one
for the gravestones, and a few for all models that stand in many places
(`osm-h3/three` `createNearModelLayer`), and three for the traffic (`createTrafficLayer`).

## Public API

- `new NearView(parent)`
  - `show(built, shift, withRoads?)`: draws a worker reply's details, moved by `shift` into the
    frame of now. The same `built` again only moves it; undefined draws none.
  - `follow(camera, isWanted, atMs?, isStill?)`: once per frame, before the draw. `isWanted` is whether
    the ground is there to stand on. True when the shadow maps must be drawn again: the
    view tells the city's shadows (`castersChanged`).
  - `setGain(gain)`: the noon brightening of the roads (`CityLook`).
  - `drawn`: the triangles, stones and models of the last choice.
  - `traffic`: the layer of the cars, for the sun and for whether it `moves`.
  - `dispose()`.
- `GRAVES_REACH_M` (120): in the largest cemeteries about 8,000 stones of 18 triangles.

A shader chunk that three.js renamed throws when the material is compiled.

## Invariants & assumptions

- **Only close blocks are drawn.** They are chosen again after 6 m of camera movement,
  with 6 m to spare, so nothing appears in the middle of its fade.
- **Nothing pops:** over the last quarter of its reach a detail dissolves in a sieve of
  16 steps, a stone sinks into the ground.
- **Only the traffic moves.** The view asks for frames while `traffic.moves`, and for none
  otherwise. With `isStill` the cars are there and stand.
- **Every vertex has a normal,** made on the page from its face: the ambient occlusion
  and the shadow read it, and without one they turn the detail black. The stones have no
  place in the ambient occlusion pass, which cannot run their shader.
- Details carry `cosmetic` and cannot be picked. Of them only models cast shadows, each
  kind as it says (`city-shadows.ts`, layer `nearModels`).
- With the roads switched off, the blocks that lie on roads (steps, lane lines, cars) go too.
  Sports lines, jetties and gravestones stay.
- Colours are raw bytes like those of the roads they lie on, and take their brightening.

## Tests

`near-view.test.ts`: close blocks, models, cars, the roads switched off, the room to spare, stones, the shift, no ground,
freed buffers, picks and shader anchors.
