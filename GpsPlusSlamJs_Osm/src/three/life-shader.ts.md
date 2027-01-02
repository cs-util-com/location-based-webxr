# `life-shader.ts`

## Purpose

The two materials of what moves: one lit one for every model, and the soft shadow below.

## Public API

- `lifeMaterial(uniforms)`: a `MeshStandardMaterial` that shapes, moves and tints each copy.
- `lifeShadowMaterial(uniforms)`: the shadow of a box, worked out per pixel on one square.
- `LifeUniforms`: `uLifeNight` (0 to 1), `uLifeSun` (unit vector to the sun).

## Invariants & assumptions

- One program for all models (cache key `city-life`), no texture.
- At most 16 vertex attributes, which is what every device has.
- A copy fades by a sieve of pixels, so it needs no sorting.
- The colours of a copy are sRGB bytes, brought to linear by a power of 2.2.
- The model's own moved shape casts no shadow into the city's shadow maps: these are drawn once, not per frame.
- A three.js chunk that was renamed throws when the program is built (`shader-anchor.ts`).

## Tests

`life-shader.test.ts`: the anchors, the attributes, the limit of 16. The look itself needs a browser.
