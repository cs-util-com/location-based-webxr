/**
 * Why these tests matter: a figure that vanishes after its last word leaves
 * the others talking to nobody, and one that jumps to where its next take
 * begins breaks the scene.
 */
import fc from "fast-check";
import { Quaternion } from "three";
import { describe, expect, it } from "vitest";
import { createActorPath, type PathTake } from "./actor-path";
import type { ActorBase, Pin } from "../theater-document";
import { clipSecond, takeSecond } from "./clip-time";
import type { PlacedFigure } from "./figure-place";
import { restAt } from "./rest-motion";

const HEAD_M = 1.36;
/** A take that goes from `x` a metre a second, for two seconds. */
const takeOf = (
  startS: number,
  x: number,
  over: Partial<PathTake> = {},
): PathTake => ({
  takeId: `take-${startS}`,
  startS,
  lengthS: 2,
  isDraft: false,
  media: {
    placedAt: (t) => ({
      feet: [x + t, 0, 0],
      head: { position: [0, HEAD_M, 0], rotation: [0, 0, 0, 1] },
    }),
    mouthAt: () => "talk-a",
    quiet: [],
    recordedS: 2,
  },
  ...over,
});
const PIN: Pin = {
  ...{ atS: 0, shift: [0, 0, 0], turn: 0, size: 1, nod: 0, roll: 0 },
  lookAt: null,
};
const xOf = (one: { placed: PlacedFigure } | null): number =>
  one!.placed.feet[0];

