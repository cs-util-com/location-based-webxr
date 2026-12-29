# read-splat-package.ts

## Purpose

Opens a splat package (the README's "Splat packages") a person picked and
hands out its stretches one at a time. The only reader of these files.

## Public API

- `readSplatPackage(file: Blob) -> Promise<SplatPackageRead>` - never
  rejects:
  - `{ kind: "read", manifest, lineDamaged, readStretch }`, or
  - `{ kind: "refused", refusal }`.
- `readStretch(number) -> Promise<StretchRead>` - `{ kind: "read", bytes,
splats, bounds, solid }` (the PLY byte for byte, its splat count, its box by
  `splat-bounds.ts`, and where at most 60,000 of its solid splats are) or `{ kind: "refused", refusal }`. Rejects with a
  RangeError for a number the manifest does not list, a caller's mistake.
- `openSplatParts({ manifest, splats }) -> SplatPackageRead` - the same for a
  package that was never packed: the page that trained the stretches has them
  as Blobs already, and a zip of them would hold a walk of 300 MB twice. The
  manifest is checked as a file's is.
- `splatOf(ply) -> StretchRead` of kind `read` - one PLY on its own, as the live
  page gets it from its trainer. Throws for one that holds no splat to draw.
- `StretchSplat` - what `readStretch` read, which `splat-layer.ts` draws.
- `manifest.version` is the file's own, 0 or 1. `manifest.line` is the
  walked line, or null: for a version 0 file, which has none; for a file
  that says it has none; and with `lineDamaged: true` for a version 1 file
  whose line is missing or not what the format says (`isWalkedLine`).
- A refusal is `{ kind, sentence, field? }`: `sentence` is for the
  person, `field` names the manifest field at fault, for a log.

The kinds, for the whole file:

- `unreadable`: the browser cannot read the file (moved or changed since it
  was picked);
- `not-a-zip`; `no-manifest`;
- `cut-off`: it starts as a zip and has no readable end, as a file that was
  not copied or downloaded to its end;
- `bad-manifest`: no JSON, a field that is not what the format says (the
  line excepted), or two manifests in the zip;
- `newer-version`: a version above `PACKAGE_VERSION`, judged before every
  other field but `format`, because a later version may change them;
- `practice`: `placeholder: true`, or a trainer other than `gpu`;
- `no-splat`: no stretch names a file the zip holds;
- `too-large`: a cap of the framework's archive limits.

For one stretch, the others still read: `stretch-missing` (no splat
listed, or its file is not in the zip), `stretch-unreadable` (does not
unpack, not a PLY
`readPly` accepts, no splats, no finite position, or no colour, size or
turn, or in the zip more than once), `too-large`, `unreadable` (the
file moved or changed since it was opened, the sentence the whole file
gets), `no-memory` (the stretch is unpacked, but its bytes cannot be handed
to the page: any failure of that step counts as this, a `RangeError` or
not). After the last two the same `readStretch` can be asked again.

## Invariants & assumptions

- Untrusted input. The zip is read through `src/zip-blob.ts`, so under the
  framework's caps (`DEFAULT_ARCHIVE_LIMITS`): directory size, entry count,
  256 MB per stretch, and 16 MB for the manifest. The size of the file
  itself is not capped: that cap is for a download, and nothing here reads
  the file whole.
- The reader ignores extra entries such as `run-log.txt`. It keeps recognized
  stretch `version` and `positions` independently and accepts missing or
  unknown values, covered by `read-splat-package.test.ts`.
- The manifest is rebuilt from checked fields, so an unknown field never
  reaches a page. The texts in it (`note`, `reasons`) are still the file's:
  show them as text, never as HTML.
- A stretch's `splat` is its own file, `stretchPath(number)`, or null. Any
  other path is a wrong field (`bad-manifest`): followed as written, it could
  show one stretch's splats as another's.
- **A damaged line costs the line, not the file.** The splats took an hour to
  train and are good; the line only helps to look at them. It is dropped
  whole: with single points left out, a gap would look like a tracking jump.
- A name the zip holds twice is refused, never resolved: which entry a
  reader gets would be chance. The manifest's takes the whole file with it,
  a stretch's only that stretch.
- Numbers of stretches are unique; their order is the file's.
- One read holds one stretch. The zip's directory is read again for each
  (about 3 ms for a 50 MB package).
- Each PLY is checked by `readPly` (`src/splat-trainer/ply-crop.ts`), on
  the calling thread. Measured in Node 26: 400,000 splats take about 55 ms
  at 14 and at 62 properties per splat, and about 45 MB of short-lived
  heap; a whole `readStretch` of 495,000 splats took 0.5 s, most of it
  sorting the positions for the box. That is a visible pause on a slow
  device and small beside the seconds the renderer needs for the same
  stretch.

## Example

```ts
const read = await readSplatPackage(file);
if (read.kind === "refused") return say(read.refusal.sentence);
for (const { number } of read.manifest.stretches) {
  const stretch = await read.readStretch(number);
  if (stretch.kind === "read") await layer.add(number, stretch);
}
```

## Tests

`read-splat-package.test.ts`: a package from the trainer page's own writer
read back byte for byte; no stretch read before it is asked for; every
manifest field broken once; every refusal kind; a version 0 file; the line,
and a damaged one; one bad stretch leaving the next readable; a file that
goes away after opening, one that was cut off, no room for a stretch, and a
package in parts.
`read-splat-package.property.test.ts`: for any JSON manifest it never
rejects, refuses with a declared kind only, and hands out only lines
that are finite, look somewhere and run forward.
