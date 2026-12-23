/**
 * Why these tests matter: the ground is what an item's height is counted
 * from, and the plane a finger drags it over. Taken too high, an item in the
 * air cannot be lowered to the floor; taken from a wall or a chair in front,
 * the ring floats beside the item and a drag goes off to nowhere. A wrong
 * ground never moves an item by itself (that is tested where edits are
 * written), but it makes the item impossible to put where it belongs.
 */
import fc from "fast-check";
import {
  BoxGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Raycaster,
  Vector3,
  Matrix4,
  type Object3D,
} from "three";
import { describe, expect, it } from "vitest";

import type { SurfaceAt } from "../ar-gesture-host.js";
import { AR_GROUND, groundBelow } from "./ar-ground.js";
import { phoneView, type PhoneStand } from "./ar-test-view.js";
import type { ArView } from "./ar-view.js";

/** How far the scanned mesh reaches from the phone (m). */
const MESH_M = 6;
const MAX_LIFT_M = 8;
const RAD = Math.PI / 180;
const paint = new MeshBasicMaterial({ side: DoubleSide });

/** A plane 40 m wide through the origin at `y`, rising to the north by
 *  `slopeDeg`. */
function floor(y = 0, slopeDeg = 0): Mesh {
  const mesh = new Mesh(new PlaneGeometry(40, 40), paint);
  mesh.rotation.x = -Math.PI / 2 + slopeDeg * RAD;
  mesh.position.y = y;
  return mesh;
}
/** A box standing on `y` 0, its middle at (x, z). */
function box(x: number, z: number, w: number, h: number, d: number): Mesh {
  const mesh = new Mesh(new BoxGeometry(w, h, d), paint);
  mesh.position.set(x, h / 2, z);
  return mesh;
}

/** The scanned mesh as the page asks it: the nearest hit under a screen
 *  point, none farther than the mesh reaches. */
function scanned(view: ArView, things: readonly Object3D[]) {
  for (const t of things) t.updateMatrixWorld(true);
  const back = new Matrix4().fromArray(view.viewProjection).invert();
  const eye = new Vector3(view.eye.x, view.eye.y, view.eye.z);
  const count = { asked: 0 };
  const at: SurfaceAt = (ndc) => {
    count.asked += 1;
    if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) return null;
    const far = new Vector3(ndc.x, ndc.y, 0.5).applyMatrix4(back);
    const ray = new Raycaster(eye, far.sub(eye).normalize());
    const [hit] = ray.intersectObjects([...things]);
    if (hit === undefined || hit.distance > MESH_M) return null;
    const normal = hit
      .face!.normal.clone()
      .transformDirection(hit.object.matrixWorld);
    const { x, y, z } = hit.point;
    return { x, y, z, up: normal.y };
  };
  return { at, count };
}

const ground = (
  stand: PhoneStand,
  foot: { x: number; y: number; z: number },
  things: readonly Object3D[],
  last: number | null = null,
) => {
  const view = phoneView(stand);
  const { at, count } = scanned(view, things);
  const y = groundBelow({
    view,
    foot,
    surfaceAt: at,
    last,
    maxLiftM: MAX_LIFT_M,
  });
  return { y, asked: count.asked };
};

/** A phone in a hand, looking at a spot `awayM` to the north. */
const STAND = fc.record({
  eyeM: fc.double({ min: 1.2, max: 1.9, noNaN: true }),
  pitchDeg: fc.double({ min: 15, max: 40, noNaN: true }),
  rollDeg: fc.double({ min: -10, max: 10, noNaN: true }),
});
const between = (min: number, max: number) =>
  fc.double({ min, max, noNaN: true });

/** Whether the ground under the item, at `groundY`, is on the screen and in
 *  the mesh. */
const seen = (
  stand: PhoneStand,
  foot: { x: number; z: number },
  groundY = 0,
): boolean => {
  const view = phoneView(stand);
  const m = new Matrix4().fromArray(view.viewProjection);
  const p = new Vector3(foot.x, groundY, foot.z).applyMatrix4(m);
  const away = Math.hypot(foot.x, view.eye.y - groundY, foot.z);
  return Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95 && away < MESH_M - 0.2;
};

