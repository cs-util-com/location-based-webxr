# `world-globe.ts`

## Purpose

The globe around the demo's city: the Globe package's
view, relief, air and clouds on the demo's own renderer, with the demo's scene
drawn into the same frame and a hole in the globe's terrain where the demo's
ground lies. Heavy; only [`world-trial.ts`](./world-trial.ts.md) gets it, once
the globe is wanted or a link will want it for certain.

## Public API

- `createWorldGlobe(options): WorldGlobe`: `parts` of the demo's view
  (`WorldParts`), the place (`anchor`), the demo's instant (`sunMs`, so both
  suns agree), whether the pointer is coarse (the globe's quality and the
  relief's memory), the ground's base colour (`groundBase`) and today's
  satellite clouds (`liveClouds`, `clouds=live`: the globe fetches the picture
  once per page; its credit joins `credits` with the switch; with `savesData`,
  the browser's data saver, at half size), and the clouds' look before
  (`cloudsBefore`, `clouds3d=before`, to compare). The fixed clouds start with
  scattered ones over the place, the same through its day
  (`fairCloudOffsetRad`), so no hour of a link has an empty sky by chance.
- `surroundings` ([`city-surroundings.ts`](./city-surroundings.ts.md)), unless the
  fog is off: its layer goes into the globe's haze, it hears of every loaded tile of the
  relief,
  and in each frame it gets the ground's gain, the matrix from the globe's world,
  the land's heights and how much of the relief is drawn. A frame without the
  globe has no fog.
- `nightBase` ([`night-base.ts`](./night-base.ts.md)), on a page that tries it: its
  tone curve goes onto every tile, as onto the city.
- `season` ([`city-season.ts`](./city-season.ts.md)), unless the link leaves it out:
  it hears of every loaded tile and gets the matrix from the globe's world.
- `WorldGlobe`: `frame(distanceM, shown, level)` (`WorldLevel`: without heights,
  with the land, with the city), `loaded()` (the globe's coarsest pictures cover
  the view; the terrain under the place is there and at rest; it is drawn
  whole), `ready(level)` (what the level shows is there, and the ground sky's
  tables are rebuilt), `redrawTables()` (the atmosphere's one-shot tables are
  drawn again, after compile-only frames took their draw: through the globe's
  air (`GlobeViewAir.redrawTables`), so the space pass, the ground sky and the clouds redraw
  theirs and the city's sky, whose tables these frames never touched, is left
  alone), `setCoarse(coarse)` (the relief asks for a few coarse tiles only, or
  for its full detail as created), `farthestM()` (the whole Earth fits),
  `credits`, `note`, `dispose()`.

## Invariants & assumptions

- **One renderer, two passes, one frame.** The globe's scene and the demo's
  are drawn into the same buffer one after the other. The demo's scene keeps
  its own frame and gets a camera of its own with the globe camera's pose and
  projection, so nothing of it is moved or built again.
- The demo's renderer comes back as it was after each frame and after
  `dispose()`; the globe's view borrows it (`borrowedRenderer`) and never
  disposes it.
- **The hole** ([`world-hole.ts`](./world-hole.ts.md)) is one uniform shared by
  every globe tile's material, so a change compiles no shader. It closes when
  the near ground is hidden, missing or beyond 32 km.
- **The wall** hangs 120 m from the ground's edge and covers the steps
  between both grounds that are left. The ground reads its outer heights at
  zoom 12 beside the globe (`OUTER_DEM_ZOOM_BESIDE_GLOBE`), and the worker
  brings its rim to the globe's heights at zoom 14
  ([`worker/rim-blend.ts`](./worker/rim-blend.ts.md)), allowing for the
  Earth's curve under the flat scene, so the wall is a fallback: for a ground
  that ends at 2.4 km, for a failed read of the globe's heights, and for where
  the globe's mesh is coarser than its heights. It has the ground's base
  colour and is lit as flat ground, so it does not stand out as a line.
- **The clouds** must not cover the city: the ground and every shadow-casting
  mesh stand in the clouds' depth as copies that share their geometry.
  Instanced trees cannot, so below 2000 m the near scene is
  drawn after the clouds instead (`world-hand-over.ts`), counted from the sea.
  The two heights between which the globe's shadows take over from the
  city's count from the place's ground with `cloudshadow`, from the sea
  without it.
- **The clouds thin out while the camera looks down through them**: their
  cover takes a share by the camera's height over the sea
  ([`world-cloud-veil.ts`](./world-cloud-veil.ts.md)), their shadows and the
  shell with it. With `cloudshadow` the city's own shadows take the share too,
  times the hand-over's, so none is whole while the globe draws few clouds.
  Known limit: the thinning goes by the height over the sea, the hand-over by
  the height over the ground. On high ground both count: with
  `cloudshadow=2` at a place 2240 m high, seen at 50 degrees from 2 km, the
  city's shadows are a fifth of the whole. The clouds that cast them are thinned
  as much there, so whole shadows would be the larger fault.
- **Unseen frames draw both orders in turn**, so the shaders of the second
  one are built while the globe loads. Built in the middle of the zoom-out,
  they cost one frame of 0.8 to 3 s (a PC, an integrated GPU).
- **The air**: the demo's skies are hidden and its fog is out of reach while the
  globe draws, so there is one sky. Its materials take the globe's haze, both
  sides with one share by the camera's height ([`world-haze.ts`](./world-haze.ts.md)). The globe's air
  takes the demo's visibility each frame (the look's, or the hour's with
  `weather=live`), and the city takes its haze from that same air, so the land
  behind the city is never clearer than the city. Both hazes take the mean air
  density along the line of sight and the light scattered along it
  (`hazeAlongView`), not the thin air and the sky's colour at the camera's
  height: that sky's colour makes the land as blue as water from about 12 km
  out. The ground sky meets the haze at the true horizon. Both start that mean
  at the camera's true height above the ellipsoid (`altitudeM`, handed to
  `takeGlobeHaze`), so the city's way and the globe's end at the same ground.
  The globe's own ground carries the same haze from its first visible frame on
  (`mountedAir.hazeFill`), so the city's square does not stand out while the
  relief is still loading, or when a relief tile fails.
