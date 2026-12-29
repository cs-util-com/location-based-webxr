# live-package.ts

## Purpose

The zip the live page saves: the trainer page's package with one stretch and the
run's log.

## Public API

- `livePackage(p, ply, logText) ->
Promise<Blob>`; `p` is `LivePackage`.

## Invariants & assumptions

- The verdict is the trainer page's (`judgeGpuRun`).
- `version` is `first` after one round and `sharper` for a later one.
- `atCameraDb` is the mean of at most 24 photos, spread evenly.
- No name of the recording goes in.

## Tests

`live-package.test.ts`: opened by the viewer's own reader.
