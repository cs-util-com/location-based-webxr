# package-measurements.ts

## Purpose

The lines and areas measured in a recording as a splat package and a stored run
carry them, and the check of what either holds.

## Public API

- `SplatMeasurement` - one line or area as the framework's
  `state/recording-measurements` gives it, in raw WebXR (the frame of the
  splat), without the time of its points: `id`, `isClosed`, `points`
  (`id`, `position` in metres, `errorM`, `isWeak`), `segments` (`fromId`,
  `toId`, `lengthM`, `errorM`, `isUncertain` only where true), and `areaM2` of
  an area that has a size.
- `measurementsIn(value: unknown) -> readonly SplatMeasurement[] | null` - the
  list in `value`, rebuilt field by field, so that an unknown field never
  reaches a page. Null for anything else. Never throws.

## Invariants & assumptions

- **Untrusted input.** Every number is finite, every length, error and size at
  least 0, every segment ends at points of its own measurement, and no
  measurement has more segments than points.
- At most 2000 points in all. Each length is a texture of its own on the
  graphics card, and a small file may claim any number.
- A damaged list is dropped whole: half of it could show a wrong picture of
  what was measured. What to do without it is the caller's: both callers keep
  the splat.

## Example

```ts
const measurements = measurementsIn(stretch.measurements) ?? [];
```

## Tests

`package-measurements.test.ts`: there and back, unknown fields, each kind of
damage. Through a file: `read-splat-package.test.ts`; through the storage:
`src/splat-live/run-keeper.test.ts`.
