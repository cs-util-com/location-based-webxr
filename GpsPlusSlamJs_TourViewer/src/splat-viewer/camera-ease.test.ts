/**
 * Why these tests matter: this is what the eye feels. A camera that swings
 * the long way round, falls below the ground or never arrives makes a person
 * dizzy or lost, and no error is thrown for any of it.
 */
import fc from "fast-check";
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import {
  type Eased,
  eased,
  isThere,
  outsideView,
  walkView,
} from "./camera-ease.js";
import { type PathPose, walkPath } from "./walk-path.js";

const LEVEL: Eased = { atM: 0, yaw: 0, pitch: 0, side: 0, lift: 0, near: 1 };
const GLIDE = { calm: false, dragged: false };

/** Where a point is in the picture: x to the right, y up, each -1 to 1 at
 *  the edges; null behind the camera. */
function seen(pose: PathPose, point: readonly [number, number, number]) {
  const camera = new PerspectiveCamera(60, 1, 0.05, 2000);
  camera.rotation.order = "YXZ";
  camera.position.set(...pose.position);
  camera.rotation.set(pose.pitch, pose.yaw, 0);
  camera.updateMatrixWorld();
  const v = new Vector3(...point).project(camera);
  return v.z > 1 ? null : { x: v.x, y: v.y };
}

describe("following the person", () => {
  it("arrives, and then stands still", () => {
    const wanted = { ...LEVEL, atM: 3, yaw: -1, lift: 1, near: 2 };
    let at = LEVEL;
    for (let i = 0; i < 240; i++) at = eased(at, wanted, 1 / 60, GLIDE);
    expect(at).toEqual(wanted);
    expect(isThere(at, wanted)).toBe(true);
  });

  it("never runs, but keeps up with a dragged dot", () => {
    const wanted = { ...LEVEL, atM: 80 };
    expect(eased(LEVEL, wanted, 0.1, GLIDE).atM).toBeCloseTo(0.5, 6);
    expect(
      eased(LEVEL, wanted, 0.1, { calm: false, dragged: true }).atM,
    ).toBeGreaterThan(30);
  });

  it("does not glide with reduced motion", () => {
    const wanted = { ...LEVEL, atM: 80, yaw: 2 };
    expect(eased(LEVEL, wanted, 0.016, { ...GLIDE, calm: true })).toEqual(
      wanted,
    );
  });

  // Why: a slow phone draws a frame every quarter of a second, and a step
  // that overshoots there swings back and forth.
  it("never overshoots, however long a frame takes", () => {
    const part = fc.double({ min: -3, max: 3, noNaN: true });
    fc.assert(
      fc.property(
        part,
        part,
        fc.double({ min: 0.001, max: 5, noNaN: true }),
        (from, to, dt) => {
          const at = eased(
            { ...LEVEL, yaw: from, atM: from },
            { ...LEVEL, yaw: to, atM: to },
            dt,
            GLIDE,
          );
          for (const v of [at.yaw, at.atM]) {
            expect(v).toBeGreaterThanOrEqual(Math.min(from, to));
            expect(v).toBeLessThanOrEqual(Math.max(from, to));
          }
        },
      ),
    );
  });
});

describe("the view on the walk", () => {
  /** Along -x, looking along it. */
  const path = walkPath([
    [0, 1, 2, 3, 4].map((m) => ({
      atM: m,
      position: [-m, 1.5, 0] as const,
      look: [-1, 0, 0] as const,
    })),
  ])!;
  const noTop = (): PathPose => {
    throw new Error("not risen");
  };

  it("looks along the recorded direction, with right on the right", () => {
    const view = walkView(path, { ...LEVEL, atM: 2 }, noTop);
    expect(seen(view, [-10, 1.5, 0])?.x).toBeCloseTo(0, 6);
    // Going towards -x, north (-z) is on the right.
    expect(seen(view, [-10, 1.5, -2])?.x).toBeGreaterThan(0.1);
    expect(seen(view, [-10, 3, 0])?.y).toBeGreaterThan(0.1);
  });

  it("steps to the right for a positive side, and turns left for a positive yaw", () => {
    const right = walkView(path, { ...LEVEL, atM: 2, side: 0.7 }, noTop);
    expect(right.position[2]).toBeCloseTo(-0.7, 6);
    const left = walkView(path, { ...LEVEL, atM: 2, yaw: 0.3 }, noTop);
    expect(seen(left, [-10, 1.5, 0])?.x).toBeGreaterThan(0.1);
  });

  it("ends in the view from above, turned the short way round", () => {
    const top: PathPose = { position: [0, 30, 0], yaw: -3, pitch: -0.9 };
    const view = (lift: number) =>
      walkView(path, { ...LEVEL, atM: 2, yaw: 1.4, lift }, () => top);
    const up = view(1);
    expect(up.position[1]).toBeCloseTo(30, 6);
    expect(Math.cos(up.yaw - top.yaw)).toBeCloseTo(1, 6);
    // From about 171 degrees left to 172 right is 17 degrees, not 343.
    expect(Math.abs(view(0.5).yaw - view(0).yaw)).toBeLessThan(0.3);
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
                const at = seen(view, [x, y, z]);
                expect(Math.abs(at?.x ?? 9)).toBeLessThanOrEqual(1.001);
                expect(Math.abs(at?.y ?? 9)).toBeLessThanOrEqual(1.001);
              }
            }
          }
          // In the middle from left to right, above it from top to bottom:
          // the controls lie over the lower part.
          const middle = seen(view, [13, 2, -15]);
          expect(middle?.x).toBeCloseTo(0, 6);
          expect(middle?.y).toBeCloseTo(0.2, 6);
        },
      ),
    );
  });

  it("is nearer when somebody comes nearer", () => {
    const far = (near: number) => {
      const { position } = outsideView(BOX, { yaw: 0, pitch: 0, near }, 1);
      return Math.hypot(position[0] - 13, position[1] - 2, position[2] + 15);
    };
    expect(far(2)).toBeCloseTo(far(1) / 2, 6);
  });
});
