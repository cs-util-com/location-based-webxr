# `fx-trial.ts`

## Purpose

Trials of cheap picture effects, to be looked at and measured one at a time. Off
without the link's key: `?fx=longsun,grade:0.7` names them, each with a strength
after a colon (1 without). An unknown name is ignored. `fx=off` installs the
trial with no effect on, for the picture tool.

## The effects

- **In the light and the materials, no pass over the picture:**
  - `longsun`: the sun LIGHT is held at 42 degrees or less, with its shadows; the
    sky, its sun and the exposure stay. Walls get light and shadows get a length.
  - `gain`: takes the noon brightening of houses and roads back (1: all of it).
  - `contrast`: more sun, less light from the sky, by day.
  - `hill`: the ground is shaded by a light 35 degrees up from the sun's side.
  - `crease`: hollows darker, crests lighter, from the height grid at two sizes.
    `hill` and `crease` are one number per ground vertex, made anew when the
    ground or the sun's direction changes.
  - `treecast`: street trees and woods cast shadows.
- **One pass over a copy of the canvas**, compiled with only what is on: `ao`,
  `grade`, `film`, `local`, `glow`, `farblur`, `tilt`, `grain`, `sharp`,
  `vignette`, `shafts`, `smooth`.

## Public API

- `fxAtBoot(search) -> string | undefined`: the key's text.
- `createFxTrial(text, parts) -> FxTrial`: `sunDirection`, `surfaceGain`,
  `setTerrain`, `light()` before a frame (returns what puts the lights back),
  `finish()` after it.
- `window.__fxSet(text)` draws with other effects; `window.__fxPass(text)` runs
  the pass's effects again on the frame that stands. For the picture tool.

## Invariants and assumptions

- The canvas holds output colours (tone mapped, encoded, 8 bits), and the pass
  works on them as they are.
- three.js copies the picture without its smaller copies, so the mipmaps are asked
  for by hand. `local`, `glow`, `farblur` and `tilt` read them.
- The depth is the canvas's own, copied with `blitFramebuffer`. It needs a depth
  texture of the canvas's format (24 bits and stencil); where the copy fails, one
  error is logged and `ao` and `farblur` do nothing. Seen working on a software
  renderer only.
- The globe's far land beyond the city's ground has no `hill` and `crease`.

## Tests

None: a trial, checked in pictures.
