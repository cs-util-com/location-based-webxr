/**
 * Why these tests matter: a scan shown beside a tour is a large file the
 * creator picked once; this browser remembers WHERE it is (a file handle
 * keyed by the tour's id), never its bytes, so reopening the tour can
 * offer "Show the scan again". That memory is a convenience: a store that
 * fails (a private window, blocked storage), a file moved away since, or a
 * permission the creator refuses must each end in words and never in a
 * broken page. The button follows the async-UI rule: busy while it runs,
 * back to its words on every end, the failure said.
 */
import { describe, expect, it, vi } from "vitest";
import fc from "fast-check";

import {
  SHOW_SCAN_AGAIN_LABELS,
  createScanMemory,
  createScanOfferSlot,
  indexedDbHandleStore,
  reopenScan,
  runShowScanAgain,
  type HandleStore,
  type ReopenedScan,
  type ScanHandle,
} from "./scan-memory.js";

/** A Map-backed store that records what it was given. */
function mapStore(): HandleStore & { readonly map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return {
    map,
    get: (key) => Promise.resolve(map.get(key)),
    put: (key, value) => {
      map.set(key, value);
      return Promise.resolve();
    },
    delete: (key) => {
      map.delete(key);
      return Promise.resolve();
    },
  };
}

/** A store whose every call fails, as a blocked IndexedDB does. */
const brokenStore: HandleStore = {
  get: () => Promise.reject(new Error("blocked")),
  put: () => Promise.reject(new Error("blocked")),
  delete: () => Promise.reject(new Error("blocked")),
};

/** A picked file's handle: its permission answer and its file. */
function fakeHandle(
  options: {
    readonly permission?: PermissionState | "throws" | "none";
    readonly read?: "ok" | "NotFoundError" | "NotAllowedError" | "odd";
    readonly name?: string;
  } = {},
) {
  const calls: string[] = [];
  const name = options.name ?? "walk-scan.zip";
  const permission = options.permission ?? "granted";
  const handle = {
    kind: "file",
    name,
    getFile: () => {
      calls.push("getFile");
      const read = options.read ?? "ok";
      if (read === "ok") return Promise.resolve(new File(["zip"], name));
      if (read === "odd") return Promise.reject(new Error("disk asleep"));
      return Promise.reject(new DOMException("no", read));
    },
    ...(permission === "none"
      ? {}
      : {
          requestPermission: (descriptor: { mode: string }) => {
            calls.push(`requestPermission:${descriptor.mode}`);
            return permission === "throws"
              ? Promise.reject(new DOMException("no", "SecurityError"))
              : Promise.resolve(permission);
          },
        }),
  } as unknown as ScanHandle;
  return { handle, calls };
}

