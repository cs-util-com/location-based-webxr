# camera-ease.ts

## Purpose

The camera's own movement on the walk. The store says at which metre the person wants
to be; this eases after it. And the view of a stretch without a line.

## Public API

- `eased(from, to, dt, { calm, dragged }) -> metre` - `dt` seconds later; `to` itself
  once it is there. `calm` is reduced motion: it is there at once.
- `outsideView(bounds, fov) -> PathPose` - a stretch from outside.

## Invariants & assumptions

- It is not in the store: nobody else reads it and it changes every frame.
- At most 5 m/s along the walk, unless the slider is dragged. It never overshoots,
  however long a frame takes.
- From outside, the ball round the stretch's box fits the narrower angle of the
  picture. The box leaves out one percent of the splats at each end
  (`splat-bounds.ts`), so strays do not push the camera far away.

## Example

```ts
metre = eased(metre, store.getState().atM, dt, { calm, dragged });
stage.draw(poseAt(path, metre));
```

## Tests

`camera-ease.test.ts`: arriving, speed, reduced motion, the whole box in the picture.
`camera-ease.property.test.ts`: no overshoot, and it gets there.
