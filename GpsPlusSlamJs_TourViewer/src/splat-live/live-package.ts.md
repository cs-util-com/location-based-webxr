# live-package.ts

## Purpose

The zip the live page saves: the trainer page's package with one stretch, the photos'
poses and the run's log.

## Public API

- `livePackage(p, { splat, kind, logText, poses, positionsFile }) -> Promise<Blob>`; `p` is
  `LivePackage`.
  - `splat`, `kind`: the file and what it is. An SPZ makes the package version 2, a PLY
    version 1, which older pages open too.
  - `poses`: the text for `poses.json` (`poses-file.ts.md`).
  - `positionsFile`: the text for `photo-positions/1.json`, where the splat was
    trained on corrected positions: every photo's exact position and the lens, so
    that whoever gets the file has them. Null writes no such entry.

## Invariants & assumptions

- The verdict is the trainer page's (`judgeGpuRun`).
- A splat without a `result`, from a run that stopped early, has no verdict and no
  score, and its reason says so. The format always allowed that; viewers call it weak.
- `version` is left out: one long run is neither the trainer page's first version nor
  its sharper one. Older files have it and are read as before.
- `atCameraDb` is the mean of at most 24 photos, spread evenly.
- No name of the recording goes in; the positions name its photos
  (`images/frame-000001.jpg`) as its captures do.
- The entry does not make the file a recording: that takes actions. Viewers that do
  not know it ignore it.

## Tests

`live-package.test.ts`: with an SPZ and with a PLY, opened by the viewer's own reader, with and without
positions, with and without a score; refused as a recording.
