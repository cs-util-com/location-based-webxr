# draft-store-root.ts

## Purpose

The pages' one way to open a draft namespace in this origin's private file
system (M6 E2c, the E2c plan review #4): lifted from `main.ts`'s inline
wrapper so the phone's creator draft (`creator-draft.ts`, wired in
`main.ts`) and the desktop editor's (`editor/editor-draft.ts`, wired in
`editor/edit-main.ts`) open the same way.

## Public API

- `openDraftStore(nav, key): Promise<CheckedDraftFileStore | undefined>` - the
  framework's `openDraftNamespace(root, key)` over
  `nav.storage.getDirectory()`; `undefined` where there is no persistence.
  The store's first `put` that persisted on the page asks
  `nav.storage.persist()` once, not awaited (the page's first draft
  written; asking at the open would ask for a page that never writes).
- `askToKeepStorage(storage)` - the one ask (the framework's
  `requestPersistentStorage(storage)`), once per page, not awaited;
  the editor calls it at a tour's first open (at the first change where a
  link opened the example) and opens its draft store without `persist`;
  the other pages' draft store calls it at its first write.
- `DraftStoreNavigator` - the part of `navigator` it reads
  (`storage.getDirectory`, `storage.persist`).

## Invariants & assumptions

- Never rejects: no navigator, no `storage`, no `getDirectory`, a
  rejecting `getDirectory()` (a private window, an embedded WebView, an
  insecure origin) and a refused directory all read as `undefined` - "no
  persistence", which each page says once.
- **Persistent storage, asked once per page.** Drafts live in the
  origin's private file system, which is best-effort storage: the browser
  may clear it under storage pressure, and the creator's unsaved work with
  it. Both pages open their drafts here, so the phone's creator page and
  the editor ask alike. Once per page: a module `WeakSet` of the
  `storage` objects asked (`navigator.storage` is one object per page
  load). A refusal, a rejection, a call that throws or a browser without
  `persist` changes nothing and shows nothing; nothing waits for the
  answer (a browser may ask the person). The feature-match check's photos
  ask the same call on their own (`checks/feature-match/plan-io.ts`).
- The namespace is escaped into one directory under `drafts/` by the
  framework (`opfs-draft-store.ts`); the editor's namespaces start with
  `editor:` so they never meet the phone's.

## Examples

```ts
const store = await openDraftStore(navigator, "editor:local-file:0123...");
if (store === undefined) sayNoBackup();
```

## Tests

`draft-store-root.test.ts`: every missing-storage shape is `undefined`; a
rejecting root and a refused directory are `undefined`; a root that
answers opens `drafts/<escaped key>`; persistent storage is asked once
at the first draft that persisted on the page (not at the open, not for a
failed write, not again for another namespace), and a refusal, a rejection
or a missing call leaves every write as it was; an ask made before (the
editor's at the open) is not repeated by the first write.
