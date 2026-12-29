# `wall-windows.ts`

## Purpose

Draws the packed fronts of `mesh/wall-fronts.ts` as windows on the merged wall mesh:
a patch of the standard material's shader, with no triangle and no draw call more.

## Public API

- `createWallWindows(look, fadeM = 350) -> WallWindows`: the look and the uniforms all
  walls of a renderer share. RangeError for a fade that is not positive and finite.
- `WINDOW_LOOKS`: `engraved` (a shade darker than the wall), `glass` (dark and smooth,
  so the sky shows in it), `framed` (glass with light frames, sills and parapets).
- `windowLightAt(sunElevationDeg, solarHour) -> WindowLight`: the shares of lit windows
  in homes, work places and shops, and their brightness: none from 4 degrees of sun up,
  all from -4 down, most in homes, few after 23 o'clock.
- `setWindowLight(windows, light)`: one uniform write for the whole city.
- `applyWallWindows(geometry, material, fronts, windows)`: used by `buildingObjects`.
  RangeError when `fronts` does not fit the geometry. Runs after a hook the material
  already has and keeps its key.

## Invariants and assumptions

- **No flicker:** each shape is a box, integrated over the pixel, so a far window is its
  share of the pixel. From `fadeM` to 1.8 times that the windows fade into the wall.
- Each window has its own curtain tone and light, from its bay, floor and front.
- Three vertex attributes on one interleaved buffer of 12 bytes. With four look colours
  a wall has 12 attributes, of the 16 WebGL 2 guarantees.
- The shader's text carries no comment, because the built package would ship it; they
  stand at `FRAGMENT_COVER`.
- **Frame time is unmeasured** on a graphics card and on a phone.

## Tests

`wall-windows.test.ts`: nothing changes without the option, the attributes read the
bytes where they were written, one program per look, the refusals, and the light over
the day. That the shader compiles and draws is seen only in a browser.
