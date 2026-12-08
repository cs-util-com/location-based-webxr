# live-recorder-store.ts

## Purpose

Builds the page's one live recorder store (`main.ts`) from the recording
options, so the path the page takes is the one the tests take.

## Public API

- `createLiveRecorderStore(options)`: `createRecorderStore` with
  `readCompassOptions` set to `liveStoreOptions(readRecordingOptions())`.
  Every other option of `RecorderStoreOptions` is passed as it is.
- `LiveRecorderStoreOptions`: `RecorderStoreOptions` without
  `readCompassOptions`, plus `readRecordingOptions: () => RecordingOptions`.

## Invariants

- The options are read each time a recording applies its opt-ins, never
  once at construction: a settings change reaches the next recording.
- The revisit alignment switch follows
  `RecordingOptions.revisitCorrection.alignment`, on by default.

## Tests

`revisit-alignment-option.test.ts`: the store built from the default
options has the library's revisit alignment switch on once `gpsData`
exists, and off with the toggle off.

## Related

- [recorder-store.ts](recorder-store.ts.md)
- [recording-options.ts](recording-options.ts.md) (`liveStoreOptions`)
