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
import {
  AR_GROUND,
  groundAround,
  groundBelow as groundUnderItem,
  heightOn,
} from "./ar-ground.js";
import { phoneView, type PhoneStand } from "./ar-test-view.js";
import { groundUnder, projectToScreen, type ArView } from "./ar-view.js";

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

/** The height alone; `last` was seen, not guessed. */
const groundBelow = ({
  last,
  ...input
}: Omit<Parameters<typeof groundUnderItem>[0], "last"> & {
  readonly last: number | null;
}): number =>
  groundUnderItem({
    ...input,
    last: last === null ? null : { y: last, guessed: false },
  }).y;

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

  /** The highest plane that this eye can drag an item on. */
  const USABLE = 1.6 - AR_GROUND.leastUnderEyeM;

  // Why: these were the item's own foot. For one that hangs near the eye's
  // height a plane at its foot is seen from its edge, and the finger throws
  // the item about (below).
  it("is a plane well under the eye: ten metres away, without a mesh, off the screen", () => {
    const far = { x: 0, y: 1.2, z: -10 };
    expect(ground(STANDING, far, [floor()]).y).toBeCloseTo(USABLE, 9);
    expect(ground(STANDING, { ...far, z: -3 }, []).y).toBeCloseTo(USABLE, 9);
    expect(ground(STANDING, { ...far, z: 3 }, [floor()]).y).toBeCloseTo(
      USABLE,
      9,
    );
    expect(
      groundBelow({
        view: phoneView(STANDING),
        foot: far,
        surfaceAt: null,
        last: null,
        maxLiftM: MAX_LIFT_M,
      }),
    ).toBeCloseTo(USABLE, 9);
  });

  // Why: an item on the floor, or down a slope, is the better witness of
  // where its ground is; and an item can be raised by `maxLiftM` only.
  it("is the item's own foot where that is lower, or too high over such a plane", () => {
    for (const y of [USABLE - 0.01, 0, -4]) {
      expect(ground(STANDING, { x: 0, y, z: -10 }, []).y).toBe(y);
    }
    const high = USABLE + MAX_LIFT_M;
    expect(ground(STANDING, { x: 0, y: high - 0.01, z: -10 }, []).y).toBe(
      USABLE,
    );
    expect(ground(STANDING, { x: 0, y: high + 0.01, z: -10 }, []).y).toBe(
      high + 0.01,
    );
  });

  // Why: a creator who sits or crouches holds the phone lower than one who
  // stands. A plane under the floor makes an item that stands on it trail the
  // finger, and lets it be lowered into the floor, for the whole selection.
  it("is the floor for an item on it from a low phone, and never deep under it", () => {
    for (const awayM of [1.5, 3, 5, 10, 15, 20, 30]) {
      const foot = { x: 0, y: 0, z: -awayM };
      const under = (eyeM: number) =>
        -ground({ eyeM, pitchDeg: 12 }, foot, []).y;
      for (const eyeM of [0.9, 1, 1.2, 1.4, 1.6, 1.8]) {
        expect(under(eyeM), `eye ${String(eyeM)}`).toBeCloseTo(0, 9);
      }
      // From so low a pixel would else be worth 26 cm and more at 10 m.
      expect(under(0.5)).toBeLessThanOrEqual(0.4 + 1e-9);
      expect(under(0.4)).toBeLessThanOrEqual(0.5 + 1e-9);
    }
  });

  /** How far a pixel towards the item's far side moves it (m). */
  const metresPerPx = (
    eyeM: number,
    foot: { x: number; y: number; z: number },
    leastUnderEyeM: number,
  ): number => {
    const view = phoneView({ eyeM, pitchDeg: 5 });
    const y = groundBelow({
      view,
      foot,
      surfaceAt: null,
      last: null,
      maxLiftM: MAX_LIFT_M,
      params: { ...AR_GROUND, leastUnderEyeM },
    });
    const at = projectToScreen(view, { ...foot, y })!;
    const next = groundUnder(view, { x: at.x, y: at.y + 1 }, y, 30);
    return next === null
      ? Number.POSITIVE_INFINITY
      : Math.hypot(next.x - foot.x, next.z - foot.z);
  };

  // Why: a photo hangs where the phone was held, at eye height. On a plane
  // through it a pixel was a metre and more, and over the eye the ground was
  // out of the finger's reach altogether.
  it("moves an item by centimetres per pixel, at whatever height it hangs", () => {
    fc.assert(
      fc.property(
        between(0.4, 1.9),
        between(1.5, 10),
        between(-1, 4),
        (eyeM, awayM, y) => {
          const foot = { x: 0, y, z: -awayM };
          expect(
            metresPerPx(eyeM, foot, AR_GROUND.leastUnderEyeM),
          ).toBeLessThan(0.15);
        },
      ),
      { numRuns: 300 },
    );
  });

  // Why: 0.9 is the least that does. Any more would put the plane deeper
  // under the floor for a low phone (above) and gain nothing that is needed.
  it("needs the plane 0.9 m under the eye for that, up to ten metres away", () => {
    const worst = (leastUnderEyeM: number, awayM: number) =>
      Math.max(
        ...[0.4, 1, 1.3, 1.6, 1.9].flatMap((eyeM) =>
          [-0.1, 0, 0.1, 1].map((over) =>
            metresPerPx(
              eyeM,
              { x: 0, y: eyeM + over, z: -awayM },
              leastUnderEyeM,
            ),
          ),
        ),
      );
    for (const h of [0.9, 1, 1.1, 1.3]) {
      expect(worst(h, 10), String(h)).toBeLessThan(0.15);
    }
    expect(worst(0.8, 10)).toBeGreaterThan(0.15);
    expect(worst(0.1, 10)).toBeGreaterThan(1);
    // Farther away no plane near the floor keeps to it.
    expect(worst(AR_GROUND.leastUnderEyeM, 15)).toBeGreaterThan(0.3);
    expect(worst(1.8, 20)).toBeGreaterThan(0.25);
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
          // The floor where it can be seen past it, else as without a mesh:
          // never the crate's top or a place on its side.
          const onFloor = Math.abs(y) < 0.05;
          const unseen = Math.min(liftM, stand.eyeM - AR_GROUND.leastUnderEyeM);
          expect(onFloor || Math.abs(y - unseen) < 1e-9).toBe(true);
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

// Why: an item whose pose is its middle stands on the floor with its lower edge.
// Counted from the pose, it could be let down to its middle before the ground
// held it.
describe("the ground under an item that reaches below its pose", () => {
  const STANDING = { eyeM: 1.6, pitchDeg: 25 };
  const under = (
    y: number,
    things: readonly Object3D[],
    last: { y: number; guessed: boolean } | null = null,
  ) => {
    const view = phoneView(STANDING);
    return groundUnderItem({
      ...{ view, foot: { x: 0, y, z: -3 }, edgeM: -0.4, last },
      ...{ surfaceAt: scanned(view, things).at, maxLiftM: MAX_LIFT_M },
    });
  };

  it("is its lower edge where that stands on the mesh or nothing shows any", () => {
    const { y } = under(0.4 - 0.05, [floor()]);
    expect(y).toBeCloseTo(-0.05, 9);
    expect(under(0.4, []).y).toBeCloseTo(0, 9);
  });

  it("is the mesh where the item hangs over it", () => {
    expect(under(1.2, [floor()]).y).toBeCloseTo(0, 2);
  });

  // Why: a mesh lies up to a few decimetres too high. An item that only stands
  // on the real floor would be cut by it at the next touch of its height.
  it("is never over its lower edge, however high the mesh lies", () => {
    for (const y of [0.35, 0.24, 0.2, 0.1]) {
      expect(under(y, [floor()]).y).toBeCloseTo(y - 0.4, 9);
    }
  });

  // Why: the reach counts from the lower edge. Counted from the pose, the floor
  // 40 cm under a tall drawing was not found, and the item cut over it.
  it("is found under an item that reaches far below its pose", () => {
    const view = phoneView(STANDING);
    const { y } = groundUnderItem({
      ...{ view, foot: { x: 0, y: 1.4, z: -3 }, edgeM: -1, last: null },
      ...{ surfaceAt: scanned(view, [floor()]).at, maxLiftM: 1 },
    });
    expect(y).toBeCloseTo(0, 2);
  });

  // Why: what no mesh showed is no ground to push an item into: on a wall, a
  // bench or in the air the visitor would see it cut there.
  it("is told as a guess where no mesh showed it, and stays one", () => {
    expect(under(1.5, [])).toEqual({ y: 1.6 - 0.9, guessed: true });
    for (const y of [1, 0.7, 0.4, -2]) {
      expect(under(y, []).guessed, String(y)).toBe(true);
    }
    // Seen before, but far below an item that is in the air now.
    expect(under(9, [], { y: 0, guessed: false }).guessed).toBe(true);
    expect(under(1.5, [], { y: 0.7, guessed: true }).guessed).toBe(true);
    expect(under(1.5, [], { y: 0.1, guessed: false }).guessed).toBe(false);
    expect(under(1.5, [floor()]).guessed).toBe(false);
  });
});

// Why: an item that stands in the ground goes along with it. Left at its height
// it would be cut in the air down a slope and vanish up one.
describe("the ground where an item is moved to that stands in it", () => {
  const around = (y: number, things: readonly Object3D[], awayM = 3) => {
    const view = phoneView({ eyeM: 1.6, pitchDeg: 25 });
    return groundAround({
      ...{ view, spot: { x: 0, y, z: -awayM }, maxLiftM: MAX_LIFT_M },
      surfaceAt: scanned(view, things).at,
    });
  };

  it("is found higher and lower than where it came from", () => {
    fc.assert(
      fc.property(between(-1.5, 1), between(1.8, 4), (y, awayM) => {
        const found = around(y, [floor()], awayM);
        expect(found).not.toBeNull();
        expect(Math.abs(found!)).toBeLessThan(0.03);
      }),
    );
  });

  // Why: a phone held level and a little askew has the point under the spot off
  // its screen. The item then stayed at its height, deeper in the ground.
  it("is found from higher up where the spot itself is off the screen", () => {
    const view = phoneView({ eyeM: 1.2, pitchDeg: 0, rollDeg: -10 });
    const found = groundAround({
      ...{ view, spot: { x: 1, y: -0.3, z: -4.5 }, maxLiftM: MAX_LIFT_M },
      surfaceAt: scanned(view, [floor()]).at,
    });
    // `null` would count as close to 0.
    expect(found).not.toBeNull();
    expect(found).toBeCloseTo(0, 1);
  });

  it("is a kerb's top, and none where the mesh ends or something hides it", () => {
    expect(around(0, [floor(), box(0, -3, 2, 0.15, 1)])).toBeCloseTo(0.15, 2);
    expect(around(0, [])).toBeNull();
    expect(around(0, [floor(), box(0, -2, 2, 1.55, 0.3)])).toBeNull();
  });
});

// Why: "Move to the ring" writes this height into the tour. Wrong, a picture
// on a wall lands half in the floor, or a standing thing floats over it.
describe("the height of an item that is moved to another ground", () => {
  const HEIGHT = between(-5, 5);
  const EDGE = between(-2, 1);
  const item = (y: number, middle: boolean) => ({
    foot: { x: 0, y, z: 0 },
    middle,
  });
  const on = (y: number) => ({ y, guessed: false });
  /** An item whose lower edge is `gapM` over the ground at `groundY`. */
  const over = (groundY: number, gapM: number, edgeM: number) =>
    groundY + gapM - Math.min(0, edgeM);

  it("is as far over the new ground as it hung over its own", () => {
    fc.assert(
      fc.property(
        ...[HEIGHT, HEIGHT, EDGE, between(0.31, 4)],
        fc.boolean(),
        (newY, groundY, edgeM, gapM, middle) => {
          const y = over(groundY, gapM, edgeM);
          const at = heightOn(newY, item(y, middle), edgeM, on(groundY));
          expect(at - newY).toBeCloseTo(y - groundY, 9);
        },
      ),
    );
  });

  // Why: the lower edge of a raised model says nothing: raised until it stands
  // on the ground, it is as far down as the ground. Only the mesh's own height
  // shows it, not the ground at hand, which is never over that edge.
  it("is what one was raised by over the mesh where its pose is not the middle", () => {
    fc.assert(
      fc.property(
        ...[HEIGHT, HEIGHT, EDGE, between(0.31, 4)],
        (newY, meshY, edgeM, raisedM) => {
          const y = meshY + raisedM;
          const ground = { ...on(Math.min(meshY, y + edgeM)), meshY };
          const at = heightOn(newY, item(y, false), edgeM, ground);
          expect(at - newY).toBeCloseTo(raisedM, 9);
        },
      ),
    );
  });

  it("puts one that stands on its lower edge or on its pose", () => {
    fc.assert(
      fc.property(
        ...[HEIGHT, HEIGHT, EDGE, between(0, 0.29)],
        fc.boolean(),
        (newY, groundY, edgeM, gapM, middle) => {
          const y = middle ? over(groundY, gapM, edgeM) : groundY + gapM;
          const at = heightOn(newY, item(y, middle), edgeM, on(groundY));
          expect(at - newY).toBeCloseTo(middle ? -Math.min(0, edgeM) : 0, 9);
        },
      ),
    );
  });

  it("is the new ground's own on a guess, unless the pose is the middle", () => {
    fc.assert(
      fc.property(HEIGHT, HEIGHT, HEIGHT, EDGE, (newY, y, groundY, edgeM) => {
        const guess = { y: groundY, guessed: true };
        // Not `toBe`: a sum with 0 turns the -0 that is drawn at times to 0.
        expect(heightOn(newY, item(y, false), edgeM, guess)).toBeCloseTo(
          newY,
          12,
        );
      }),
    );
  });
});
