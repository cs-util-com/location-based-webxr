// @vitest-environment jsdom
import { Group } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { splatCamera } from "../splat-trainer/splat-inputs.js";
import type { SplatLayer } from "../splat-view/splat-layer.js";
import { viewerStore } from "../test-support/splat-viewer-fixtures.js";
import { hasLines, viewerActions as V } from "../splat-viewer/viewer-slice.js";
import type { ViewerStage } from "../splat-viewer/viewer-stage.js";
import { LINE } from "../test-support/measured-line.js";
import { gaussiansToPly } from "./splat-js/ply.js";
import { createLiveView } from "./live-view.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  document.body.textContent = "";
  vi.useRealTimers();
});

const POSE = { position: [0, 0, 0], rotation: [0, 0, 0, 1] } as const;
const CAMERA = splatCamera(
  "f0",
  { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
  { fx: 50, fy: 50, cx: 24, cy: 40 },
  48,
  80,
);
/** A file of one splat, ahead. */
const ply = (): Blob => {
  const row = new Float32Array(16);
  row.set([0, 0, -2, -3, -3, -3, 1, 0, 0, 0, 0, 0, 0, 2, 0, 0]);
  return gaussiansToPly(row, 1, null, 0);
};

function setup() {
  const box = (): HTMLElement => {
    const el = document.createElement("div");
    el.innerHTML = "<i></i>";
    el.setPointerCapture = () => undefined;
    document.body.append(el);
    return el;
  };
  const store = viewerStore();
  const draw = vi.fn();
  const held: string[] = [];
  const layer = {
    group: new Group(),
    add: (n: number) => {
      held.push(`add ${String(n)}`);
      return Promise.resolve({ kind: "loaded" });
    },
    drawn: (n: number) => {
      held.push(`drawn ${String(n)}`);
      return Promise.resolve(true);
    },
    remove: (n: number) => void held.push(`remove ${String(n)}`),
  } as unknown as SplatLayer;
  const marks = { set: vi.fn(), show: vi.fn() };
  const stage = {
    ...{ layer, marks, draw, resize() {}, paint() {}, dispose() {} },
    halfView: () => ({ side: 0.3, up: 0.7 }),
  } as unknown as ViewerStage;
  const heard = new Set<() => void>();
  const moves: boolean[] = [];
  const view = createLiveView({
    ...{ host: box(), glide: box(), win: window },
    store: {
      getState: () => store.getState(),
      dispatch: store.dispatch,
      subscribe: (f) => {
        heard.add(f);
        const off = store.subscribe(f);
        return () => {
          heard.delete(f);
          off();
        };
      },
    },
    makeStage: () => stage,
    colours: () => ({ skyHigh: "", skyLow: "", skyGround: "" }),
    calm: () => true,
    onLost: () => {},
    onMoving: (moving) => moves.push(moving),
    onGap: () => {},
  });
  view.begin(
    { close() {} } as ImageBitmap,
    { ...POSE, position: [0, 0, 0], rotation: [0, 0, 0, 1] },
    CAMERA,
  );
  /** What a store shared with the trainer's state does at every batch. */
  const batch = (): void => heard.forEach((f) => f());
  const turn = (yaw: number): void =>
    void store.dispatch(
      V.movedFreely({ view: { position: [0, 0, 0], yaw, pitch: 0 } }),
    );
  return { view, draw, held, moves, batch, turn, store, marks };
}

describe("createLiveView", () => {
  // Why this test matters: one card trains and draws. A picture drawn again
  // after every batch of steps is time taken from the training for nothing.
  it("draws when the view moved, not when the training did", async () => {
    const { draw, batch, turn } = setup();
    await vi.advanceTimersByTimeAsync(1000);
    draw.mockClear();
    batch();
    await vi.advanceTimersByTimeAsync(100);
    expect(draw).not.toHaveBeenCalled();
    turn(0.5);
    await vi.advanceTimersByTimeAsync(100);
    expect(draw).toHaveBeenCalled();
  });

  // Why this test matters: home is the way out when one is lost. Turning round
  // a thing that is no longer there would throw the view about from there.
  it("goes home to where it began, and looks round again there", () => {
    const { view, store, turn } = setup();
    const start = store.getState().free?.view;
    turn(1);
    store.dispatch(V.wayChosen({ way: "turn", pivotM: 1 }));
    view.home();
    expect(store.getState().free).toMatchObject({ way: "glide", view: start });
  });

  // Why this test matters: loading a splat makes the picture stutter, which is
  // seen under a moving finger; and without the older one it would blink.
  it("swaps a newer splat in at rest, and only then lets the older go", async () => {
    const { view, held, moves, turn } = setup();
    await view.show(ply());
    await vi.advanceTimersByTimeAsync(1000);
    expect(held).toEqual(["add 1", "drawn 1"]);
    turn(0.5);
    await vi.advanceTimersByTimeAsync(50);
    expect(moves.at(-1)).toBe(true);
    const second = view.show(ply());
    await vi.advanceTimersByTimeAsync(50);
    expect(held).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1000);
    await second;
    expect(moves.at(-1)).toBe(false);
    expect(held.slice(2)).toEqual(["add 2", "drawn 2", "remove 1"]);
  });

  // Why this test matters: the splat is renewed for minutes while somebody looks.
  // The lines must not blink then, the switch must hold for them, and at the
  // next piece they would hang in the air.
  it("shows the measured lines until it begins elsewhere", async () => {
    const { view, marks, store, turn } = setup();
    view.measure([LINE]);
    expect(marks.set).toHaveBeenLastCalledWith(1, [LINE]);
    await vi.advanceTimersByTimeAsync(50);
    expect(marks.show).toHaveBeenLastCalledWith([1]);
    expect(hasLines(store.getState())).toBe(true);
    store.dispatch(V.linesSwitched());
    await vi.advanceTimersByTimeAsync(50);
    expect(marks.show).toHaveBeenLastCalledWith([]);
    turn(0.5);
    view.begin({ close() {} } as ImageBitmap, POSE, CAMERA);
    expect(marks.set).toHaveBeenLastCalledWith(1, []);
    expect(hasLines(store.getState())).toBe(false);
    expect(store.getState().linesHidden).toBe(true);
  });

  // Why this test matters: the next piece of a walk is somewhere else. The
  // splat of the one before must be gone there, also one that was still on its
  // way, and home must be where the new one begins.
  it("begins again elsewhere, without the splat from before", async () => {
    const { view, held, turn, store } = setup();
    await view.show(ply());
    await vi.advanceTimersByTimeAsync(1000);
    turn(0.5);
    await vi.advanceTimersByTimeAsync(50);
    const late = view.show(ply());
    await vi.advanceTimersByTimeAsync(10);
    held.length = 0;
    view.begin(
      { close() {} } as ImageBitmap,
      { ...POSE, position: [30, 0, 0] },
      CAMERA,
    );
    expect(held).toEqual(["remove 1"]);
    await vi.advanceTimersByTimeAsync(1000);
    await late;
    expect(held).toEqual(["remove 1"]);
    expect(store.getState().free?.view.position).toEqual([30, 0, 0]);
    await view.show(ply());
    expect(held.slice(1)).toEqual(["add 2", "drawn 2"]);
    turn(1);
    view.home();
    expect(store.getState().free?.view.position).toEqual([30, 0, 0]);
  });

  // Why this test matters: a finger that keeps moving holds back two splats of a
  // piece, the last one behind the one before. The second has not even begun
  // when the next piece does, and must not cover its photo.
  it("drops a splat that still waited behind another one", async () => {
    const { view, held, turn } = setup();
    await view.show(ply());
    await vi.advanceTimersByTimeAsync(1000);
    turn(0.5);
    await vi.advanceTimersByTimeAsync(50);
    const late = [view.show(ply()), view.show(ply())];
    await vi.advanceTimersByTimeAsync(10);
    view.begin(
      { close() {} } as ImageBitmap,
      { ...POSE, position: [30, 0, 0] },
      CAMERA,
    );
    held.length = 0;
    await vi.advanceTimersByTimeAsync(1000);
    await Promise.all(late);
    expect(held).toEqual([]);
  });
});
