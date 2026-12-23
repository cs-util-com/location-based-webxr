# splat-package-format.ts

## Purpose

The splat package's names, version and types in one place, used by the
writer (`src/splat-trainer/save-package.ts`) and the reader
(`read-splat-package.ts`), so the two cannot drift apart. What a splat
package is: the README's "Splat packages".

## Public API

- `PACKAGE_MANIFEST` (`splat-package.json`), `PACKAGE_FORMAT`
  (`splat-package`), `PACKAGE_VERSION` (the version written, 1),
  `PACKAGE_VERDICTS` (`good`, `weak`, `poor`; a verdict the
  trainer does not know fails the type check).
- `PackageManifest`, `PackageStretch` - the manifest's types.
- `stretchPath(number) -> string` - `stretches/01.ply` for stretch 1.
- `WalkedLine`, `isWalkedLine(value)` - the walked line: unbroken pieces, a
  new one after each tracking jump, each of at least one point
  `{ atM, position, look }`. True when that shape holds and every number is
  finite; an empty list is a line of no piece. The kept stretches
  (`src/splat-trainer/kept-records.ts`) store the same type.
  - `atM`: the walked metre, counted as a stretch's `fromM` and `toM` are,
    over the jumps too. The point belongs to the last listed stretch whose
    `fromM` is at most `atM`, or to none when `atM` is past that one's
    `toM`: a stretch that is not in the file leaves a gap.
  - `position`: where the camera was, in the frame of the splats.
  - `look`: where it looked, a direction of length 1 in the same frame.

## The versions

- **1** has the walked line (`line`).
- **0** was the same without it.

## Invariants & assumptions

- The types describe a file this app wrote. A file a person picked is
  `unknown` until `read-splat-package.ts` has checked it.
- A change of a field's meaning or shape needs a new `PACKAGE_VERSION`.
  Raising it also decides, in the reader's `packageOf`, how older files read;
  `PackageManifest["version"]` lists the versions that are read.
- **The line tells where somebody walked,** and which way they looked: a
  package is as private as the walk.

## Tests

`read-splat-package.test.ts` reads back what the writer writes and breaks
every field once, the line's among them;
`src/splat-trainer/save-package.test.ts` holds the saved line to the saved
splats.
