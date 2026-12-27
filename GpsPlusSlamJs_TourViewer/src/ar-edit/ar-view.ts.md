# ar-view.ts

## Purpose

From the world to the phone's screen and back, as plain numbers. The gestures and the controls read the camera only through `ArView`, so both are tested without three.js or a phone.

## Public API

- `ArView`: projection times view matrix (column-major), the eye, the screen in CSS px.
- `projectToScreen(view, p)`: where `p` is drawn; null within 10 cm of the camera's plane or behind it. The point may lie outside the screen.
- `groundUnder(view, at, groundY, maxM)`: the spot of the ground drawn at `at`; null at or above the horizon, and farther than `maxM` from the viewer.
- `wayThrough(view, at)`: the direction from the eye to all that is drawn at `at`, one metre long.
- `pushedOver(view, p, by)`: where `p` goes on its plane when it is pushed by `by` px without being seen: up is away from the viewer (nearer on a plane above the eye, as it is drawn there), a pixel covers what it covers at the distance of `p`. Sideways it goes with the finger where it lies ahead. Null for a phone that is held on its side.
- `liftToReach(view, p, at)`: how far to raise `p` so that it is drawn as far along the screen's "up" as `at`. Null straight along the vertical, at the spot where all verticals meet, and where the point would come within 10 cm of the camera's plane.
- `upOnScreen(view, p)`: the direction in which "up" runs on the screen at `p`; null straight along it.
- `beside(view, p, by)`: the point drawn `by` px away, as deep in the view.
- `metresPerPxAt(view, p)`, `metresPerPxAtOneM(view)`, `groundDistanceM(view, spot)`.

## Invariants and assumptions

- World: x east, y up, z south, in metres. Screen: CSS px, y down.
- Works for a phone tilted any way: "up" on the screen is worked out, not assumed.
- The matrix belongs to one frame. A caller that keeps it across frames works with an old view.

## Example

```ts
const at = projectToScreen(view, { x: 0, y: 0, z: -4 });
const spot = at && groundUnder(view, { x: at.x + 40, y: at.y }, 0, 30);
```

## Tests

`ar-view.test.ts`: round trips over random phones and spots for the ground, the way through a point, the lift and `beside`; a push in every tilt of the phone; the horizon, the farthest distance, the 10 cm guard, the view straight down.
