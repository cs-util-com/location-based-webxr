# kept-file-handles.ts

## Purpose

Keeps file handles across reloads in the browser's database, each under a key of the caller's, so that a page can ask for one exact file again before it opens a file dialog. A handle is no JSON, so it fits neither a list file nor a Redux store.

## Public API

- `createKeptFileHandles(store)`: over a `KeyValueStore` (`key-value-db.ts`), or null where there is none.
- `KeptFileHandles`: `remember(key, handle)`, `recall(key)` (the handle or null), `forget(key)`.

## Invariants

- Never rejects: a store that fails only means that the person picks the file again.
- Only a stored value shaped like a file handle is returned.
- A handle that was kept usually has no permission any more: the caller asks with `requestPermission`, which needs a tap.

## Example

```ts
const handles = createKeptFileHandles(
  indexedDbKeyValueStore(globalThis.indexedDB, 'my-app-files', 'handles')
);
await handles.remember('walk-1', handle);
```

## Tests

`kept-file-handles.test.ts`: the round trip and forget; a failing store, no store, and a stored value that is no file handle.
