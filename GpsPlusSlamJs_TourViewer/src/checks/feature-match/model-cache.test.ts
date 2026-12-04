import { describe, expect, it } from "vitest";

import {
  cachedModelBytes,
  MODEL_CACHE_NAME,
  type CacheLike,
  type CacheStorageLike,
} from "./model-cache";

const URL_ = "https://example.test/model.onnx";
const GOOD = new Uint8Array([1, 2, 3, 4]);
const BAD = new Uint8Array([9, 9]);

/** Good bytes start with 1. */
const check = (b: Uint8Array) =>
  Promise.resolve(b[0] === 1 ? null : "sha256 mismatch");

function memoryCaches(start?: Uint8Array) {
  const store = new Map<string, Uint8Array>();
  if (start) {
    store.set(URL_, start);
  }
  const opened: string[] = [];
  const deleted: string[] = [];
  const cache: CacheLike = {
    match: (u) =>
      Promise.resolve(
        store.has(u)
          ? new Response(store.get(u) as Uint8Array<ArrayBuffer>)
          : undefined,
      ),
    put: async (u, r) => {
      store.set(u, new Uint8Array(await r.arrayBuffer()));
    },
    delete: (u) => {
      deleted.push(u);
      return Promise.resolve(store.delete(u));
    },
  };
  const caches: CacheStorageLike = {
    open: (name) => {
      opened.push(name);
      return Promise.resolve(cache);
    },
  };
  return { store, caches, opened, deleted };
}

function net(bytes: Uint8Array = GOOD) {
  let calls = 0;
  let t = 0;
  return {
    get calls() {
      return calls;
    },
    deps: {
      fetch: () => {
        calls++;
        return Promise.resolve(
          new Response(bytes as Uint8Array<ArrayBuffer>, { status: 200 }),
        );
      },
      now: () => (t += 10),
    },
  };
}

describe("cachedModelBytes", () => {
  // Why: the first load must download and keep the model, so the next
  // page load skips the 46 MB download; the report says "network".
  it("fetches on a miss and stores the bytes", async () => {
    const c = memoryCaches();
    const n = net();
    const m = await cachedModelBytes(
      URL_,
      "model",
      { ...n.deps, caches: c.caches },
      check,
    );
    expect(m.from).toBe("network");
    expect(Array.from(m.bytes)).toEqual([1, 2, 3, 4]);
    expect(n.calls).toBe(1);
    expect(Array.from(c.store.get(URL_)!)).toEqual([1, 2, 3, 4]);
    expect(c.opened).toEqual([MODEL_CACHE_NAME]);
    expect(m.notes).toEqual([]);
  });

  // Why: the point of the cache: a stored copy is read without a fetch,
  // and the report says "cache" with the read time.
  it("reads a good cached copy without the network", async () => {
    const c = memoryCaches(GOOD);
    const n = net();
    const m = await cachedModelBytes(
      URL_,
      "model",
      { ...n.deps, caches: c.caches },
      check,
    );
    expect(m.from).toBe("cache");
    expect(n.calls).toBe(0);
    expect(m.ms).toBe(10);
    expect(m.record).toEqual({
      label: "model",
      bytes: 4,
      ms: 10,
      cached: true,
      files: 1,
    });
  });

  // Why: a corrupt or stale copy must never reach a session: it is
  // deleted, the model fetched again and the good bytes stored.
  it("replaces a cached copy that fails the check", async () => {
    const c = memoryCaches(BAD);
    const n = net();
    const m = await cachedModelBytes(
      URL_,
      "model",
      { ...n.deps, caches: c.caches },
      check,
    );
    expect(m.from).toBe("network");
    expect(n.calls).toBe(1);
    expect(c.deleted).toEqual([URL_]);
    expect(Array.from(c.store.get(URL_)!)).toEqual([1, 2, 3, 4]);
    expect(m.notes).toEqual([
      "cached copy refused, fetched again: sha256 mismatch",
    ]);
  });

  // Why: a cache that opens but cannot be read (a lookup or a body read
  // that throws) must not stop the measuring: network, with a note.
  it("falls back to the network when reading the cache fails", async () => {
    for (const broken of [
      {
        match: () => Promise.reject(new Error("lookup")),
      },
      {
        match: () =>
          Promise.resolve({
            arrayBuffer: () => Promise.reject(new Error("body")),
          } as unknown as Response),
      },
    ]) {
      const c = memoryCaches(GOOD);
      const caches: CacheStorageLike = {
        open: async (name) => ({ ...(await c.caches.open(name)), ...broken }),
      };
      const n = net();
      const m = await cachedModelBytes(
        URL_,
        "model",
        { ...n.deps, caches },
        check,
      );
      expect(m.from).toBe("network");
      expect(n.calls).toBe(1);
      expect(m.notes).toHaveLength(1);
      expect(m.notes[0]).toMatch(
        /^model cache read failed: Error: (lookup|body)$/,
      );
    }
  });

  // Why: a wrong download is an error and is never stored, or every
  // later load would read the wrong file.
  it("throws on downloaded bytes that fail the check and stores nothing", async () => {
    const c = memoryCaches();
    const n = net(BAD);
    await expect(
      cachedModelBytes(URL_, "model", { ...n.deps, caches: c.caches }, check),
    ).rejects.toThrow("sha256 mismatch");
    expect(c.store.size).toBe(0);
  });

  // Why: no Cache API (or one that throws) must not stop the measuring:
  // the model comes from the network, and the note says why.
  it("falls back to the network when the cache cannot be used", async () => {
    const none = await cachedModelBytes(
      URL_,
      "model",
      { ...net().deps, caches: null },
      check,
    );
    expect(none.from).toBe("network");
    expect(none.notes).toEqual([]);
    const broken: CacheStorageLike = {
      open: () => Promise.reject(new Error("SecurityError")),
    };
    const m = await cachedModelBytes(
      URL_,
      "model",
      { ...net().deps, caches: broken },
      check,
    );
    expect(m.from).toBe("network");
    expect(m.notes).toEqual([
      "model cache not available: Error: SecurityError",
    ]);
  });

  // Why: a full disk on `put` loses only the next load's shortcut.
  it("keeps the downloaded model when storing it fails", async () => {
    const c = memoryCaches();
    const full: CacheStorageLike = {
      open: async (name) => {
        const inner = await c.caches.open(name);
        return {
          ...inner,
          put: () => Promise.reject(new Error("QuotaExceededError")),
        };
      },
    };
    const m = await cachedModelBytes(
      URL_,
      "model",
      { ...net().deps, caches: full },
      check,
    );
    expect(m.from).toBe("network");
    expect(m.notes).toEqual([
      "model not stored in the cache: Error: QuotaExceededError",
    ]);
  });
});
