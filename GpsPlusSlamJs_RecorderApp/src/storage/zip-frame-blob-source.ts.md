# zip-frame-blob-source.ts

F3.5a of the [tracking-quality regression & replay-gaps feedback](../../../../gps-plus-slam/GpsPlusSlamJs_Docs/docs/2026-05-26-tracking-quality-regression-and-replay-gaps-user-feedback.md).

`createZipFrameBlobSource(zipData)` returns a `FrameBlobSource`
(`(imageFile) => Promise<Blob | null>`) compatible with
[`wireFrameTileSubscribers`](../visualization/wire-frame-tile-subscribers.ts.md)'s
`blobSource` slot.

## Design

- The recording zip's central directory is read once at creation; an
  internal `Map<string, Entry>` indexes every non-directory entry by
  its filename. Subsequent lookups are O(1) + the per-frame decompress
  cost.
- Returns `null` for unknown paths so the wirer can skip silently
  (broken frames in the field-recording corpus).
- **Dual-layout (Q5 rename):** the image dir was renamed `frames/` → `images/`.
  A lookup tries the stored `imageFile` path first (each ZIP is internally
  self-consistent, so this resolves directly for both old and new ZIPs), then
  falls back to the swapped `frames/`↔`images/` prefix as a safety net for any
  cross-format mismatch (hand-merged/migrated ZIPs).
- **Read under the archive caps.** Replay accepts any zip the user picks:
  the directory is listed through the framework's `readZipEntries`, at
  its recording directory caps (`ArchiveLimitError` past them rejects the
  creation), and each frame is inflated through `readZipEntryBlob` under one
  `DecompressionBudget.forArchive(zipData.length)` (a lookup rejects with
  `ArchiveLimitError` once a frame passes `maxEntryBytes` or the archive's
  total; ratio 20, floor 64 MiB, which holds stored JPEG frames at about
  1.0x).
- The `'image/jpeg'` type tag is a hint; the decoder
  (F3.5b) does not rely on it but it helps `createImageBitmap`'s
  format detection.

## Tested in

- `zip-frame-blob-source.test.ts`: round-trip read (legacy `frames/` and new
  `images/` layouts), missing-path → null, repeated lookups, and the
  `frames/`↔`images/` prefix-swap fallback on mismatch, and a frame that
  inflates past the archive's total refused with `ArchiveLimitError`, and a
  recording of 20 001 entries, one past the default entry cap, accepted.
- F3.6 will exercise it against the real field-recording fixture
  `gps-plus-slam/TestDataJs/2026-05-19_15-43-55utc.zip`.
