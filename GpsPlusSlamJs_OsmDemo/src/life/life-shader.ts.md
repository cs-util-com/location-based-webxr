# `life-shader.ts`

**Purpose:** the three materials of `life-view.ts`.

- `beamMaterial(uniforms)`: the pool of light in front of a car, at night only.
- `lifeMaterial(uniforms)`: three's standard material that turns, bends and
  tints each instance, dissolves it by a regular sieve, and lets lamps and
  windows glow by `uLifeNight`. One program for all models. Throws when three.js
  renames a chunk it hooks into.
- `shadowMaterial(uniforms)`: the shadow of a box on level ground, worked out
  per pixel from its footprint, its height and the sun.

No unit test covers it yet.
