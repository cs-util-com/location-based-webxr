import { describe, expect, it, vi } from "vitest";

import { BuildingView } from "./building-view.js";

/**
 * WHY THESE TESTS MATTER. The view alone knows both the frame's timing and
 * whether the globe took part, and it feeds the governor that thins the
 * forests. `BuildingView` builds a `WebGLRenderer` and cannot be constructed
 * here, so these run the REAL method on a minimal view.
 */
function metered(world: { globeTookPart(): boolean } | undefined) {
  const frame = vi.fn();
  const view = Object.assign(Object.create(BuildingView.prototype) as object, {
    woods: { frame },
    world,
  });
  (
    BuildingView.prototype as unknown as {
      meterWoods(this: unknown, atMs: number, chained: boolean): void;
    }
  ).meterWoods.call(view, 16, true);
  return frame;
}

describe("BuildingView's woods meter", () => {
  it("is told when the last frame, the one measured, was the globe's", () => {
    for (const took of [true, false]) {
      expect(
        metered({ globeTookPart: () => took }),
      ).toHaveBeenCalledExactlyOnceWith(16, true, took);
    }
  });

  it("takes every frame for the city's without a globe", () => {
    expect(metered(undefined)).toHaveBeenCalledExactlyOnceWith(16, true, false);
  });

  // WHY: what a frame took is known at the start of the next one, so the
  // meter must ask before this frame's own draw changes the answer.
  it("asks before the world draws", () => {
    const order: string[] = [];
    const drawn = new Error("drawn");
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      {
        queuedChained: true,
        meterWoods: () => order.push("metered"),
        advanceOrbit: () => false,
        world: {
          driveCamera: () => {
            order.push("world");
            throw drawn;
          },
        },
      },
    );
    expect(() =>
      (
        BuildingView.prototype as unknown as {
          drawFrame(this: unknown, atMs: number): void;
        }
      ).drawFrame.call(view, 16),
    ).toThrow(drawn);
    expect(order).toEqual(["metered", "world"]);
  });
});
