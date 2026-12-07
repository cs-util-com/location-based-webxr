/**
 * The mesh cursor's smoothing in time (mesh-cursor smoothing plan
 * 2026-10-15-0944): the owner's phone test of `?mesh=1` - "it could be a
 * little bit smoother: a little bit more lerping".
 *
 * Why these tests matter: the ring is redrawn every XR frame from a raycast
 * against a mesh of noisy depth, so it trembles; smoothing must calm it
 * without making it glide through the air when the cursor crosses onto a
 * different surface (the snap), and must feel the same at 30, 60 and
 * 120 Hz (time constants, never a per-frame factor). A placed pin goes
 * where the ring is, so a smoothed point that is wrong is a pin that is
 * wrong.
 */
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";

import {
  createSurfaceSmoother,
  DEFAULT_SURFACE_SMOOTHING,
  smoothingAlpha,
} from "./surface-smoothing.js";

const UP = new Vector3(0, 1, 0);

function at(x: number, y: number, z: number, normal = UP) {
  return { position: new Vector3(x, y, z), normal: normal.clone() };
}

describe("smoothingAlpha", () => {
  it("is the exact exponential step of a time constant", () => {
    expect(smoothingAlpha(0.1, 0.1)).toBeCloseTo(1 - Math.exp(-1), 12);
    expect(smoothingAlpha(0.2, 0.05)).toBeCloseTo(1 - Math.exp(-0.25), 12);
  });

  it("does not move on a zero or negative gap, and snaps on an unknown one", () => {
    // A clock that runs backward must not push the ring away from its
    // target (the framework's clampedAlpha guards the same).
    expect(smoothingAlpha(0.1, 0)).toBe(0);
    expect(smoothingAlpha(0.1, -0.5)).toBe(0);
    expect(smoothingAlpha(0.1, Number.POSITIVE_INFINITY)).toBe(1);
    expect(smoothingAlpha(0.1, Number.NaN)).toBe(1);
  });

  it("is a full step for a zero time constant (no smoothing)", () => {
    expect(smoothingAlpha(0, 1 / 60)).toBe(1);
  });
});

