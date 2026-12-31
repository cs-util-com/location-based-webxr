# scan-file-handles.ts

## Purpose

Keeps the handle of the file a person chose for a scan, so that the page that makes a splat can open that file again when the copy of `scan-handover.ts` is missing or damaged. The recorder's own handle of the file is forgotten once the recording is released, so this one is separate.

## Public API

- `scanFileHandles()`: the handles both pages share, in the origin's IndexedDB (`splat-handover`).
- `createScanFileHandles(store)`: the same over any `KeyValueStore`, or null for none.
- `remember(id, handle)`, `recall(id)`, `forget(id)`: see `kept-file-handles.ts`. None rejects.

## Invariants

- One handle at most: `remember` forgets the older ones after the new one is kept.
- A handle belongs to one scan id. Whether the file still holds that scan is for the caller to check, and the browser may ask the person for access again, which needs a tap.

## Example

```ts
await scanFileHandles().remember(scan.id, handle);
const file = await (await scanFileHandles().recall(id))?.getFile();
```

## Tests

- `scan-file-handles.test.ts`: by scan, the newest only, every call of the store failing.
