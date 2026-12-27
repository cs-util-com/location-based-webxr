/**
 * Why these tests matter: a hat or a raised hand that leaves the screen looks
 * like a fault of the character. The distance must hold for a tall and for a
 * wide figure on a narrow phone, and for every way round the stage.
 */
import fc from "fast-check";
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { placeCamera, walkedRound } from "./framing";

const between = (min: number, max: number) =>
  fc.double({ min, max, noNaN: true });

describe("the camera", () => {
  it("sees every figure whole, wherever it stands and from every side", () => {
    fc.assert(
      fc.property(
        fc.record({
          tallM: between(0.5, 3),
          halfWideM: between(0.1, 2),
          spots: fc.array(fc.record({ x: between(-1, 1), z: between(-1, 1) }), {
            minLength: 1,
            maxLength: 4,
          }),
        }),
        between(0.4, 2.5),
        between(-10, 10),
        between(0, 0.6),
        (extent, aspect, yaw, pitch) => {
          const camera = new PerspectiveCamera(30, aspect, 0.1, 200);
          placeCamera(camera, extent, { yaw, pitch });
          camera.updateMatrixWorld();
          for (const { x, z } of extent.spots) {
            const feet = new Vector3(x, 0, z);
            // The picture stands square to the camera.
            const toCamera = camera.position.clone().sub(feet);
            const turn = Math.atan2(toCamera.x, toCamera.z);
            for (const side of [-1, 1]) {
              for (const y of [0, extent.tallM]) {
                const corner = new Vector3(side * extent.halfWideM, y, 0)
                  .applyAxisAngle(new Vector3(0, 1, 0), turn)
                  .add(feet)
                  .project(camera);
                expect(Math.abs(corner.x)).toBeLessThan(1);
                expect(Math.abs(corner.y)).toBeLessThan(1);
              }
            }
          }
        },
      ),
      { numRuns: 500 },
    );
  });
});

describe("walking round the stage", () => {
  // Why this test matters: from below the floor the ring hides the feet, and
  // from straight above a flat figure is not seen at all.
  it("goes with the finger, all the way round, but not up or down for ever", () => {
    const start = { yaw: 0, pitch: 0.2 };
    expect(walkedRound(start, { x: 360, y: 0 }, 360).yaw).toBeCloseTo(-Math.PI);
    expect(walkedRound(start, { x: 0, y: 9999 }, 360).pitch).toBeLessThan(0.7);
    expect(walkedRound(start, { x: 0, y: -9999 }, 360).pitch).toBeGreaterThan(
      0,
    );
  });
});
