# `ref-point-zip-helpers.ts`

## Purpose

Shared helpers for reading reference-point JSON entries out of session
ZIPs. Centralises the parse / validate / error-collection loop for its two
callers, `ref-point-recovery.ts` and `ref-point-loader.ts`. (A third,
`ref-point-importer.ts`, was deleted 2026-09-04 - no production caller.)

## Public API

- `isZipFileName(name): boolean` — case-insensitive `.zip` extension test.
- `isRefPointEntry(entryPath): boolean` — true for `refPoints/{id}.json`.
- `isRefPointDefinitionShape(value): value is RefPointDefinition` — base
  shape check (`id`/`name`/`createdAt`/`observations[]`). Stricter callers
  layer additional per-observation predicates on top.
- `extractRefPointEntriesFromZip<T>(zipBlob, zipFileName, validate, toItem)
: Promise<{ items: T[]; errors: string[] }>` — walk the ZIP, validate via
  the supplied predicate, transform via `toItem`. `toItem` may return
  `null` to silently drop a record. Errors are collected as
  `"<zipFileName>/<entry>: <reason>"` strings; the underlying `ZipReader`
  is always closed.

## Invariants & assumptions

- Directory entries are always skipped (no `getData`).
- `toItem(null)` is treated as a silent drop, not an error.
- The ZIP reader is closed even when the loop throws (`withCappedZipEntries`
  owns it).
- **Read under the archive caps.** The recordings folder may hold any zip,
  so the listing goes through the framework's `withCappedZipEntries`, at
  its `RECORDING_DIRECTORY_LIMITS` (200 000 entries, a 32 MiB directory,
  as a recording holds an entry per action and per image), and
  each definition through `readZipEntryText` with `maxTextEntryBytes`
  (16 MiB) under one `DecompressionBudget` for the archive. A directory past
  those caps rejects the whole call with
  `ArchiveLimitError`, as a non-zip already did; an entry past the text cap
  or the archive's total is one more entry error in `errors`; a
  `total-bytes` refusal is the last one: only an entry smaller than the
  unspent remainder (under one chunk) could still read, so the walk stops
  rather than let a crafted zip drive one more inflate and one more error
  per remaining entry.

## Examples

```ts
const { items, errors } = await extractRefPointEntriesFromZip(
  zipBlob,
  zipFileName,
  isValidRefPointDefinition, // local stricter predicate
  (def) => toImportedRefPoint(def, zipFileName) // may return null
);
```

## Tests

- `ref-point-zip-helpers.test.ts`: a well-formed definition read, one
  padded past the text cap refused as one entry error, and a refusal at the
  archive total stopping the walk (one error, not one per remaining entry),
  and a recording of 20 001 entries, one past the default entry cap, read
  with no error.
- `ref-point-recovery.test.ts`,
  `ref-point-recovery.property.test.ts` and `ref-point-loader.test.ts`
  exercise it through its callers (round-trip ZIP → parse → validate →
  transform, plus malformed-JSON / invalid-schema / IO-error paths).