describe("the figure of an actor", () => {
  it("is there from the start of its first take to the end of the scene", () => {
    const path = createActorPath([takeOf(4, 0)], HEAD_M);
    expect(path.at(3.99)).toBeNull();
    expect(path.at(4)!.mouth).toBe("talk-a");
    expect(xOf(path.at(5))).toBe(1);
    expect(path.at(500)).toMatchObject({ mouth: "idle" });
    expect(xOf(path.at(500))).toBeCloseTo(2, 9);
  });

  // Why this test matters: a figure without mouths speaks by this alone. What
  // was cropped is not heard, so nothing of it may be seen.
  it("moves with its voice only while that is heard", () => {
    const loud = takeOf(4, 0, {
      ...{ fromS: 1, lengthS: 6 },
      pauses: [{ fromS: 3, toS: 4, lengthS: 3 }],
    });
    const isCropped = (t: number) => t < 1 || (t >= 3 && t <= 4);
    const loudnessAt = (t: number) => (isCropped(t) ? 1 : 0.25);
    const media = { ...loud.media, recordedS: 20, loudnessAt };
    const path = createActorPath([{ ...loud, media }], HEAD_M);
    const stretchAt = (s: number) => path.at(s)?.talk?.stretch;
    // Neither the first moment nor the one after the rest is taller by what
    // was loud before it.
    expect(stretchAt(4)).toBeCloseTo(0.05, 9);
    expect(stretchAt(7.5)).toBe(0);
    expect(stretchAt(9.02)).toBeCloseTo(0.05, 9);
    expect(stretchAt(11)).toBeUndefined();
    const mute = { ...loud.media, loudnessAt: null };
    const silent = createActorPath([{ ...loud, media: mute }], HEAD_M);
    expect(silent.at(4.5)).not.toHaveProperty("talk");
  });

  it("goes over to its next take shortly before it", () => {
    const path = createActorPath([takeOf(20, 5), takeOf(0, 0)], HEAD_M);
    expect(xOf(path.at(19.39))).toBeCloseTo(2, 9);
    expect(xOf(path.at(19.7))).toBeCloseTo(3.5, 9);
    // Nobody walks that way: it jumps.
    expect(path.at(19.7)!.placed.feet[1]).toBeGreaterThan(0.05);
    expect(xOf(path.at(20))).toBe(5);
  });

  it("stays on the ground when its next take begins where it stands", () => {
    const path = createActorPath([takeOf(0, 0), takeOf(9, 2.05)], HEAD_M);
    for (let t = 2; t < 9; t += 0.1) {
      expect(path.at(t)!.placed.feet[1]).toBe(0);
    }
    expect(xOf(path.at(8.5))).toBeCloseTo(2.025, 9);
  });

  it("goes over within a shorter pause", () => {
    const path = createActorPath([takeOf(0, 0), takeOf(2.4, 5)], HEAD_M);
    expect(xOf(path.at(2))).toBe(2);
    expect(xOf(path.at(2.2))).toBeCloseTo(3.5, 1);
    expect(xOf(path.at(2.4))).toBe(5);
  });

  it("is in the later one of two takes that touch", () => {
    const path = createActorPath([takeOf(0, 0), takeOf(2, 5)], HEAD_M);
    expect(xOf(path.at(2))).toBe(5);
  });

  it("says since when it is there", () => {
    // Why this test matters: who looks at it begins to turn there.
    const [first, later] = [takeOf(4, 0), takeOf(9, 0)];
    expect(createActorPath([later, first], HEAD_M).fromS).toBe(4);
    const draft = takeOf(4, 0, { isDraft: true });
    expect(createActorPath([draft, later], HEAD_M).fromS).toBe(-Infinity);
    expect(createActorPath([], HEAD_M).fromS).toBe(Infinity);
  });

  it("says what a change would change, and where that is", () => {
    // Why this test matters: a pin set while the figure is on its way to the
    // next take would not hold it: that take pulls it along already.
    const takes = [takeOf(2, 0), takeOf(9, 5)];
    const path = createActorPath(takes, HEAD_M);
    expect(path.editAt(1.9)).toBeNull();
    const now = path.editAt(3)!;
    expect(now).toMatchObject({ takeId: "take-2", atS: 1, sceneS: 3 });
    expect(now.standing).toMatchObject({ around: [1, 0, 0], turn: 0 });
    expect(path.editAt(8)).toMatchObject({ takeId: "take-2", atS: 6 });
    for (const t of [8.7, 9])
      expect(path.editAt(t)).toMatchObject({
        ...{ takeId: "take-9", atS: 0, sceneS: 9 },
      });
  });

  it("comes back to a pin that is there, at its own moment", () => {
    const pin = {
      ...{ atS: 1.1, shift: [0, 0, 2] as const, turn: 0, size: 2 },
      ...{ nod: 0, roll: 0, lookAt: null },
    };
    const path = createActorPath([takeOf(0.3, 0, { pins: [pin] })], HEAD_M);
    for (const t of [1.36, 1.4, 1.44]) {
      const { atS, sceneS, standing } = path.editAt(t)!;
      expect(atS).toBe(1.1);
      expect(sceneS).toBeCloseTo(1.4, 12);
      expect(standing.pin).toMatchObject({ shift: [0, 0, 2], size: 2 });
    }
    expect(path.editAt(1.46)!.atS).toBeCloseTo(1.16, 9);
  });

  it("shows a look at once where the scene stands still at its pin", () => {
    // Why this test matters: a look takes half a second to begin. Whoever sets
    // one while nothing plays would see nothing happen.
    const pin = {
      ...{ atS: 1, shift: [0, 0, 0] as const, turn: 0, size: 1 },
      ...{ nod: 0, roll: 0, lookAt: "jester" },
    };
    const path = createActorPath([takeOf(0, 0, { pins: [pin] })], HEAD_M);
    const beside = () => ({ feet: [50, 0, 0] as const, sinceS: 99 });
    const yaw = (isStill: boolean) =>
      path.at(1, beside, isStill)!.placed.head.rotation[1];
    expect(yaw(false)).toBeCloseTo(0, 9);
    expect(yaw(true)).toBeCloseTo(-Math.SQRT1_2, 6);
  });

  it("does not look into the recording again while it stands about", () => {
    let looks = 0;
    const { media } = takeOf(0, 0);
    const placedAt = (t: number) => {
      looks += 1;
      return media.placedAt(t);
    };
    const take = takeOf(1, 0, { media: { ...media, placedAt } });
    const path = createActorPath([take], HEAD_M);
    looks = 0;
    expect(xOf(path.at(100))).toBeCloseTo(2, 9);
    expect(looks).toBe(0);
  });

  it("is seen before a take that nobody decided about", () => {
    // Why this test matters: the person taps the strip before the take they
    // just made and sees an empty stage.
    const path = createActorPath([takeOf(4, 1, { isDraft: true })], HEAD_M);
    expect(xOf(path.at(0))).toBeCloseTo(1, 9);
    expect(path.at(0)!.mouth).toBe("idle");
  });

  it("stands on the sofa in all its takes once it was put there", () => {
    const pin = {
      atS: 1,
      shift: [0, 0.45, 0] as const,
      turn: 0,
      size: 1,
      nod: 0,
      roll: 0,
      lookAt: null,
    };
    const base = { ...pin, takeId: "take-0", around: [1, 0, 0] as const };
    const takes = [takeOf(0, 0), takeOf(6, 0)];
    const path = createActorPath(takes, HEAD_M, base);
    for (const t of [0, 1, 2, 4, 7, 30]) {
      expect(path.at(t)!.placed.feet[1]).toBeGreaterThanOrEqual(0.45);
    }
    expect(xOf(path.at(1))).toBe(1);
    // A pin that lies in the pause after a take is one of that take.
    const [first] = takes;
    const later = { ...first!, pins: [{ ...pin, atS: 4 }] };
    const moved = createActorPath([later], HEAD_M, null);
    expect(moved.at(4)!.placed.feet[1]).toBeCloseTo(0.45, 9);
  });

  describe("in a take that goes on from another", () => {
    // Why these tests matter: the person walks to where they like and acts on
    // from there. Whoever watches must see one King who never stopped.
    const pin = {
      ...{ atS: 1, shift: [0, 0.4, 3] as const, turn: 0, size: 2 },
      ...{ nod: 0, roll: 0, lookAt: null },
    };
    const base: ActorBase = { ...pin, takeId: "another", around: [0, 0, 0] };
    /** `a` from 0, cut at 1.5; `b` goes on from there and was acted 7 m
     *  away, with the phone tilted. */
    const nod = Math.sin(0.2);
    const older = takeOf(0, 0, { takeId: "a" });
    const cut = { ...older, lengthS: 1.5 };
    const later: PathTake = takeOf(1.5, 8.5, {
      takeId: "b",
      media: {
        ...older.media,
        placedAt: (t) => ({
          feet: [8.5 + t, 0, 0],
          head: {
            position: [0, HEAD_M - 0.1, 0],
            rotation: [nod, 0, 0, Math.sqrt(1 - nod * nod)],
          },
        }),
      },
    });
    const on = { ...later, older };
    const pathOf = (takes: PathTake[], of: ActorBase | null = null) =>
      createActorPath(takes, HEAD_M, of);
    const at = (path: ReturnType<typeof pathOf>, t: number) =>
      path.at(t)!.placed;
    it("does not change what is left of that one", () => {
      // Why this test matters: a pin behind the cut is kept with the take. It
      // was set to where the figure stood then, which is not played any more.
      const pins = [{ ...pin, turn: 1, atS: 1.9 }];
      const pinned = pathOf([{ ...older, pins }]);
      const isCut = pathOf([{ ...cut, pins }]);
      // The same for the one that is the base of the actor.
      const own: ActorBase = {
        ...pins[0]!,
        ...{ takeId: "a", around: [1.9, 0, 0] },
      };
      for (const t of [0, 1.5, 1.9])
        expect(at(pathOf([cut], own), t)).toEqual(at(isCut, t));
      for (const t of [0, 0.7, 1.5])
        expect(at(isCut, t)).toEqual(at(pinned, t));
      // Without the later take it stands there, and no step is seen.
      expect(at(isCut, 1.501).feet[0]).toBeCloseTo(at(isCut, 1.5).feet[0], 2);
      // At the moment of the pin it is where that puts somebody who stands.
      const { feet } = at(pathOf([cut]), 1.9);
      expect(at(isCut, 1.9).feet[0]).toBeCloseTo(feet[0], 9);
      expect(at(isCut, 1.9).feet[1]).toBeCloseTo(0.4, 9);
      expect(at(isCut, 1.9).feet[2]).toBeCloseTo(3, 9);
    });

    it("stays as low as it was carried when it is cut there", () => {
      // Why this test matters: the person kneels while the squirrel stands on
      // the table. It must not hop back up right behind the cut.
      const lowered = takeOf(0, 0, {
        lengthS: 5,
        pins: [
          { ...pin, shift: [0, 0, 0], size: 1, atS: 2 },
          { ...pin, shift: [0, 0, 0], size: 1, atS: 8 },
        ],
      });
      const placedAt = (t: number) => {
        const placed = older.media.placedAt(t)!;
        return { ...placed, feet: [0, t < 1 ? 0.8 : 0.3, 0] as const };
      };
      const media = { ...lowered.media, placedAt, recordedS: 9 };
      const path = pathOf([{ ...lowered, media }]);
      for (const t of [4.9, 5, 5.1, 5.3, 7, 8, 9])
        expect(at(path, t).feet[1]).toBeCloseTo(0.3, 2);
    });

    /** The whole one, as if it had not been cut. */
    const whole = (more: Partial<PathTake>, of: ActorBase | null = null) =>
      at(pathOf([{ ...older, ...more }], of), 1.5);

    it("is exactly where that one was cut, and then moves over to its own", () => {
      const path = pathOf([cut, on]);
      expect(at(path, 1.5)).toEqual(whole({}));
      // Neither the head nor the feet are anywhere else a moment before.
      expect(at(path, 1.4999).feet[0]).toBeCloseTo(1.5, 3);
      for (const t of [1.6, 1.7, 1.9, 3])
        expect(at(path, t).feet[0]).toBeCloseTo(t, 6);
      expect(at(path, 1.65).head.position[1]).toBeCloseTo(HEAD_M - 0.05, 9);
      expect(at(path, 1.8).head.position[1]).toBeCloseTo(HEAD_M - 0.1, 9);
      expect(at(path, 1.8).head.rotation[0]).toBeCloseTo(nod, 9);
    });

    it("begins where that one was put, by its pins or the base", () => {
      const pins = [pin];
      const pinned = pathOf([
        { ...cut, pins },
        { ...later, older: { ...older, pins } },
      ]);
      const based = pathOf([cut, on], base);
      for (const [path, wanted] of [
        [pinned, whole({ pins })],
        [based, whole({}, base)],
      ] as const) {
        expect(at(path, 1.5)).toEqual(wanted);
        expect(wanted.feet).toMatchObject([expect.any(Number), 0.4, 3]);
        expect(at(path, 3)).toMatchObject({ size: 2 });
        expect(at(path, 3).feet[1]).toBeCloseTo(0.4, 9);
        expect(at(path, 3).feet[2]).toBeCloseTo(3, 6);
      }
    });

    // Why this test matters: a start that is cut off must not turn the going
    // over into a jump. What is behind it stays where it was.
    it("moves over also when its own beginning is cut off", () => {
      const late = { ...on, fromS: 1, lengthS: 1 };
      const path = pathOf([cut, late]);
      expect(at(path, 1.5)).toEqual(whole({}));
      expect(at(path, 1.65).feet[0]).toBeCloseTo((1.65 + 2.65) / 2, 6);
      expect(at(path, 1.65).head.position[1]).toBeCloseTo(HEAD_M - 0.05, 9);
      for (const t of [1.8, 2.5])
        expect(at(path, t).feet[0]).toBeCloseTo(t + 1, 6);
      // A pin that holds by then is where it stands from the start on.
      const pins = [{ ...pin, atS: 0.5, shift: [0, 0, -2] as const }];
      const pinned = pathOf([cut, { ...late, pins }]);
      expect(at(pinned, 1.5).feet[2]).toBeCloseTo(-2, 9);
      // One that comes soon after leaves less time.
      const soon = pathOf([
        cut,
        { ...late, pins: [{ ...pins[0]!, atS: 1.1 }] },
      ]);
      expect(at(soon, 1.6).feet[2]).toBeCloseTo(-2, 9);
    });

    it("goes over to its own pin from there, and is there in time", () => {
      const own = { ...pin, atS: 1.2, shift: [0, 0, -2] as const };
      const path = pathOf([cut, { ...on, pins: [own] }]);
      expect(at(path, 1.5).feet).toEqual([1.5, 0, 0]);
      expect(at(path, 2.1).feet[2]).toBeCloseTo(-1, 9);
      expect(at(path, 2.7).feet[2]).toBeCloseTo(-2, 9);
      // One right after the start leaves no time to move over.
      const soon = pathOf([cut, { ...on, pins: [{ ...own, atS: 0.1 }] }]);
      expect(at(soon, 1.6).feet[2]).toBeCloseTo(-2, 9);
      expect(at(soon, 1.6).head.position[1]).toBeCloseTo(HEAD_M - 0.1, 9);
      // And at the start it is the pin that counts.
      const now = pathOf([cut, { ...on, pins: [{ ...own, atS: 0 }] }]);
      expect(at(now, 1.5).feet[2]).toBeCloseTo(-2, 9);
      expect(at(now, 1.5).feet[0]).toBeCloseTo(1.5, 9);
    });

    it("follows the base once that one is gone, from the same place", () => {
      // Why this test matters: the older take may be deleted for good. What is
      // left must not jump to where it was acted.
      const joint = {
        ...{ shift: [-7, 0, 0] as const, turn: 0 },
        around: [8.5, 0] as const,
      };
      const alone = { ...later, joint };
      expect(at(pathOf([alone]), 1.5).feet).toEqual([1.5, 0, 0]);
      const based = at(pathOf([alone], base), 1.5);
      const wanted = whole({}, base).feet;
      based.feet.forEach((v, i) => expect(v).toBeCloseTo(wanted[i]!, 9));
      // Nothing to move over from.
      expect(based.head.position[1]).toBeCloseTo(HEAD_M - 0.1, 9);
    });

    it("stands there before it begins while nobody decided about it", () => {
      const draft = { ...on, isDraft: true };
      expect(at(pathOf([cut, draft]), 1).feet[0]).toBe(1);
      expect(at(pathOf([draft]), 1).feet[0]).toBeCloseTo(1.5, 6);
    });

    it("goes on from one that goes on itself", () => {
      const third = takeOf(3, -4, { takeId: "c", older: on });
      const path = pathOf([cut, { ...on, lengthS: 1.5 }, third]);
      for (const t of [1, 2, 2.999, 3, 3.1, 4.5])
        expect(at(path, t).feet[0]).toBeCloseTo(t, 6);
    });
  });

  it("stays where it was acted when that was where the base had put it", () => {
    const base = {
      ...{ atS: 0, shift: [0, 0.45, 0] as const, turn: 0, size: 1 },
      ...{ nod: 0, roll: 0, lookAt: null },
      ...{ takeId: "take-0", around: [0, 0, 0] as const },
    };
    const heightOf = (more: Partial<PathTake>) =>
      createActorPath([takeOf(4, 0, more)], HEAD_M, base).at(4)!.placed.feet[1];
    expect(heightOf({})).toBeCloseTo(0.45, 9);
    expect(heightOf({ asActed: true })).toBe(0);
    // Only for the base of another take.
    expect(heightOf({ asActed: true, takeId: "take-0" })).toBeCloseTo(0.45, 9);
  });

  it("is not there when no phone knew its place, and passes such a take", () => {
    const { media } = takeOf(0, 0);
    const blind = takeOf(1, 0, { media: { ...media, placedAt: () => null } });
    expect(createActorPath([blind], HEAD_M).at(2)).toBeNull();
    expect(createActorPath([], HEAD_M).at(2)).toBeNull();
    const path = createActorPath([blind, takeOf(4, 0)], HEAD_M);
    expect(path.at(3)).toBeNull();
    expect(xOf(path.at(4))).toBe(0);
  });
});