- **One ground colour.** The satellite picture under the city's square is cut
  out of the globe's tiles and given to the city's ground, and the globe's land
  takes the city's base colour around it, leaving the city's plain neutral
  between 2.5 and 12 km from the place ([`ground-base.ts`](./ground-base.ts.md)). A tile
  that does not come leaves the city's neutral there. Water has the painted
  map's colour on both sides, by the heights each side draws.
- **One light on that colour.** Every frame the globe's light on level ground at
  the place (its sun through the air, its sky fill as far as the relief is drawn, and the
  hemisphere light, in the city's exposure) goes
  to `groundBase.matchGlobe`, which sets the gain between the two sides.
- The clouds' shadow on the ground is 0.25 of a whole one: hard dark shadows
  read as holes in the land.
- **Below level 2 the demo's scene is left out** and no hole is cut. The place
  stands on the ground that is drawn, on the globe's own without heights at
  level 0, so the camera's height over it is right. At level 0 the relief's
  tiles are asked for though none is drawn (under 2,000 km), so that level 1
  can follow.
- The ambient occlusion is not drawn while the globe draws.
- A failure while building frees what was built and throws. `dispose()` never
  throws: a clean-up step that fails is warned about and the rest still run.

- **The relief's memory** follows the pointer and the screen's smaller side (the
  globe's `reliefDeviceClass`), so a phone held sideways keeps the phone's
  budget and a computer with a scaled display the desktop's.

## Examples

```ts
const globe = createWorldGlobe({
  parts,
  anchor,
  sunMs,
  coarsePointer,
  groundBase,
});
globe.frame(camera.position.distanceTo(controls.target), false, 1);
if (globe.ready(1)) showIt();
globe.dispose();
```

## Tests

- `world-globe.test.ts`, over a fake Globe package: at every frame the globe's
  air has the city's visibility (9, 20 and 45 km), and the city is drawn in
  that air's haze; and the clouds' cover takes the share of the frame's own
  height at the air's own step, from 900 m to 30 km and back; and the city's
  own cloud shadows take that share times the hand-over's, at the sea and over
  ground 2240 m high, where the two go by different heights.
- There too: the globe's view borrows the demo's renderer; the relief is a
  phone's on a phone held sideways and a desktop's on a scaled laptop; the
  clouds are turned to the fair sky of the page's place and instant; a
  clean-up step that throws is warned about and everything else is freed.
- The rest needs a GPU: `playwright-tests/scene-frame.spec.js` ("one world to
  the whole Earth") draws it in a browser, to the whole Earth and back. When its
  land counts as loaded and how coarse it may be is in `world-relief.test.ts`,
  its numbers are in `world-hand-over.test.ts`, its life in
  `world-trial.test.ts`.

Test data: the suite's fixture answers the tiles (`playwright-tests/fixtures.js`).
