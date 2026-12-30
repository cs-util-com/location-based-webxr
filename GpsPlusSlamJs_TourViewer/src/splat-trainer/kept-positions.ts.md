# kept-positions.ts

## Purpose

Keeps the photo positions this browser calculated, so that the same recording does
not take minutes again at its next opening. The recording's zip is never changed.

## Public API

- `createKeptPositions(db) -> KeptPositions`; `db` is the framework's
  `KeyValueStore` (`storage/key-value-db`), or null without IndexedDB.
  - `recall(recordingKey) -> Promise<string | null>`: the text kept for it.
  - `keep(recordingKey, text) -> Promise<void>`: replaces what was kept for it.
  - **Both reject** when the storage is missing, full (`QuotaExceededError`), broken,
    or silent for 5 s. The caller calculates then and says so in its log.

## Invariants & assumptions

- The key is the recording's content key (`tourFileKey`), so a renamed or re-zipped
  file is the same recording.
- The text is untrusted when it comes back: `stored-positions.ts` judges it.
- **The 20 used last stay;** `recall` counts as use. One text takes about 250
  characters a photo, so 20 of them take a few megabytes at most.
- The order of use lies beside the texts under `order`. Two tabs can overwrite each
  other's; a text it does not name counts as the oldest.
- One recording has one text, with all its pieces (`joinPositions` of
  `stored-positions.ts`).

## Tests

`kept-positions.test.ts`, on a Map: found again, the 20, a lost order, a use that
cannot be noted, full, missing and silent storage.
