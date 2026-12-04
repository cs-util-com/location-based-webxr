# mutable-storage-backend.ts

## Purpose

A storage backend that forwards to the real one until it is muted, and from then on writes nothing. The app has one live store for every recording; the e2e harness records without AR on that store and has no recording folder, so it mutes the store's writes first.

## Public API

- `createMutableStorageBackend(inner: StorageBackend): MutableStorageBackend`
  - Every `StorageBackend` call goes to `inner` until `mute()`.
  - `mute()`: from then on every call goes to a `NullStorageBackend`: no session is created on disk, nothing is written, and no call fails.

## Invariants & assumptions

- **Muting cannot be undone.** A page that muted its writes never records for real; only the e2e hooks call it (`installE2eTestHooks`, through `main.ts`'s `muteLiveWrites`).
- **No write fails while muted,** so a recording without AR counts no failed write in its summary.

## Example

```ts
const liveStorage = createMutableStorageBackend(
  new ScenarioWrappingStorageBackend()
);
const store = createRecorderStore({ storageBackend: liveStorage });
// e2e only:
liveStorage.mute();
```

## Tests

`mutable-storage-backend.test.ts` checks that every call is forwarded until muted, and that nothing reaches the real backend, and nothing fails, once muted.
