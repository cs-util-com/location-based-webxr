# read-splat-package.ts

## Purpose

Opens a splat package (the README's "Splat packages") a person picked and
hands out its stretches one at a time. The only reader of these files.

## Public API

- `readSplatPackage(file: Blob) -> Promise<SplatPackageRead>` - never
  rejects:
  - `{ kind: "read", manifest, readStretch }`, or
  - `{ kind: "refused", refusal }`.
- `readStretch(number) -> Promise<StretchRead>` - `{ kind: "read", bytes,
splats, bounds }` (the PLY byte for byte, its splat count, its box by
  `splat-bounds.ts`) or `{ kind: "refused", refusal }`. Rejects with a
  RangeError for a number the manifest does not list, a caller's mistake.
- `StretchSplat` - what `readStretch` read, which `splat-layer.ts` draws.
- A refusal is `{ kind, sentence, field? }`: `sentence` is for the
  person, `field` names the manifest field at fault, for a log.

The kinds, for the whole file:

- `unreadable`: the browser cannot read the file (moved or changed since it
  was picked);
- `not-a-zip`; `no-manifest`;
- `bad-manifest`: no JSON, a field that is not what the format says, or two
  manifests in the zip;
- `newer-version`: a version above `PACKAGE_VERSION`, judged before every
  other field but `format`, because a later version may change them. A
  version below it goes on to the other fields and is read as the current
  one: there is none today, and raising `PACKAGE_VERSION` must settle how
  the older files read;
- `practice`: `placeholder: true`, or a trainer other than `gpu`;
- `no-splat`: no stretch names a file the zip holds;
- `too-large`: a cap of the framework's archive limits.

For one stretch, the others still read: `stretch-missing` (no splat
listed, or its file is not in the zip), `stretch-path` (not
`stretches/<digits>.ply`), `stretch-unreadable` (does not unpack, not a PLY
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
- The manifest is rebuilt from checked fields, so an unknown field never
  reaches a page. The texts in it (`note`, `reasons`) are still the file's:
  show them as text, never as HTML.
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
manifest field broken once; every refusal kind; one bad stretch leaving the
next readable; a file that goes away after opening, and no room for a
stretch.