describe("the ground under an item", () => {
  it("is the floor, for an item on it or in the air over it", () => {
    fc.assert(
      fc.property(
        STAND,
        between(-0.6, 0.6),
        between(1.5, 5),
        between(0, 2.5),
        (stand, x, awayM, liftM) => {
          const foot = { x, y: liftM, z: -awayM };
          fc.pre(seen(stand, foot));
          const { y } = ground(stand, foot, [floor()]);
          expect(Math.abs(y)).toBeLessThan(0.02);
        },
      ),
      { numRuns: 300 },
    );
  });

  // Why: a photo taken in the room hangs where the phone was, with a wall
  // behind it as often as not. The first thing seen past it is that wall, at
  // the photo's own height.
  it("is the floor for one in front of a wall, and for one on the wall", () => {
    fc.assert(
      fc.property(
        STAND,
        between(1.8, 4),
        between(0.3, 2),
        fc.constantFrom(0, 0.01, 0.3, 1.5),
        (stand, awayM, liftM, gapM) => {
          const foot = { x: 0, y: liftM, z: -awayM };
          fc.pre(seen(stand, foot));
          const wall = box(0, -awayM - gapM - 0.1, 10, 3, 0.2);
          const { y } = ground(stand, foot, [floor(), wall]);
          expect(Math.abs(y)).toBeLessThan(0.05);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("is the table top for an item on a table or over it", () => {
    fc.assert(
      fc.property(
        STAND,
        between(1.5, 4),
        between(0, 0.6),
        (stand, awayM, liftM) => {
          const foot = { x: 0, y: 0.75 + liftM, z: -awayM };
          fc.pre(seen(stand, foot, 0.75));
          const table = box(0, -awayM, 1.2, 0.75, 0.8);
          const { y } = ground(stand, foot, [floor(), table]);
          expect(Math.abs(y - 0.75)).toBeLessThan(0.03);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("is a slope where the item stands over it", () => {
    fc.assert(
      fc.property(
        STAND,
        between(2, 4),
        between(0, 1.5),
        between(-15, 15),
        (stand, awayM, liftM, slopeDeg) => {
          const under = Math.tan(slopeDeg * RAD) * awayM;
          const foot = { x: 0, y: under + liftM, z: -awayM };
          fc.pre(seen(stand, foot, under) && under < stand.eyeM - 0.7);
          const { y } = ground(stand, foot, [floor(0, slopeDeg)]);
          expect(Math.abs(y - under)).toBeLessThan(0.05);
        },
      ),
      {
        numRuns: 300,
        // Falling away from the phone: the seen heights swing from side to side
        // of the ground, so closing in on them alone runs out of questions.
        examples: [
          [
            { eyeM: 1.2, pitchDeg: 15, rollDeg: 0 },
            3.8074961629837825,
            1.000244140624989,
            -14.999999999999975,
          ],
        ],
      },
    );
  });
});

describe("where the mesh says nothing", () => {
  const STANDING = { eyeM: 1.6, pitchDeg: 12 };

  it("is the item's own foot: ten metres away, without a mesh, off the screen", () => {
    const far = { x: 0, y: 0.7, z: -10 };
    expect(ground(STANDING, far, [floor()]).y).toBe(0.7);
    expect(ground(STANDING, { x: 0, y: 0.7, z: -3 }, []).y).toBe(0.7);
    expect(ground(STANDING, { x: 0, y: 0.7, z: 3 }, [floor()]).y).toBe(0.7);
    expect(
      groundBelow({
        view: phoneView(STANDING),
        foot: far,
        surfaceAt: null,
        last: null,
        maxLiftM: MAX_LIFT_M,
      }),
    ).toBe(0.7);
  });

  // Why: ten metres away an item that was just lifted would else stand on a
  // ground of its new height, and could not be let down again.
  it("is the ground it had before, while that is below the item and within reach", () => {
    const lifted = { x: 0, y: 2, z: -10 };
    expect(ground(STANDING, lifted, [], 0.7).y).toBe(0.7);
    expect(ground(STANDING, lifted, [], 2.4).y).toBe(2);
    expect(ground(STANDING, lifted, [], -7).y).toBe(2);
  });

  it("the mesh goes before the ground it had", () => {
    const foot = { x: 0, y: 1, z: -3 };
    expect(
      ground({ eyeM: 1.6, pitchDeg: 25 }, foot, [floor()], 0.6).y,
    ).toBeCloseTo(0, 2);
  });

  // Why: what stands in front of an item is not what the item stands on.
  it("is not a thing that hides the floor under the item", () => {
    fc.assert(
      fc.property(
        STAND,
        between(2.5, 4.5),
        between(0.3, 1),
        (stand, awayM, liftM) => {
          const foot = { x: 0, y: liftM, z: -awayM };
          // Wide, 1 m in front of the item and up to its foot's height.
          const crate = box(0, -awayM + 1, 6, liftM, 0.3);
          const { y } = ground(stand, foot, [floor(), crate]);
          // The floor where it can be seen past it, else the foot: never
          // the crate's top or a place on its side.
          const onFloor = Math.abs(y) < 0.05;
          expect(onFloor || y === liftM).toBe(true);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("is never over the item", () => {
    fc.assert(
      fc.property(
        STAND,
        between(1.5, 5),
        between(-1, 2),
        fc.option(between(-3, 3)),
        (stand, awayM, y, last) => {
          const foot = { x: 0, y, z: -awayM };
          const found = ground(stand, foot, [floor()], last).y;
          expect(found).toBeLessThanOrEqual(y);
          expect(y - found).toBeLessThanOrEqual(MAX_LIFT_M);
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe("the search's own numbers", () => {
  // Why: every question to the mesh is a raycast over all its triangles, and
  // they are all asked in the frame the finger comes down.
  it("asks the mesh a bounded number of times", () => {
    for (const liftM of [0, 0.5, 1.5, 7]) {
      for (const things of [
        [],
        [floor()],
        [floor(), box(0, -3.4, 9, 9, 0.2)],
      ]) {
        const { asked } = ground(
          { eyeM: 1.6, pitchDeg: 20 },
          { x: 0, y: liftM, z: -3 },
          things,
        );
        expect(asked).toBeLessThanOrEqual(AR_GROUND.mostPicks);
      }
    }
  });

  // Why: the verdicts above must not hang on one lucky value.
  it("finds the floor over the whole range of its tolerance and first step", () => {
    const missed: string[] = [];
    for (const nearM of [0.05, 0.1, 0.15, 0.25]) {
      for (const firstStepM of [0.15, 0.3, 0.6]) {
        for (const eyeM of [1.2, 1.6, 1.9]) {
          for (const awayM of [1.8, 3, 4.5]) {
            for (const liftM of [0, 0.4, 1, 1.8]) {
              for (const wallM of [null, 0, 0.5]) {
                const stand = { eyeM, pitchDeg: 25 };
                const foot = { x: 0, y: liftM, z: -awayM };
                if (!seen(stand, foot)) continue;
                const view = phoneView(stand);
                const { at } = scanned(view, [
                  floor(),
                  ...(wallM === null
                    ? []
                    : [box(0, -awayM - wallM - 0.1, 10, 3, 0.2)]),
                ]);
                const y = groundBelow({
                  view,
                  foot,
                  surfaceAt: at,
                  last: null,
                  maxLiftM: MAX_LIFT_M,
                  params: { ...AR_GROUND, nearM, firstStepM },
                });
                if (Math.abs(y) > 0.06) {
                  missed.push(
                    JSON.stringify({
                      nearM,
                      firstStepM,
                      eyeM,
                      awayM,
                      liftM,
                      wallM,
                      y,
                    }),
                  );
                }
              }
            }
          }
        }
      }
    }
    expect(missed).toEqual([]);
  });
});
