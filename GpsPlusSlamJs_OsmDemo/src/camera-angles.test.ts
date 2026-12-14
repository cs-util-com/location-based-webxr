/**
 * `camera-angles.ts`: the camera's heading, tilt and distance as an offset
 * from its orbit target, and the hands-off orbit's angle over time.
 *
 * Why these tests matter: a link that names a heading and a tilt is how a
 * phone measurement pins its view, so the angle the link says must be the
 * angle the camera takes. The scene is X east, Y up, Z south, and the
 * heading is where the camera LOOKS, so the camera sits on the opposite side
 * of its target: a sign slip here turns a view to the north into one to the
 * south, and nothing else in the app would notice. The boot pose (140, 110,
 * 140) is the anchor every other expectation is checked against. The orbit
 * must end exactly where it began, so a sample's last frame shows the view
 * the link named.
 *
 * @see camera-angles.ts.md
 */

import { describe, expect, it } from "vitest";
import fc from "fast-check";

import {
  cameraAnglesOf,
  cameraOffsetFor,
  ORBIT_DEG_PER_S,
  orbitYawDeg,
} from "./camera-angles.js";

describe("cameraOffsetFor", () => {
  it("puts a camera looking north south of its target, above it", () => {
    const offset = cameraOffsetFor(0, 45, 100);
    expect(offset.x).toBeCloseTo(0, 9);
    expect(offset.y).toBeCloseTo(100 * Math.SQRT1_2, 9);
    // Z points south, so a camera south of its target has a positive z.
    expect(offset.z).toBeCloseTo(100 * Math.SQRT1_2, 9);
  });

  it("puts a camera looking east west of its target", () => {
    const offset = cameraOffsetFor(90, 30, 200);
    expect(offset.x).toBeCloseTo(-200 * Math.cos(Math.PI / 6), 9);
    expect(offset.y).toBeCloseTo(100, 9);
    expect(offset.z).toBeCloseTo(0, 9);
  });

  it("reproduces the boot pose from its heading and tilt", () => {
    const boot = cameraAnglesOf({ x: 140, y: 110, z: 140 });
    expect(boot.yawDeg).toBeCloseTo(315, 9);
    expect(boot.pitchDeg).toBeCloseTo(29.06, 2);
    const offset = cameraOffsetFor(boot.yawDeg, boot.pitchDeg, boot.distanceM);
    expect(offset.x).toBeCloseTo(140, 9);
    expect(offset.y).toBeCloseTo(110, 9);
    expect(offset.z).toBeCloseTo(140, 9);
  });
});

describe("cameraAnglesOf", () => {
  it("normalises the heading into [0, 360)", () => {
    // A camera east of its target looks west.
    expect(cameraAnglesOf({ x: 10, y: 10, z: 0 }).yawDeg).toBeCloseTo(270, 9);
    // Straight south of its target, it looks north: 0, never 360.
    expect(cameraAnglesOf({ x: -0, y: 10, z: 10 }).yawDeg).toBe(0);
  });

  it("round-trips any heading, tilt and distance the links accept", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 359.999, noNaN: true }),
        fc.double({ min: 5, max: 89, noNaN: true }),
        fc.double({ min: 1, max: 4800, noNaN: true }),
        (yawDeg, pitchDeg, distanceM) => {
          const back = cameraAnglesOf(
            cameraOffsetFor(yawDeg, pitchDeg, distanceM),
          );
          // Compared as directions, so 359.9999 and 0 count as equal.
          const dYaw = ((back.yawDeg - yawDeg + 540) % 360) - 180;
          expect(Math.abs(dYaw)).toBeLessThan(1e-6);
          expect(back.pitchDeg).toBeCloseTo(pitchDeg, 6);
          expect(back.distanceM).toBeCloseTo(distanceM, 6);
        },
      ),
    );
  });
});

describe("orbitYawDeg", () => {
  it("turns at a fixed rate, a full turn a minute", () => {
    expect(ORBIT_DEG_PER_S).toBe(6);
    expect(orbitYawDeg(0, 30_000)).toBe(0);
    expect(orbitYawDeg(1_000, 30_000)).toBeCloseTo(6, 9);
    expect(orbitYawDeg(15_000, 30_000)).toBeCloseTo(90, 9);
    // Past a full turn it wraps, so the angle stays in [0, 360).
    expect(orbitYawDeg(61_000, 120_000)).toBeCloseTo(6, 9);
  });

  it("ends where it began, and is still before it starts", () => {
    expect(orbitYawDeg(30_000, 30_000)).toBe(0);
    expect(orbitYawDeg(45_000, 30_000)).toBe(0);
    expect(orbitYawDeg(-5, 30_000)).toBe(0);
  });

  it("stays in [0, 360) for any time and any accepted duration", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -1e6, max: 1e7, noNaN: true }),
        fc.double({ min: 5_000, max: 600_000, noNaN: true }),
        (elapsedMs, durationMs) => {
          const yaw = orbitYawDeg(elapsedMs, durationMs);
          expect(yaw).toBeGreaterThanOrEqual(0);
          expect(yaw).toBeLessThan(360);
          // From the end on it is back at the start.
          expect(elapsedMs < durationMs || yaw === 0).toBe(true);
        },
      ),
    );
  });
});
