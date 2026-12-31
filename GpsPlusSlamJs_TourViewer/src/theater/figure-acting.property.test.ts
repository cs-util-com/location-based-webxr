/**
 * Why these tests matter: a recorded head moves faster and further than any
 * movement of the table, on top of a walk as well. No figure may fold under it,
 * and a head that rests must leave the figure as it stands.
 */
import { describe, expect, it } from "vitest";
import { DRAWN_FIGURES } from "../checks/theater-skeleton/drawn-figures";
import { BUILT_IN_OUTLINES } from "../test-support/built-in-outlines";
import { standingFigure, stepFigure } from "../test-support/step-figure";
import { cutTo, pixelsOfDrawn } from "../test-support/shape-pixels";
import {
  actedMoment,
  measureActing,
  sideSeen,
  type ActedHead,
  type ActingLimits,
} from "./figure-acting";
import { AT_REST, bendFigure, isAwayAt, strainOf } from "./figure-bend";
import { STANCE } from "./figure-gait";
import { groundOf } from "./figure-ground";
import { BEARABLE, measureLimits, measureStep } from "./figure-player";
import { POSES } from "./figure-poses";
import { createSkin, type FigureSkin } from "./figure-skin";
import { createHeadBodyMap } from "./head-body-map";
import { planSheet } from "./library-sheet";
import { guessSkeleton } from "./skeleton-guess";
import { seenStep, stepSkeleton } from "./step-guess";
import { createStepSkin } from "./step-skin";
import { HEAD_MOTIONS, headPoseAt } from "./synthetic-head-motion";

const { degToRad } = { degToRad: (deg: number) => (deg * Math.PI) / 180 };
function done<T>(work: Generator<undefined, T>): T {
  for (;;) {
    const { done: isDone, value } = work.next();
    if (isDone) return value;
  }
}

interface Actor {
  readonly skin: FigureSkin;
  readonly limits: ActingLimits;
}
const WALK = { seed: 41 };
const walking = POSES.filter(({ id }) => id === "walking");
function actorOf(
  pixels: Parameters<typeof groundOf>[0],
  {
    layout,
    sure,
  }: Pick<ReturnType<typeof planSheet> & object, "layout" | "sure">,
  hasStep = false,
): Actor {
  const skeleton = guessSkeleton(pixels, layout, sure);
  const { limbs } = skeleton;
  const skin = createSkin(groundOf(pixels), skeleton);
  const limits = done(measureLimits(skin, limbs, 1, WALK, walking));
  if (!hasStep) {
    return { skin, limits: done(measureActing(skin, limbs, limits)) };
  }
  const seen = seenStep(stepFigure({ rear: -0.2, front: 0.35 }))!;
  const own = stepSkeleton(seen, skeleton, { high: 1, above: 0 });
  const stepSkin = createStepSkin(seen.ground, own.skeleton);
  const step = done(measureStep(stepSkin, own.feet, limbs, 1, limits));
  return { skin, limits: done(measureActing(skin, limbs, limits, step)) };
}
const FIGURES = [
  ...BUILT_IN_OUTLINES.map((one) => ({ ...one, sure: "neck" as const })),
  ...DRAWN_FIGURES.map((figure) => {
    const whole = pixelsOfDrawn(figure);
    const { box, layout, sure } = planSheet([whole])!;
    return { id: figure.id, pixels: cutTo(whole, box), layout, sure };
  }),
];
const stepping = actorOf(
  standingFigure(),
  planSheet([standingFigure()])!,
  true,
);

const STILL: ActedHead = {
  ...{ turn: 0, neck: 0, nod: 0, roll: 0, bodyNod: 0, bodyRoll: 0 },
  ...{ rise: 0, hop: 0, lag: 0 },
};
const LEGS = { strides: 0, share: 0 };
function bent({ skin, limits }: Actor, ...asked: AskedOf) {
  const { moment, isStep } = actedMoment(limits, ...asked);
  const own = isStep ? limits.step!.skin : skin;
  const at = new Float32Array(2 * own.count);
  bendFigure(own, moment, at);
  return { at, moment, isStep, skin: own };
}
type AskedOf =
  Parameters<typeof actedMoment> extends [unknown, ...infer T] ? T : never;
