# figure-place.ts

## Purpose

Where a figure stands and where its head is, from where the phone was. A take holds only poses of the phone; this rule makes a figure of them.

## Public API

- `startPoint(first, sizeM) -> [x, z]` - the point of the ground over which the figure stands when its take begins with the phone at `first`. The caller finds the surface below it (floor, bench, rim).
- `placeFigure(first, { sizeM, headM }, surfaceY) -> (phone) -> PlacedFigure` - `feet`, the point it stands on, and `head`, its pose above that point.
- Neither throws. All poses are in one frame whose y axis points up, the stage's.

## Invariants & assumptions

- The first pose fixes the height: a phone held at 1.2 m or at 1.6 m gives the same figure. From then on every metre of the phone is a metre of the figure.
- From 1 m on a figure is played from inside: it stands under the phone, and a phone that goes down bends it.
- A figure below 1 m is carried: it stands 0.4 m in front of the phone. The offset is fixed when the take begins. A turn of the phone turns the figure on the spot and does not swing it round, so it can look to the side without sliding.
- A small figure that is lowered goes down whole, for it may come off a bench that is higher than itself. One that is lifted stays over its surface, and `head-body-map.ts` lifts its feet.
- "In front" is where the camera looks, or, when it looks down, where the top of the phone points.
- The tilt at which the phone is held is not taken off: a phone that looks down makes a figure that looks down.
- 0.4 m and 1 m are choices, not yet tried on a phone.

## Example

See `head-body-map.ts.md`.

## Tests

- `figure-place.test.ts` - three figures at phone heights of 1.2, 1.4 and 1.6 m, three surfaces, a hop, a bench, a phone that looks down or is held sideways, both sides of the 1 m limit.
