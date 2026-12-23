# splat-package-format.ts

## Purpose

The splat package's names, version and types in one place, used by the
writer (`src/splat-trainer/save-package.ts`) and the reader
(`read-splat-package.ts`), so the two cannot drift apart. What a splat
package is: the README's "Splat packages".

## Public API

- `PACKAGE_MANIFEST` (`splat-package.json`), `PACKAGE_FORMAT`
  (`splat-package`), `PACKAGE_VERSION` (0 while the format is
  provisional), `PACKAGE_VERDICTS` (`good`, `weak`, `poor`; a verdict the
  trainer does not know fails the type check).
- `PackageManifest`, `PackageStretch` - the manifest's types.
- `stretchPath(number) -> string` - `stretches/01.ply` for stretch 1.
- `isStretchPath(path) -> boolean` - whether a path has that shape
  (`stretches/<digits>.ply`, ASCII digits only, nothing before or after).

## Invariants & assumptions

- The types describe a file this app wrote. A file a person picked is
  `unknown` until `read-splat-package.ts` has checked it.
- A change of a field's meaning or shape needs a new `PACKAGE_VERSION`
  once the format is settled; version 0 may change without notice. Raising
  it also decides, in the reader's `manifestOf`, how older files read.

## Tests

`read-splat-package.test.ts` reads back what the writer writes and breaks
every field once; `src/splat-trainer/trainer-page-store.test.ts` pins the
saved manifest.