/** Half a second of the recording that lasts two and a half in the scene. */
const REST = { fromS: 1, toS: 1.5, lengthS: 2.5 };

// Why these tests matter: with a rest in a take each second of the scene is
// another one of the recording. A figure that is looked up at the wrong one
// moves while it is silent, and its pins slide off the words they belong to.
describe("a take with a rest that is longer than it was recorded", () => {
  const paused = takeOf(10, 0, { lengthS: 4, pauses: [REST] });

  it("is seen at the second of its recording that plays", () => {
    const path = createActorPath([paused], HEAD_M);
    for (const [sceneS, x] of [
      [10.5, 0.5],
      [11, 1],
      [12.25, 1.25],
      [13.5, 1.5],
      [14, 2],
      [30, 2],
    ] as const) {
      expect(xOf(path.at(sceneS))).toBeCloseTo(x, 9);
    }
    expect(path.at(14)!.mouth).toBe("talk-a");
    expect(path.at(14.01)!.mouth).toBe("idle");
  });

  it("keeps a pin at the second of the recording it was set at", () => {
    const pins = [{ ...PIN, atS: 1.5, shift: [0, 0, 5] as const }];
    const path = createActorPath([{ ...paused, pins }], HEAD_M);
    const found = path.editAt(13.49)!;
    expect(found).toMatchObject({ atS: 1.5, sceneS: 13.5 });
    expect(path.at(13.5)!.placed.feet[2]).toBeCloseTo(5, 9);
    // One that is asked for behind the end is put as far behind the recording.
    expect(path.editAt(15)!.atS).toBeCloseTo(3, 9);
  });

  it("is left where it was left, also when it is cut there", () => {
    // Cut in the middle of the rest: 1.25 s of the recording are left.
    const older = { ...paused, lengthS: 2.25 };
    const next = takeOf(12.25, 7, { older });
    expect(xOf(createActorPath([older, next], HEAD_M).at(12.25))).toBeCloseTo(
      1.25,
      9,
    );
    expect(xOf(createActorPath([older, next], HEAD_M).at(13.25))).toBeCloseTo(
      2.25,
      9,
    );
    // It says itself where: that stays when the older one gets another time.
    const moved = { ...next, leftAtS: 1.25, older: { ...older, pauses: [] } };
    expect(xOf(createActorPath([moved], HEAD_M).at(12.25))).toBeCloseTo(
      1.25,
      9,
    );
  });

  it("looks at any second as the whole recording does", () => {
    const n = (min: number, max: number) =>
      fc.double({ min, max, noNaN: true });
    fc.assert(
      fc.property(
        ...[n(0, 0.9), n(1, 3), n(0.1, 9), n(0.2, 1), n(0.1, 2), n(-2, 2)],
        fc.boolean(),
        (fromS, restS, lengthS, share, atS, shiftM, isOn) => {
          const recorded = takeOf(10, 0, {
            pins: [{ ...PIN, atS, shift: [shiftM, 0, 1] }],
            ...(isOn && { older: takeOf(0, 3), leftAtS: 1.5 }),
          });
          const pauses = [{ fromS: 1, toS: 1 + restS / 4, lengthS }];
          const all = clipSecond({ fromS, pauses }, 2);
          const clip = { ...recorded, fromS, pauses, lengthS: share * all };
          const whole = createActorPath([recorded], HEAD_M);
          const path = createActorPath([clip], HEAD_M);
          for (const part of [0, 0.3, 0.7, 1]) {
            const sceneS = 10 + part * clip.lengthS;
            const t = takeSecond(clip, sceneS);
            // There it still moves over from the take before.
            if (isOn && sceneS - 10 < 0.3 + 1e-6) continue;
            // It sets off to its first pin as it begins, and not before.
            if (isOn && t < atS) continue;
            // In a rest it moves otherwise, and behind a shorter one that
            // may go on for a moment: both are tested below.
            const isLong = lengthS >= restS / 4;
            const calmS = isLong ? 0 : 0.4;
            if (restAt(pauses, t)) continue;
            if (t > 1 && t < 1 + restS / 4 + calmS) continue;
            const [is, was] = [path.at(sceneS)!, whole.at(10 + t)!];
            is.placed.feet.forEach((v, axis) =>
              expect(v).toBeCloseTo(was.placed.feet[axis]!, 6),
            );
          }
        },
      ),
    );
  });

  // Why this test matters: half a second that is stretched over ten would be
  // seen as slow motion.
  it("moves at half its speed at the least, and stands in between", () => {
    const pauses = [{ fromS: 1, toS: 1.5, lengthS: 10 }];
    const long = takeOf(10, 0, { lengthS: 11.5, pauses });
    const path = createActorPath([long], HEAD_M);
    expect(xOf(path.at(11.2))).toBeGreaterThan(1.09);
    for (const sceneS of [12, 14, 16, 19]) {
      expect(xOf(path.at(sceneS))).toBeCloseTo(1.25, 9);
    }
    // It breathes there.
    const [a, b] = [14, 16].map((t) => path.at(t)!.placed.head.position[1]);
    expect(a).not.toBeCloseTo(b!, 4);
    expect(xOf(path.at(20.8))).toBeLessThan(1.41);
    expect(xOf(path.at(21))).toBeCloseTo(1.5, 9);
    let last = xOf(path.at(10));
    for (let t = 10; t < 21.5; t += 1 / 30) {
      const x = xOf(path.at(t));
      expect(x - last).toBeLessThan(1 / 30 + 1e-6);
      expect(x - last).toBeGreaterThanOrEqual(-1e-9);
      last = x;
    }
  });

  // Why this test matters: words that were cropped are not heard. A mouth that
  // forms them is seen to be silent.
  it("keeps its mouth shut in a rest, also over what was said there", () => {
    const pauses = [{ fromS: 1, toS: 1.5, lengthS: 0.5 }];
    const cropped = createActorPath([takeOf(10, 0, { pauses })], HEAD_M);
    const mouths = [10.9, 11.1, 11.4, 11.6].map((t) => cropped.at(t)!.mouth);
    expect(mouths).toEqual(["talk-a", "idle", "idle", "talk-a"]);
    expect(xOf(cropped.at(11.25))).toBeCloseTo(1.25, 9);
  });

  // Why this test matters: a pin says where the figure stands. A rest that is
  // made longer later on must not push it off its mark.
  it("stands where a pin put it, however long the rest around that is", () => {
    const n = (min: number, max: number) =>
      fc.double({ min, max, noNaN: true });
    fc.assert(
      fc.property(
        ...[n(1.01, 1.49), n(0.1, 40), n(-2, 2), n(-3, 3), n(0, 1)],
        (atS, lengthS, shiftM, turn, part) => {
          const pin: Pin = { ...PIN, atS, shift: [shiftM, 0.2, 1], turn };
          const pauses = [{ fromS: 1, toS: 1.5, lengthS }];
          const clip = { lengthS: 1.5 + lengthS, pauses };
          const one = takeOf(10, 0, { ...clip, pins: [pin] });
          const path = createActorPath([one], HEAD_M);
          const { sceneS, standing } = path.editAt(10 + clipSecond(one, atS))!;
          const { feet } = path.at(sceneS)!.placed;
          expect(feet[0]).toBeCloseTo(atS + shiftM, 6);
          expect(feet[1]).toBeCloseTo(0.2, 6);
          expect(feet[2]).toBeCloseTo(1, 6);
          expect(standing.around[0]).toBeCloseTo(atS, 6);
          standing.pin.shift.forEach((v, axis) =>
            expect(v).toBeCloseTo(pin.shift[axis]!, 6),
          );
          // One that is set in the rest changes nothing outside of it.
          const plain = createActorPath([{ ...one, pins: [] }], HEAD_M);
          const was = plain.editAt(11 + part * lengthS)!;
          const pins = [{ ...was.standing.pin, atS: was.atS }];
          const set = createActorPath([{ ...one, pins }], HEAD_M);
          for (const t of [10.5, 11.4 + lengthS]) {
            expect(xOf(set.at(t))).toBeCloseTo(xOf(plain.at(t)), 6);
          }
        },
      ),
    );
  });

  it("goes on from the place at which it was seen when it was cut there", () => {
    const pauses = [{ fromS: 1, toS: 1.5, lengthS: 10 }];
    const older = takeOf(10, 0, { lengthS: 3, pauses });
    const next = takeOf(13, 7, { older, leftAtS: 1.1 });
    const path = createActorPath([older, next], HEAD_M);
    expect(xOf(path.at(12.999))).toBeCloseTo(1.25, 3);
    expect(xOf(path.at(13))).toBeCloseTo(1.25, 6);
    expect(xOf(path.at(13.5))).toBeCloseTo(1.75, 6);
  });
});

