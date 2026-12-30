# `src/three/area-object.ts`

## Purpose

Draws a scored area as an outline around it, with its hexagon tiles faint
inside. The ground stays visible between the lines.

## Public API

- `areaObject(tiles, colour) -> THREE.Mesh`: one area on the tiles of
  `mesh/area-tiles.ts`, in `colour` (sRGB `0xrrggbb`). The caller lifts it over
  its own ground layers, sets `renderOrder` and `userData`, adds it to the
  scene and disposes geometry and material.

## Invariants & assumptions

- **One draw call per area, one program for all of them**, no texture. The
  colour is the material's uniform.
- **Unlit:** an area is a statement about the ground. Lit by the sun it is taken
  for terrain by day and is gone at night.
- **The colour's hue at full strength**, not its brightness: the low end of a
  scale is too dark for a line.
- **The outline has a dark side**, so it reads on sand as well as on asphalt. It
  is 0.65 m wide, 0.45 m of it bright.
- **No line is thinner than about a pixel**, and the tiles fade where a pixel
  covers more than half a metre, before they flicker.
- See-through and without depth writing. Fog and tone mapping reach it as any
  other basic material.
- A ray hits the whole area, also between its lines.
- A renamed three.js chunk throws at compile (`shader-anchor.ts`).
- `onBeforeCompile` and the cache key are set, not chained: the material is
  made here. A caller may chain on top.

## Examples

```ts
const area = areaObject(buildAreaTiles(region, ground), 0x4caf50);
area.position.y = 0.3;
scene.add(area);
```

## Tests

`area-object.test.ts`: the distances reach the shader, a missing anchor is
refused, one program for every colour, no depth writing, and a ray hits between
the lines. How it looks is judged in a picture.
