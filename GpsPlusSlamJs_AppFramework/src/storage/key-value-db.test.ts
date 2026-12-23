import { afterEach, describe, expect, it, vi } from 'vitest';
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
  transaction(_name: string, mode: string): FakeTx;
}

/**
 * How a transaction of {@link fakeIdb} ends, each in the event order measured
 * in Chromium:
 * - `complete`: request success, then `complete`;
 * - `request-fails`: request `error`, bubbling to the transaction while its
 *   `error` is still null, then `abort` with the transaction's `error` set;
 * - `commit-fails`: request success, then `abort` with the transaction's
 *   `error` set (how Chromium reports a full storage);
 * - `aborted-pending`: `abort()` called before the request is done: request
 *   `error` (`AbortError`), then `abort`, the transaction's `error` null;
 * - `aborted-done`: `abort()` called after the request succeeded: `abort`
 *   alone, no error on either;
 * - `error-prevented`: request `error` with its default prevented, then
 *   `complete`: the transaction commits without the failed request;
 * - `closed`: the browser closes the connection by force (site data cleared):
 *   request `error`, and neither `abort` nor `complete` ever follows;
 * - `closed-committing`: the same, when the request had succeeded and the
 *   commit was under way: `abort` with the transaction's `error` set.
 */
type TxEnd =
  | 'complete'
  | 'request-fails'
  | 'commit-fails'
  | 'aborted-pending'
  | 'aborted-done'
  | 'error-prevented'
  | 'closed'
  | 'closed-committing';

/** The error a full storage has. */
const quotaError = () => new DOMException('quota', 'QuotaExceededError');

/** A request of {@link fakeIdb}: as in a browser, reading `result` or `error`
 *  before it is done throws. */
class FakeRequest {
  onsuccess?: (() => void) | null;
  onerror?: (() => void) | null;
  private done = false;
  private failure: DOMException | null = null;

  constructor(private readonly value: unknown) {}

  get result(): unknown {
    this.assertDone();
    return this.failure === null ? this.value : undefined;
  }

  get error(): DOMException | null {
    this.assertDone();
    return this.failure;
  }

  settle(failure: DOMException | null): void {
    this.done = true;
    this.failure = failure;
    if (failure === null) this.onsuccess?.();
    else this.onerror?.();
  }

  private assertDone(): void {
    if (!this.done) {
      throw new DOMException('The request is pending.', 'InvalidStateError');
    }
  }
}

/** The handlers of a transaction of {@link fakeIdb}. */
interface FakeTx {
  error: DOMException | null;
  oncomplete?: (() => void) | null;
  onerror?: (() => void) | null;
  onabort?: (() => void) | null;
  objectStore(): unknown;
}

/**
 * A small IndexedDB stand-in with the surface the adapter uses: `open`
 * with an upgrade on first open, one object store, `get`/`put`/`delete`
 * requests whose results are read at the transaction's `complete`, and
 * per-open connections that can receive `close` or `versionchange` by
 * connection index (defaulting to the newest). `failOpens` opens fail
 * first; `blocked` makes every open blocked; `txEnd` is how every
 * transaction ends, or tells it for each one by its index, and `onEvent`
 * hears its events as they are fired.
 */
