# `visualization/wire-measurement-display.ts`

## Purpose

Shows the measurements of the store in a scene and follows them, live (`ar/wire-ar-scene.ts`) and in a replay (`replay/replay-mode.ts`).

## Public API

- `wireMeasurementDisplay(store, parent): dispose`. `parent` is the group whose content a relocalization corrects (`arContent`), or the AR world group when that correction is off.

## Invariants and assumptions

- It reads the store only and dispatches nothing.
- **It never throws into a dispatch:** the listener runs inside the one that records.
- It draws only when `selectMeasurementsView` gives something new.
- Attached through `followRecordings`, so a new recording starts with an empty scene.
- The marks stay when the measuring mode is closed.

## Example

```ts
const dispose = wireMeasurementDisplay(store, arContent ?? arWorldGroup);
```

## Tests

- `wire-measurement-display.test.ts`: a new recording, a relocalization with and without the correction, a failure.
- `replay/replay-measurements.test.ts`: the real replay of a recording.
