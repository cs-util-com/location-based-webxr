# head-body-map.ts

## Purpose

How a recorded head moves a figure's body and head. The mapping is a port of `pose-mapper.js` of the prototype pages `public/prototypes/theater-rig-*`, so that a take looks the same on both.

## Public API

- `createHeadBodyMap({ sizeM, headM }) -> (head, dt, mapping?) -> FigureChannels` - one figure through one stretch of time. Never throws.
  - `head` - the head's pose above the figure's feet (`figure-place.ts`); only its height and its rotation count.
  - `dt` - seconds since the last call. The first call puts the figure at rest at `head`, whatever `dt` is.
- `FigureChannels` - what a drawn figure takes: the turns of body, head and neck, `bob` (stretch or squash), `lift` (feet off the ground), `headLag`.
- `DEFAULT_MAPPING` - the four values a page may let a person change: `deadZoneDeg`, `followRate`, `bodyShare`, `bobHalfLifeS`.
- `FigureSize` - the figure's height and that of its head's centre, metres.

## Invariants & assumptions

- The body follows the head's yaw with a soft start and never faster than `followRate`. Within `deadZoneDeg` it stays; below 1.7 m the zone shrinks with the figure.
- `bob + lift` is always the head's height against its rest. Up to 3 % of the figure's height stretch it; the rest lifts it. A lowered head only squashes it, without a limit.
- The frame rate does not change the movement.
- A `dt` that is not forwards moves nothing. After a jump in the scene's time make a new map, or the body turns through the jump.
- `DEFAULT_MAPPING` equals the start values of the prototype pages. They are not measured.

## Example

```ts
const place = placeFigure(first, king, { surfaceY: 0, startPoint: [x, z] });
const map = createHeadBodyMap(king);
const { feet, head } = place(phone); // every frame
rig.apply(feet, map(head, dt));
```

## Tests

- `head-body-map.test.ts` - equal to the prototype's own code, run in the test, for five head motions, a person-size and a small figure, three frame rates and each value moved; a step that is not forwards.
- The prototype's own tests (`pose-mapper.test.js`) hold what the mapping promises.
