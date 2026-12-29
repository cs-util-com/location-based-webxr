# `night-base.ts`

## Purpose

A night that is not black, a trial that a link switches on and that is off
without it: after sunset the city lies in a dim, cool, nearly grey light, so that
shapes, roofs and streets can be told apart while lamps and lit windows stay by
far the brightest.

## Why the night was black and garish

The tone curve, not the light. Khronos Neutral takes `x - 6.25 x^2` away from all
three channels, where `x` is the smallest of them, below 0.08. Lit by the night
floor alone (`NIGHT_FLOOR` in `atmosphere-rig.ts`) every surface lies far below
that, so its smallest channel is nearly gone:

- a brick comes out as 6, 0, 0 of 255 and would be 13, 8, 8 without that step;
- pale plaster as 1, 6, 13 and would be 22, 25, 28.

The night floor's blue adds a cast, the wall's own colour only decides which
channel is lost. Light alone would have to be about five times as strong to leave
that part of the curve, which looks like dusk.

## Public API

- `nightBaseAtBoot(search) -> number | undefined`: `nightbase=` as a strength up
  to 4; undefined for none, and then nothing of this is built.
- `nightBaseShare(elevationRad) -> number`: how far the night is there: 0 from the
  horizon up, 1 from 8 degrees below it, smooth between.
- `nightCurveShare(elevationRad) -> number`: how much of what the curve takes is
  given back: 0 from 1 degree over the horizon up, 1 from 2.5 degrees below it.
  Sooner than the light, or the town is darker at sunset than at midnight.
- `nightBaseShareAt(heightM) -> number`: 1 up to 15 km over the city, 0 from 60 km,
  where the globe's own night lights are.
- `tonedAtNight(colour, share) -> number[]`: the shader's arithmetic, for the tests.
- `NIGHT_TOE_GLSL`: that arithmetic in the shader.
- `createNightBase(strength) -> NightBase`:
  - `addTo(scene)`: a hemisphere light (the sky's glow) and a weak directional one
    without a shadow (the moon, which does not move).
  - `applyTo(root)`: patches each new lit material once. Call it before the haze
    patches them.
  - `onTile(event)`: the same for a tile set's `load-model` event, so the land
    around the city takes the same curve.
  - `setSun(elevationRad)`, `setHeight(heightM)`: uniforms and intensities only.
  - `skyGlow(exposure)`: the light of the town in the night sky, for the globe's
    ground sky (`AirStepFrame.skyGlow`): none down to 6 degrees below the horizon,
    where the twilight is brighter, whole from 16 below; half gone 26 degrees up.
  - `setEnabled(on)`: off while an AR session borrows the materials.
  - `dispose()`: takes the lights out.

## Invariants and assumptions

- **By day nothing changes:** the lights are 0 and the shader adds 0. The two
  lights stay in the scene, so no material is compiled again at dusk.
- **The strength scales the light alone.** The curve's correction is the same at
  every strength.
- **What the curve will take is added back exactly** at share 1, so the picture
  shows the lit colour itself. It replaces three's `toneMapping` by a macro in the
  material's own shader, so the order against other patches does not matter, and a
  pass without tone mapping stays as it is.
- **Half of a surface's colour goes to grey,** as the eye sees little colour in
  such light. Only light that a surface gives back: what glows by itself (lamps on
  the road, lit windows) keeps its colour.
- **A lit shader of its own that takes the haze** (`userData.atmosphereHaze`: the far
  trees) gets the curve's correction and keeps its colour.
- **Unlit materials are left alone:** the heat grid's colours are data.
- **No draw call and no triangle more.** Two lights and about 15 operations a pixel
  while the link asks for it; frame time unmeasured.

- **The glow is in the globe's sky alone:** a page whose globe did not load, or is
  switched off, keeps the black sky. The haze does not take it, so far land stands
  dark before the sky.

## Example

```ts
const base = createNightBase(1);
base.addTo(scene);
base.setSun((-12 * Math.PI) / 180);
base.applyTo(scene); // before every render: patches only what is new
```

## Tests

`night-base.test.ts`: the key; no step over dusk; the curve keeps a dark colour's
brightness and saturation, and changes nothing at share 0; light by strength, none
by day or while paused; gone from high above; lit materials once, unlit never.
