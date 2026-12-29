# free-move.ts

## Purpose

The geometry of moving freely through a splat, off the walked line. Pure.

## Public API

- Views are `PathPose` (`walk-path.ts`). Each step gives a new one.
  - `moved(view, { ahead, right, up })` - in metres; ahead is where one looks.
  - `turned(view, yaw, pitch)`, `turnedRound(view, farM, yaw, pitch)` - round
    oneself, or round the point `farM` ahead.
- `placeOf(solid, boxes?) -> Place | null` - the splats held now with their
  middle and reach; what stands more than 10 times farther off than half of them is
  background (sky, a view through a window) and does not count. Where no splat is solid (a file of haze) both come from
  `boxes`, the stretches' own; null without either. With it: `kept` (nobody gets lost), `topSpeedIn`,
  `pivotIn` and `pivotCloser` (what the place is turned round), `goneTo` (where
  a double tap leads, null when it meets nothing).
- `hitBy(solid, from, way) -> number | null` - metres to what a ray meets.
- `easedView(from, to, dt)` - the camera on its way, `to` itself once it is
  there. `mixed(from, to, t)`.

## Invariants & assumptions

- The horizon stays level, and nobody looks straight up or down.
- The speed follows the size of the place, 0.5 to 5 m/s: a walking pace goes
  through the wall of a small room in a second.
- Nobody gets farther from the middle than three times the reach, or 4 m.
- The place is turned round something at most 8 m away: round something farther
  a small turn throws a person out of the place.
- Single splats float in the air of every trained splat. Fewer than three on a
  ray do not stop it, and a few far away do not make a place larger.
- `hitBy` goes through all the splats it is given: for a tap, not a frame.

## Example

```ts
const place = placeOf(stretch.solid);
if (place !== null) view = kept(moved(view, { ahead: 0.2 }), place);
```

## Tests

`free-move.test.ts`, with a real camera for where things are in the picture;
`free-move.property.test.ts` for any view, turn, distance and frame time.
