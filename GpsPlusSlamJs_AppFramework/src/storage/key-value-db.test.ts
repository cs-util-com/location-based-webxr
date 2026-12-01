import { describe, expect, it } from 'vitest';
import { indexedDbKeyValueStore } from './key-value-db';

/** What the fake IndexedDB was asked to do. */
interface FakeIdbLog {
  opens: { name: string; version: number }[];
  created: string[];
  modes: string[];
  closes: number;
}

/** One opened connection of {@link fakeIdb}: rejects transactions once closed. */
interface FakeIdbConnection {
  closed: boolean;
  onclose?: (() => void) | null;
  onversionchange?: (() => void) | null;
  createObjectStore(name: string): void;
  close(): void;
  transaction(_name: string, mode: string): Record<string, unknown>;
}

/**
 * A small IndexedDB stand-in with the surface the adapter uses: `open`
 * with an upgrade on first open, one object store, `get`/`put`/`delete`
 * requests whose results are read at the transaction's `complete`, and
 * per-open connections that can receive `close` or `versionchange` by
 * connection index (defaulting to the newest). `failOpens` opens fail
 * first; `blocked` makes every open blocked; `failTx` makes every
 * transaction fail.
 */
function fakeIdb(
  options: { failOpens?: number; blocked?: boolean; failTx?: boolean } = {}
): {
  factory: IDBFactory;
  log: FakeIdbLog;
  data: Map<string, unknown>;
  fireClose: (index?: number) => void;
  fireVersionChange: (index?: number) => void;
} {
  const log: FakeIdbLog = { opens: [], created: [], modes: [], closes: 0 };
  const data = new Map<string, unknown>();
  let failOpens = options.failOpens ?? 0;
  let version = 0;
  const connections: FakeIdbConnection[] = [];
  const later = (fn: () => void) => setTimeout(fn, 0);
  const openConnection = (): FakeIdbConnection => {
    const conn: FakeIdbConnection = {
      closed: false,
      createObjectStore(name: string) {
        log.created.push(name);
      },
      close() {
        conn.closed = true;
        log.closes += 1;
      },
      transaction(_name: string, mode: string) {
        if (conn.closed) {
          throw new DOMException(
            'The database connection is closing.',
            'InvalidStateError'
          );
        }
        log.modes.push(mode);
        const tx: Record<string, unknown> = {};
        const request = (result: unknown) => ({ result });
        tx.objectStore = () => ({
          get: (key: string) => request(data.get(key)),
          put: (value: unknown, key: string) => {
            data.set(key, value);
            return request(key);
          },
          delete: (key: string) => {
            data.delete(key);
            return request(undefined);
          },
          getAllKeys: () => request([...data.keys()]),
        });
        later(() => {
          if (options.failTx === true) {
            tx.error = new DOMException('quota', 'QuotaExceededError');
            (tx.onerror as () => void)();
          } else (tx.oncomplete as () => void)();
        });
        return tx;
      },
    };
    connections.push(conn);
    return conn;
  };
  const factory = {
    open(name: string, v: number) {
      log.opens.push({ name, version: v });
      const request: Record<string, unknown> = {};
      later(() => {
        if (options.blocked === true)
          return (request.onblocked as () => void)();
        if (failOpens > 0) {
          failOpens -= 1;
          request.error = new DOMException('denied', 'UnknownError');
          return (request.onerror as () => void)();
        }
        request.result = openConnection();
        if (version < v) {
          version = v;
          (request.onupgradeneeded as () => void)();
        }
        (request.onsuccess as () => void)();
      });
      return request;
    },
  };
  const target = (index?: number): FakeIdbConnection => {
    const conn = connections[index ?? connections.length - 1];
    if (conn === undefined) {
      throw new Error(`fakeIdb: no connection at index ${String(index)}`);
    }
    return conn;
  };
  return {
    factory: factory as unknown as IDBFactory,
    log,
    data,
    fireClose: (index?: number) => {
      const conn = target(index);
      conn.closed = true;
      conn.onclose?.();
    },
    fireVersionChange: (index?: number) => {
      target(index).onversionchange?.();
    },
  };
}

