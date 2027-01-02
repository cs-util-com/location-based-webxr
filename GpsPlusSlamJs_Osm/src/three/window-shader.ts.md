# window-shader.ts

## Purpose

The program that turns one rectangle per grid of windows
([`mesh/window-runs.ts`](../mesh/window-runs.ts.md)) into windows with frames,
bars, a reveal, a sill and something behind the glass. Arithmetic only.

## Public API

- `patchWindowShader(shader, uniforms)` - patches a standard material's program.
  Throws an `Error` that names the anchor when three.js renamed one.
- `WindowUniforms` - `windowReach` (metres, where windows end) and `windowLit`
  (lit share of homes, work and shops, and the light's strength).

## How it draws

- **Which window:** the cell of the grid, then the window of a group; gaps,
  smaller windows and shifted floors as `windowInCell` of
  [`window-layout.ts`](../mesh/window-layout.ts.md) has them. `winUnit` is
  `cellUnit` step by step, so both agree on every gap.
- **Depth:** the look is followed to the glass some centimetres back. Where it
  meets a side of the opening first, that side is drawn as the wall made darker.
- **Glass:** dark, with curtains or blinds in some windows and goods in a shop;
  it mirrors the sky for a look from below and the other side of the street for
  a level one, more at a flat angle.
- **Far away:** each pixel takes the share of a window it covers, and where it
  is as wide as a bay the average of the grid. So nothing flickers.
- **Night:** lit windows one by one in homes, in groups along a floor at work.

## Invariants & assumptions

- The wall is never repainted: what is not window has no opacity.
- No texture, no time: nothing moves, so no frame is asked for.
- The mirrored sky is a fixed tone under the scene's own light: it gets dark at
  dusk with the walls and does not take the colour of a sunset.

## Examples

`material.onBeforeCompile = (shader) => patchWindowShader(shader, uniforms);`

## Tests

`window-shader.test.ts`: uniforms and attributes joined, no unknown value written
into the program, a missing anchor throws. What it looks like is judged by eye;
a compile error shows only in a browser.
