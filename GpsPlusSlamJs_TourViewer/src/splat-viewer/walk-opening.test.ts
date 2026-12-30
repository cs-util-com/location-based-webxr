// @vitest-environment jsdom
/**
 * Why these tests matter: a renderer that is refused, a tab that is hidden and a
 * stretch that turns out damaged say nothing by themselves. The person looks at
 * a cover that never opens, or at a camera that rushes through a wall. The files
 * go through the real reader; only the picture is a stand-in, as jsdom draws
 * nothing.
 */
import { Blob as NodeBlob } from "node:buffer";

import { configureStore } from "@reduxjs/toolkit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { plyOf, tinyPackage } from "../checks/splat-view/tiny-package.js";
import { createRunLog } from "../splat-trainer/run-log.js";
import { readSplatPackage } from "../splat-view/read-splat-package.js";
import type { WalkedLine } from "../splat-view/splat-package-format.js";
import {
  type AddStretch,
  fakeStage,
} from "../test-support/viewer-stage-fake.js";
import { createViewerLog } from "./viewer-log.js";
import {
  initialViewerState,
  phaseOf,
  viewerActions as A,
  viewerReducer,
} from "./viewer-slice.js";
import type { ViewerStage } from "./viewer-stage.js";
import { createWalkOpening, type WalkOpening } from "./walk-opening.js";

let opened: WalkOpening | null = null;