describe('indexedDbKeyValueStore', () => {
  // Why this test matters: this adapter is where a file handle persists
  // between visits.
  // A real handle read back from IndexedDB crashes the headless test
  // browsers, so the e2e runs on a stand-in store and these tests are the
  // adapter's only check: its database, its one-time upgrade, one open for
  // many calls, a failed open tried again, reopening after a dropped
  // connection, and failures that reject (the memory above turns a rejection
  // into "nothing remembered").
  it('is null where the browser has no IndexedDB', () => {
    expect(indexedDbKeyValueStore(undefined, 'db', 'items')).toBeNull();
  });

  it('puts, gets and deletes by key in one database opened once', async () => {
    const { factory, log } = fakeIdb();
    const store = indexedDbKeyValueStore(factory, 'tour-editor-scans', 'scans');
    const handle = { kind: 'file', name: 'walk.zip' };
    await store?.put('tour-1', handle);
    expect(await store?.get('tour-1')).toBe(handle);
    await store?.delete('tour-1');
    expect(await store?.get('tour-1')).toBeUndefined();
    expect(log.opens).toEqual([{ name: 'tour-editor-scans', version: 1 }]);
    expect(log.closes).toBe(0);
    expect(log.created).toEqual(['scans']);
    expect(log.modes).toEqual([
      'readwrite',
      'readonly',
      'readwrite',
      'readonly',
    ]);
  });

  // Why this test matters: the feature match check keeps its photos in a database of its own
  // through the same adapter, and prunes them by listing the keys.
  it('opens a named database and lists its keys', async () => {
    const { factory, log } = fakeIdb();
    const store = indexedDbKeyValueStore(factory, 'photos-db', 'photos');
    await store?.put('p1', 1);
    await store?.put('p2', 2);
    expect(await store?.keys()).toEqual(['p1', 'p2']);
    expect(log.opens).toEqual([{ name: 'photos-db', version: 1 }]);
    expect(log.created).toEqual(['photos']);
    expect(indexedDbKeyValueStore(undefined, 'a', 'b')).toBeNull();
  });

  it('rejects a failed open and opens again at the next call', async () => {
    const { factory, log } = fakeIdb({ failOpens: 1 });
    const store = indexedDbKeyValueStore(factory, 'tour-editor-scans', 'scans');
    await expect(store?.get('tour-1')).rejects.toThrow('denied');
    await store?.put('tour-1', 'x');
    expect(await store?.get('tour-1')).toBe('x');
    expect(log.opens).toHaveLength(2);
  });

  // Why this test matters: a blocked open must reject without poisoning the
  // cache so a later call tries again once the blocking tab finishes.
  it('rejects an open blocked by another tab and tries again at the next call', async () => {
    const { factory, log } = fakeIdb({ blocked: true });
    const store = indexedDbKeyValueStore(factory, 'tour-editor-scans', 'scans');
    await expect(store?.get('tour-1')).rejects.toThrow('blocked');
    await expect(store?.get('tour-1')).rejects.toThrow('blocked');
    expect(log.opens).toHaveLength(2);
  });

  it('rejects a failed transaction with its error', async () => {
    const { factory } = fakeIdb({ failTx: true });
    const store = indexedDbKeyValueStore(factory, 'tour-editor-scans', 'scans');
    await expect(store?.put('tour-1', 'x')).rejects.toThrow('quota');
  });

  // Why this test matters: the browser can close an open IndexedDB connection
  // on its own (for example when site data is cleared), and a connection left
  // open blocks another tab's upgrade or delete until it closes on
  // versionchange. Dropping the cached handle lets the next call open again
  // instead of failing on a dead connection; if another tab upgraded to a
  // newer schema version, the reopen at version 1 then rejects until the page
  // reloads.
  it.each([
    ['close', 0],
    ['versionchange', 1],
  ] as const)(
    'drops the cached connection on %s and opens again at the next call',
    async (event, expectedCloses) => {
      const { factory, log, fireClose, fireVersionChange } = fakeIdb();
      const store = indexedDbKeyValueStore(factory, 'photos-db', 'photos');
      await store?.put('p1', 1);
      if (event === 'close') fireClose();
      else fireVersionChange();
      expect(log.closes).toBe(expectedCloses);
      expect(await store?.get('p1')).toBe(1);
      await store?.put('p2', 2);
      expect(log.opens).toHaveLength(2);
      expect(await store?.keys()).toEqual(['p1', 'p2']);
    }
  );

  // Why this test matters: a browser can deliver the close event of an older
  // connection after a newer connection is already cached (for example after
  // versionchange closed the first connection and a later call opened a
  // replacement). Clearing the cache without checking connection identity
  // would drop the live replacement and force an extra open.
  it('keeps a newer cached connection when a stale connection fires close', async () => {
    const { factory, log, fireClose, fireVersionChange } = fakeIdb();
    const store = indexedDbKeyValueStore(factory, 'photos-db', 'photos');
    await store?.put('p1', 1);
    fireVersionChange(0);
    await store?.put('p2', 2);
    fireClose(0);
    await store?.put('p3', 3);
    expect(log.opens).toHaveLength(2);
    expect(log.closes).toBe(1);
    expect(await store?.keys()).toEqual(['p1', 'p2', 'p3']);
  });
});