const farthest = (a: Float32Array, b: Float32Array): number =>
  a.reduce((most, v, i) => Math.max(most, Math.abs(v - b[i]!)), 0);

it("does nothing with a head at rest", () => {
  const { at, skin } = bent(stepping, STILL, LEGS, "front");
  const rest = new Float32Array(at.length);
  bendFigure(skin, AT_REST, rest);
  expect(farthest(at, rest)).toBe(0);
});

// Why: a figure that starts to walk goes over from one way of bending to the
// other. All that differs between them is a jump.
it("begins a walk where it stood", () => {
  const head = { ...STILL, turn: 0.9, nod: 0.2, roll: 0.15, bodyRoll: 0.05 };
  const [stands, starts] = [0, 1e-4].map(
    (share) => bent(stepping, head, { strides: 0.2, share }, "front").at,
  );
  // A leg that walks is never quite straight: its knee comes out by so much.
  expect(farthest(stands!, starts!)).toBeLessThan(0.01);
});

it("shows a nod, a tilt and a turned head during a walk", () => {
  for (const [turn, side] of [
    [0, "front"],
    [1.4, "step"],
  ] as const) {
    const legs = { strides: 1.3, share: 1 };
    const level = bent(stepping, { ...STILL, turn }, legs, side);
    expect(level.isStep).toBe(side === "step");
    for (const now of [{ nod: -0.35 }, { roll: 0.25 }, { neck: 0.7 }]) {
      const other = bent(stepping, { ...STILL, turn, ...now }, legs, side);
      const moved = farthest(level.at, other.at);
      // From the side a roll of the head goes away from who looks.
      if (side === "step" && "roll" in now) continue;
      expect([side, now, moved > 0.008]).toEqual([side, now, true]);
    }
  }
});

it("turns the picture of a step round to the left, with all that the head does", () => {
  const legs = { strides: 1.3, share: 1 };
  const right = { ...STILL, turn: 1.3, nod: -0.3, neck: 0.4, roll: 0.2 };
  const left = { ...right, turn: -1.3, neck: -0.4, roll: -0.2 };
  const [a, b] = [right, left].map((head) =>
    actedMoment(stepping.limits, head, legs, "step"),
  );
  expect([a!.isMirrored, b!.isMirrored]).toEqual([false, true]);
  expect(a!.moment.tilt).toBeCloseTo(b!.moment.tilt, 9);
  expect(a!.moment.headTurn).toBeCloseTo(b!.moment.headTurn, 9);
});

// Why: one who turns slowly past the border would flicker between two
// pictures; and with one border for the picture and another one for its
// mirroring it would be seen the wrong way round between them.
it("changes the side that is seen with a gap between there and back", () => {
  const over = (from: number, to: number): (readonly [string, number])[] => {
    const changes: (readonly [string, number])[] = [];
    let was = sideSeen(null, degToRad(from), true);
    for (let d = from; d !== to; d += Math.sign(to - from)) {
      const now = sideSeen(was, degToRad(d), true);
      if (now !== was) changes.push([now, Math.abs(d)]);
      was = now;
    }
    return changes;
  };
  for (const side of [1, -1]) {
    const [there, back] = [over(0, 180 * side), over(180 * side, 0)];
    expect(there.map(([to]) => to)).toEqual(["step", "back"]);
    expect(back.map(([to]) => to)).toEqual(["step", "front"]);
    expect(there[0]![1] - back[1]![1]).toBeGreaterThan(10);
    expect(there[1]![1] - back[0]![1]).toBeGreaterThan(10);
  }
});