describe("createScanMemory", () => {
  it("keeps the handle itself by tour id, never the file's bytes", async () => {
    const store = mapStore();
    const memory = createScanMemory(store);
    const { handle, calls } = fakeHandle();
    await memory.remember("tour-1", handle);
    expect(store.map.get("tour-1")).toBe(handle);
    // Remembering reads nothing: no bytes are copied into the browser.
    expect(calls).toEqual([]);
    expect(await memory.recall("tour-1")).toBe(handle);
    expect(await memory.recall("tour-2")).toBeNull();
    await memory.forget("tour-1");
    expect(await memory.recall("tour-1")).toBeNull();
  });

  it("remembers nothing for a tour without an id", async () => {
    // An unlisted tour without an id has no key that is its own: a scan
    // remembered under "" would be offered to every such tour.
    const store = mapStore();
    const memory = createScanMemory(store);
    for (const id of [null, undefined, ""]) {
      await memory.remember(id, fakeHandle().handle);
      expect(await memory.recall(id)).toBeNull();
      await memory.forget(id);
    }
    expect(store.map.size).toBe(0);
  });

  it("recalls only what is a file handle", async () => {
    // Whatever another version of the page left under the key is not
    // trusted to be a handle.
    const store = mapStore();
    const memory = createScanMemory(store);
    for (const value of [
      "walk-scan.zip",
      { kind: "directory", name: "x", getFile: () => undefined },
      { kind: "file", name: 3, getFile: () => undefined },
      { kind: "file", name: "x" },
      null,
    ]) {
      store.map.set("tour-1", value);
      expect(await memory.recall("tour-1")).toBeNull();
    }
  });

  it("never throws where the browser keeps no store, or a broken one", async () => {
    for (const memory of [
      createScanMemory(null),
      createScanMemory(brokenStore),
    ]) {
      await expect(
        memory.remember("tour-1", fakeHandle().handle),
      ).resolves.toBeUndefined();
      await expect(memory.recall("tour-1")).resolves.toBeNull();
      await expect(memory.forget("tour-1")).resolves.toBeUndefined();
    }
  });

  it("recalls the last handle remembered for each tour (property)", async () => {
    // Why: whatever order remembers and forgets come in, a recall gives
    // the newest handle of THAT tour, never another tour's.
    const op = fc.record({
      tour: fc.constantFrom("a", "b", "c"),
      forget: fc.boolean(),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(op, { maxLength: 20 }), async (ops) => {
        const memory = createScanMemory(mapStore());
        const expected = new Map<string, ScanHandle>();
        for (const { tour, forget } of ops) {
          if (forget) {
            await memory.forget(tour);
            expected.delete(tour);
          } else {
            const { handle } = fakeHandle();
            await memory.remember(tour, handle);
            expected.set(tour, handle);
          }
        }
        for (const tour of ["a", "b", "c"]) {
          expect(await memory.recall(tour)).toBe(expected.get(tour) ?? null);
        }
      }),
    );
  });
});

describe("reopenScan", () => {
  it("asks to read again before it reads", async () => {
    const { handle, calls } = fakeHandle();
    const outcome = await reopenScan(handle);
    expect(calls).toEqual(["requestPermission:read", "getFile"]);
    expect(outcome.kind).toBe("file");
  });

  it("reads a handle without the permission call as it is", async () => {
    const { handle, calls } = fakeHandle({ permission: "none" });
    expect((await reopenScan(handle)).kind).toBe("file");
    expect(calls).toEqual(["getFile"]);
  });

  it("is denied when the creator refuses, and reads nothing then", async () => {
    for (const permission of ["denied", "prompt", "throws"] as const) {
      const { handle, calls } = fakeHandle({ permission });
      expect(await reopenScan(handle)).toEqual({ kind: "denied" });
      expect(calls).not.toContain("getFile");
    }
    expect(
      await reopenScan(fakeHandle({ read: "NotAllowedError" }).handle),
    ).toEqual({ kind: "denied" });
  });

  it("says a file moved or deleted since apart from another failure", async () => {
    expect(
      await reopenScan(fakeHandle({ read: "NotFoundError" }).handle),
    ).toEqual({ kind: "gone" });
    expect(await reopenScan(fakeHandle({ read: "odd" }).handle)).toEqual({
      kind: "failed",
      reason: "disk asleep",
    });
  });
});

