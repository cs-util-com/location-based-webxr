import type { KeyValueStore } from "gps-plus-slam-app-framework/storage/key-value-db";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createKeptPositions } from "./kept-positions.js";

afterEach(() => {
  vi.useRealTimers();
});

function db(over: Partial<KeyValueStore> = {}) {
  const held = new Map<string, unknown>();
  const store: KeyValueStore = {
    get: (key) => Promise.resolve(held.get(key)),
    put: (key, value) => Promise.resolve(void held.set(key, value)),
    delete: (key) => Promise.resolve(void held.delete(key)),
    keys: () => Promise.resolve([...held.keys()]),
    ...over,
  };
  return { held, store };
}

describe("createKeptPositions", () => {
  // Why this test matters: minutes of calculation are saved only when the same
  // recording finds its own text again.
  it("gives a recording back what was kept for it, and null for another", async () => {
    const kept = createKeptPositions(db().store);
    await kept.keep("a", "positions of a");
    expect(await kept.recall("a")).toBe("positions of a");
    expect(await kept.recall("b")).toBeNull();
  });

  // Why this test matters: the storage must not grow for ever, and what a
  // person still works with must not be what goes.
  it("keeps the 20 used last, where reading counts as use", async () => {
    const { store, held } = db();
    const kept = createKeptPositions(store);
    for (let i = 0; i < 20; i++) await kept.keep(`r${String(i)}`, "text");
    await kept.recall("r0");
    await kept.keep("new", "text");
    expect(await kept.recall("r0")).toBe("text");
    expect(await kept.recall("new")).toBe("text");
    expect(await kept.recall("r1")).toBeNull();
    expect(await kept.recall("r2")).toBe("text");
    expect([...held.keys()].filter((k) => /^(r\d|new)/.test(k))).toHaveLength(
      20,
    );
  });

  // Why this test matters: two tabs write the list of what was used in turn. A
  // text the list lost would otherwise stay for ever.
  it("lets go of texts its list does not name first", async () => {
    const { store, held } = db();
    held.set("lost", "text");
    const kept = createKeptPositions(store);
    for (let i = 0; i < 20; i++) await kept.keep(`r${String(i)}`, "text");
    expect(held.has("lost")).toBe(false);
    expect(held.has("r0")).toBe(true);
  });

  // Why this test matters: a list of what was used that cannot be written is no
  // reason to calculate again what was read a moment before.
  it("gives the text although its use cannot be noted", async () => {
    const { store, held } = db({ put: () => Promise.reject(new Error("no")) });
    held.set("a", "text");
    expect(await createKeptPositions(store).recall("a")).toBe("text");
  });

  // Why this test matters: the caller goes on with the calculation, and its log
  // has to say what the storage said.
  it("rejects with the storage's own error, and with words without one", async () => {
    const full = new DOMException("it is full", "QuotaExceededError");
    const { store } = db({ put: () => Promise.reject(full) });
    await expect(createKeptPositions(store).keep("a", "t")).rejects.toBe(full);
    const none = createKeptPositions(null);
    await expect(none.recall("a")).rejects.toThrow(/no storage/);
    await expect(none.keep("a", "t")).rejects.toThrow(/no storage/);
  });

  // Why this test matters: a database that never answers is no error to the
  // browser, and the page would wait for it instead of training.
  it("gives up on a storage that does not answer", async () => {
    vi.useFakeTimers();
    const silent = () => new Promise<never>(() => {});
    const kept = createKeptPositions(db({ get: silent, put: silent }).store);
    const both = Promise.allSettled([kept.recall("a"), kept.keep("a", "t")]);
    await vi.advanceTimersByTimeAsync(5000);
    for (const end of await both) {
      expect(end).toMatchObject({
        status: "rejected",
        reason: { message: "the browser's storage does not answer" },
      });
    }
  });
});
