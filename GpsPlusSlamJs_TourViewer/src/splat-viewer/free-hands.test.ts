// @vitest-environment jsdom
/**
 * Why these tests matter: the three ways to move differ only in what the same
 * fingers do. One that leaks into another, or a finger that stays down after
 * the way was changed, makes the picture run off by itself.
 */
import type { Vector3 } from "gps-plus-slam-app-framework/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  viewerStore,
  type WalkSetup,
} from "../test-support/splat-viewer-fixtures.js";
import { attachFreeHands, type FreeHands } from "./free-hands.js";
import { placeOf } from "./free-move.js";
import { type FreeWay, viewerActions as A } from "./viewer-slice.js";
import type { PathPose } from "./walk-path.js";

let hands: FreeHands | null = null;
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  hands?.dispose();
  hands = null;
  document.body.textContent = "";
  vi.useRealTimers();
});

const WALL: Vector3[] = Array.from({ length: 101 * 101 }, (_, i) => [
  ((i % 101) - 50) * 0.05,
  (Math.floor(i / 101) - 50) * 0.05,
  -4,
]);
const VIEW: PathPose = { position: [0, 0, 0], yaw: 0, pitch: 0 };

/** Already off the walk, in this way. */
function setup(
  way: FreeWay,
  options: WalkSetup = {},
  turnAtTap = false,
  leavesAtTouch = false,
) {
  const box = (): HTMLElement => {
    const el = document.createElement("div");
    el.innerHTML = "<i></i>";
    el.hidden = true;
    document.body.append(el);
    el.setPointerCapture = () => undefined;
    Object.defineProperty(el, "clientHeight", { value: 900 });
    Object.defineProperty(el, "clientWidth", { value: 400 });
    return el;
  };
  const [view, stick, glide] = [box(), box(), box()];
  const store = viewerStore(options);
  const place = placeOf(WALL)!;
  hands = attachFreeHands({
    ...{ view, stick, glide, store, win: window },
    shown: () => ({
      view: store.getState().free?.view ?? VIEW,
      half: { side: 0.3, up: 0.7 },
      place,
    }),
    ...{ turnAtTap, leavesAtTouch, onChange: () => undefined },
  });
  hands.start();
  hands.choose(way);
  const on = (type: string, x: number, y: number, pointerId = 1): void =>
    void view.dispatchEvent(
      new PointerEvent(`pointer${type}`, {
        ...{ clientX: x, clientY: y, pointerId, bubbles: true },
        pointerType: "touch",
      }),
    );
  const free = () => store.getState().free!;
  return { store, stick, glide, on, free, tick: hands.tick, h: hands };
}

describe("a page where a touch leaves the walk", () => {
  // Why: there is no button for it. A finger that did nothing would look like
  // a picture that hangs; and the slider must keep its own keys.
  it("moves at once, but leaves a slider its arrows", () => {
    const { store, on, h } = setup("turn", {}, true, true);
    const walks = () => store.getState().free === null;
    const back = () => store.dispatch(A.wentBack());
    back();
    on("down", 200, 400);
    on("move", 260, 400);
    expect(store.getState().free?.way).toBe("glide");
    expect(store.getState().free?.view.yaw).not.toBe(0);
    on("up", 260, 400);
    back();
    window.dispatchEvent(new WheelEvent("wheel", { deltaY: 5 }));
    expect(walks()).toBe(false);
    back();
    const slider = document.createElement("input");
    document.body.append(slider);
    const press = (key: string, at: EventTarget): void =>
      void at.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true }),
      );
    press("ArrowRight", slider);
    press("x", document.body);
    expect(walks()).toBe(true);
    expect(h.busy()).toBe(false);
    press("ArrowRight", document.body);
    expect(walks()).toBe(false);
  });
});

describe("two thumbs", () => {
  it("move on the left and look on the right, both at once", () => {
    const { on, free, tick, stick } = setup("thumbs");
    on("down", 80, 600);
    expect(stick.hidden).toBe(false);
    on("move", 80, 500);
    tick(0.5);
    expect(free().view.position[2]).toBeLessThan(-0.1);
    expect(free().view.yaw).toBe(0);
    on("down", 300, 600, 2);
    on("move", 340, 600, 2);
    expect(free().view.yaw).toBeGreaterThan(0.05);
    on("up", 80, 500);
    expect(stick.hidden).toBe(true);
    const { position } = free().view;
    tick(0.5);
    expect(free().view.position).toEqual(position);
  });
});

