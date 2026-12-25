/**
 * Why this property matters: a walk can go anywhere and a window can have any
 * shape. The view from above must hold all of it, else a person takes a part
 * for the whole.
 */
import fc from "fast-check";
import type { Vector3 } from "gps-plus-slam-app-framework/core";
import { PerspectiveCamera, Vector3 as Vector } from "three";
import { expect, it } from "vitest";

import { viewFromAbove } from "./view-from-above.js";

const share = fc.double({ min: -1, max: 1, noNaN: true });

it("holds every point of any walk, in a window of any shape", () => {
  fc.assert(
    fc.property(
      fc.array(fc.tuple(share, share, share), { minLength: 1, maxLength: 30 }),
      fc.double({ min: 0, max: 4, noNaN: true }),
      fc.double({ min: 0.3, max: 4, noNaN: true }),
      fc.constantFrom(-0.15, -0.3),
      (places, tens, aspect, floor) => {
        // From 1 m to 10 km, up and down by a tenth of it.
        const size = 10 ** tens;
        const points = places.map(([x, y, z]): Vector3 => [
          x * size,
          (y * size) / 10,
          z * size,
        ]);
        const fov = aspect < 1 ? 72 : 56;
        const { pose, seesM } = viewFromAbove(points, { fov, aspect, floor });
        const eye = new PerspectiveCamera(fov, aspect, 0.05, seesM);
        eye.position.set(...pose.position);
        eye.rotation.set(pose.pitch, pose.yaw, 0, "YXZ");
        eye.updateMatrixWorld();
        for (const point of points) {
          const v = new Vector(...point).project(eye);
          expect(Math.abs(v.x)).toBeLessThan(0.8001);
          expect(v.y).toBeGreaterThan(floor - 0.0001);
          expect(v.y).toBeLessThan(0.7201);
          expect(v.z).toBeLessThanOrEqual(1);
        }
      },
    ),
  );
});