// Why these tests matter: a rest of eight seconds that is pulled to less than
// one was hurried through. What the figure does there must be as calm as it
// was acted, and nothing outside of the rest may be put elsewhere by it.
describe("a take with a rest that is shorter than it was recorded", () => {
  const [FROM_S, TO_S] = [2, 10];
  const y = (turn: number) =>
    [0, Math.sin(turn / 2), 0, Math.cos(turn / 2)] as const;
  /** Someone who walks, turns and bends down all the time. */
  const walks = (t: number): PlacedFigure => ({
    feet: [0.3 * t, 0, Math.sin(t)],
    head: { position: [0, HEAD_M - 0.1 * Math.cos(t), 0], rotation: y(t / 5) },
  });
  const media = { ...takeOf(0, 0).media, placedAt: walks, recordedS: 14 };
  const shortOf = (lengthS: number, more: Partial<PathTake> = {}): PathTake => {
    const pauses = [{ fromS: FROM_S, toS: TO_S, lengthS }];
    return takeOf(0, 0, { media, pauses, lengthS: 6 + lengthS, ...more });
  };
  const far = (a: PlacedFigure, b: PlacedFigure): number =>
    Math.hypot(
      ...a.feet.map((v, i) => v - b.feet[i]!),
      a.head.position[1] - b.head.position[1],
      new Quaternion(...a.head.rotation).angleTo(
        new Quaternion(...b.head.rotation),
      ),
    );

  it("plays the end of the rest, and then stands to the bit as acted", () => {
    const path = createActorPath([shortOf(2)], HEAD_M);
    expect(path.at(2)!.placed).toStrictEqual(walks(2));
    // It goes on softly from there.
    expect(far(path.at(2.01)!.placed, walks(2))).toBeLessThan(0.03);
    // The turn is over before the way is: the head turns as it was acted.
    for (const s of [2.6, 3, 3.9])
      expect(path.at(s)!.placed.head.rotation).toEqual(
        walks(s + 6).head.rotation.map((v): unknown => expect.closeTo(v, 9)),
      );
    for (const s of [5, 5.5, 8])
      expect(path.at(s)!.placed).toStrictEqual(walks(s + 6));
  });

  // A pin is set at a second of the recording, and that is where it holds.
  it("stands exactly where its pins put it, in the rest and beside it", () => {
    const second = fc.double({ min: 1.5, max: 11, noNaN: true });
    const lengths = fc.double({ min: 0.1, max: 7, noNaN: true });
    fc.assert(
      fc.property(
        fc.uniqueArray(second, {
          ...{ minLength: 1, maxLength: 4 },
          // Two that are nearer are one and the same pin.
          comparator: (a, b) => Math.abs(a - b) < 0.05,
        }),
        lengths,
        (seconds, lengthS) => {
          const pins = seconds
            .sort((a, b) => a - b)
            .map((atS): Pin => ({ ...PIN, atS, shift: [atS, 0.5, -1] }));
          const pinned = shortOf(lengthS, { pins });
          const path = createActorPath([pinned], HEAD_M);
          for (const { atS, shift } of pins) {
            const sceneS = clipSecond(pinned, atS);
            const { placed } = path.at(sceneS)!;
            const was = walks(atS);
            placed.feet.forEach((v, i) =>
              expect(v).toBeCloseTo(was.feet[i]! + shift[i]!, 9),
            );
            const { position, rotation } = placed.head;
            expect(position).toStrictEqual(was.head.position);
            rotation.forEach((v, i) =>
              expect(v).toBeCloseTo(was.head.rotation[i]!, 9),
            );
          }
        },
      ),
    );
  });

  // The older one is left in the rest, or while it still goes over.
  it("lets no one see where another take goes on from it", () => {
    for (const leftAtS of [2, 3, 6, 9.9, 10.1, 10.4])
      for (const lengthS of [0.3, 1, 3]) {
        const older = shortOf(lengthS);
        const startS = clipSecond(older, leftAtS);
        const cut = { ...older, lengthS: startS };
        const next = takeOf(startS, 7, { older, leftAtS });
        const path = createActorPath([cut, next], HEAD_M);
        const alone = createActorPath([cut], HEAD_M);
        const [a, b] = [startS - 1e-5, startS + 1e-5];
        expect(far(path.at(a)!.placed, path.at(b)!.placed)).toBeLessThan(0.002);
        // Nor is it seen where it is cut and nothing follows.
        expect(far(alone.at(a)!.placed, alone.at(b)!.placed)).toBeLessThan(
          0.002,
        );
      }
  });

  // What was cut off the start is not seen, so there is nothing to go over
  // from.
  it("comes on as it was acted when it begins in the rest or behind it", () => {
    for (const fromS of [6, 9.9, 10, 10.1]) {
      const late = shortOf(0.8, { fromS, lengthS: 3 });
      const path = createActorPath([late], HEAD_M);
      expect(path.at(0)!.placed).toStrictEqual(walks(fromS));
    }
    const behind = shortOf(0.8, { fromS: 10.1, lengthS: 3 });
    const path = createActorPath([behind], HEAD_M);
    expect(path.at(0.1)!.placed).toStrictEqual(walks(takeSecond(behind, 0.1)));
  });

  it("looks the same whether one plays it through or taps at a moment", () => {
    const [played, tapped] = [0, 1].map(() =>
      createActorPath([shortOf(0.7, { pins: [{ ...PIN, atS: 7 }] })], HEAD_M),
    );
    const moments = Array.from({ length: 80 }, (_, i) => i * 0.05);
    const all = moments.map((s) => played!.at(s));
    for (const [i, s] of [...moments.entries()].reverse())
      expect(tapped!.at(s)).toStrictEqual(all[i]);
  });
});