describe("runShowScanAgain", () => {
  /** No other scan is being added or was added since. */
  const ALONE = { busy: () => false, current: () => true };

  /** The button's words and state at each call of the deps. */
  function button() {
    return { disabled: false, textContent: SHOW_SCAN_AGAIN_LABELS.idle };
  }

  it("is busy while it runs, adds the file, and ends back in its words", async () => {
    const b = button();
    const seen: unknown[] = [];
    const add = vi.fn((file: File) => {
      seen.push([b.disabled, b.textContent, file.name]);
      return Promise.resolve({ kind: "added" as const });
    });
    const forget = vi.fn();
    const result = await runShowScanAgain(b, "walk-scan.zip", {
      ...ALONE,
      reopen: () => {
        seen.push([b.disabled, b.textContent]);
        return reopenScan(fakeHandle().handle);
      },
      add,
      forget,
    });
    expect(seen).toEqual([
      [true, SHOW_SCAN_AGAIN_LABELS.busy],
      [true, SHOW_SCAN_AGAIN_LABELS.busy, "walk-scan.zip"],
    ]);
    expect(result).toEqual({ kind: "done" });
    expect(b).toEqual({
      disabled: false,
      textContent: SHOW_SCAN_AGAIN_LABELS.idle,
    });
    expect(forget).not.toHaveBeenCalled();
  });

  it("forgets a scan that is gone, says so and withdraws the offer", async () => {
    const b = button();
    const forget = vi.fn();
    const add = vi.fn();
    const result = await runShowScanAgain(b, "walk-scan.zip", {
      ...ALONE,
      reopen: () => Promise.resolve({ kind: "gone" }),
      add,
      forget,
    });
    expect(result).toEqual({
      kind: "failed",
      line: `The scan walk-scan.zip is no longer where it was (moved, renamed or deleted), so it was not shown again. Add it again with "Add debug data…".`,
      keepOffer: false,
    });
    expect(forget).toHaveBeenCalledOnce();
    expect(add).not.toHaveBeenCalled();
    expect(b).toEqual({
      disabled: false,
      textContent: SHOW_SCAN_AGAIN_LABELS.idle,
    });
  });

  it("keeps the offer after a refusal, a failed read or a refused add, and says why", async () => {
    const cases = [
      {
        reopen: { kind: "denied" } as const,
        added: null,
        line: `The browser did not allow reading walk-scan.zip again, so it was not shown. Choose "Show the scan again" to be asked once more.`,
      },
      {
        reopen: { kind: "failed", reason: "disk asleep" } as const,
        added: null,
        line: "The scan walk-scan.zip could not be read again: disk asleep",
      },
      {
        reopen: null,
        added: { kind: "refused", reason: "it is no scan." } as const,
        line: "Not added: it is no scan.",
      },
    ];
    for (const c of cases) {
      const b = button();
      const forget = vi.fn();
      // The in-progress state holds on the failure paths too, up to the
      // last awaited step (the async-UI rule).
      const seen: unknown[] = [];
      const result = await runShowScanAgain(b, "walk-scan.zip", {
        ...ALONE,
        reopen: () => {
          seen.push([b.disabled, b.textContent]);
          return c.reopen === null
            ? reopenScan(fakeHandle().handle)
            : Promise.resolve(c.reopen);
        },
        add: () => {
          seen.push([b.disabled, b.textContent]);
          return Promise.resolve(c.added);
        },
        forget,
      });
      for (const state of seen) {
        expect(state).toEqual([true, SHOW_SCAN_AGAIN_LABELS.busy]);
      }
      expect(seen.length).toBe(c.reopen === null ? 2 : 1);
      expect(result).toEqual({ kind: "failed", line: c.line, keepOffer: true });
      expect(forget).not.toHaveBeenCalled();
      expect(b).toEqual({
        disabled: false,
        textContent: SHOW_SCAN_AGAIN_LABELS.idle,
      });
    }
  });

  it("says a throw in words and still ends back in its words", async () => {
    const b = button();
    const result = await runShowScanAgain(b, "walk-scan.zip", {
      ...ALONE,
      reopen: () => Promise.reject(new Error("broken")),
      add: () => Promise.resolve(null),
      forget: () => undefined,
    });
    expect(result).toEqual({
      kind: "failed",
      line: "The scan walk-scan.zip could not be read again: broken",
      keepOffer: true,
    });
    expect(b.disabled).toBe(false);
    expect(b.textContent).toBe(SHOW_SCAN_AGAIN_LABELS.idle);
  });

  // Why: while another scan is being added, a click on an older offer
  // would read the older scan and could land after the newer one, so
  // "again" would show an older scan than the last one added. The click
  // is refused in words, nothing is read or added, and the offer stays
  // (the running add may fail; one that succeeds withdraws the offer).
  it("refuses a click while another scan is being added: nothing read, said, the offer kept", async () => {
    const b = button();
    const reopen = vi.fn(() => reopenScan(fakeHandle().handle));
    const add = vi.fn(() => Promise.resolve({ kind: "added" as const }));
    const result = await runShowScanAgain(b, "walk-scan.zip", {
      ...ALONE,
      reopen,
      add,
      forget: () => undefined,
      busy: () => true,
    });
    expect(result).toEqual({
      kind: "failed",
      line: "The scan walk-scan.zip was not shown again: another scan is being added. Wait until it is done.",
      keepOffer: true,
    });
    expect(reopen).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
    expect(b).toEqual({
      disabled: false,
      textContent: SHOW_SCAN_AGAIN_LABELS.idle,
    });
  });

  // Why this test matters: withdrawing the offer removes its toast but not
  // a click already in flight; that click, waiting on the browser's read
  // prompt while a newer scan was added, would then replace the newer scan
  // with the older one. It must end, saying nothing, without adding.
  // However the read ended: a missing file forgot the tour's scan, which is
  // the newer one by then, and a refusal named an offer that is gone.
  it.each<{ readonly how: string; readonly read: () => Promise<ReopenedScan> }>(
    [
      { how: "is read", read: () => reopenScan(fakeHandle().handle) },
      { how: "is gone", read: () => Promise.resolve({ kind: "gone" }) },
      { how: "is refused", read: () => Promise.resolve({ kind: "denied" }) },
      {
        how: "cannot be read",
        read: () => Promise.resolve({ kind: "failed", reason: "asleep" }),
      },
    ],
  )(
    "adds, forgets and says nothing when a newer scan was added before the clicked one $how",
    async ({ read }) => {
      let standing = true;
      const add = vi.fn(() => Promise.resolve({ kind: "added" as const }));
      const forget = vi.fn();
      const result = await runShowScanAgain(button(), "walk-scan.zip", {
        ...ALONE,
        ...ALONE,
        reopen: () => {
          standing = false;
          return read();
        },
        add,
        forget,
        current: () => standing,
      });
      expect(result).toEqual({ kind: "done" });
      expect(add).not.toHaveBeenCalled();
      expect(forget).not.toHaveBeenCalled();
    },
  );

  it("is done, saying nothing, when the tour changed meanwhile", async () => {
    // The add's null: another tour opened; the offer went with the old one.
    const result = await runShowScanAgain(button(), "walk-scan.zip", {
      ...ALONE,
      reopen: () => reopenScan(fakeHandle().handle),
      add: () => Promise.resolve(null),
      forget: () => undefined,
    });
    expect(result).toEqual({ kind: "done" });
  });
});

