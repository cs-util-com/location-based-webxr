/**
 * A string-keyed store in the browser's IndexedDB: one database with one
 * object store, for pages that keep a few values (file handles, photos)
 * across reloads. Page-free but for the factory the page passes.
 *
 * @see key-value-db.ts.md
 */

/** A key-value store: IndexedDB's object store, or a test's Map. Every
 *  call may reject; the caller decides what a failure means. */
export interface KeyValueStore {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

/**
 * The browser's IndexedDB as a {@link KeyValueStore}: database `name`
 * with one object store `storeName`, opened on first use (a failed open is
 * tried again at the next call, and a closed or upgrading connection is
 * dropped so the next call opens fresh), one transaction per call. A failed
 * call rejects with the browser's own error, so its `name` tells a full
 * storage (`QuotaExceededError`) from other failures. Null where the browser
 * has no IndexedDB.
 */
export function indexedDbKeyValueStore(
  factory: IDBFactory | undefined,
  name: string,
  storeName: string
): KeyValueStore | null {
  if (factory === undefined) return null;
  let db: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    if (db !== null) return db;
    const opened = new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(name, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(storeName);
      };
      request.onsuccess = () => {
        const connection = request.result;
        const drop = () => {
          if (db === opened) db = null;
        };
        connection.onclose = drop;
        connection.onversionchange = () => {
          connection.close();
          drop();
        };
        resolve(connection);
      };
      request.onerror = () => {
        reject(request.error ?? new Error('IndexedDB did not open'));
      };
      request.onblocked = () => {
        reject(new Error('IndexedDB is blocked by another tab'));
      };
    }).catch((err: unknown) => {
      // Nothing else can replace `db` while this open is pending: concurrent
      // calls share this promise, and `drop` exists only after success, so
      // no identity check as in `drop` is needed.
      db = null;
      throw err;
    });
    db = opened;
    return opened;
  };
  const run = async <T>(
    mode: IDBTransactionMode,
    op: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> => {
    const database = await open();
    return new Promise<T>((resolve, reject) => {
      const tx = database.transaction(storeName, mode);
      const request = op(tx.objectStore(storeName));
      tx.oncomplete = () => {
        resolve(request.result);
      };
      // The one request decides, and it knows its error here. The
      // transaction's `error` is still null when the event bubbles to it, no
      // `abort` follows when the browser closes the connection by force, and
      // a prevented error ends in `complete`, which then settles nothing.
      request.onerror = () => {
        reject(request.error ?? new Error('IndexedDB request failed'));
      };
      // A commit that fails, or an abort, after the request succeeded.
      tx.onabort = () => {
        reject(
          tx.error ??
            new DOMException('IndexedDB transaction aborted', 'AbortError')
        );
      };
    });
  };
  return {
    get: (key) => run('readonly', (store) => store.get(key)),
    put: async (key, value) => {
      await run('readwrite', (store) => store.put(value, key));
    },
    delete: async (key) => {
      await run('readwrite', (store) => store.delete(key));
    },
    keys: async () =>
      (await run('readonly', (store) => store.getAllKeys())).map(String),
  };
}
