# `world-over-place.ts`

## Purpose

The way out to the whole Earth ends straight over the place it began at,
whatever the tilt of the view down there, and the way in comes back
to the same view.

## Public API

- `createOverPlace() -> OverPlace`: `turn(position, quaternion, target)` turns a
  camera around its target, in place, by a share of the tilt it came with. The
  target's up is y. Call it once a frame, near the ground too: there it only
  takes the tilt down.
- `overPlaceShare(distanceM)`: 0 up to 300 km, 1 from 5,000 km, eased between by
  equal factors.
- `WORLD_OVER_PLACE`: the two distances.

No function throws.

## Invariants & assumptions

- **Why.** Along a line slanted by 50 degrees the camera stands, 20,000 km out,
  over another continent, and the place lies at the Earth's edge.
- Only the picture's camera is turned, not the page's own camera and controls.
  The way in therefore needs no memory: under 300 km the view is its own again.
- **The tilt that is taken away is the one from near.** A drag far out changes
  the controls' tilt; that change stays, so the globe turns under the hand. On
  the way in it is part of the view, and the next way out takes it along.
- A page that opens far out has no tilt from near, so its first one counts.
- The target stays in the middle and the distance stays the same, so nothing
  that goes by the distance changes. From 1,000 km on the aim goes over to the
  Earth's centre (`lookAtCentreShare` in
  [`world-hand-over.ts`](./world-hand-over.ts.md)), which from straight above is
  the same direction.

## Examples

```ts
const overPlace = createOverPlace();
overPlace.turn(camera.position, camera.quaternion, controls.target);
```

## Tests

- `world-over-place.test.ts`: the share without a step; the way out from a tilt
  of 50 degrees with the place in the middle and the distance kept; a view near
  the ground left alone; a drag far out, the way in with it and the next way
  out; a page that opens far out.
- `world-over-place.property.test.ts`: the share and the turn from any distance and tilt.

No test data required.
