# `world-hand-over.ts`

## Purpose

The numbers and formulas of the zoom from the city to the globe (`?world`): when the globe draws, how lens, clip range and looks change
on the way, the hole in the globe's terrain, the wall at the near ground's
edge, and the hands-off run's distances. Pure: no scene, no clock.

## Public API

- `WorldMode`: `"zoom"` (the globe once the camera is far out) or `"on"`, the
  page's default (at every distance, and the city never alone).
- `WORLD_HAND_OVER`: the trial's constants, each explained at its field.
- `wantsGlobe(mode, distanceM, drawn)`: out over 2000 m, back under 1500 m,
  so a camera that rests at the border does not switch to and fro.
- `globeIsSure(link)`: whether the link shows the globe for certain (`on`, a
  run, or a camera beyond the switch), so that it comes before the city; with
  the data saver on only `on`.
- `cityComesFirst(mode, distanceM)`: with `zoom` up to 1500 m, where the city is
  the whole view: a page that opens there shows the city before the globe. Never
  with `on`.
- `WorldLevel` (0 the globe's own picture, 1 with the land, 2 with the city),
  `firstLevel(distanceM)`, `nextLevel(level, now)` and `globeReady(level, now)`
  with `WorldLoaded`: the steps the world is built up in and when each may be
  shown ([`world-trial.ts`](./world-trial.ts.md) says why).
- `handOverShare(distanceM)`: 0 up to 2 km, 1 from 4 km, smooth between;
  `handedOver(distanceM, city, globe)`: a value blended by it.
- `clipRangeM(heightM)`: `{ near, far }` for the camera's height over the
  ground.
- `holeHalfM(nearExtentM)`: half the hole's width, one line of the near
  ground's far grid (48 m) less than that ground.
- `lookAtCentreShare(distanceM)`: 0 to 1,000 km (the camera aims at the
  place), 1 from 10,000 km (at the Earth's centre).
- `nearSceneShown(distanceM)`: up to 32 km, just after the painted map and the
  houses have gone over into the land (`WORLD_GROUND.paintToM`).
- `nearOverClouds(altitudeM)`: true under 2000 m over the sea: the near scene
  is then drawn after the clouds. Over the sea with or without the city's
  shadows, so the switch does not change the order.
- `cloudShadowShares(heightM)`: `{ city, globe }`, how much of their shadow the
  clouds of each cast: the globe's 0 at 2000 m and 1 from 4000 m, the city's
  the rest, so that they never add up to more than one shadow.
- `cloudShadowHeightM(altitudeM, groundM, cityShadows)`: the height the shares
  go by: over the place's ground with the city's own shadows, over the sea
  without them (the page as before). A ground below the sea counts from the
  sea, so the globe casts nothing while the near scene is drawn over its
  clouds.
- `ZoomRun`, `zoomRunDistanceM(run, atS)`, `zoomRunReachesAtS(run, distanceM)`:
  the hands-off run: out, a hold of a tenth of the time, back.
- `SkirtSource`, `skirtPositions(source, depthM)`: a closed wall hanging from
  the near ground's edge, in the ground plane's own axes. `tops` has the height
  of the upper edge for each vertex.

## Invariants & assumptions

- **Distance or height.** Distances run from the camera to its target;
  `heightM` is the height the shadow shares go by (over the place's ground
  with `cloudshadow`). The looks go by the first, the shadows' hand-over by the
  second. By the height over the sea go the near scene's order against the clouds
  and the thinning of the clouds ([`world-cloud-veil.ts`](./world-cloud-veil.ts.md)),
  which the city's shadows take as a further factor. A hand-over by the height
  over the sea would put a place 3400 m high above the whole of it, its streets
  under the globe's shadow.
- The near plane is a hundredth of the height, at least 0.5 m; with it a
  24-bit depth buffer resolves, at twice the height, under a metre up to
  10 km and under a ten thousandth of the height above.
- **Why the near scene goes over the clouds when low.** The clouds read a
  depth that holds the ground and the buildings, not the trees (their shape
  is made in the vertex shader). Low over the ground every cloud is behind
  the whole near scene, so it is drawn last and treetops are not veiled. It
  cannot take the clouds' shadow there, hence the share: without it the city
  went dark in one frame at 2000 m.
- The near scene keeps its exposure on the globe: the colours carry the
  difference (`world-ground.ts`).
- The run goes by equal factors, so every height gets its share of frames.

## Examples

```ts
wantsGlobe("zoom", 1800, false); // false: not far enough out yet
wantsGlobe("zoom", 1800, true); // true: keeps it until 1500 m
handedOver(3000, 55, 50); // 52.5, the field of view half way
```

## Tests

- `world-hand-over.test.ts`: both switch distances, which links are sure of the
  globe, from where the city comes before it, the levels' order and when each may be shown (not while the ground
  sky's tables are drawn again), the blend without a jump,
  the clip range's precision and reach, the hole, the aim, the run and its
  inverse, the closed wall, no shadow of the globe at the height where the
  drawing order changes, and the two shadows' hand-over from 0 to 6 km without
  a jump or a double shadow; `cloudShadowHeightM` at a place 3400 m high with
  and without the city's shadows; and a source guard that the globe's layer
  update feeds it the datum, the switch and the pending sky, and orders the near scene by the
  height over the sea.

No test data required.
