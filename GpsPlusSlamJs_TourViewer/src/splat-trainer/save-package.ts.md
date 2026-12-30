# save-package.ts

## Purpose

Packs the file the splat page saves: a zip with a manifest, `splat-package.json`, and
one splat per stretch that goes into the file. What the manifest says is the caller's
(`../splat-live/live-package.ts`); `../splat-view/read-splat-package.ts` reads these
files. The names, the version and the manifest's type are in
`../splat-view/splat-package-format.ts`, which both sides use.

## Public API

- `packageFileName(recordingName)` - `<name>-splat.zip`, the name kept to
  letters, digits, `.`, `_` and `-`, at most 80 characters, `recording`
  when nothing is left.
- `splatFileName(recordingName, kind)` - `<name>.ply` or `.spz`, for the splat alone.
- `walkNumbers(census)` - what the manifest says of the whole walk.
- `packSplats(manifest, splats, { logText?, positionsFile?, poses? }) -> Promise<Blob>` -
  the zip, from a manifest and the splats by stretch number, each at the path the
  manifest names. Nonempty `logText` becomes `run-log.txt` in UTF-8, `positionsFile`
  `photo-positions/1.json`, `poses` a file at its own path.

## Invariants & assumptions

- A splat the manifest does not name stays out.
- No recording file name and no place on the earth goes into the manifest.
  The line holds positions in metres in the recording's own frame, the
  frame of the splats.
- `fromM` and `toM` have to be rounded like the line's `atM`, to a centimetre, so
  that each point falls into its own stretch. Which one that is: `stretchAt`
  in `../splat-view/splat-package-format.ts.md`.
- The manifest is written without indentation.

## Tests

`save-package.test.ts`: the log, a stray splat, the file names; and made-up
recordings taken through the reader, the plan and the job: the walked line lies within a
centimetre of the cameras that are trained on, looks where they look, breaks at a jump,
and each point falls into its own stretch. The whole file: `../splat-live/live-package.test.ts`.
