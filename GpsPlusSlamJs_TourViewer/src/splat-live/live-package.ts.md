# live-package.ts

## Purpose

The zip the live page saves: a splat package with the pieces of the walk, the
photos' poses and the run's log.

## Public API

- `livePackage(walk, pieces, logText) -> Promise<Blob>`; `walk` is the recording's census and
  line and the settings that judge a score, `pieces` lie along the walk.
- `liveManifest(walk, pieces)` - what its manifest says.
  - `LivePiece`: a piece with its `splat` (`file` and `kind`). One SPZ makes the package
    version 2, PLYs alone version 1, which older pages open too.
    - `poses`: the text for `poses.json` (`poses-file.ts.md`).
    - `positionsFile`: the text for `photo-positions/1.json`, where the splat was trained on
      corrected positions: every photo's exact position and the lens, so that whoever gets
      the file has them. Null writes no such entry.
    - `measurements`: the lines measured in it; the manifest has the field only where there
      are any.
  - `MissingPiece`: one without a splat, and `why`. The manifest lists it with `splat: null`
    and the reason, so that a viewer shows where the walk has a hole.
  - Of several pieces both texts are joined, each photo or piece as it was.

## Invariants & assumptions

- The verdict is `judgeGpuRun`'s (`../splat-trainer/gpu-trainer.ts`).
- A splat without a `result`, from a run that stopped early, has no verdict and no
  score, and its reason says so. The format always allowed that; viewers call it weak.
- `version` is left out: there is one run of each piece. Older files have it and are read as before.
- `atCameraDb` is the mean of at most 24 photos, spread evenly.
- No name of the recording goes in; the positions name its photos
  (`images/frame-000001.jpg`) as its captures do.
- The entry does not make the file a recording: that takes actions. Viewers that do
  not know it ignore it.

## Tests

`live-package.test.ts`: several pieces with one left out; with an SPZ and with a PLY, opened by the viewer's own reader, with and without
positions, with and without a score; refused as a recording.
