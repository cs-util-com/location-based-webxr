/**
 * The pages' one way to open a draft namespace in this origin's private
 * file system (M6 E2c, the E2c plan review #4; lifted from `main.ts`): the
 * phone's creator draft and the desktop editor's both open through it.
 *
 * OPFS, not a file handle: the File System Access pickers do not exist on
 * Chrome for Android, which is the only device the creator's AR session
 * runs on - and the editor's draft lives in the same store, under its own
 * namespace (`editor/editor-draft.ts`).
 *
 * @see draft-store-root.ts.md
 */

import {
  type CheckedDraftFileStore,
  openDraftNamespace,
  requestPersistentStorage,
} from "gps-plus-slam-app-framework/storage";

/** The part of `navigator` the root needs. */
export interface DraftStoreNavigator {
  readonly storage?: {
    readonly getDirectory?: () => Promise<FileSystemDirectoryHandle>;
    /** Asks the browser not to clear this origin's storage under
     *  pressure (`StorageManager.persist`). */
    readonly persist?: () => Promise<boolean>;
  };
}

/** The storages asked for persistence already: one per page, since
 *  `navigator.storage` is one object for the page's life. Weak, so a
 *  test's stand-in is asked afresh. */
const askedToPersist = new WeakSet<object>();

/**
 * Ask the browser, once per page, not to clear this origin's storage
 * under pressure (the drafts of unsaved work live in it), without waiting
 * for the answer. The editor asks at moments of its own
 * (`editor/edit-main.ts`, `keepStorage`), the other pages with the first
 * draft written; the shared guard keeps it to one ask. A
 * refusal, a rejection, a call that throws or a missing call changes
 * nothing and shows nothing. The one deliberate moment the framework's
 * `requestPersistentStorage` asks for (it may prompt in Firefox) is
 * this once per page, never a write after it.
 */
export function askToKeepStorage(
  storage:
    Pick<NonNullable<DraftStoreNavigator["storage"]>, "persist"> | undefined,
): void {
  if (storage === undefined || askedToPersist.has(storage)) return;
  askedToPersist.add(storage);
  // The framework's one ask: a missing, throwing or rejecting call reads
  // as a refusal there.
  void requestPersistentStorage(storage);
}

/**
 * `store` with one more duty: the first draft written on the page (a
 * `put` that persisted) asks for persistent storage
 * ({@link askToKeepStorage}). Drafts live in best-effort storage, which the
 * browser may clear under pressure, taking unsaved work with it. A
 * refusal, a rejection or a missing call changes nothing and shows
 * nothing: the draft is written either way.
 */
function persistOnFirstWrite(
  store: CheckedDraftFileStore,
  storage: NonNullable<DraftStoreNavigator["storage"]>,
): CheckedDraftFileStore {
  return {
    ...store,
    async put(key, data) {
      const written = await store.put(key, data);
      if (written) askToKeepStorage(storage);
      return written;
    },
  };
}

/**
 * Open (creating if needed) the draft namespace `key`, or resolve
 * undefined where there is no persistence: no OPFS, blocked site data, a
 * quota wall. Never rejects. The first draft the page writes asks for
 * persistent storage ({@link persistOnFirstWrite}).
 */
export async function openDraftStore(
  nav: DraftStoreNavigator | undefined,
  key: string,
): Promise<CheckedDraftFileStore | undefined> {
  try {
    // `getDirectory()` can REJECT rather than simply be absent - a
    // private window, an embedded WebView, a non-secure origin.
    // `openDraftNamespace` carries its own try/catch precisely so a caller
    // never sees a throw, but this call sits outside it, and the rejection
    // would land in a `void`-ed continuation with no handler.
    const storage = nav?.storage;
    const root = await storage?.getDirectory?.();
    if (storage === undefined || root === undefined) return undefined;
    const store = await openDraftNamespace(root, key);
    return store === undefined
      ? undefined
      : persistOnFirstWrite(store, storage);
  } catch {
    return undefined;
  }
}
