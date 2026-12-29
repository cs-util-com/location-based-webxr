# opfs-draft-store.ts

## Purpose

A flat, key-addressed file store in one OPFS directory, namespaced per
caller. Built for the Tour Viewer's crash-safe authoring (M5), and shaped
so the recorder can use it when it grows authoring of its own.

## Public API

- `openDraftNamespace(root, namespace) -> Promise<CheckedDraftFileStore | undefined>`
  - Creates `drafts/<escaped namespace>/` under `root`.
  - **`undefined` means "no persistence"**, never an error: a browser
    without OPFS, blocked site data, a quota wall. The caller carries on
    with the work in memory.
- `createDraftFileStore(directory) -> CheckedDraftFileStore` -
  the store over an already-resolved handle. Exported so tests pass a fake
  and stay in node, as the OSM tile store's do.
- `DraftFileStore`: `put(key, data) -> Promise<boolean>`, `getText(key)`,
  `getBlob(key)`, `keys()`, `remove(key)`.
  - **`remove(key)` is how a caller throws away exactly what it is
    rejecting.** There is no call that empties the namespace: it would force
    "delete everything, then write back what should have stayed", and in the
    gap between those two the survivors live only in memory. Removing a key that is not there is not a failure.
  - **It reports NOTHING, including on a real failure**, unlike `put` which
    returns false and reaches the caller's "persistence is off" notice. A
    delete refused for a reason that is not "already gone" - a writable
    still open on the file, a quota or IO refusal - is logged and
    swallowed, so the consequence is that **the rejected draft is offered
    again on the next open with nothing said**. That is an annoyance rather
    than a loss, which is why the contract is shaped this way; if it ever
    needs to be actionable, returning a boolean as `put` does is the
    change.
- `CheckedDraftFileStore` - `DraftFileStore` plus two calls that answer where
  the others reject, for a caller that deletes or replaces a file because of
  what it read:
  - `read(key) -> File | 'absent' | 'failed'`: `absent` only for the
    browser's `NotFoundError`.
  - `listKeys() -> keys | undefined`: `undefined` when the listing failed,
    also half-way.
  - The bytes of a `File` are read when the caller uses it, and that read
    can still reject.
- `DRAFT_STORE_DIR`.

## Invariants & assumptions

- **No write or removal throws into the caller.** A draft is a safety net; a
  store that throws turns "your work is also saved" into "your tap failed",
  which is worse than no net. `put` REPORTS whether it persisted - the one
  signal a caller needs to say "persistence is off" once; `remove` reports
  nothing.
- **A read that fails rejects.** `getText` and `getBlob` resolve undefined
  only for `NotFoundError` (the file is not there, or was removed between
  its handle and its bytes); any other failure, and a listing that fails in
  `keys()`, rejects. A caller that took "could not read it" for "there is
  none" would start an empty draft over the work it did not see. Every
  caller decides what an unreadable file means for it (the Tour Viewer's
  `draft-persistence.ts`, `creator-draft.ts`, `editor/editor-draft.ts` and
  `recording-folders.ts`).
  - `read` and `listKeys` do not reject: they answer `failed` and
    `undefined`.
- **A failed write leaves the previous content intact.** It uses
  `writeFileOrAbort` rather than a hand-rolled `createWritable`/`write`/
  `close`: `close()` is what COMMITS, so closing on a failure path swaps a
  truncated file over a good one - and a draft that reads back corrupt is
  indistinguishable from lost work.
- **Keys are escaped flat, never nested** (`opfs-file-names.ts`), and so is
  the namespace: both come from strings a caller controls.
- **Foreign files are ignored.** `keys()` returns only names that
  round-trip through the escaping, so a directory shared with anything else
  yields no keys that a `get` could not resolve.

## Why not `opfs-storage.ts`

That module is recording-session shaped: sessions, actions, frames, a
metadata schema. A draft needs a namespace and a handful of named files
appended one at a time, which is a different thing wearing the same API.

## Examples

```ts
const root = await navigator.storage.getDirectory();
const store = await openDraftNamespace(root, tourUrl);
if (store !== undefined) await store.put('object:abc', JSON.stringify(pin));
```

## Tests

`opfs-draft-store.test.ts`, against a fake directory handle. The two that
carry the module are the failure ones: a write that fails reports `false`
and leaves the earlier value readable, and a refused `getDirectoryHandle`
yields no store rather than an exception. Plus the round trip for text and
bytes, the traversal case, a missing key, a file removed while it is read,
a file that is there and cannot be read (rejects), a listing that fails
(rejects), and foreign files.

`read` and `listKeys` have one each: a missing name against a file that
does not open and a directory that does not answer, and a listing that breaks
half-way. `getText`, `getBlob` and `keys()` reject in each of those failures.

`remove` has three: it takes ONE key and leaves its neighbours, a key that
was never written resolves rather than throwing, and a removal refused for
any OTHER reason is swallowed too. The fake's `removeEntry` REJECTS with
`NotFoundError` for a name it does not hold, as OPFS does - resolving
instead is what left the suppression unreachable by any test until
PR #454.
