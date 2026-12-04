# zip-rebuild.ts

## Purpose

Produce a new uncompressed zip from an existing one plus entries added or
replaced by path, keeping every other entry byte-identical. The Tour
Viewer's finish step writes `qr/<id>.json`, `tour.json` and captured photos
into the zip the creator hosted; `zip-coverage-embed.ts` is a wrapper over
this for its `session.json` rewrite (one re-emit loop in the
package).

## Public API

- `rebuildZipWithEntries(zip: Blob, entries: readonly ZipEntryInput[], options?: RebuildZipOptions): Promise<Blob>`
  - Reads every file entry of `zip`, drops those whose path is in
    `entries`, and writes the rest plus `entries` through
    `writeStoreZip` (STORE mode; `packFilesAsZip` is a different export of the same module and is never reached from here).
  - Throws `ZipPackagingError` when `zip` is not a readable archive, when a
    new path is unsafe or duplicated, or when writing fails. It NEVER
    returns the input: a caller about to upload the result must not be
    handed the old archive as if it were new.
- `interface RebuildZipOptions { onProgress?(done, total); remove?: readonly string[]; budget?: DecompressionBudget; maxEntries?: number; maxDirectoryBytes?: number }`
  - `budget` / `maxEntries` / `maxDirectoryBytes`: the input is
    untrusted (the Tour Viewer's is a tour from any link or a file), so
    the archive is opened through the shared capped open
    (`withCappedZipEntries` of `zip-reader.ts`, which also closes it):
    the directory is read through the single-read cap
    (`maxDirectoryBytes`, default `DEFAULT_ARCHIVE_LIMITS.maxDirectoryBytes`), listed under
    `maxEntries` (default `DEFAULT_ARCHIVE_LIMITS.maxEntries`), and every
    carried entry is inflated through `readZipEntryBlob` under `budget`
    (default `DecompressionBudget.forArchive(zip.size)`). The Tour
    Viewer passes its open session's budget when the input IS that
    session's archive, so the Finish shares the tour's total; for a
    previous Finish's zip (its own stored output) the default applies. A
    cap the input passes surfaces as `ZipPackagingError` ("reading the
    archive failed: ...") with the `ArchiveLimitError` as its `cause`.
    The same caps reach `embedCoverageInSessionJson`'s re-emit (whose
    failure contract returns the input untouched).
  - `remove` (Tour Viewer authoring plan 2026-09-28-0953, M4): archive
    paths left OUT of the output - a deleted photo's `content/<id>.jpg`.
    Matched under the archive's `./` convention like a replacement (either
    spelling names the same file); a path the archive does not carry is
    ignored; a path that is also among the new entries throws
    `ZipPackagingError` ("both removed and written"), compared on the bare
    path so `x` and `./x` collide on any archive (PR #531 review). Removed
    entries count out of the progress `total`.
  - `onProgress` - called after
    each carried-over entry is read and once more at `total/total` after the
    write.

## Invariants & assumptions

- Untouched entries are re-emitted from their uncompressed bytes, so their
  content is byte-identical; entry ORDER is carried entries first (input
  order), then the new entries. A duplicate name in the input collapses to
  its LAST occurrence (what readers resolve).
- Directory entries of the input are dropped, as every writer here does.
- A zero-entry input is valid (a freshly packed empty archive).
- Memory: carried entries are read into Blobs (off the JS heap in a
  browser), so the peak is the output archive, not the input twice over.
  The output Blob is still whole; a large recorder zip is a whole-file pass
  on a phone - callers show the progress (`done` = entries read so far,
  `total` = the output's entry count).
- **The archive's convention decides where a file lands**, and it decides
  for NEW names as well as replacements:
  - A file the archive already holds is replaced IN PLACE, at the archive's
    own name, whether the caller spells it with the prefix or without.
    Asking that question three different ways is what let `./x` and `x`
    both be written into one archive, which every reader resolves to one
    file and none agree which (PR #439 review).
  - A genuinely NEW name joins its neighbours - but only when EVERY
    existing entry carries the prefix. An already-mixed archive has no
    convention to follow, so nothing is guessed there and the name is
    written exactly as the caller spelled it. Writing the normalised key
    instead silently un-prefixed a path the caller had supplied, which is
    live: the Tour Viewer builds each photo's path from the prefix it found
    the manifest at, and the reader looks content up by EXACT name
    (PR #440 and #441 reviews).
- Only the names this call INVENTS are name-checked. An entry whose path
  the input archive already carries is re-emitted verbatim
  (`assertSafeNewZipPaths` is given the others only), because refusing a
  name that was just read back out of the archive applies the module's own
  rule backwards - the live case was the coverage backfill silently
  skipping a recording whose entry is `./session.json` (PR #438 review).
- Every new entry is still checked for a **writable payload**
  (`assertWritableZipData`) and for **duplication among the new entries**
  (a local check, since the shared path checker no longer sees them all).
  A name the archive happens to carry says nothing about the bytes behind
  it.
- Existing entry names are written as they are: an archive that opened is
  accepted.
- **Validation now happens AFTER the archive is opened**, because the
  exemption above is keyed on the archive's own entry names and they are
  not known before the read. The error contract changed with it: an
  unwritable payload handed in together with an unopenable input surfaces
  as `reading the archive failed`, not as the packaging error it would have
  been when the checks ran first. Both are `ZipPackagingError`; only the
  message differs.

## Examples

```ts
const rebuilt = await rebuildZipWithEntries(hostedZip, [
  { path: qrLevelEntryName(id), data: levelJson },
  { path: TOUR_MANIFEST_ENTRY, data: serializeTourManifest(manifest) },
  { path: tourContentEntryName(photoId, 'jpg'), data: photoBlob },
]);
```

## Tests

The `./` cases, which are most of this module's surface area: an archive
re-emitted with names the author rules would refuse; a replacement named
the archive's way and named the other way; a NEW entry taking the prefix in
a uniformly prefixed archive and KEEPING the caller's spelling in a mixed
one; the same path refused in a flat archive; and `./x` plus `x` in one
call refused as the duplicate they are.

`zip-rebuild.test.ts` - adds entries and keeps existing ones byte-identical
(including a multi-chunk entry); replaces an existing path exactly once;
STORE mode for carried and new entries (hand-rolled central-directory
reader); zero-entry input; an input with a `./` name and a duplicate name
is re-emitted; progress as entries read over the output count; the
removal list (drops named entries, matches under `./`, ignores an absent
path, refuses a path both removed and written - on a flat archive too, with
only the removal carrying `./` -, counts removals out of the
progress total); throws on
an unsafe path, an unwritable payload and a non-zip input.
`zip-coverage-embed-failure.test.ts` pins the wrapper's return-the-input
contract when this module throws.
