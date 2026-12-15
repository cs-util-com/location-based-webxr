import fc from "fast-check";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  INSTANCE_SIGHT_REPACK_M,
  liftInstanceSight,
  limitInstanceSight,
} from "./instance-sight.js";

/**
 * WHY THESE PROPERTIES MATTER. A user's walk is any sequence of steps, and
 * two promises must hold after each of them: nothing that could be seen is
 * missing (an instance inside the sight less one repack distance is drawn),
 * and nothing is submitted that lies further off than the sight plus one
 * repack distance. Whatever the walk, lifting gives the mesh back as built.
 */

const metres = fc.double({ min: -3000, max: 3000, noNaN: true });
const point = fc.record({ x: metres, z: metres });
const SIGHT_M = 1100;

describe("limitInstanceSight", () => {
  it("draws all that can be seen and nothing far beyond, along any walk", () => {
    fc.assert(
      fc.property(
        fc.array(point, { minLength: 1, maxLength: 40 }),
        fc.array(
          fc.oneof(
            point,
            // Small steps too: the ones that do not repack.
            fc.record({
              x: fc.double({ min: -12, max: 12, noNaN: true }),
              z: fc.double({ min: -12, max: 12, noNaN: true }),
            }),
          ),
          { minLength: 1, maxLength: 8 },
        ),
        (items, walk) => {
          const mesh = new THREE.InstancedMesh(
            new THREE.BufferGeometry(),
            new THREE.MeshBasicMaterial(),
            items.length,
          );
          items.forEach(({ x, z }, i) => {
            // The height carries the identity: two items may share a place.
            mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, i, z));
          });
          const built = [...mesh.instanceMatrix.array];
          for (const eye of walk) {
            limitInstanceSight(mesh, eye, SIGHT_M);
            const drawn = Array.from(
              { length: mesh.count },
              (_, i) => mesh.instanceMatrix.array[i * 16 + 13],
            );
            expect(new Set(drawn).size).toBe(drawn.length);
            const away = items.map(({ x, z }) =>
              Math.hypot(x - eye.x, z - eye.z),
            );
            // 1 m of slack for the matrices' single precision.
            const within = SIGHT_M - INSTANCE_SIGHT_REPACK_M - 1;
            const beyond = SIGHT_M + INSTANCE_SIGHT_REPACK_M + 1;
            const missing = items
              .map((_, i) => i)
              .filter((i) => away[i]! < within && !drawn.includes(i));
            const wasted = drawn.filter((i) => away[i!]! > beyond);
            expect(missing).toEqual([]);
            expect(wasted).toEqual([]);
          }
          liftInstanceSight(mesh);
          expect(mesh.count).toBe(items.length);
          expect([...mesh.instanceMatrix.array]).toEqual(built);
        },
      ),
    );
  });
});