function fakeIdb(
  options: {
    failOpens?: number;
    blocked?: boolean;
    txEnd?: TxEnd | ((index: number) => TxEnd);
    onEvent?: (event: string) => void;
  } = {}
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
  const heard = (event: string) => options.onEvent?.(event);
  /** How the transaction with this index ends. */
  const endOf = (index: number): TxEnd =>
    typeof options.txEnd === 'function'
      ? options.txEnd(index)
      : (options.txEnd ?? 'complete');
  /** Fires the events of `end`, each in a task of its own. */
  const endTx = (
    end: TxEnd,
    tx: FakeTx,
    request: FakeRequest,
    write: () => void
  ): void => {
    const failRequest = (error: DOMException): void => {
      heard('request error');
      request.settle(error);
      tx.onerror?.();
    };
    const abort = (error: DOMException | null): void =>
      void later(() => {
        tx.error = error;
        heard('abort');
        tx.onabort?.();
      });
    const complete = (): void =>
      void later(() => {
        heard('complete');
        tx.oncomplete?.();
      });
    switch (end) {
      case 'request-fails':
        failRequest(quotaError());
        return abort(quotaError());
      case 'error-prevented':
        failRequest(quotaError());
        return complete();
      case 'aborted-pending':
        failRequest(new DOMException('aborted', 'AbortError'));
        return abort(null);
      case 'closed':
        return failRequest(
          new DOMException('Connection is closing.', 'UnknownError')
        );
      case 'commit-fails':
        request.settle(null);
        return abort(quotaError());
      case 'closed-committing':
        request.settle(null);
        return abort(new DOMException('Internal error.', 'UnknownError'));
      case 'aborted-done':
        request.settle(null);
        return abort(null);
      case 'complete':
        request.settle(null);
        write();
        return complete();
    }
  };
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
        const end = endOf(log.modes.length);
        log.modes.push(mode);
        let request = new FakeRequest(undefined);
        // A write reaches the data only when its transaction commits it.
        let write = (): void => undefined;
        const issue = (result: unknown, effect = write) => {
          request = new FakeRequest(result);
          write = effect;
          return request;
        };
        const tx: FakeTx = {
          error: null,
          objectStore: () => ({
            get: (key: string) => issue(data.get(key)),
            put: (value: unknown, key: string) =>
              issue(key, () => void data.set(key, value)),
            delete: (key: string) =>
              issue(undefined, () => void data.delete(key)),
            getAllKeys: () => issue([...data.keys()]),
          }),
        };
        later(() => endTx(end, tx, request, () => write()));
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
  afterEach(() => {
    vi.useRealTimers();
  });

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

  // Why this test matters: a page can say "the storage is full" only when the
  // rejection carries that name, and a write that is not stored must never
  // look stored. A failed request reaches the transaction before the
  // transaction knows its error, a failed commit has no failed request, and a
  // prevented error even ends in `complete`: each way out must give the caller
  // the reason, once. A connection closed by force sends no event after the
  // request's error, so a call that waits for `abort` would never settle.
  it.each([
    [
      'a request that fails',
      'request-fails',
      ['request error', 'rejected QuotaExceededError', 'abort'],
    ],
    [
      'a commit that fails without a failed request',
      'commit-fails',
      ['abort', 'rejected QuotaExceededError'],
    ],
    [
      'an abort while the request is pending',
      'aborted-pending',
      ['request error', 'rejected AbortError', 'abort'],
    ],
    [
      'an abort after the request succeeded',
      'aborted-done',
      ['abort', 'rejected AbortError'],
    ],
    [
      'a request error whose default is prevented',
      'error-prevented',
      ['request error', 'rejected QuotaExceededError', 'complete'],
    ],
    [
      'a connection closed by force',
      'closed',
      ['request error', 'rejected UnknownError'],
    ],
    ['a transaction that succeeds', 'complete', ['complete', 'resolved']],
  ] as const)(
    'settles each call once, with the reason, for %s',
    async (_case, txEnd, expected) => {
      vi.useFakeTimers();
      const events: string[] = [];
      const { factory } = fakeIdb({
        txEnd,
        onEvent: (event) => events.push(event),
      });
      const store = indexedDbKeyValueStore(factory, 'photos-db', 'photos')!;
      for (const call of [
        () => store.put('p1', 1),
        () => store.get('p1'),
        () => store.delete('p1'),
        () => store.keys(),
      ]) {
        events.length = 0;
        void call().then(
          () => events.push('resolved'),
          (err: unknown) => events.push(`rejected ${(err as Error).name}`)
        );
        // Not awaited: a call that never settles must fail the comparison.
        // Every event the stand-in will ever fire has fired after this.
        await vi.runAllTimersAsync();
        expect(events).toEqual(expected);
      }
    }
  );

  // Why this test matters: site data can be cleared while several calls run.
  // A call left pending would hold up whoever waits for it until the page is
  // loaded again: a photo would be neither stored nor reported as not stored.
  // In Chromium the first call may be at its commit while the others still
  // wait for their request, and the two hear of the closing in different ways.
  it('rejects every pending call when the connection is closed by force', async () => {
    vi.useFakeTimers();
    let closed = true;
    const { factory, log, fireClose } = fakeIdb({
      txEnd: (index) => {
        if (!closed) return 'complete';
        return index === 0 ? 'closed-committing' : 'closed';
      },
    });
    const store = indexedDbKeyValueStore(factory, 'photos-db', 'photos')!;
    const calls = [
      store.put('p1', 1),
      store.get('p1'),
      store.delete('p1'),
      store.keys(),
    ];
    const outcomes: string[] = calls.map(() => 'pending');
    calls.forEach((call, i) => {
      void call.then(
        () => (outcomes[i] = 'resolved'),
        (err: unknown) => (outcomes[i] = `rejected ${(err as Error).name}`)
      );
    });
    // Not awaited: a call that never settles must fail the comparison.
    await vi.runAllTimersAsync();
    expect(outcomes).toEqual(calls.map(() => 'rejected UnknownError'));

    // The next call is not caught in the dead connection.
    fireClose();
    closed = false;
    const next = store.put('p2', 2);
    await vi.runAllTimersAsync();
    await next;
    expect(log.opens).toHaveLength(2);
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

  // Why this test matters: a browser can deliver a queued abnormal-close
  // event for an older connection after `versionchange` has already dropped
  // it and a later call cached a replacement. Clearing the cache without
  // checking connection identity would drop the live replacement and force
  // an extra open.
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
