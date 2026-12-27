/**
 * Why these properties matter: the line comes out of a picked file. Whatever
 * it holds, a camera pose that is not finite is a black picture without a
 * word, and a pose that leaps between two near places is a view that jerks.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { WalkedLine } from "../splat-view/splat-package-format.js";
import { paceAt, poseAt, walkPath } from "./walk-path.js";

const coordinate = fc.double({ min: -50, max: 50, noNaN: true });
const pointArb = fc.record({
  step: fc.double({ min: 0, max: 3, noNaN: true }),
  position: fc.tuple(coordinate, coordinate, coordinate),
  yaw: fc.double({ min: -4, max: 4, noNaN: true }),
  pitch: fc.double({ min: -1.57, max: 1.57, noNaN: true }),
});
/** Lines of one to three pieces, metres running forward. */
const lineArb = fc
  .array(fc.array(pointArb, { minLength: 1, maxLength: 12 }), {
    minLength: 1,
    maxLength: 3,
  })
  .map((pieces): WalkedLine => {
    let atM = 0;
    return pieces.map((piece) => {
      atM += 5;
      return piece.map(({ step, position, yaw, pitch }) => {
        atM += step;
        const flat = Math.cos(pitch);
        return {
          atM,
          position,
          look: [
            -Math.sin(yaw) * flat,
            Math.sin(pitch),
            -Math.cos(yaw) * flat,
          ] as const,
        };
      });
    });
  });
const metreArb = fc.double({ min: -10, max: 130, noNaN: true });

describe("the camera's way, for any line", () => {
  it("is finite everywhere, and inside the box of its piece's points", () => {
    fc.assert(
      fc.property(lineArb, metreArb, (line, m) => {
        const path = walkPath(line);
        if (path === null) throw new Error("a good line was refused");
        const { position, yaw, pitch } = poseAt(path, m);
        expect([...position, yaw, pitch].every(Number.isFinite)).toBe(true);
        expect(Math.abs(pitch)).toBeLessThan(Math.PI / 2);
        const holds = line.some((piece) =>
          position.every((v, k) => {
            const all = piece.map((p) => p.position[k] ?? NaN);
            return v >= Math.min(...all) - 1e-6 && v <= Math.max(...all) + 1e-6;
          }),
        );
        expect(holds).toBe(true);
        const pace = paceAt(path, m);
        expect(pace).toBeGreaterThan(0.3);
        expect(pace).toBeLessThanOrEqual(1.2);
      }),
    );
  });

  // Why: photos lie at least a metre apart, so a step of 1 mm may move the
  // camera by a small share of the way between two of them, never by a leap.
  it("does not leap between two near places of a piece", () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(coordinate, coordinate, coordinate), {
          minLength: 2,
          maxLength: 12,
        }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (places, share) => {
          const line: WalkedLine = [
            places.map((position, atM) => ({
              atM,
              position,
              look: [0, 0, -1] as const,
            })),
          ];
          const path = walkPath(line);
          if (path === null) throw new Error("a good line was refused");
          const m = share * (places.length - 1.001);
          const [a, b] = [poseAt(path, m), poseAt(path, m + 0.001)];
          // The points are at most 174 m apart, for one metre walked.
          expect(
            Math.hypot(...a.position.map((v, k) => v - (b.position[k] ?? 0))),
          ).toBeLessThan(0.7);
        },
      ),
    );
  });
});