// Why these tests matter: what was cut off the start of a take is not seen. A
// figure that moves through it before it comes on, or follows a pin from
// there, comes on at the wrong place.
describe("a take that begins inside its recording", () => {
  it("waits as it will begin", () => {
    const late = takeOf(10, 0, { fromS: 1, lengthS: 1, isDraft: true });
    const path = createActorPath([late], HEAD_M);
    for (const t of [5, 9.2, 9.7, 10])
      expect(xOf(path.at(t))).toBeCloseTo(1, 9);
    expect(xOf(path.at(10.5))).toBeCloseTo(1.5, 9);
  });

  it("goes over from the pin of the take before from its own start on", () => {
    const older = takeOf(0, 0, { pins: [{ ...PIN, shift: [0, 0, 4] }] });
    const pins = [{ ...PIN, atS: 2, shift: [0, 0, 0] as const }];
    const late = takeOf(2, 7, { fromS: 1, lengthS: 1, pins, older });
    const path = createActorPath([older, late], HEAD_M);
    const zOf = (t: number): number => path.at(t)!.placed.feet[2];
    expect(zOf(1.99)).toBeCloseTo(4, 6);
    expect(zOf(2)).toBeCloseTo(4, 6);
    expect(zOf(2.5)).toBeCloseTo(2, 6);
    expect(zOf(3)).toBeCloseTo(0, 6);
  });
});