describe("one finger", () => {
  it("looks when drawn, and glides ahead when held still", () => {
    const { on, free, tick, glide } = setup("glide");
    on("down", 80, 600);
    on("move", 140, 600);
    vi.advanceTimersByTime(400);
    tick(0.5);
    expect(free().view.yaw).toBeGreaterThan(0.1);
    expect(free().view.position).toEqual([0, 0, 0]);
    on("up", 140, 600);

    const { yaw } = free().view;
    on("down", 80, 600);
    vi.advanceTimersByTime(400);
    expect(glide.hidden).toBe(false);
    tick(0.5);
    expect(Math.hypot(...free().view.position)).toBeGreaterThan(0.1);
    expect(free().view.yaw).toBe(yaw);
  });

  it("becomes two that move sideways, up and closer", () => {
    const { on, free } = setup("glide");
    on("down", 100, 600);
    on("down", 200, 600, 2);
    vi.advanceTimersByTime(400);
    on("move", 160, 640);
    on("move", 260, 640, 2);
    // What is seen goes with the fingers: right and down.
    expect(free().view.position[0]).toBeLessThan(0);
    expect(free().view.position[1]).toBeGreaterThan(0);
    // One is lifted: the other only looks.
    on("up", 160, 640);
    const { position } = free().view;
    on("move", 280, 640, 2);
    expect(free().view.yaw).toBeGreaterThan(0);
    expect(free().view.position).toEqual(position);
  });
});

describe("turning the place", () => {
  it("goes round what stands in the middle", () => {
    const { on, free } = setup("turn");
    expect(free().pivotM).toBeCloseTo(4);
    on("down", 200, 600);
    on("move", 260, 600);
    const { position } = free().view;
    // Still 4 m from the point 4 m before the start.
    expect(Math.hypot(position[0], position[1], position[2] + 4)).toBeCloseTo(
      4,
    );
    expect(position[0]).not.toBeCloseTo(0);
  });
});

it.each(["thumbs", "glide", "turn"] as const)(
  "goes to what is tapped twice: %s",
  (way) => {
    const { on, free } = setup(way);
    for (let i = 0; i < 2; i++) {
      on("down", 300, 450);
      on("up", 300, 450);
    }
    const { position, yaw } = free().view;
    expect(position[2]).toBeLessThan(-1);
    expect(yaw).toBeLessThan(0);
  },
);

// Why: a pinch on a trackpad arrives as a wheel with ctrl, in far smaller steps
// than a wheel's. Spread to twice the size they sum to about 70 pixels.
it("comes twice as close when a trackpad is pinched to twice the size", () => {
  const { free } = setup("turn");
  const pinch = (deltaY: number, ctrlKey: boolean): number => {
    const before = free().pivotM;
    window.dispatchEvent(new WheelEvent("wheel", { deltaY, ctrlKey }));
    return before / free().pivotM;
  };
  expect(pinch(-70, true)).toBeCloseTo(2, 1);
  expect(pinch(-70, false)).toBeLessThan(1.1);
});

// Why: a finger still down in the old way would go on moving in the new one.
it("lets everything go when the way is changed or left", () => {
  const { on, free, tick, h, store, stick } = setup("thumbs");
  on("down", 80, 600);
  on("move", 80, 500);
  h.choose("turn");
  expect(stick.hidden).toBe(true);
  expect(h.busy()).toBe(false);
  const { view } = free();
  tick(0.5);
  expect(free().view).toBe(view);
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "w" }));
  tick(0.5);
  expect(free().view).not.toBe(view);
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  expect(store.getState().free).toBeNull();
  expect(h.busy()).toBe(false);
});

// Why this test matters: a page without a choice of ways has only this to look
// at a thing from all sides. A middle beside the tapped thing makes it swing
// out of the picture, and with no way back one is caught there.
it("turns round what was tapped twice until a finger is held still", () => {
  const { on, free, tick } = setup("glide", {}, true);
  for (let i = 0; i < 2; i++) {
    on("down", 260, 450);
    on("up", 260, 450);
  }
  expect(free().way).toBe("turn");
  // 60 pixels beside the middle of 200, on the wall 4 m away.
  const thing = [(60 / 200) * 0.3 * 4, 0, -4];
  const away = (): number => {
    const { position } = free().view;
    return Math.hypot(...position.map((v, a) => v - (thing[a] ?? NaN)));
  };
  const left = free().pivotM;
  expect(left).toBeCloseTo(4 * 0.6, 0);
  // The wall is known by points 5 cm apart.
  expect(Math.abs(away() - left)).toBeLessThan(0.1);
  const { position } = free().view;
  on("down", 200, 450);
  vi.advanceTimersByTime(400);
  on("move", 280, 430);
  on("up", 280, 430);
  expect(free().way).toBe("turn");
  expect(Math.abs(away() - left)).toBeLessThan(0.1);
  expect(free().view.position[0]).not.toBeCloseTo(position[0], 1);

  const before = free().view;
  on("down", 200, 450);
  vi.advanceTimersByTime(800);
  tick(0.5);
  expect(free().way).toBe("glide");
  expect(free().view.yaw).toBe(before.yaw);
  expect(away()).toBeLessThan(left - 0.1);
});

it("does nothing on the walk", () => {
  const { on, store } = setup("glide");
  store.dispatch(A.wentBack());
  const before = store.getState();
  on("down", 80, 600);
  on("move", 180, 600);
  expect(store.getState()).toBe(before);
});
