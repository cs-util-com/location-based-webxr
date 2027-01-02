import fc from "fast-check";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  createSmallShadows,
  instancesAsShadows,
  setShadowSource,
} from "./small-shadows.js";

/**
 * WHY THIS MATTERS. The square lies along the sun, which goes round the sky:
 * a caster cut by a wrong axis is missed at some hours only. Whatever the sun
 * and the place, what stands in the map is taken, and what is far off is not.
 */
describe("the square of the shadow map", () => {
  it("takes what stands in the map, at any hour, and nothing far off", () => {
    const place = fc.double({ min: -2000, max: 2000, noNaN: true });
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 360, noNaN: true }),
        fc.double({ min: 2, max: 90, noNaN: true }),
        fc.constantFrom(120, 240, 600),
        place,
        place,
        fc.array(fc.tuple(place, place), { minLength: 1, maxLength: 20 }),
        (azimuth, elevation, halfWidthM, cx, cz, feet) => {
          const light = new THREE.DirectionalLight();
          light.target.position.set(cx, 0, cz);
          const [a, e] = [azimuth, elevation].map(THREE.MathUtils.degToRad);
          light.position
            .set(
              Math.cos(e!) * Math.cos(a!),
              Math.sin(e!),
              Math.cos(e!) * Math.sin(a!),
            )
            .multiplyScalar(500)
            .add(light.target.position);
          light.shadow.camera.right = halfWidthM;
          const mesh = new THREE.InstancedMesh(
            new THREE.BoxGeometry(),
            new THREE.MeshBasicMaterial(),
            feet.length,
          );
          feet.forEach(([x, z], i) => {
            mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, z));
          });
          setShadowSource(mesh, instancesAsShadows(mesh, Infinity));
          const small = createSmallShadows(light);
          small.pack(mesh);

          const away = feet.map(([x, z]) => Math.hypot(x - cx, z - cz));
          const inside = away.filter((m) => m <= halfWidthM - 0.01).length;
          const near = away.filter((m) => m <= halfWidthM * 2.5).length;
          expect(small.packed.casters).toBeGreaterThanOrEqual(inside);
          expect(small.packed.casters).toBeLessThanOrEqual(near);
          small.dispose();
        },
      ),
    );
  });
});
