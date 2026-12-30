# live-files.ts

## Purpose

The files the live page hands over: the zip that Save writes, and the splat alone for an
editor.

## Public API

- `createLiveFiles(deps) -> { pack, open, forEditors }`; `deps` make an SPZ (`toSpz`), turn a splat
  for editors (`forEditor`), join several (`join`, up to `joinMost` bytes) and write the log.
  - `pack(pieces, logText) -> Promise<Blob>` - the package (`live-package.ts`) with every piece,
    along the walk; one without a splat is named. Rejects where none has one.
  - `open(pieces) -> SplatPackageRead | null` - the same package without packing it, to be walked
    through; its PLYs are read only when asked for. Null without a splat.
  - `forEditors(pieces) -> Promise<SplatFiles>` - `ply`, `spz` (null where none could be made)
    and `zipped`: both are zips with a file for each piece.

Example: `const { ply, spz } = await files.forEditors(made);`

## Invariants & assumptions

- **A save never fails because of the SPZ:** the PLY takes its place, piece by piece, and the
  log says why. Each SPZ is made once per splat, and a second export of the same splats makes
  nothing anew.
- **Why several pieces are exported as one file:** the export is for a splat editor, which
  opens a file as one scene; whoever cleans up or shows a walk wants it whole. All pieces are
  in the recording's frame, so they can be laid together.
- **Why not always:** joining and packing hold about three copies of the splats. Above
  `joinMost` (`live-making.ts`: 256 MB on a phone, which are 4 pieces of 250,000 splats, 768 MB
  on a computer) each piece is a file of its own, in one zip, because a browser asks for each
  download. The same where joining fails. Both numbers are picked, not measured on a phone.
- One piece is exported as it always was.
- Pieces are worked on one after the other: each is large in memory meanwhile.

## Tests

`live-walk.test.ts` (one file, a file for each, all pieces in the zip), `live-run.test.ts` (one
piece, the SPZ and its fallback), `live-opening.test.ts` (`open`), `live-package.test.ts` (what is in the zip).
