# `measuring/steady-aim.ts`

## Purpose

Watches the last 0.3 s of aiming: whether the hand is still, and the averaged ray of a shot.

## Public API

- `createSteadyAim(): SteadyAim`
  - `add(sample)`: the crosshair's ray of one XR frame with its time.
  - `clear()`: when the tracking moved its frame or was lost, so that no average mixes two frames.
  - `now()`: the last ray, or null.
  - `isStill()`: at least 0.15 s of samples, none further than 0.5 degrees and 1.5 cm from their average.
  - `shot()`: the average while still, else the last ray; its `capturedAt` is that of the last sample.

## Invariants and assumptions

- Samples come in the order of their times.
- 0.5 degrees and 1.5 cm are a judgement; no hand has been measured. Too strict values only make a shot wait its longest time.
- An average over a movement would aim at neither end of it, so a moving hand gets its last ray.

## Example

```ts
aim.add({ ...centreRay(sight), capturedAt });
if (aim.isStill()) fire(aim.shot());
```

## Tests

`steady-aim.test.ts`.
