/**
 * Why these tests matter: this is what the eye feels. A camera that rushes or
 * never arrives makes a person dizzy or lost, and no error is thrown for it.
 */
import { describe, expect, it } from "vitest";

import { seenIn } from "../test-support/splat-viewer-camera.js";
import { eased, outsideView } from "./camera-ease.js";

const GLIDE = { calm: false, dragged: false };

describe("following the person", () => {
  it("arrives, and then stands still", () => {
    let at = 0;
    for (let i = 0; i < 240; i++) at = eased(at, 3, 1 / 60, GLIDE);
    expect(at).toBe(3);
  });

  it("never runs, but keeps up with a dragged slider", () => {
    expect(eased(0, 80, 0.1, GLIDE)).toBeCloseTo(0.5, 6);
    expect(eased(0, 80, 0.1, { ...GLIDE, dragged: true })).toBeGreaterThan(30);
  });

  it("does not glide with reduced motion", () => {
    expect(eased(0, 80, 0.016, { ...GLIDE, calm: true })).toBe(80);
  });
});

// Why: a file without a line shows nothing else. A stretch that is cut off, or
// lies under the controls, looks like a file that is broken.
it("shows all of a stretch from outside, above the controls", () => {
  const view = outsideView({ min: [10, 0, -30], max: [16, 4, 0] }, Math.PI / 3);
  expect(view.position[1]).toBeGreaterThan(4);
  for (const x of [10, 16]) {
    for (const y of [0, 4]) {
      for (const z of [-30, 0]) {
        const at = seenIn(view, [x, y, z]);
        expect(Math.abs(at?.x ?? 9)).toBeLessThanOrEqual(1.001);
        expect(Math.abs(at?.y ?? 9)).toBeLessThanOrEqual(1.001);
      }
    }
  }
  const middle = seenIn(view, [13, 2, -15]);
  expect(middle?.x).toBeCloseTo(0, 6);
  expect(middle?.y).toBeCloseTo(0.2, 6);
});
