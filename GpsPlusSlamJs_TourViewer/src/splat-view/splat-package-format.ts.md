# splat-package-format.ts

## Purpose

The splat package's names, version and types in one place, used by the
writer (`src/splat-trainer/save-package.ts`) and the reader
(`read-splat-package.ts`), so the two cannot drift apart. What a splat
package is: the README's "Splat packages".

## Public API

- `PACKAGE_MANIFEST` (`splat-package.json`), `PACKAGE_FORMAT`
  (`splat-package`), `PACKAGE_VERSIONS` (the version written, by the kind of
  splat file), `NEWEST_PACKAGE_VERSION` (the newest read),
  `PACKAGE_VERDICTS` (`good`, `weak`, `poor`; a verdict the
  trainer does not know fails the type check).
- `PackageManifest`, `PackageStretch` are the manifest's types. A stretch
  may give the splat's `version` (`first` or `sharper`) and `positions`
  (`recorded` or `corrected`). Unknown values are ignored independently.
  The zip may also hold the current run's UTF-8 `run-log.txt`.
- `PackageStretch.measurements` - the lines and areas measured in the stretch
  (`package-measurements.ts`), in the frame of the splat; absent without any.
- `stretchPath(number, kind = "ply") -> string` - `stretches/01.ply` for stretch 1,
  or `.spz`; `SplatFileKind` is the two kinds.
- `WalkedLine`, `isWalkedLine(value)` - the walked line: unbroken pieces, a
  new one after each tracking jump, each of at least one point
  `{ atM, position, look }`. True when that shape holds, every number is
  finite, every `look` is 0.9 to 1.1 long and `atM` never falls within a
  piece (two photos at one place share it); an empty list is a line of no
  piece. A stored run
  (`src/splat-live/kept-run-format.ts`) holds the same type.
  - `atM`: the walked metre, counted as a stretch's `fromM` and `toM` are,
    over the jumps too.
  - `position`: where the camera was, in the frame of the splats.
  - `look`: where it looked, a direction of length 1 in the same frame,
    rounded.
- `stretchAt(atM, stretches)` - the listed stretch a point of the line
  belongs to, or undefined. **The rule:** a stretch has the points with
  `fromM <= atM < toM`, and also the one at `atM = toM` when no listed
  stretch starts there. Where several start at one metre, as when somebody
  stood still, it is the one that goes on the furthest. A stretch that is not in the file leaves a gap, whose
  points belong to none. The list may be in any order.

## The versions

- **2** is 1 whose splats may be SPZs. A package of PLYs is still written as 1. A page
  from before it says of a 2 "This splat file was saved by a newer version of the splat
  trainer than this page can read."; had the SPZ come under 1, it would say that the file
  is damaged.
- **1** has the walked line (`line`).
- **0** was the same without it.

## Invariants & assumptions

- The types describe a file this app wrote. A file a person picked is
  `unknown` until `read-splat-package.ts` has checked it.
- A change of a field's meaning or shape needs a new version. A new field that an older page
  can pass over does not: `measurements` came without one, so older pages still open the file.
  Raising it also decides, in the reader's `packageOf`, how older files read;
  `PackageManifest["version"]` lists the versions that are read.
- **The line tells where somebody walked,** and which way they looked: a
  package is as private as the walk.

## Tests

`splat-package-format.test.ts`: `stretchAt` at a seam, where several start at one metre, at both ends of a gap
and past the walk. `read-splat-package.test.ts` reads back what the writer writes and breaks
every field once, the line's among them;
`src/splat-trainer/save-package.test.ts` holds the saved line to the saved
splats.
