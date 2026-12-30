/**
 * Why these tests matter: a walk of five stretches of 60 MB does not fit into
 * a phone. The order they come in decides how long a person waits, and one
 * that is not let go closes the tab without a word.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StretchSplat } from "../splat-view/read-splat-package.js";
import { splatViewActions as V } from "../splat-view/splat-view-slice.js";
import {
  FILE,
  viewerStore,
  walkStretch,
  type WalkSetup,
} from "../test-support/splat-viewer-fixtures.js";
import {
  followWalk,
  type LoadNote,
  type StretchLoaderDeps,
} from "./stretch-loader.js";
import { viewerActions as A } from "./viewer-slice.js";

const SPLAT: StretchSplat = {
  bytes: new ArrayBuffer(8),
  splats: 3,
  bounds: { min: [0, 0, 0], max: [1, 1, 1] },
  solid: [],
};

type Add = StretchLoaderDeps["layer"]["add"];

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("document", { visibilityState: "visible" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function follow(
  setup: WalkSetup,
  deps: { readStretch?: StretchLoaderDeps["readStretch"]; add?: Add } = {},
) {
  const store = viewerStore({ loaded: [], ...setup });
  /** What the layer holds, and the most it ever held. */
  const held = new Set<number>();
  let most = 0;
  const asked: number[] = [];
  const notes: LoadNote[] = [];
  const add = vi.fn<Add>(
    deps.add ??
      ((number) => {
        held.add(number);
        most = Math.max(most, held.size);
        return Promise.resolve({ kind: "loaded" });
      }),
  );
  const stop = followWalk({
    store,
    file: FILE,
    readStretch:
      deps.readStretch ??
      ((number) => {
        asked.push(number);
        return Promise.resolve({ kind: "read", ...SPLAT });
      }),
    layer: { add, remove: (number) => void held.delete(number) },
    onNote: (note) => notes.push(note),
    now: () => 0,
    limitMs: 5000,
  });
  const settled = () => vi.advanceTimersByTimeAsync(0);
  return { store, held, asked, notes, stop, settled, most: () => most, add };
}

const FIVE = [1, 2, 3, 4, 5].map((n) => walkStretch(n));

describe("the stretches that are loaded", () => {
  it("are the one stood in first, then the next, and no more than asked for", async () => {
    const walk = follow({
      stretches: FIVE,
      keep: 3,
      from: { atM: 60, walking: false },
    });
    await walk.settled();
    expect(walk.asked).toEqual([3, 4, 2]);
    expect([...walk.held].sort()).toEqual([2, 3, 4]);
  });

  it("change with the walk, never more at once than asked for", async () => {
    const from = { atM: 0, walking: true };
    const walk = follow({ stretches: FIVE, keep: 2, from });
    await walk.settled();
    for (let i = 0; i < 40; i++) {
      walk.store.dispatch(A.walkedBy(4));
      await walk.settled();
    }
    expect(walk.store.getState().atM).toBe(150);
    expect([...walk.held].sort()).toEqual([4, 5]);
    expect(walk.most()).toBe(2);
    // Each was loaded once: nothing was let go and fetched again.
    expect(walk.asked).toEqual([1, 2, 3, 4, 5]);
  });

  it("follow a leap to the other end", async () => {
    const walk = follow({ stretches: FIVE, keep: 2 });
    await walk.settled();
    walk.asked.length = 0;
    walk.store.dispatch(A.slidTo(140));
    await walk.settled();
    // Until the cover is closed the old place is still in the picture.
    expect([...walk.held].sort()).toEqual([1, 2]);
    walk.store.dispatch(A.leapCovered());
    await walk.settled();
    expect(walk.asked).toEqual([5, 4]);
  });

  it("come one at a time", async () => {
    let finish = (): void => {};
    const walk = follow(
      { stretches: FIVE, keep: 3 },
      {
        add: () =>
          new Promise((resolve) => {
            finish = () => resolve({ kind: "loaded" });
          }),
      },
    );
    await walk.settled();
    walk.store.dispatch(A.playPressed());
    expect(walk.add).toHaveBeenCalledTimes(1);
    finish();
    await walk.settled();
    expect(walk.add).toHaveBeenCalledTimes(2);
  });
});

