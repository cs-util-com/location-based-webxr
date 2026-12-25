# `globe-relief-water.ts`

## Purpose

The water on the relief's tiles around a city that an app draws into the globe:
its shore comes from the tile's own heights. The imagery's water mask has
texels of about 2.4 km, so a river ended in dark blobs. The heights are a
hundred times finer and already on the graphics card, so this costs no
download.

## Public API

- `lowTileMark(heights, bounds)`: the mark of the known low region the
  middle of the tile (`bounds` in radians) is in, else 1 when its height grid is
  a low country's (`lowRegionMark`, `isLowCountry` in the framework's
  `ground-base-colour.ts`), else 0. The grid's answer is remembered, as many tiles share one. 0 without a
  texture or data.
- `patchReliefWater(shader, low)`: adds `#define GLOBE_RELIEF_WATER`, the
  uniform `uTerrainLow` and the function `globeReliefWater(coarse)` before
  `void main()`. The surface code calls it where the define is set. Does
  nothing to a shader without the surface code; throws an Error when
  `void main() {` (however it is spaced) does not occur exactly once.

## Invariants & assumptions

- Call it after the surface patch and only for a tile with a bump map: the
  function reads `bumpMap` at `vBumpMapUv`, metres over the sea.
- Nine height reads a pixel, and only while the ground around a city is in the
  map's colours (`uGroundPicture` under 1).
- The sea is what most of the five nearest heights say, so a single post in a
  marsh is no speck. A surface is level when all nine lie within 0.1 to 0.6 m.
- The heights are rounded to 1 m (0.5 m on the finest tiles). Where a tile is
  missing its parent's heights stand in, and the shore is as coarse as they
  are: a coast then has steps.

## Examples

```ts
material.onBeforeCompile = (shader) => {
  patchGlobeSurfaceShader(shader, uniforms);
  patchReliefWater(shader, lowTileMark(material.bumpMap, bounds));
};
```

## Tests

`globe-relief-water.test.ts`: the low mark and its memory, the patch's place
after the shared functions, the shader without the surface code, the error. The
functions it calls run on numbers in the OSM demo's `ground-base-glsl.test.ts`.
How a shore looks needs a browser.

No test data required.
