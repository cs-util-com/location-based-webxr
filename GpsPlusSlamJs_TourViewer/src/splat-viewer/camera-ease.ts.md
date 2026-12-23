# camera-ease.ts

## Purpose

The camera's own movement. The store says where the person wants to be; this
eases after it and turns it into a view.

## Public API

- `Eased` - where the camera is: metre, turn, tilt, side, lift, nearness.
- `wantedOf(state)` - where it should be; also where a leap puts it.
- `eased(from, to, dt, { calm, dragged })` - `dt` seconds later. `calm` is
  reduced motion: it is there at once.
- `isThere(at, wanted)` - nothing moves any more.
- `walkView(path, eased, above)` - on the line, aside, or rising to `above()`,
  which is only asked for when the view has risen.
- `outsideView(bounds, eased, fov)` - round a stretch without a line.

## Invariants & assumptions

- It is not in the store: nobody else reads it and it changes every frame.
- At most 5 m/s along the walk, unless the dot is dragged. It never overshoots,
  however long a frame takes.
- The turn and tilt of a person come on top of where the camera looked.
- The horizon is level: there is no roll anywhere.
- From outside, the ball round the stretch's box fits the narrower angle of the
  picture. The box leaves out one percent of the splats at each end
  (`splat-bounds.ts`), so strays do not push the camera far away.

## Example

```ts
at = eased(at, wantedOf(store.getState()), dt, { calm, dragged });
stage.draw(walkView(path, at, above), ...);
```

## Tests

`camera-ease.test.ts`: arriving, speed, reduced motion, no overshoot (a
property), left and right in a real three.js camera, rising, and the whole box
in the picture from every side (a property).
