# `ground-fog.ts`

## Purpose

Low fog over the land around a city that is drawn and ends somewhere: it begins
at the city's edge, so the edge does not show, lies in the valleys and lets the
hills stand out of it. One term in the shader of the distance haze: no draw call,
and one texture for the whole of it.

An app that draws a part of a map in the middle of a wide land uses it like this:

```ts
const key = groundFogChoice(params.get('fog')); // ground-fog-looks.ts
const fog = key && createGroundFog(key, { still: reducedMotion });
const haze = new AtmosphereHaze({ visibilityKm: 45, groundLayer: fog?.near });
// When the drawn city changes:
// `data` has FOG_EDGE_CELLS squared numbers (ground-fog-maps.ts).
fog?.setEdge({ centre, halfM, data });
// In each frame:
fog?.drift(atMs);
fog?.follow({ heightM, light });
fog?.matchLand({ nearFromWorld, lift, exposureRatio, height, landDrawn, atMs });
```

## Public API

- `createGroundFog(key, { still?, quality? }) -> GroundFog`: `key` is a look of
  `ground-fog-looks.ts`; `still` stops the drift; `quality` is `full` or `light`,
  the cheaper step for a slow device.
  - `key`: as given, for a log.
  - `near`, `globe`: the layers (`HazeGroundLayer`) for the haze of the city's own
    scene and of the scene with the land around it. An app with one scene uses
    `near` alone, and `matchLand` with an identity matrix.
  - `setEdge(edge | undefined)`: where the city ends, x east and z south in the
    city's scene, metres. Undefined: there is no city, and no fog. RangeError for
    a place that is not finite, a half width not above 0 or a map that has not
    `FOG_EDGE_CELLS` squared numbers; the fog is off after it.
  - `follow({ heightM, light })`: once a frame, first. Turns the fog off for the
    frame and works out its light; `light` is not asked when nothing can show.
  - `matchLand({ nearFromWorld, lift, exposureRatio, height, landDrawn, atMs })`: in
    each frame that draws the land around the city, after `follow`. It shows the
    fog. `height(x, z)` gives the drawn land's height, undefined where it is not
    there; `landDrawn` the drawn share of its relief; `lift` and `exposureRatio`
    make the fog equally bright in both scenes.
  - `drift(atMs)`: once a frame, with its time. The banks move on by the time since
    the last call, at most 0.25 s of it (`GROUND_FOG_DRIFT` is their speed). It asks
    for no frame: a page that draws on demand has to go on drawing itself.
  - `landChanged()`: other heights may be there; they are read after a short quiet. `placeChanged()`: the scene's zero
    is at another place on the Earth.
  - `share()`: how much of the fog the last frame had, 0 to 1.
  - `dispose()`: frees the texture.
- `groundFogShareAt(heightM)`: 1 up to 3 km over the city, 0 from 12 km on, where a
  satellite picture shows the real land.

## Invariants and assumptions

- **No land, no fog.** It shows in a frame only when all of this holds: a city is
  set, `matchLand` was called in this frame, the relief is drawn, and heights were
  read. Until then the picture has the plain distance haze. A made-up land is no
  stand-in: fog over it stood as a pale wall in front of the hills.
- **The land is read only while fog can show:** not without a city, and not from
  12 km on. Coming down from there it is read first, and the fog then comes in.
- **It never jumps.** The first heights bring it in over 1.5 s, later ones move it
  slowly (`ground-fog-land.ts`), and a relief that fades in takes it along.
- **A rest is no jump:** after a minute without a frame the banks go on from where
  they stood. Below 4 frames a second they are therefore slower than their speed.
  Both scenes read one time.
- **It ends about 14.5 km from the city,** in a circle: the land beyond has the plain
  distance haze (`GROUND_FOG_ENDS`).
- **Off costs little:** the shader leaves after one comparison, and inside the
  city after one lookup.

## Tests

`ground-fog.test.ts`: needs a city and its land; off in a frame without the land;
no jump while the land arrives; no reading from too high up; forgets a place; one brightness and one map in
both scenes; the hour; the drift at 10 and 60 frames a second, after a rest, with
a clock that steps back and for less motion; a wrong edge; and, in the haze, that it is
compiled in only when given, under its own key, under the air.
`ground-fog.property.test.ts`: a valley floor within the land's heights, no gap in
the map, a light and a cover that are never negative. Neighbours have
their own: `ground-fog-looks.ts`, `ground-fog-land.ts`, `ground-fog-maps.ts`. The
programs with it are counted against 16 texture units in the globe's
`globe-sea.samplers.test.ts` and the demo's `lit-program-units.test.ts`.