beforeEach(() => {
  // jsdom's own cannot be read as a stream, which the zip needs.
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), { matches: false }),
  );
});
afterEach(() => {
  opened?.dispose();
  opened = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup({ add, appears }: { add?: AddStretch; appears?: boolean } = {}) {
  const store = configureStore({
    reducer: viewerReducer,
    preloadedState: initialViewerState(2),
  });
  const log = createRunLog({ key: "log", storage: null, now: () => 0 });
  const stages: ViewerStage[] = [];
  let closed = 0;
  const walk = (opened = createWalkOpening({
    ...{ win: window, root: document.body, store, log: createViewerLog(log) },
    ...{ canDraw: () => true, calm: () => false },
    cover: (by) => (closed = by),
    edges: () => undefined,
    hands: { tick: () => undefined, busy: () => false, dragged: () => false },
    makeStage: () => {
      const stage = fakeStage(add, appears);
      stages.push(stage);
      return stage;
    },
  }));
  const until = (is: () => boolean) =>
    vi.waitFor(() => expect(is()).toBe(true), { timeout: 4000, interval: 5 });
  return {
    ...{ store, log, walk },
    open: (file: Blob) =>
      walk.open({
        bytes: file.size,
        keep: 2,
        read: () => readSplatPackage(file),
      }),
    phase: () => phaseOf(store.getState()),
    reaches: (phase: string) =>
      until(() => phaseOf(store.getState()) === phase),
    /** Waits until the cover is closed (1) or open (0). */
    cover: (by: 0 | 1) => until(() => closed === by),
    /** Where the camera stood in each frame so far. */
    places: () =>
      vi
        .mocked(stages[0]!.draw)
        .mock.calls.map(([{ position }]) => position.map((x) => +x.toFixed(3))),
  };
}

const PLY = plyOf([{ position: [0, 0, 0], colour: [1, 0, 0], radiusM: 1 }]);
/** Cut short: refused when it is read. */
const BAD = PLY.slice(0, -4);
const piece = (fromM: number, toM: number, x = 0): WalkedLine[number] =>
  Array.from({ length: toM - fromM + 1 }, (_, i) => ({
    atM: fromM + i,
    position: [x, 1.5, -fromM - i] as const,
    look: [0, 0, -1] as const,
  }));
const walkFile = () => tinyPackage([PLY, PLY], "gpu", [piece(0, 60)]);

describe("a page whose policy refuses something", () => {
  /** What a browser says then. */
  const refused = (violatedDirective: string, blockedURI: string): void =>
    void document.dispatchEvent(
      Object.assign(new Event("securitypolicyviolation"), {
        ...{ violatedDirective, blockedURI },
      }),
    );
  /** A picture that never comes. */
  const never: AddStretch = () => new Promise(() => undefined);

  // Why: without it a person waits a whole minute before a cover, as the
  // renderer itself says nothing.
  it.each([
    ["the workers", "worker-src", "blob"],
    ["the WebAssembly", "script-src", "wasm-eval"],
  ])("says so at once when it is %s", async (_what, ...of) => {
    const w = setup({ add: never });
    await w.open(await walkFile());
    refused(...of);
    expect(w.store.getState().trouble).toBe("stuck");
    expect(w.log.text()).toContain(`policy refused ${of[0]}`);
  });

  // Why: an extension's script or a picture that is refused says nothing of
  // the renderer, and a view that is there works whatever is refused later.
  it("goes on when the picture does not need it", async () => {
    const waiting = setup({ add: never });
    await waiting.open(await walkFile());
    refused("script-src-elem", "https://example.com/x.js");
    refused("script-src", "inline");
    refused("worker-src", "https://example.com/x.js");
    refused("img-src", "blob");
    expect(waiting.phase()).toBe("opening");
    expect(waiting.log.text()).toContain("policy refused img-src");
    opened?.dispose();

    const working = setup();
    await working.open(await walkFile());
    await working.reaches("view");
    refused("worker-src", "blob");
    refused("script-src", "wasm-eval");
    expect(working.phase()).toBe("view");
    expect(working.log.text()).toContain("policy refused worker-src");
  });
});

// Why: a phone put away while a walk opens draws no frame. Taken for waiting,
// each time it was put away would bring "the picture does not come" nearer.
it("does not count the time in which the tab is hidden as waiting", async () => {
  let asked: FrameRequestCallback | null = null;
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => {
    asked = f;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    asked = null;
  });
  let now = 0;
  const frame = (ms: number): void => {
    now += ms;
    const f = asked;
    asked = null;
    f?.(now);
  };
  let hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  const turn = (to: boolean): void => {
    hidden = to;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const w = setup({ appears: false });
  await w.open(await walkFile());
  await vi.waitFor(() => expect(w.log.text()).toContain("stretch 1:"));
  frame(16);
  for (let i = 0; i < 100; i++) {
    turn(true);
    // Some browsers still draw one now and then.
    frame(1000);
    turn(false);
    frame(60_000);
  }
  expect(w.phase()).toBe("opening");
  // Seen time counts: the limit is a minute.
  for (let i = 0; i < 57; i++) frame(1000);
  expect(w.phase()).toBe("opening");
  for (let i = 0; i < 4; i++) frame(1000);
  expect(w.phase()).toBe("trouble");
});

describe("the picture of a walk", () => {
  // Why: between two pieces nobody knows how the walk went. The person is
  // there at once behind the cover; a camera that glides there instead rushes
  // past places they left, or through a wall.
  it("never glides across a gap between two pieces of the line", async () => {
    const w = setup();
    const line = [piece(0, 10), piece(20, 60, 40)];
    await w.open(await tinyPackage([PLY, PLY], "gpu", line));
    await w.reaches("view");
    w.store.dispatch(A.slidTo(4));
    const left = [0, 1.5, -4];
    await vi.waitFor(() => expect(w.places().at(-1)).toEqual(left), {
      timeout: 4000,
    });
    const before = w.places().length;
    w.store.dispatch(A.slidTo(60));
    // The cover closes for the leap and opens again.
    for (const closed of [1, 0] as const) await w.cover(closed);
    const seen = new Set(w.places().slice(before).map(String));
    expect([...seen]).toEqual([String(left), String([40, 1.5, -60])]);
  });

  // Why: a stretch that is damaged is only found out when it is read, behind the
  // cover. The person then stands elsewhere, and a camera that glides there is
  // still under way when the cover opens.
  it.each([
    ["the goal of a leap", [0, 1.5, 0], [PLY, PLY, BAD], [0, 1.5, -59.8]],
    ["the first one", null, [BAD, PLY, PLY], [0, 1.5, -30]],
  ] as const)(
    "is at once where the person is put when a stretch is refused: %s",
    async (_what, from, plys, to) => {
      const w = setup();
      await w.open(await tinyPackage(plys, "gpu", [piece(0, 90)]));
      await w.reaches("view");
      if (from !== null) {
        w.store.dispatch(A.slidTo(90));
        await w.cover(1);
      }
      await w.cover(0);
      const seen = w.places().map(String);
      expect(seen.at(-1)).toBe(String(to));
      // Nothing between the places the person was put at.
      const put = [from ?? [0, 1.5, 0], [0, 1.5, -90], to].map(String);
      expect(seen.filter((x) => !put.includes(x))).toEqual([]);
    },
  );

  // Why: once the last stretch the line passes turns out to be damaged,
  // nobody stands on the line any more. A camera that stays on it looks from
  // there into nothing.
  it("leaves the line when what is left lies beside it", async () => {
    const w = setup();
    await w.open(await tinyPackage([BAD, PLY], "gpu", [piece(0, 20)]));
    await w.reaches("view");
    expect(w.store.getState()).toMatchObject({
      pieces: null,
      lineDamaged: true,
    });
    // The one that is left stands round 0, 0, 0 and is seen from before it.
    await vi.waitFor(() => expect(w.places().at(-1)?.[2]).toBeGreaterThan(1));
  });

  // Why: this is the only way off the line and back. A camera that jumps at
  // either end makes a person lose where they are.
  it("moves off the line from the view there is, and glides back to it", async () => {
    const w = setup();
    await w.open(await walkFile());
    await w.reaches("view");
    await w.cover(0);
    const start = w.places().at(-1)!;
    const { view } = w.walk.show()!.shown()!;
    expect(view.position).toEqual(start);
    w.store.dispatch(A.freed({ view, pivotM: 1 }));
    const before = w.places().length;
    w.store.dispatch(A.movedFreely({ view: { ...view, position: [0, 3, 0] } }));
    await vi.waitFor(
      () => expect(w.places().at(-1)?.[1]).toBeGreaterThan(2.9),
      {
        timeout: 4000,
      },
    );
    w.store.dispatch(A.wentBack());
    await vi.waitFor(() => expect(w.places().at(-1)).toEqual(start), {
      timeout: 4000,
    });
    const heights = w
      .places()
      .slice(before)
      .map(([, y]) => y ?? NaN);
    const jump = heights.map((y, i) => Math.abs(y - (heights[i - 1] ?? 1.5)));
    expect(Math.max(...jump)).toBeLessThan(0.75);
  });
});