describe("createSurfaceSmoother", () => {
  it("puts the first point exactly where the surface is", () => {
    const s = createSurfaceSmoother();
    const out = s.update(at(1, 0, 2), 1 / 60, 2);
    expect(out?.position.toArray()).toEqual([1, 0, 2]);
    expect(out?.normal.toArray()).toEqual([0, 1, 0]);
  });

  it("follows a small move part of the way, then converges", () => {
    const s = createSurfaceSmoother({ positionTauS: 0.1, normalTauS: 0.2 });
    s.update(at(0, 0, 0), 1 / 60, 2);
    const first = s.update(at(0.1, 0, 0), 1 / 60, 2)!;
    const alpha = 1 - Math.exp(-1 / 6);
    expect(first.position.x).toBeCloseTo(0.1 * alpha, 12);
    let out = first;
    for (let i = 0; i < 120; i += 1) out = s.update(at(0.1, 0, 0), 1 / 60, 2)!;
    expect(out.position.distanceTo(new Vector3(0.1, 0, 0))).toBeLessThan(1e-5);
  });

  it("turns the normal toward a tilted surface more slowly than it moves", () => {
    const s = createSurfaceSmoother({ positionTauS: 0.1, normalTauS: 0.2 });
    s.update(at(0, 0, 0), 1 / 60, 2);
    const tilted = new Vector3(Math.sin(0.5), Math.cos(0.5), 0);
    const out = s.update(at(0, 0, 0, tilted), 1 / 60, 2)!;
    const angle = out.normal.angleTo(UP);
    expect(angle).toBeCloseTo(0.5 * (1 - Math.exp(-1 / 12)), 9);
    expect(Math.abs(out.normal.length() - 1)).toBeLessThan(1e-12);
  });

  it("turns an exactly opposite normal the whole way, finite and unit at every step", () => {
    // Why: a face seen from behind gives the exactly opposite normal, where
    // the great circle is not unique and the smoother turns about a fixed
    // axis perpendicular to the ring's normal. The ring must still turn by
    // the step's share of 180 degrees, stay a unit vector, and settle on
    // the target; random draws rarely hit this exact pair, so it is pinned
    // here.
    const down = new Vector3(0, -1, 0);
    const s = createSurfaceSmoother({ snapRatio: 1e6 });
    s.update(at(0, 0, 0, UP), 1 / 60, 1);
    const dt = 1 / 60;
    const first = s.update(at(0, 0, 0, down), dt, 1)!;
    const alpha = smoothingAlpha(DEFAULT_SURFACE_SMOOTHING.normalTauS, dt);
    expect(first.normal.angleTo(down)).toBeCloseTo((1 - alpha) * Math.PI, 9);
    let last = first;
    for (let i = 0; i < 300; i += 1) {
      last = s.update(at(0, 0, 0, down), dt, 1)!;
      expect(last.normal.toArray().every(Number.isFinite)).toBe(true);
      expect(Math.abs(last.normal.length() - 1)).toBeLessThan(1e-9);
    }
    expect(last.normal.angleTo(down)).toBeLessThan(1e-3);
  });

  it("turns a nearly opposite normal along the great circle, toward the target", () => {
    // Why: within about 0.01 degrees of opposite (1 + cos below 1e-8),
    // three's `setFromUnitVectors` swaps the great circle for an arbitrary
    // perpendicular axis. A step then left the circle or, when shorter than
    // twice the gap to exactly opposite, turned the ring AWAY from its
    // target, which a property run caught as an angle that grew by 1e-6 rad
    // (the step's own size, far above float error). The angle is measured
    // with atan2, exact near 180 degrees where acos is not.
    const target = new Vector3(0, 0, 1);
    const angleTo = (v: Vector3) =>
      Math.atan2(v.clone().cross(target).length(), v.dot(target));
    for (const gap of [1e-4, 1e-5, 1e-7]) {
      for (const offAxis of [new Vector3(1, 0, 0), new Vector3(0, 1, 0)]) {
        const start = offAxis
          .clone()
          .multiplyScalar(Math.sin(gap))
          .add(new Vector3(0, 0, -Math.cos(gap)));
        // The great circle through start and target lies in the plane of
        // offAxis and z, so the ring keeps a zero component across it.
        const across = new Vector3(0, 0, 1).cross(offAxis);
        for (const dt of [1e-8, 1 / 60]) {
          const s = createSurfaceSmoother({ snapRatio: 1e6 });
          s.update(at(0, 0, 0, start), 1 / 60, 1);
          const out = s.update(at(0, 0, 0, target), dt, 1)!;
          const alpha = smoothingAlpha(
            DEFAULT_SURFACE_SMOOTHING.normalTauS,
            dt,
          );
          const label = `gap ${String(gap)}, dt ${String(dt)}, off ${offAxis.toArray().join(",")}`;
          expect(angleTo(out.normal), label).toBeLessThan(angleTo(start));
          expect(
            Math.abs(angleTo(out.normal) - (1 - alpha) * (Math.PI - gap)),
            label,
          ).toBeLessThan(1e-12);
          expect(Math.abs(out.normal.dot(across)), label).toBeLessThan(1e-12);
        }
      }
    }
  });

  it("turns a normal a hair's breadth from opposite by the step's share, at any frame rate", () => {
    // Why: 1e-162 rad from opposite, the cross product's squared
    // components underflow, so its computed length is off by about 40 %.
    // Divided by that length the turn axis was not a unit vector, the
    // quaternion turned by a smaller angle than asked, and 12 steps
    // ended 0.7 degrees from 24 steps over the same 0.4 s.
    const start = new Vector3(-1, 0, -1.6e-162);
    const target = new Vector3(1, 0, 0);
    const run = (frames: number) => {
      const s = createSurfaceSmoother({ snapRatio: 1e6 });
      s.update(at(0, 0, 0, start), 1 / 60, 1);
      const first = s.update(at(0, 0, 0, target), 0.4 / frames, 1)!;
      let out = first;
      for (let i = 1; i < frames; i += 1) {
        out = s.update(at(0, 0, 0, target), 0.4 / frames, 1)!;
      }
      return { first, out };
    };
    const coarse = run(12);
    const alpha = smoothingAlpha(
      DEFAULT_SURFACE_SMOOTHING.normalTauS,
      0.4 / 12,
    );
    expect(coarse.first.normal.angleTo(target)).toBeCloseTo(
      (1 - alpha) * Math.PI,
      9,
    );
    expect(coarse.out.normal.angleTo(run(24).out.normal)).toBeLessThan(1e-6);
  });

  it("turns about an axis square to the normal when the cross product is float noise", () => {
    // Why: these two normals are opposite to within about 1e-85 rad, so
    // their cross product is rounding noise, and its direction was 2e-4
    // rad off square to the normal. The ring then turned on a cone, not a
    // great circle, so 12 and 24 steps over the same 0.4 s ended 1e-5 rad
    // apart (a near-opposite property draw found it).
    const start = new Vector3(
      -4.4097214584481006e-69,
      0.0002729060158969225,
      -0.9999999627611525,
    );
    const target = new Vector3(
      4.409721458448101e-69,
      -0.0002729060158969225,
      0.9999999627611525,
    );
    const settle = (frames: number) => {
      const s = createSurfaceSmoother({ snapRatio: 1e6 });
      s.update(at(0, 0, 0, start), 1 / 60, 1);
      let out = s.update(at(0, 0, 0, target), 0.4 / frames, 1)!;
      for (let i = 1; i < frames; i += 1) {
        out = s.update(at(0, 0, 0, target), 0.4 / frames, 1)!;
      }
      return out.normal;
    };
    const coarse = settle(12);
    const fine = settle(24);
    const apart = Math.atan2(
      coarse.clone().cross(fine).length(),
      coarse.dot(fine),
    );
    expect(apart).toBeLessThan(1e-9);
  });

  it("snaps when the ring would glide to a different surface", () => {
    // A table edge at 1 m, the floor behind it at 2.5 m: 1.5 m of lag
    // against 0.3 x 2.5 m - the ring jumps instead of floating there.
    const s = createSurfaceSmoother({ snapRatio: 0.3 });
    s.update(at(0, 0.8, -1), 1 / 60, 1);
    const wall = new Vector3(0, 0, 1);
    const out = s.update(at(0, 0, -2.5, wall), 1 / 60, 2.5)!;
    expect(out.position.toArray()).toEqual([0, 0, -2.5]);
    expect(out.normal.toArray()).toEqual([0, 0, 1]);
  });

  it("does not snap on a lag below the ratio", () => {
    const s = createSurfaceSmoother({ snapRatio: 0.3 });
    s.update(at(0, 0, 0), 1 / 60, 2);
    const out = s.update(at(0.5, 0, 0), 1 / 60, 2)!; // 0.5 < 0.6
    expect(out.position.x).toBeGreaterThan(0);
    expect(out.position.x).toBeLessThan(0.5);
  });

  it("continues from the ring after a short hole, and a long gap catches up by itself", () => {
    const s = createSurfaceSmoother({ positionTauS: 0.1 });
    s.update(at(0, 0, 0), 1 / 60, 2);
    const short = s.update(at(0.2, 0, 0), 2 / 60, 2)!;
    expect(short.position.x).toBeLessThan(0.2 * 0.5);
    const long = s.update(at(0.4, 0, 0), 2, 2)!;
    expect(0.4 - long.position.x).toBeLessThan(1e-6);
  });

  it("starts again after reset()", () => {
    const s = createSurfaceSmoother();
    s.update(at(0, 0, 0), 1 / 60, 2);
    s.reset();
    expect(s.update(at(0.3, 0, 0), 1 / 60, 2)?.position.x).toBe(0.3);
  });

  it("treats a non-finite point or a zero normal as no sample", () => {
    const s = createSurfaceSmoother();
    s.update(at(0, 0, 0), 1 / 60, 2);
    expect(s.update(at(Number.NaN, 0, 0), 1 / 60, 2)).toBeNull();
    expect(s.update(at(0, 0, 0, new Vector3(0, 0, 0)), 1 / 60, 2)).toBeNull();
    // ...and the next good sample is a fresh start, not a glide from a
    // point that was never shown.
    expect(s.update(at(0.3, 0, 0), 1 / 60, 2)?.position.x).toBe(0.3);
  });

  it("snaps when the distance to the surface is unknown", () => {
    const s = createSurfaceSmoother();
    s.update(at(0, 0, 0), 1 / 60, 2);
    expect(s.update(at(0.1, 0, 0), 1 / 60, Number.NaN)?.position.x).toBe(0.1);
  });

  it("hands out copies: changing an output does not move the ring", () => {
    const s = createSurfaceSmoother();
    const out = s.update(at(0, 0, 0), 1 / 60, 2)!;
    out.position.set(9, 9, 9);
    out.normal.set(1, 0, 0);
    const next = s.update(at(0, 0, 0), 1 / 60, 2)!;
    expect(next.position.toArray()).toEqual([0, 0, 0]);
    expect(next.normal.toArray()).toEqual([0, 1, 0]);
  });

  it("refuses a negative or non-finite setting", () => {
    expect(() => createSurfaceSmoother({ positionTauS: -1 })).toThrow(
      RangeError,
    );
    expect(() => createSurfaceSmoother({ normalTauS: Number.NaN })).toThrow(
      RangeError,
    );
    expect(() => createSurfaceSmoother({ snapRatio: -0.1 })).toThrow(
      RangeError,
    );
  });

  it("keeps conservative defaults", () => {
    // Why: the owner asked for "a little bit more" - not a ring that trails
    // the phone. Rotation is smoothed more than position (his words).
    expect(DEFAULT_SURFACE_SMOOTHING).toEqual({
      positionTauS: 0.1,
      normalTauS: 0.2,
      snapRatio: 0.3,
    });
  });
});
