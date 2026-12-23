/**
 * Why these properties matter: this is what the eye feels. A camera that
 * swings back and forth, turns the long way round or cuts off what a person
 * looks at makes them dizzy or lost, and no error is thrown for any of it.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { seenIn } from "../test-support/splat-viewer-camera.js";
import { type Eased, eased, isThere, outsideView } from "./camera-ease.js";
import { turnBetween } from "./walk-path.js";

const LEVEL: Eased = { atM: 0, yaw: 0, pitch: 0, side: 0, lift: 0, near: 1 };
const GLIDE = { calm: false, dragged: false };
const angle = fc.double({ min: -Math.PI, max: Math.PI, noNaN: true });
const seconds = fc.double({ min: 0.001, max: 5, noNaN: true });

describe("following the person", () => {
  // Why: a slow phone draws a frame every quarter of a second, and a step
  // that overshoots there swings back and forth.
  it("never overshoots, however long a frame takes", () => {
    const part = fc.double({ min: -3, max: 3, noNaN: true });
    fc.assert(
      fc.property(part, part, seconds, (from, to, dt) => {
        const at = eased(
          { ...LEVEL, pitch: from, atM: from },
          { ...LEVEL, pitch: to, atM: to },
          dt,
          GLIDE,
        );
        for (const v of [at.pitch, at.atM]) {
          expect(v).toBeGreaterThanOrEqual(Math.min(from, to));
          expect(v).toBeLessThanOrEqual(Math.max(from, to));
        }
      }),
    );
  });

  // Why: a turn is the same after a whole round, so what must shrink is the
  // way that is left, the short way round, and it must never change sides.
  it("turns the short way and never past the goal, and gets there", () => {
    fc.assert(
      fc.property(angle, angle, seconds, (from, to, dt) => {
        const wanted = { ...LEVEL, yaw: to };
        let at = eased({ ...LEVEL, yaw: from }, wanted, dt, GLIDE);
        const [way, left] = [turnBetween(from, to), turnBetween(at.yaw, to)];
        expect(Math.abs(left)).toBeLessThanOrEqual(Math.abs(way));
        expect(left * way).toBeGreaterThanOrEqual(0);
        for (let i = 0; i < 2000 && !isThere(at, wanted); i++) {
          at = eased(at, wanted, dt, GLIDE);
        }
        expect(at).toEqual(wanted);
      }),
    );
  });
});

describe("a stretch from outside", () => {
  const BOX = { min: [10, 0, -30], max: [16, 4, 0] } as const;

  it("is all in the picture, from every side and never from below", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -4, max: 4, noNaN: true }),
        fc.double({ min: -0.75, max: 0.75, noNaN: true }),
        (yaw, pitch) => {
          const view = outsideView(BOX, { yaw, pitch, near: 1 }, Math.PI / 3);
          expect(view.position[1]).toBeGreaterThan(-4);
          for (const x of [10, 16]) {
            for (const y of [0, 4]) {
              for (const z of [-30, 0]) {
                const at = seenIn(view, [x, y, z]);
                expect(Math.abs(at?.x ?? 9)).toBeLessThanOrEqual(1.001);
                expect(Math.abs(at?.y ?? 9)).toBeLessThanOrEqual(1.001);
              }
            }
          }
          // In the middle from left to right, above it from top to bottom:
          // the controls lie over the lower part.
          const middle = seenIn(view, [13, 2, -15]);
          expect(middle?.x).toBeCloseTo(0, 6);
          expect(middle?.y).toBeCloseTo(0.2, 6);
        },
      ),
    );
  });
});
