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
- Internal, not exported: `packageManifest(state, splats) ->
PackageManifest`. Only stretches that go into the file are listed
  (`windowsInFile`); `marked` is true for anything not good.
- `buildPackage(state, splats) -> Promise<Blob>` - packs with the
  framework's `packFilesAsZip`.
- `partsToLookAt(state, splats, look) -> SplatParts | null` - the same
  unpacked, for the viewer page: the manifest and the stretches' own Blobs, so
  nothing is copied. The stretch numbered `look` is in it even when a save
  would leave it out (not good enough, not decided yet), so that it can be
  looked at before the decision. Once it is discarded it is not: null, also for
  a link that was opened before. Null too when it, or every one, has no splat.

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
- Splat paths are `stretches/NN.ply`, numbered like the prints.

## Versions

`buildPackage(state, tables)` and `partsToLookAt(state, tables, look, version?)`
take the splats of both versions (`SplatTables`) and use, with its numbers, the
one `keptVersion` names: the first until the person keeps the sharper one.
`version` shows the stretch `look` in that version, kept or not.

## Tests

`save-package.test.ts` holds what the viewer is handed to the saved walk, and
takes made-up recordings through the reader, the
plan, the job, the worker's training with a stand-in for Splat.js that draws
a splat at each camera, the crop and the save, and reads the file back: the
line lies within a centimetre of the splats at the cameras, looks where they
looked, breaks at a jump, and each point falls into its own stretch.
Through `trainer-page-store.test.ts`, which reads the saved zip back and
checks the placeholder manifest, its `trainer` and its stretch count.
