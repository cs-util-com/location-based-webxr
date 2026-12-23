# save-package.ts

## Purpose

Builds the file the splat trainer page saves: a zip with a manifest,
`splat-package.json`, and one splat per stretch that goes into the file.
A file from the practice trainer holds no splats and says it is a
placeholder (`placeholder: true`); a file from the GPU trainer holds the
cropped splat of each stretch it trained (`placeholder: false`).
`placeholder` follows the trainer (`state.trainer === "practice"`), and
the manifest names it in `trainer`.

Both are `version: 0`: the format is provisional, GPU-trained packages
included, and its fields may change without notice. No version 1 exists or
is promised; the first settled format takes the next number.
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

## Invariants

- No recording file name, place or position goes into the manifest; the
  save dialog still warns that the splat itself shows the place.
- Splat paths are `stretches/NN.ply`, numbered like the prints.

## Tests

Through `trainer-page-store.test.ts`, which reads the saved zip back and
checks the placeholder manifest, its `trainer` and its stretch count.
