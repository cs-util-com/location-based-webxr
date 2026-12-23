import { describe, expect, it, vi } from "vitest";

import { createMover, linear, out, soft } from "./motion";

// Why these tests matter: the scene is a chain of moves that readers interrupt
// at any time. A move that ends beside its target, or two that pull at the
// same number, would leave the sculpture beside the place the text names.

describe("the easings", () => {
  it.each([
    ["soft", soft],
    ["out", out],
    ["linear", linear],
  ])("%s starts at 0, ends at 1 and never goes back", (_name, ease) => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    for (let i = 1; i <= 50; i++) {
      expect(ease(i / 50)).toBeGreaterThanOrEqual(ease((i - 1) / 50));
    }
  });
});

describe("createMover", () => {
  const setUp = (still = false) => {
    const state = { x: 0, y: 5 };
    const wake = vi.fn();
    return {
      state,
      wake,
      mover: createMover(state, { wake, still: () => still }),
    };
  };

  it("glides from where the number is and ends exactly at the target", async () => {
    const { state, wake, mover } = setUp();
    const done = mover.move({ x: 0.3 }, 100, linear);

    expect(wake).toHaveBeenCalled();
    expect(mover.step(1000)).toBe(true);
    expect(state.x).toBe(0);
    expect(mover.step(1050)).toBe(true);
    expect(state.x).toBeCloseTo(0.15);
    expect(mover.step(5000)).toBe(false);
    expect(state).toEqual({ x: 0.3, y: 5 });
    await done;
  });

  it("lets a later move of the same number take over, and only of that one", async () => {
    const { state, mover } = setUp();
    const first = mover.move({ x: 1, y: 6 }, 100, linear);
    mover.step(0);
    mover.step(50);
    const second = mover.move({ x: 0 }, 100, linear);
    mover.step(50);
    mover.step(100);
    // The first is over: nobody who waits for it may wait forever.
    await first;
    expect(state).toEqual({ x: 0.25, y: 6 });
    mover.step(150);
    await second;
    expect(state).toEqual({ x: 0, y: 6 });
  });

  it("leaves a dropped number alone", () => {
    const { state, mover } = setUp();
    void mover.move({ x: 1 }, 100, linear);
    mover.step(0);
    mover.step(50);
    mover.drop("x");
    state.x = 7;
    mover.step(100);

    expect(state.x).toBe(7);
  });

  it("is at the target at once for readers who want no motion", async () => {
    const { state, wake, mover } = setUp(true);
    await mover.move({ x: 1 }, 100);

    expect(state.x).toBe(1);
    expect(wake).toHaveBeenCalled();
    expect(mover.step(0)).toBe(false);
  });
});
