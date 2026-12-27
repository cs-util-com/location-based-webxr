/**
 * Why these tests matter: a viewer moves its camera along this line. A line
 * joined across a tracking jump leads it through walls, a metre counted
 * another way puts a point beside the wrong stretch, and a direction turned
 * round shows the person what is behind the walk.
 */
import fc from "fast-check";
import type { Quaternion } from "gps-plus-slam-app-framework/core";
import { lookAtPose } from "gps-plus-slam-app-framework/test-utils/synthetic-qr-walk";
import { describe, expect, it } from "vitest";

import { isWalkedLine } from "../splat-view/splat-package-format.js";
import { TRAINER_DEFAULTS } from "./trainer-defaults.js";
import { walkedLine } from "./walked-line.js";
import { walkedDistances } from "./window-plan.js";

type Triple = [number, number, number];

const AHEAD: Quaternion = [0, 0, 0, 1];
/** A capture a second at each of these places. */
const at = (...places: Triple[]) =>
  places.map((position, i) => ({
    position,
    rotation: AHEAD,
    capturedAt: i * 1000,
  }));
const JUMP = TRAINER_DEFAULTS.jumpSpeedMPerS;
const line = (captures: ReturnType<typeof at>) => walkedLine(captures, JUMP);
const metres = (captures: ReturnType<typeof at>) =>
  line(captures).map((piece) => piece.map((point) => point.atM));

describe("the walked line", () => {
  it("has the first and the last photo, and one about every metre between", () => {
    const steps = Array.from({ length: 13 }, (_, i): Triple => [i * 0.4, 0, 0]);
    expect(metres(at(...steps))).toEqual([[0, 1.2, 2.4, 3.6, 4.8]]);
    expect(metres(at(...steps.slice(0, 12)))).toEqual([
      [0, 1.2, 2.4, 3.6, 4.4],
    ]);
  });

  // Why: the metre goes on counting over the jump, as the stretches' do.
  it("ends a piece at a jump and counts the metres on", () => {
    expect(
      metres(at([0, 0, 0], [1, 0, 0], [2, 0, 0], [2, 0, 40], [3, 0, 40])),
    ).toEqual([
      [0, 1, 2],
      [42, 43],
    ]);
  });

  it("holds for a walk of no photo, of one, and of two in one place", () => {
    expect(line([])).toEqual([]);
    expect(metres(at([4, 1, 2]))).toEqual([[0]]);
    expect(metres(at([4, 1, 2], [4, 1, 2]))).toEqual([[0, 0]]);
  });

  it("says where the camera was and looked, in the recording's own frame", () => {
    const pose = lookAtPose([3.14159, 1.5, -7.0049], [3.14159, 1.5, 0]);
    expect(
      line([
        {
          position: pose.position as Triple,
          rotation: pose.rotation,
          capturedAt: 0,
        },
      ]),
    ).toEqual([[{ atM: 0, position: [3.14, 1.5, -7], look: [0, 0, 1] }]]);
  });

  // Why: the recording is not checked for unit rotations, and a reader calls
  // a line damaged whose directions are too long or too short.
  it.each([0.5, 1.3, 0])(
    "has directions of length 1 for a rotation scaled by %d",
    (by) => {
      const half = Math.SQRT1_2 * by;
      const captures = at([0, 0, 0]).map((c) => ({
        ...c,
        // A quarter turn to the left, about y.
        rotation: [0, half, 0, half] as Quaternion,
      }));
      const pieces = line(captures);
      expect(isWalkedLine(pieces)).toBe(true);
      const look = pieces[0]?.[0]?.look ?? [];
      expect(look[0]).toBeCloseTo(by === 0 ? 0 : -1, 2);
      expect(look[2]).toBeCloseTo(by === 0 ? -1 : 0, 2);
    },
  );

  it("is made of the walk's own photos, close together, for any walk (property)", () => {
    const step = fc.record({
      by: fc.double({ min: 0, max: 2.5, noNaN: true }),
      heading: fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
      jump: fc.integer({ min: 0, max: 20 }).map((n) => n === 0),
    });
    fc.assert(
      fc.property(fc.array(step, { maxLength: 80, size: "max" }), (steps) => {
        let x = 0;
        let z = 0;
        const captures = at(
          ...steps.map(({ by, heading, jump }): Triple => {
            const length = jump ? 50 : by;
            x += length * Math.cos(heading);
            z += length * Math.sin(heading);
            return [x, 1.5, z];
          }),
        );
        const pieces = line(captures);
        expect(isWalkedLine(pieces)).toBe(true);
        const jumps = steps.slice(1).filter((s) => s.jump).length;
        expect(pieces).toHaveLength(steps.length === 0 ? 0 : jumps + 1);
        const walked = walkedDistances(captures);
        let next = 0;
        for (const piece of pieces) {
          piece.forEach((point, k) => {
            // One of the photos, in the walk's order, to the rounding.
            next = captures.findIndex(
              ({ position }, i) =>
                i >= next &&
                Math.abs((walked[i] ?? NaN) - point.atM) <= 0.0051 &&
                position.every(
                  (v, axis) =>
                    Math.abs(v - (point.position[axis] ?? NaN)) <= 0.0051,
                ),
            );
            expect(next).toBeGreaterThanOrEqual(0);
            // A step is at most 2.5 m, so no gap is longer than 1 + 2.5.
            const before = piece[k - 1] ?? point;
            expect(point.atM - before.atM).toBeLessThanOrEqual(3.52);
          });
        }
      }),
    );
  });
});