/**
 * Why these tests matter: the offer of the scan shown before stands in a
 * held toast. Once the creator adds a scan for that tour, the offer names
 * an older scan than the last one shown, and a click on it would replace
 * the newer scan with the older one and remember the older one again. Any
 * added scan withdraws it, and a second offer replaces the first.
 */
describe("createScanOfferSlot", () => {
  const offer = () => ({ remove: vi.fn() });

  it("withdraws the offer it holds, once", () => {
    const slot = createScanOfferSlot();
    const held = offer();
    slot.hold(held);
    expect(slot.holds(held)).toBe(true);
    slot.withdraw();
    expect(held.remove).toHaveBeenCalledTimes(1);
    expect(slot.holds(held)).toBe(false);
    slot.withdraw();
    expect(held.remove).toHaveBeenCalledTimes(1);
  });

  it("removes the offer it held when another takes its place", () => {
    const slot = createScanOfferSlot();
    const first = offer();
    const second = offer();
    slot.hold(first);
    slot.hold(second);
    expect(slot.holds(first)).toBe(false);
    expect(slot.holds(second)).toBe(true);
    expect(first.remove).toHaveBeenCalledTimes(1);
    expect(second.remove).not.toHaveBeenCalled();
    slot.withdraw();
    expect(second.remove).toHaveBeenCalledTimes(1);
  });

  it("withdraws nothing when it holds nothing", () => {
    expect(() => {
      createScanOfferSlot().withdraw();
    }).not.toThrow();
  });
});

describe("indexedDbHandleStore", () => {
  // Why this test matters: the scan memory must open its own database and
  // store by name (the adapter itself is tested in the framework); a
  // renamed database would forget every remembered scan.
  it("opens the scan database by name, and is null without IndexedDB", async () => {
    expect(indexedDbHandleStore(undefined)).toBeNull();
    const open = vi.fn(() => {
      throw new Error("denied");
    });
    const store = indexedDbHandleStore({ open } as unknown as IDBFactory);
    await expect(store?.get("tour-1")).rejects.toThrow("denied");
    expect(open).toHaveBeenCalledWith("tour-editor-scans", 1);
  });
});
