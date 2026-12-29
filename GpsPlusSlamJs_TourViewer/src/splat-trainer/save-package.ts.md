# save-package.ts

## Purpose

Builds the file the splat trainer page saves: a zip with a manifest,
`splat-package.json`, and one splat per stretch that goes into the file.
A file from the practice trainer holds no splats and says it is a
placeholder (`placeholder: true`); a file from the GPU trainer holds the
cropped splat of each stretch it trained (`placeholder: false`).
`placeholder` follows the trainer (`state.trainer === "practice"`), and
the manifest names it in `trainer`.

Both carry the walked line (`line`), which says where somebody walked and
looked. It comes from the state (`recording.line`), so this module needs no
recording: a caller that has only kept stretches puts their line there.

`src/splat-view/read-splat-package.ts` reads these files, and refuses the
placeholder ones. The names, the version and the manifest's type are in
`src/splat-view/splat-package-format.ts`, which both sides use.

## Public API

- `packageFileName(recordingName)` - `<name>-splat.zip`, the name kept to
  letters, digits, `.`, `_` and `-`, at most 80 characters, `recording`
  when nothing is left.
- `splatFileName(recordingName, kind)` - `<name>.ply` or `.spz`, for the splat alone.
- Internal, not exported: `packageManifest(state, splats) ->
PackageManifest`. Only stretches that go into the file are listed
  (`windowsInFile`); `marked` is true for anything not good.
- `walkNumbers(census)` - what the manifest says of the whole walk.
- `packSplats(manifest, splats, { logText?, positionsFile?, poses? }) -> Promise<Blob>` - the zip itself,
  from a manifest and the splats by stretch number, each at the path the manifest
  names. The live page
  (`src/splat-live/live-package.ts`) packs with it too, and it alone gives
  `positionsFile`, the text that becomes `photo-positions/1.json`, and `poses`.
- `buildPackage(state, splats, logText?) -> Promise<Blob>` packs with the
  framework's `packFilesAsZip`. Nonempty text becomes `run-log.txt` in UTF-8.
  The caller supplies only the current run with names removed.
- `partsToLookAt(state, splats, look) -> SplatParts | null` - the same
  unpacked, for the viewer page: the manifest and the stretches' own Blobs, so
  nothing is copied. Null when the stretch numbered `look`, where it is
  opened, or every one, has no splat.

## Invariants

- No recording file name and no place on the earth goes into the manifest.
  The line holds positions in metres in the recording's own frame, the
  frame of the splats; the page's save dialog warns that the file contains
  where it was recorded and the way that was walked.
- `line` is null when the state has none.
- `fromM` and `toM` are rounded like the line's `atM`, to a centimetre, so
  that each point falls into its own stretch. Which one that is: `stretchAt`
  in `src/splat-view/splat-package-format.ts.md`.
- The manifest is written without indentation.
- Splat paths are `stretches/NN.ply`, numbered along the walk. **The trainer page keeps
  the PLY,** and its files stay version 1: it would need the photos' cameras kept with
  every stretch, also over a reload, and one SPZ worker run per stretch and version.

## Versions

`buildPackage(state, tables)` and `partsToLookAt(state, tables, look, version?)`
take the splats of both versions (`SplatTables`) and use, with its numbers, the
one `keptVersion` names: the first until the person keeps the sharper one.
`version` shows the whole walk in that version, kept or not; a stretch without a
sharper one in its first. Each PLY has its own `version` and `positions`
in the manifest. A first version always says `recorded`; a sharper
one whose positions nobody noted has no `positions`.

## Tests

`sharper-store.test.ts` checks a walk with both versions in one file.
`save-package.test.ts` checks the optional log at packing time and holds what the viewer is handed to the saved walk, and
takes made-up recordings through the reader, the
plan, the job, the worker's training with a stand-in for Splat.js that draws
a splat at each camera, the crop and the save, and reads the file back: the
line lies within a centimetre of the splats at the cameras, looks where they
looked, breaks at a jump, and each point falls into its own stretch.
Through `trainer-page-store.test.ts`, which reads the saved zip back and
checks the placeholder manifest, its `trainer` and its stretch count.
