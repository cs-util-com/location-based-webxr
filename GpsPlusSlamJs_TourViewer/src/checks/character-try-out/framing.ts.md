# framing.ts

## Purpose

Puts the camera as near as it can be with everybody whole in the picture.

## Public API

- `placeCamera(camera, extent, way)` - `extent`: how high and wide a figure's picture reaches and where feet come to; `way`: round the stage and up. Sets the camera's place and projection.
- `walkedRound(way, by, widthPx)` - the way after a drag: the screen's width is half of the way round. The height is kept between 3 and 34 degrees.

## Invariants & assumptions

- Fits the way it looks just now, so it comes nearer where the stage is narrow.
- What is left of the height is above the heads: the feet stand near the lower edge.
- The camera's projection is shifted for that; calling `updateProjectionMatrix` elsewhere is harmless, as every call here starts from it.

## Tests

`framing.test.ts` - a property over sizes, screens, places and ways.
