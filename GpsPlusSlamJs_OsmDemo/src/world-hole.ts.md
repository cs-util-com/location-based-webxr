# `world-hole.ts`

## Purpose

The square hole in the globe's tiles where the demo's ground lies, for
[`world-globe.ts`](./world-globe.ts.md): a fragment of a tile inside it is
dropped, so the globe's coarser land does not stand through the city.

## Public API

- `createWorldHole(): WorldHole`:
  - `onLoad(event)`: a tile set's `load-model` listener; cuts the hole into
    every material of the tile. Register it after the listeners that give a
    tile its material.
  - `open(min, max)`: the corners in the globe's world (x and z count).
  - `close()`: no hole (also the state at first).

## Invariants & assumptions

- One uniform, shared by all materials: moving, opening and closing compile
  nothing.
- **No clipping planes of three's.** `WebGLRenderer.compile` does not count a
  material's `clippingPlanes` (three r185: only a draw does), so a program
  built ahead had none, and the first draw of each tile material linked a new
  one: 5 to 7 s without a frame on a PC with an integrated GPU.
- A material's own `onBeforeCompile` and program key stay in force; the hole's
  part comes after them. A shader without three's two clipping chunks, where
  the hole's lines go, is an error.
- Each material is cut once, however often its tile comes.

## Examples

```ts
const hole = createWorldHole();
tiles.addEventListener("load-model", hole.onLoad);
hole.open(southWestCorner, northEastCorner);
hole.close();
```

## Tests

- `world-hole.test.ts`: what is dropped while open and closed, no clipping
  planes, the material's own hook and key kept, cut once, an error without the
  chunks. The picture itself: `playwright-tests/scene-frame.spec.js` ("one
  world to the whole Earth").

No test data required.
