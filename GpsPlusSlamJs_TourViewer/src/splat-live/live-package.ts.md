# live-package.ts

## Purpose

The zip the live page saves: the trainer page's package with one stretch and the
run's log.

## Public API

- `livePackage(p, ply, logText, positionsFile = null) ->
Promise<Blob>`; `p` is `LivePackage`.
  - `positionsFile`: the text for `photo-positions/1.json`, where the splat was
    trained on corrected positions: every photo's exact position and the lens, so
    that whoever gets the file has them. Null writes no such entry.

## Invariants & assumptions

- The verdict is the trainer page's (`judgeGpuRun`).
- `version` is `first` after one round and `sharper` for a later one.
- `atCameraDb` is the mean of at most 24 photos, spread evenly.
- No name of the recording goes in; the positions name its photos
  (`images/frame-000001.jpg`) as its captures do.
- The entry does not make the file a recording: that takes actions. Viewers that do
  not know it ignore it, and the manifest and its version are as before.

## Tests

`live-package.test.ts`: opened by the viewer's own reader, with and without
positions; refused as a recording.
