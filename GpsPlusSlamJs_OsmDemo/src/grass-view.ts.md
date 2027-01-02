# `grass-view.ts`

## Purpose

The library's `GrassField` in the 3D view: in the colours of the painted ground, where the
city stands now, and with the answer to whether a frame is needed for the wind.

## Public API

- `new GrassView(parent, paint, isStill)`: `paint` is the painted ground's noise;
  `isStill` where the system asks for less motion.
- `show(cover, shift)`, `setTint(tint)`, `setLookWeights(weights)`: what grows, and the
  ground's paint and its mix by the time of day.
- `follow(camera, isPainted, neutralRgb, atMs)`: once a frame, before it is drawn.
- `wantsFrame()`: blades that move are near and in view.
- `object`, `drawn`, `dispose()`.

## Invariants & assumptions

- **A blade's root has the colour of the ground under it,** from the same tint, palettes
  and weights, and the same noise. Where the coarse paint names another use (a lawn's last
  metre along a shore) the grass keeps the colour of its own.
- **Only on painted ground:** not in AR, not with the paint off.
- **Shadows fall on it as on the ground:** it carries the ground's layer for the table of
  the city's shadows, which would else switch them off.

## Tests

`grass-view.test.ts`: colours, looks, frames, the shadow layer, disposal.
