/**
 * Why this test matters: the zoom stops at any height. A share that turns
 * back on its way makes clouds come and go under a steady zoom, and one that
 * jumps makes them pop in or out between two turns of the wheel.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { cloudCoverShareAt, WORLD_CLOUD_VEIL } from "./world-cloud-veil.js";

const { baseM, clearFromM, clearToM, wholeFromM, lowShare } = WORLD_CLOUD_VEIL;
/** One turn of the wheel: `MapControls` moves the camera by this factor. */
const ZOOM_STEP = 1 / 0.95;
/** And beyond 4 km from the place, where the trial doubles the zoom speed. */
const FAR_ZOOM_STEP = ZOOM_STEP ** 2;
/** 1 m to 100 000 km, as often near the ground as far out. */
const anywhereM = fc
  .double({ min: 0, max: 8, noNaN: true })
  .map((power) => 10 ** power);
const between = (from: number, to: number) =>
  fc
    .double({ min: 0, max: 1, noNaN: true })
    .map((t) => from * (to / from) ** t);
const ROUNDING = 1e-9;

describe("the clouds' cover share at any height", () => {
  it("stays between the low share and 1", () => {
    fc.assert(
      fc.property(anywhereM, (m) => {
        const share = cloudCoverShareAt(m);
        expect(share).toBeGreaterThanOrEqual(lowShare - ROUNDING);
        expect(share).toBeLessThanOrEqual(1);
      }),
    );
  });

  it("only falls through the deck and only rises above it", () => {
    fc.assert(
      fc.property(between(1, clearToM), between(1, clearToM), (a, b) => {
        expect(cloudCoverShareAt(Math.max(a, b))).toBeLessThanOrEqual(
          cloudCoverShareAt(Math.min(a, b)) + ROUNDING,
        );
      }),
    );
    fc.assert(
      fc.property(
        between(clearFromM, 1e8),
        between(clearFromM, 1e8),
        (a, b) => {
          expect(cloudCoverShareAt(Math.max(a, b))).toBeGreaterThanOrEqual(
            cloudCoverShareAt(Math.min(a, b)) - ROUNDING,
          );
        },
      ),
    );
  });

  // Passing the deck is quick, so its bound is wider than the one above it,
  // where the clouds that come back are in full view.
  it.each([
    { name: "near", factor: ZOOM_STEP, anywhere: 0.25, above: 0.06 },
    { name: "far", factor: FAR_ZOOM_STEP, anywhere: 0.47, above: 0.11 },
  ])(
    "changes little from one zoom step to the next ($name)",
    ({ factor, anywhere, above }) => {
      const change = (m: number) =>
        Math.abs(cloudCoverShareAt(m * factor) - cloudCoverShareAt(m));
      fc.assert(
        fc.property(fc.oneof(anywhereM, between(baseM / 2, clearToM)), (m) => {
          expect(change(m)).toBeLessThan(anywhere);
        }),
      );
      fc.assert(
        fc.property(between(clearFromM, 2 * wholeFromM), (m) => {
          expect(change(m)).toBeLessThan(above);
        }),
      );
    },
  );

  it("has no jump at any height, the law's own ends included", () => {
    const ends = fc.constantFrom(baseM, clearFromM, clearToM, wholeFromM);
    fc.assert(
      fc.property(fc.oneof(anywhereM, ends), (m) => {
        const step = cloudCoverShareAt(m + 0.01) - cloudCoverShareAt(m - 0.01);
        expect(Math.abs(step)).toBeLessThan(1e-4);
      }),
    );
  });
});
