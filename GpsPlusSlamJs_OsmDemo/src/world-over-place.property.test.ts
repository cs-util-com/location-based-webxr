/**
 * Why these tests matter: the zoom stops at any distance and the view has any
 * tilt. A share that turns back rocks the Earth under a steady zoom, and a
 * turn that is not about the place moves it out of the picture's middle.
 */
import fc from "fast-check";
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { createOverPlace, overPlaceShare } from "./world-over-place.js";

/** 1 m to 100 000 km, as often near the ground as far out. An integer:
 *  `fc.double` draws nearly every power close to 0. */
const anywhereM = fc
  .integer({ min: 0, max: 8000 })
  .map((power) => 10 ** (power / 1000));

describe("the way out over the place, from anywhere", () => {
  // Every step and no random pairs: those seldom meet the short way on which
  // the share changes, and a share that turned back there passed.
  it("has a share from 0 to 1 that only grows", () => {
    let near = overPlaceShare(1);
    expect(near).toBe(0);
    for (let power = 1; power <= 8000; power += 1) {
      const far = overPlaceShare(10 ** (power / 1000));
      expect(far).toBeGreaterThanOrEqual(near);
      near = far;
    }
    expect(near).toBe(1);
  });

  it("takes that share of the tilt, and keeps distance and place", () => {
    const degrees = (min: number, max: number) =>
      fc
        .double({ min, max, noNaN: true })
        .map((degree) => (degree * Math.PI) / 180);
    fc.assert(
      fc.property(
        anywhereM,
        degrees(1, 85),
        degrees(0, 360),
        (m, tilt, yaw) => {
          const target = new Vector3(120, 0, -40);
          const camera = new PerspectiveCamera();
          camera.position.setFromSphericalCoords(m, tilt, yaw).add(target);
          camera.lookAt(target);
          createOverPlace().turn(camera.position, camera.quaternion, target);
          const offset = camera.position.clone().sub(target);
          expect(offset.length() / m).toBeCloseTo(1, 6);
          expect(offset.angleTo(new Vector3(0, 1, 0))).toBeCloseTo(
            tilt * (1 - overPlaceShare(m)),
            4,
          );
          const looks = new Vector3(0, 0, 1).applyQuaternion(camera.quaternion);
          expect(looks.distanceTo(offset.normalize())).toBeLessThan(1e-4);
        },
      ),
    );
  });
});
