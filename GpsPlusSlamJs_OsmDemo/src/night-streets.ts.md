# `night-streets.ts`

## Purpose

The streets at night, a trial that a link switches on and that is off without it:
after sunset the roads glow in a warm tone, main roads more than side streets,
and small points of light stand at the lamps. It is no light source and lights
nothing around it: a term in the road material's own shader, and one draw call of
points for the whole city.

## Public API

- `streetLightAtBoot(search) -> number | undefined`: `streetlight=` as a strength
  up to 4; undefined for none, and then neither the worker builds the lights nor
  the page anything of this.
- `streetLightShare(sunUp) -> number`: how far the lamps are on by the sine of the
  sun's height: 0 from the horizon up, 1 from 5 degrees below it.
- `createNightStreets(strength) -> NightStreets`:
  - `lights`: the `THREE.Points` for the scene, hidden by day and without a light.
  - `setCity(city, root)`: joins every part's `streetLights`, each moved by its
    part's shift (`joinStreetLights` of `osm-h3`: a mapped lamp of any cell takes
    the place of invented ones near it, and the order in which the cells came
    changes nothing), and patches the new road materials under `root` that carry the
    glow attribute (`ROAD_GLOW_ATTRIBUTE` of `osm-h3/three`). The points are built
    again only when a part or a shift changed. `BuildingView` hands over no
    parts when the scene is cleared or the `roads` layer is off. Call it before the haze patches
    the materials.
  - `setSunHeight(sunUp)`: two uniforms; nothing is rebuilt at dusk.
  - `setEnabled(on)`: off while an AR session borrows the roads (`BuildingView`'s
    `suspend()` and `resume()`): the real street has its own lamps.
  - `dispose()`: frees the points.

## Invariants and assumptions

- **What is lit is the library's rule** (`osm-h3` `street-light.ts`): the class of
  the road decides, since most cities map few lamps.
- The glow is multiplied by the road's own brightness, so lane paint still shows.
- **A light is 2.2 m wide in every picture:** its size in pixels follows from the
  height of the viewport it is drawn into, read before each draw. Its least and
  its largest size (1.6 and 40) are CSS pixels.
- A light that would be smaller than that least size keeps it and loses
  brightness, so far lights do not flicker as the camera moves.
- The points draw over the haze without taking any (`fog: false`: additive light
  has no colour to fade to) and fade by themselves, by e in 6 km.
- They are added, so they need no order among themselves, and write no depth.

## Tests

`night-streets.test.ts`: the key; the share over dusk; one object for all parts,
each moved with its part, and mapped lamps of a later cell over
invented ones; hidden by day, without a city and while paused; sized by the
picture it is drawn into; the old points freed with each new city; the patch only on
roads with a glow, once, and its uniform by the sun.
