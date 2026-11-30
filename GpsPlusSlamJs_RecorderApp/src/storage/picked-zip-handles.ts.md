# `storage/picked-zip-handles.ts`

## Purpose

Keeps the handle of the zip file the user picked for each recording, across reloads, in IndexedDB (`gps-plus-slam-recorder-picked-zips`, store `handles`). A file handle is no JSON, so it cannot sit in the list file or the Redux store; the list entry carries the file's name. Completing an unfinished zip asks the browser again for write access to this exact file before it opens any picker.

## Public API

- `PickedZipHandles`: `remember(sessionName, handle)`, `recall(sessionName)` (the handle or null), `forget(sessionName)`.
- `createPickedZipHandles(store)`: over a framework `KeyValueStore` (`key-value-db.ts`), or null for none.
- `pickedZipHandles`: the app's instance (opened on first use).

## Invariants and defensive measures

- Never rejects: a store that fails only means the user picks the file again.
- Only a stored value shaped like a file handle is returned.
- The release forgets the handle with the entry.

## Tests

`picked-zip-handles.test.ts`: the round trip and forget; a failing store, a null store and a stored value that is no file handle.
