/**
 * Why these tests matter: the zoom stops at any distance and the view has any
 * tilt. A share that turns back rocks the Earth under a steady zoom, and a
 * turn that is not about the place moves it out of the picture's middle.
 */
import fc from "fast-check";
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { createOverPlace, overPlaceShare } from "./world-over-place.js";

/** 1 m to 100 000 km, as often near the ground as far out. */
const anywhereM = fc
  .double({ min: 0, max: 8, noNaN: true })
  .map((power) => 10 ** power);

describe("the way out over the place, from anywhere", () => {
  it("has a share from 0 to 1 that only grows", () => {
    fc.assert(
      fc.property(anywhereM, anywhereM, (a, b) => {
        const near = overPlaceShare(Math.min(a, b));
        const far = overPlaceShare(Math.max(a, b));
        expect(near).toBeGreaterThanOrEqual(0);
        expect(far).toBeLessThanOrEqual(1);
        expect(far).toBeGreaterThanOrEqual(near);
      }),
    );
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