describe("a stretch that does not come", () => {
  const refusing =
    (...bad: number[]): StretchLoaderDeps["readStretch"] =>
    (number) =>
      Promise.resolve(
        bad.includes(number)
          ? {
              kind: "refused",
              refusal: { kind: "no-memory", sentence: "No room." },
            }
          : { kind: "read", ...SPLAT },
      );

  it("leaves the others in place", async () => {
    const walk = follow({}, { readStretch: refusing(1) });
    await walk.settled();
    const state = walk.store.getState();
    expect(state.view.stretches.map((s) => s.status)).toEqual([
      "refused",
      "loaded",
      "loaded",
    ]);
    expect(state.trouble).toBeNull();
    expect(state.atM).toBe(30);
  });

  it("stops the page when there is no other, saying why", async () => {
    const walk = follow({}, { readStretch: refusing(1, 2, 3) });
    await walk.settled();
    expect(walk.store.getState().trouble).toBe("no-memory");
  });

  // Why: where the browser refuses the renderer's workers, a load never ends
  // and nobody is told.
  it("is given up after a while, and the page says so", async () => {
    const walk = follow({}, { add: () => new Promise(() => {}) });
    await vi.advanceTimersByTimeAsync(4000);
    expect(walk.store.getState().trouble).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(walk.store.getState().trouble).toBe("stuck");
    expect(walk.notes.at(-1)).toEqual({ kind: "late", number: 1 });
  });

  // Why: a file on a drive that was pulled out, or a cloud's, may never be read
  // to its end, and nobody is told either.
  it("is given up after a while when it is never read", async () => {
    const walk = follow({}, { readStretch: () => new Promise(() => {}) });
    await vi.advanceTimersByTimeAsync(4000);
    expect(walk.store.getState().trouble).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(walk.store.getState().trouble).toBe("stuck");
    expect(walk.notes.at(-1)).toEqual({ kind: "late", number: 1 });
  });

  // Why: a load that throws left the stretch "loading" for good. The walk waited
  // at its seam, and nothing said so.
  it.each([
    [
      "read",
      (throws: () => Promise<never>) => ({
        readStretch: (n: number) =>
          n === 2
            ? throws()
            : Promise.resolve({ kind: "read" as const, ...SPLAT }),
      }),
    ],
    [
      "drawn",
      (throws: () => Promise<never>) => ({
        add: (n: number) =>
          n === 2 ? throws() : Promise.resolve({ kind: "loaded" as const }),
      }),
    ],
  ])("is refused when it throws while it is %s", async (_what, deps) => {
    const throws = () => Promise.reject(new Error("the drive is gone"));
    const walk = follow({}, deps(throws));
    await walk.settled();
    expect(walk.store.getState().view.stretches.map((s) => s.status)).toEqual([
      "loaded",
      "refused",
      "loaded",
    ]);
    expect(walk.store.getState().trouble).toBeNull();
    expect(walk.notes).toContainEqual({
      kind: "refused",
      number: 2,
      why: "the drive is gone",
    });
  });

  it("is a picture that does not come when every one throws", async () => {
    const walk = follow(
      {},
      { readStretch: () => Promise.reject(new Error("the drive is gone")) },
    );
    await walk.settled();
    expect(walk.store.getState().trouble).toBe("stuck");
  });

  it("is a renderer that does not start when none can be drawn", async () => {
    const walk = follow(
      {},
      { add: () => Promise.resolve({ kind: "failed", reason: "no wasm" }) },
    );
    await walk.settled();
    expect(walk.store.getState().trouble).toBe("stuck");
    expect(walk.notes).toContainEqual({
      kind: "refused",
      number: 1,
      why: "no wasm",
    });
  });
});

it("says and does nothing more once it is stopped", async () => {
  const walk = follow({});
  walk.stop();
  await walk.settled();
  walk.store.dispatch(V.stretchLoaded({ file: FILE, number: 1 }));
  expect(walk.held.size).toBe(0);
  expect(walk.notes).toEqual([{ kind: "started", number: 1 }]);
});

// Why: a page that goes on to the next file every time a load hangs would count
// the time for each of them.
it("counts no time any more once it is stopped", async () => {
  const walk = follow({}, { add: () => new Promise(() => {}) });
  await walk.settled();
  expect(vi.getTimerCount()).toBe(1);
  walk.stop();
  await walk.settled();
  expect(vi.getTimerCount()).toBe(0);
  expect(walk.store.getState().trouble).toBeNull();
  expect(walk.notes).toEqual([{ kind: "started", number: 1 }]);
});
