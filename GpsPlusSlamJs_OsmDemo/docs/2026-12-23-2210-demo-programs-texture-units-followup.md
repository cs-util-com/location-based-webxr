# The demo's own programs are not counted against the texture units: follow-up

**Status:** the ground, the water and the houses are counted by
`src/lit-program-units.test.ts`, with the scene's three textures added: 13, 12 and
10 of 16. Open: the globe's tiles with the demo's own patches on them (the hole and
the night's curve, both without a texture today), and a count in the browser.

## What is there

- A fragment program may read 16 textures on WebGL 2 as promised, and many
  phones have no more. One texture too many does not link there, and what it
  draws is missing; every desktop, with 32, stays green.
- `GpsPlusSlamJs_Globe/src/globe-sea.samplers.test.ts` counts the textures of
  the globe's programs. Two things escape it:
  - **The demo's own ground and buildings.** In the world view (`?world`) the
    rig builds the haze with `hazeAlongView`, so these materials carry its
    three textures too (the sky view and the two light tables). The ground adds
    its tint (two textures where the looks are mixed), the cut of its base
    (`ground-base.ts`) and the clouds' shadow, and three.js adds the sun's
    shadow map and the scene's environment.
  - **A sampler added inside OsmDemo.** The test puts the globe's patches
    together by hand. It does not run the demo's code, so a patch that the demo
    adds to a globe tile (`world-hole.ts` is one, today without a texture) or to
    its own materials is not seen.
- No program of the demo is known to be over the limit; none has been counted.

## What a test would need

- **The demo's real patches in their real order:** the ground's
  (`installLitGroundPatches`, the land-use tint with its looks,
  `createGroundBase`), then what
  `AtmosphereRig.prepareFrame` puts on every material: the clouds' shadow,
  then the haze with `hazeAlongView`. The buildings' materials likewise,
  and the globe's tiles with `world-hole.ts` on them. The
  wiring in `building-view.ts` and `world-trial.ts` needs WebGL, so it would
  first move into a function that a unit test can call.
- **The count itself:** `fragmentSamplers` is in
  `GpsPlusSlamJs_Globe/src/test-utils/` and not exported. OsmDemo needs an
  export of it, as the package has for its other test helpers.
- **The scene's textures:** the count leaves out the environment map and the
  shadow maps, which the demo has. It must take them in, or the test must hold
  a lower limit that leaves room for them.
- **Every state that is its own program:** the tint with one look and with
  several, the clouds' shadow on and off, the world view on and off.
- **Or a check in the browser:** walk the renderer's programs after the page
  has drawn and count the active sampler uniforms (`getActiveUniform`; an array
  counts once per element) against 16, whatever the machine offers. It sees
  every patch and the scene's textures, but only the states the page was put
  in.
