/**
 * Why these tests matter: the person who goes on from a take stands anywhere
 * in the room and faces anywhere. The figure must not notice.
 */
import fc from "fast-check";
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import type { PlacedFigure } from "./figure-place";
import { jointOf, recordingOf, type JoinedTake } from "./joint";

/** Walks a metre a second towards `yaw` from `x`, `z` on a surface. */
const walk =
  (x: number, z: number, yaw = 0, y = 0) =>
  (t: number): PlacedFigure => ({
    feet: [x - Math.sin(yaw) * t, y, z - Math.cos(yaw) * t],
    head: {
      position: [0, 1.4, 0],
      rotation: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)],
    },
  });
const takeOf = (
  startS: number,
  placedAt: (t: number) => PlacedFigure | null,
  more: Partial<JoinedTake> = {},
): JoinedTake => ({ startS, media: { placedAt }, ...more });
const lookOf = ({ head }: PlacedFigure): Vector3 =>
  new Vector3(0, 0, -1).applyQuaternion(new Quaternion(...head.rotation));
/** Metres between the two, and between the ends of their looks. */
const apart = (a: PlacedFigure | null, b: PlacedFigure): number =>
  new Vector3(...a!.feet).distanceTo(new Vector3(...b.feet)) +
  lookOf(a!).distanceTo(lookOf(b));

describe("a take that goes on from another", () => {
  it("walks on as if it had never stopped, wherever it was acted", () => {
    const n = (most: number) =>
      fc.double({ min: -most, max: most, noNaN: true });
    fc.assert(
      fc.property(n(5), n(5), n(3), n(3), (x, z, yaw, toYaw) => {
        const whole = walk(1, 2, yaw);
        const older = takeOf(10, whole);
        const on = recordingOf(takeOf(13, walk(x, z, toYaw), { older }));
        for (const t of [0, 0.5, 2]) {
          expect(apart(on(t), whole(3 + t))).toBeLessThan(1e-6);
        }
      }),
    );
  });

  // Why this test matters: a rest that was made longer in the older take moves
  // everything behind it in the scene. The new one was still acted to go on
  // from the same step.
  it("walks on from the second at which it left that one", () => {
    const pauses = [{ fromS: 1, toS: 2, lengthS: 5 }];
    const older = takeOf(10, walk(1, 2), { pauses });
    const on = recordingOf(takeOf(17, walk(4, 4, 1), { older }));
    expect(apart(on(0), walk(1, 2)(3))).toBeLessThan(1e-6);
    const said = takeOf(17, walk(4, 4, 1), { older, leftAtS: 2.5 });
    expect(apart(recordingOf(said)(0), walk(1, 2)(2.5))).toBeLessThan(1e-6);
  });

  it("does so from one that goes on itself", () => {
    const first = takeOf(0, walk(0, 0));
    const second = takeOf(2, walk(3, 3, 1), { older: first });
    const third = takeOf(5, walk(-4, 1, -2), { older: second });
    const on = recordingOf(third)(1);
    expect(apart(on, walk(0, 0)(6))).toBeLessThan(1e-6);
  });

  it("stays on the surface of that one, also when it is just lowered", () => {
    // Why this test matters: a squirrel that is carried down as it is cut
    // would else go on beside its table.
    const table = 0.7;
    const older = takeOf(0, (t) => walk(0, 0, 0, t < 1 ? table : 0.3)(t));
    const fromFloor = takeOf(2, walk(1, 1), { older });
    expect(recordingOf(fromFloor)(1)!.feet[1]).toBeCloseTo(table, 9);
    const toFloor = takeOf(2, walk(1, 1, 0, 0.4), {
      older: takeOf(0, walk(0, 0)),
    });
    expect(recordingOf(toFloor)(1)!.feet[1]).toBeCloseTo(0, 9);
  });

  it("keeps the joint it was stored with, also when the older one is gone", () => {
    const older = takeOf(0, walk(0, 0));
    const joint = jointOf(takeOf(2, walk(3, 3, 1), { older }))!;
    const alone = takeOf(2, walk(3, 3, 1), { joint });
    const on = recordingOf(alone)(1);
    expect(apart(on, walk(0, 0)(3))).toBeLessThan(1e-6);
    const elsewhere = takeOf(0, walk(9, 9));
    expect(jointOf({ ...alone, older: elsewhere })).toBe(joint);
  });

  it("is played as it was acted where nothing is known", () => {
    const alone = walk(3, 3);
    expect(recordingOf(takeOf(2, alone))).toBe(alone);
    const lost = takeOf(0, () => null);
    expect(jointOf(takeOf(2, alone, { older: lost }))).toBeNull();
    const older = takeOf(0, alone);
    expect(recordingOf(takeOf(2, () => null, { older }))(1)).toBeNull();
  });
});