it("keeps a foot on the ground where it stands", () => {
  const { limits } = stepping;
  for (const [turn, side] of [
    [0, "front"],
    [1.57, "step"],
  ] as const) {
    const stands = new Map<string, number[]>();
    for (let strides = 0; strides < 8; strides += 0.02) {
      const legs = { strides, share: 1 };
      const { moment } = actedMoment(limits, { ...STILL, turn }, legs, side);
      const [fx, fz] = moment.walk!.way;
      const gone = (strides * 2 * limits.halfStep) / STANCE;
      moment.walk!.legs.forEach(({ foot, ankle: [x, , z] }, leg) => {
        if (!foot.isOnGround) return;
        const key = `${leg}:${Math.floor(strides + leg / 2)}`;
        const at = x * fx + z * fz + gone;
        stands.set(key, [...(stands.get(key) ?? []), at]);
      });
    }
    expect(stands.size).toBeGreaterThan(10);
    for (const all of stands.values()) {
      expect(Math.max(...all) - Math.min(...all)).toBeLessThan(0.01);
    }
  }
});

/** Heads as a phone would record them, and wilder ones: seconds to a head. */
const RECORDED = HEAD_MOTIONS.map((motion) => ({
  name: motion,
  headsOf: (): ((t: number) => ActedHead) => {
    const headM = headPoseAt(motion, 0).position[1];
    const SIZE = { sizeM: headM / 0.88, headM };
    const map = createHeadBodyMap(SIZE);
    return (t) => {
      const pose = headPoseAt(motion, t);
      const m = map(pose, 1 / 30);
      return {
        ...{ turn: m.bodyYaw + 2 * t, neck: m.neckYaw, nod: m.headPitch },
        ...{ roll: m.headRoll, bodyNod: m.bodyPitch, bodyRoll: m.bodyRoll },
        ...{ rise: m.bob / SIZE.sizeM, hop: m.lift / SIZE.sizeM },
        lag: m.headLag / SIZE.sizeM,
      };
    };
  },
}));
const WILD = {
  name: "wild",
  headsOf: () => (t: number) => ({
    ...{ turn: 1.9 * t, neck: 1.6 * Math.sin(5.1 * t), nod: Math.sin(7.3 * t) },
    ...{ roll: 0.9 * Math.sin(4.3 * t), bodyNod: 0.33 * Math.sin(7.3 * t) },
    ...{ bodyRoll: 0.3 * Math.sin(4.3 * t), rise: 0.03 * Math.sin(9 * t) },
    ...{ hop: 0, lag: 0.04 * Math.sin(8 * t) },
  }),
};

describe.each([
  ...FIGURES.map((one) => ({
    id: one.id,
    make: () => actorOf(one.pixels, one),
  })),
  { id: "with a step", make: () => stepping },
])("$id", ({ make }) => {
  it("folds under no head, standing or walking", { timeout: 30_000 }, () => {
    const actor = make();
    const faults: string[] = [];
    for (const { name, headsOf } of [...RECORDED, WILD]) {
      const headAt = headsOf();
      let was: ReturnType<typeof sideSeen> | null = null;
      for (let n = 0; n < 200; n++) {
        const head = headAt(n / 30);
        const share = Math.min(1, Math.max(0, 1.5 * Math.sin(n / 25)));
        const isWalking = share > 0.2 && actor.limits.step !== undefined;
        was = sideSeen(was, head.turn, isWalking);
        const legs = { strides: n / 25, share };
        const { at, moment, skin } = bent(actor, head, legs, was);
        const { isFolded, most, least } = strainOf(skin, at, isAwayAt(moment));
        const where = `${name} at ${n}, ${was}, share ${share.toFixed(2)}`;
        if (isFolded) faults.push(`${where}: folded`);
        const { never } = BEARABLE;
        if (most > never.most) faults.push(`${where}: ${most.toFixed(2)}`);
        if (least >= never.least) continue;
        // Legs that are pressed by the walk itself are no fault of the head.
        const legsOnly = { ...STILL, turn: head.turn };
        const alone = bent(actor, legsOnly, legs, was);
        const own = strainOf(alone.skin, alone.at, isAwayAt(alone.moment));
        if (least < own.least) {
          faults.push(
            `${where}: ${least.toFixed(3)}, alone ${own.least.toFixed(3)}`,
          );
        }
      }
    }
    expect(faults).toEqual([]);
  });
});
