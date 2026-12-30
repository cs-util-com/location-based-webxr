# `measuring/advise.ts`

## Purpose

Decides what the measuring mode says and what its shutter does, so that there is always exactly one next step.

## Public API

- `advise({ view, aim, target, isLost }): Advice`. `view` is `selectMeasurementsView`, `aim` is `readAim`, `target` what the crosshair is on (or null). Never throws.
  - `text`, `detail`: the instruction.
  - `shutter`: its `label` and `kind`. `ready` and `aside` shoot, `wait` warns first that a shot from here adds nothing, `close` asks about the area, `undo` takes the last shot back, `off` does nothing.
  - `extra`: the one quiet action beside the shutter, `finish-line`, `edit-point` or `details`, or null.
  - `side`: where the arrow points, or null.
- `Target`: a point, a length (`segment`) or a whole measurement (`shape`).

## Invariants and assumptions

- **Every bad state names a way on:** shots that disagree are asked for again, from another place, because more shots from one place cannot show which one missed; shots that do not meet are taken back.
- **"Good place" comes before the shot,** as soon as one from here helps. Where an earlier shot was taken it never does, also when the shots already reach far enough around: then the text asks for another place.
- There is no button to accept a point: it sets itself (`point-end.ts`).
- "Finish line" stays offered while the crosshair is on the last point, because that is where it is right after setting it.

## Example

```ts
const { text, shutter } = advise({ view, aim, target: null, isLost: false });
```

## Tests

`advise.test.ts`: the way from the first shot to the next point, every bad state, the area, the quiet action.
