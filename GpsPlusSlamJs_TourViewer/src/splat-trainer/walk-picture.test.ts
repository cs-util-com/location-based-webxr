/**
 * Why these tests matter: the line under the picture tells how far the
 * training is and where a part is missing. A line that lies beside the way
 * that was walked, or a part cut out at the wrong metre, would point at a
 * place that is fine.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { WalkedLine } from "../splat-view/splat-package-format.js";
import { walkPicture } from "./walk-picture.js";

const lineOf = (
  ...pieces: readonly (readonly (readonly [number, number, number])[])[]
): WalkedLine =>
  pieces.map((piece) =>
    piece.map(([atM, x, z]) => ({
      atM,
      position: [x, 1.5, z] as const,
      look: [0, 0, -1] as const,
    })),
  );

const straight = lineOf([
  [0, 0, 0],
  [10, 0, -10],
  [20, 0, -20],
]);

const points = (d: string): number[][] =>
  d
    .split(/[ML]/)
    .filter((p) => p !== "")
    .map((p) => p.split(" ").map(Number));

describe("walkPicture", () => {
  it("lays the long side flat, from left to right, as wide as it may be", () => {
    const p = walkPicture(straight);
    expect(p?.start).toEqual([8, 12]);
    expect(points(p?.path(0, 20) ?? "")).toEqual([
      [8, 12],
      [160, 12],
      [312, 12],
    ]);
  });

  it("cuts a part out at its metres, between two photos too", () => {
    const p = walkPicture(straight);
    expect(points(p?.path(5, 15) ?? "")).toEqual([
      [84, 12],
      [160, 12],
      [236, 12],
    ]);
    // Within one step, both ends lie between the same two photos.
    expect(points(p?.path(2, 4) ?? "").map(([x]) => x)).toEqual([38.4, 68.8]);
    expect(p?.path(7, 7)).toBe("");
    expect(p?.path(50, 60)).toBe("");
  });

  // Why: the tracking jumped there; a line across would draw a way nobody
  // walked.
  it("stays broken where the line is", () => {
    const p = walkPicture(
      lineOf(
        [
          [0, 0, 0],
          [10, 10, 0],
        ],
        [
          [10, 20, 0],
          [20, 30, 0],
        ],
      ),
    );
    expect(p?.path(0, 20).match(/M/g)).toHaveLength(2);
  });

  it("is nothing without a point, and holds one place", () => {
    expect(walkPicture([])).toBeNull();
    expect(walkPicture(lineOf([[0, 3, 4]]))?.path(0, 1)).toBe("");
  });

  // Why: a real walk turns, stands still and comes back; whatever it does the
  // drawing must stay in its box and in proportion.
  it("draws any walk inside its box, in one scale (property)", () => {
    const step = fc.record({
      dx: fc.double({ min: -3, max: 3, noNaN: true }),
      dz: fc.double({ min: -3, max: 3, noNaN: true }),
    });
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 60 }), (steps) => {
        let [x, z, m] = [0, 0, 0];
        const walked = steps.map(({ dx, dz }): [number, number, number] => {
          x += dx;
          z += dz;
          m += Math.hypot(dx, dz);
          return [m, x, z];
        });
        const p = walkPicture(lineOf(walked));
        if (p === null) throw new Error("no picture");
        expect(p.height).toBeLessThanOrEqual(96);
        const drawn = points(p.path(0, m));
        for (const [px = NaN, py = NaN] of drawn) {
          expect(px).toBeGreaterThanOrEqual(7.9);
          expect(px).toBeLessThanOrEqual(312.1);
          expect(py).toBeGreaterThanOrEqual(7);
          expect(py).toBeLessThanOrEqual(p.height - 7);
        }
        const far = (a: readonly number[] = [], b: readonly number[] = []) =>
          Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0));
        const world = walked.map(([, wx, wz]) => [wx, wz]);
        const whole = far(world[0], world.at(-1));
        const mid = world[Math.floor(world.length / 2)];
        if (drawn.length !== world.length || whole < 1) return;
        const scale = far(drawn[0], drawn.at(-1)) / whole;
        expect(
          far(drawn[0], drawn[Math.floor(drawn.length / 2)]) / scale,
        ).toBeCloseTo(far(world[0], mid), 0);
      }),
    );
  });
});
