/**
 * Why these tests matter: a walk is believed as long as the foot that stands
 * does not slide, no leg gets longer, and nothing folds. Legs that swing in the
 * plane of a picture from the front open and close like scissors.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DRAWN_FIGURES } from "../checks/theater-skeleton/drawn-figures";
import { standingFigure, stepFigure } from "../test-support/step-figure";
import { cutTo, pixelsOfDrawn } from "../test-support/shape-pixels";
import { AT_REST, bendFigure, strainOf } from "./figure-bend";
import { STANCE, stridesAt } from "./figure-gait";
import { groundOf } from "./figure-ground";
import {
  BEARABLE,
  createFigurePlayer,
  HIDDEN,
  limitsOf,
  measureStep,
  STRENGTH,
  type OwnWalk,
  type StepLimits,
} from "./figure-player";
import { createSkin, type FigureSkin } from "./figure-skin";
import { walkPose, type StepFeet, type WalkPose } from "./figure-walk";
import { planSheet } from "./library-sheet";
import { type Skeleton, type Spot } from "./skeleton";
import { guessSkeleton } from "./skeleton-guess";
import { seenStep, stepSkeleton } from "./step-guess";
import { createStepSkin } from "./step-skin";

const SEED = 41;
const AS_IT_IS = { high: 1, above: 0 };

const front = (() => {
  const pixels = standingFigure();
  const { layout, sure } = planSheet([pixels])!;
  const skeleton = guessSkeleton(pixels, layout, sure);
  return { skeleton, skin: createSkin(groundOf(pixels), skeleton) };
})();
const stepOf = (how: Parameters<typeof stepFigure>[0]) => {
  const seen = seenStep(stepFigure(how))!;
  const { skeleton, feet } = stepSkeleton(seen, front.skeleton, AS_IT_IS);
  return { skin: createStepSkin(seen.ground, skeleton), feet };
};
const step = stepOf({ rear: -0.2, front: 0.35 });
const skirted = stepOf({ rear: -0.2, front: 0.35, skirt: 50 });
/** One that bears a strength of 0.65 and not one of 0.7. */
const tight = stepOf({ rear: -0.2, front: 0.35, skirt: 60 });
/** Its knees stand out to its sides. */
const bent = (() => {
  const { skin } = front;
  const kneesOut = (leg: "legR" | "legL", by: number): readonly Spot[] => {
    const [hip, [x, y], foot] = skin.joints[leg] as [Spot, Spot, Spot];
    return [hip, [x + by, y], foot];
  };
  const legs = { legR: kneesOut("legR", -0.05), legL: kneesOut("legL", 0.05) };
  return { skin: { ...skin, joints: { ...skin.joints, ...legs } } };
})();

type Drawing = { readonly skin: FigureSkin; readonly feet?: StepFeet };
const poseOf = (
  { skin, feet }: Drawing,
  second: number,
  heading: number,
  strength: number,
  seed = SEED,
): WalkPose =>
  walkPose(skin, {
    ...{ seed, second, heading, strength, legs: 1, upper: 1, narrow: 1 },
    swings: { armR: 1, armL: 1, legR: 1, legL: 1 },
    ...(feet && { feet }),
  });

const CASES = [
  { name: "from the front", drawing: front, headings: [0, 0.4, 1.57, 2.8] },
  { name: "with bent knees", drawing: bent, headings: [0, 0.4, 1.57, 2.8] },
  { name: "of a step", drawing: step, headings: [0.8, 1.2, 1.57] },
] as const;
const long = (a: readonly number[], b: readonly number[]): number =>
  Math.hypot(...a.map((v, i) => v - (b[i] ?? 0)));
const STRENGTHS = [STRENGTH.least, STRENGTH.start, STRENGTH.most];

describe.each(CASES)("the drawing $name", ({ drawing, headings }) => {
  it.each(STRENGTHS)(
    "keeps a foot on the ground where it stands, at strength %d",
    (strength) => {
      for (const heading of headings) {
        /** Where each foot is on the ground that goes by, by its step. */
        const stands = new Map<string, number[][]>();
        for (let second = 0; second < 12; second += 0.02) {
          const pose = poseOf(drawing, second, heading, strength);
          const [fx, fz] = pose.way;
          const strides = stridesAt(SEED, second);
          const gone = (strides * 2 * pose.step) / STANCE;
          pose.legs.forEach(({ foot, ankle: [x, y, z] }, leg) => {
            if (!foot.isOnGround) return;
            const key = `${leg}:${Math.floor(strides + leg / 2)}`;
            const at = [x + fx * gone, y, z + fz * gone];
            stands.set(key, [...(stands.get(key) ?? []), at]);
          });
        }
        expect(stands.size).toBeGreaterThan(15);
        for (const all of stands.values()) {
          for (const axis of [0, 1, 2]) {
            const line = all.map((at) => at[axis]!);
            const moved = Math.max(...line) - Math.min(...line);
            expect(moved).toBeLessThan(0.01);
          }
        }
      }
    },
  );

  // Why: hips that do not go down far enough pull the leg off its foot.
  it("reaches each foot with legs that keep their length", () => {
    const { joints } = drawing.skin;
    for (const heading of headings) {
      for (let second = 0; second < 12; second += 0.05) {
        const { legs } = poseOf(drawing, second, heading, STRENGTH.most);
        for (const { name, hip, knee, ankle } of legs) {
          const [h, k, f] = joints[name] as readonly [Spot, Spot, Spot];
          expect(long(hip, knee)).toBeCloseTo(long(h, k), 3);
          expect(long(knee, ankle)).toBeCloseTo(long(k, f), 3);
        }
      }
    }
  });

  // Why: this is what made a walk look like a jumping jack.
  it("never opens the legs wider than the step, at the wild end", () => {
    const { legR, legL } = drawing.skin.joints;
    for (const heading of headings) {
      for (let second = 0; second < 12; second += 0.02) {
        const pose = poseOf(drawing, second, heading, STRENGTH.most);
        const [r, l] = pose.legs.map(({ ankle }) => ankle[0]);
        const [aside] = pose.way;
        // Chance makes a step a fifth longer, and puts a foot a little aside.
        const most = 2 * pose.step * 1.2 * Math.abs(aside) + 0.035;
        // Those of the standing figure are apart by themselves.
        const own = legL[2]![0] - legR[2]![0];
        expect(Math.abs(l! - r!)).toBeLessThan(
          most + ("feet" in drawing ? own / 4 : own),
        );
      }
    }
  });
});

// Why: every character has a seed of its own, and the slider and the ring go
// anywhere. What holds for one walk has to hold for all of them.
describe("in every walk", () => {
  const drawings = { front, bent, step };
  const walk = fc.record({
    of: fc.constantFrom("front" as const, "bent" as const, "step" as const),
    seed: fc.nat(99_999),
    begin: fc.double({ min: 0, max: 600, noNaN: true }),
    aside: fc.double({ min: 0, max: 1, noNaN: true }),
    strength: fc.double({
      ...{ min: STRENGTH.least, max: STRENGTH.most, noNaN: true },
    }),
  });
  type Walk = typeof walk extends fc.Arbitrary<infer T> ? T : never;
  const posesOf = ({ of, seed, begin, aside, strength }: Walk) =>
    Array.from({ length: 50 }, (_, n) => {
      const second = begin + n * 0.03;
      // The drawing of a step is seen from the side only.
      const heading =
        of === "step" ? 0.8 + aside * 0.9 : (aside * 2 - 1) * Math.PI;
      const pose = poseOf(drawings[of], second, heading, strength, seed);
      return { pose, strides: stridesAt(seed, second) };
    });

  it("a foot that stands does not slide", () => {
    fc.assert(
      fc.property(walk, (one) => {
        const stands = new Map<string, number[][]>();
        for (const { pose, strides } of posesOf(one)) {
          const [fx, fz] = pose.way;
          const gone = (strides * 2 * pose.step) / STANCE;
          pose.legs.forEach(({ foot, ankle: [x, y, z] }, leg) => {
            if (!foot.isOnGround) return;
            const key = `${leg}:${Math.floor(strides + leg / 2)}`;
            const at = [x + fx * gone, y, z + fz * gone];
            stands.set(key, [...(stands.get(key) ?? []), at]);
          });
        }
        for (const all of stands.values()) {
          for (const axis of [0, 1, 2]) {
            const line = all.map((at) => at[axis]!);
            expect(Math.max(...line) - Math.min(...line)).toBeLessThan(0.01);
          }
        }
      }),
    );
  });

  it("legs keep their length", () => {
    fc.assert(
      fc.property(walk, (one) => {
        const { joints } = drawings[one.of].skin;
        for (const { pose } of posesOf(one)) {
          for (const { name, hip, knee, ankle } of pose.legs) {
            const [h, k, f] = joints[name] as readonly [Spot, Spot, Spot];
            expect(long(hip, knee)).toBeCloseTo(long(h, k), 3);
            expect(long(knee, ankle)).toBeCloseTo(long(k, f), 3);
          }
        }
      }),
    );
  });
});

it("steps mainly to the viewer in a picture from the front", () => {
  const [aside, near] = poseOf(front, 1, Math.PI / 2, 1).way;
  expect(Math.abs(aside)).toBeLessThan(0.4);
  expect(near).toBeGreaterThan(0.9);
});

function limitsOfStep(
  { skin, feet }: typeof step,
  strength: number,
  walk: OwnWalk = { seed: SEED },
  limbs = front.skeleton.limbs,
): StepLimits {
  const arms = { free: "R", holder: "R", laden: [] } as const;
  const measuring = measureStep(skin, feet, limbs, strength, { arms, walk });
  for (;;) {
    const { done, value } = measuring.next();
    if (done) return value;
  }
}
const limitsOfFront = (strength: number, walk: OwnWalk = { seed: SEED }) =>
  limitsOf(front.skin, front.skeleton.limbs, strength, walk);
/** Measured once: it takes a second. How far an arm swings is a rule of the
 *  player on top of it, so the tests of the arms change only what it reads. */
const measured = limitsOfFront(1);

describe("the drawing of a step in the player", () => {
  const limits = limitsOfFront(STRENGTH.start);
  const player = createFigurePlayer(front.skin, front.skeleton.limbs, {
    ...{ strength: STRENGTH.start, limits, hasMouths: false },
    step: limitsOfStep(step, STRENGTH.start),
  });

  // Why: the drawing goes to the right. To the left it has to be turned round,
  // and to the viewer and away from him it is the wrong one.
  it("is seen from the side, and the other way round to the left", () => {
    const seen = (deg: number) => {
      const { isOwn, isMirrored } = player(
        ...(["walking", 1, (deg * Math.PI) / 180] as const),
      );
      return [isOwn, isMirrored === true];
    };
    expect(seen(0)).toEqual([false, false]);
    for (const deg of [48, 90]) {
      expect(seen(deg)).toEqual([true, false]);
      expect(seen(360 - deg)).toEqual([true, true]);
    }
    expect(seen(180)).toEqual([false, false]);
  });

  // Why: the skirt between two legs that pass each other has to fold, hidden
  // by the leg. All else must stay whole, and so must it look at first sight.
  it.each([
    { name: "trousers", drawing: step, strength: STRENGTH.start },
    { name: "trousers", drawing: step, strength: STRENGTH.most },
    { name: "a skirt", drawing: skirted, strength: STRENGTH.most },
  ])("folds nothing with $name at $strength", ({ drawing, strength }) => {
    const { skin } = drawing;
    const own = createFigurePlayer(front.skin, front.skeleton.limbs, {
      ...{ strength, limits: limitsOfFront(strength), hasMouths: false },
      step: limitsOfStep(drawing, strength),
    });
    const at = new Float32Array(2 * skin.count);
    const { seams, ...bare } = skin;
    expect(seams!.includes(1)).toBe(true);
    for (let n = 0; n < 60; n++) {
      const heading = 0.8 + (n % 5) * 0.18;
      const { moment } = own("walking", n * 0.37, heading);
      bendFigure(skin, moment, at);
      const strain = strainOf(skin, at);
      expect([n, strain.isFolded]).toEqual([n, false]);
      expect(strain.most).toBeLessThan(BEARABLE.never.most);
      expect(strain.least).toBeGreaterThan(BEARABLE.never.least);
      expect(strain.seams.most).toBeLessThan(1.2 * HIDDEN.most);
      expect(foldedIn(bare, at)).toBeLessThan(1.5 * HIDDEN.folded);
    }
  });

  // Why: a drawing that bears nothing of a walk would stand there stiff, and
  // the one from the front could walk.
  it("is not seen when it bears nothing of the walk", () => {
    const stiff = { ...limitsOfStep(step, 1), follow: { head: 0, rest: 0 } };
    const other = createFigurePlayer(front.skin, front.skeleton.limbs, {
      ...{ strength: 1, limits: measured, hasMouths: false },
      step: stiff,
    });
    const [one, two] = [0, 0.5].map((second) => other("walking", second, 0.9));
    expect(one!.isOwn).toBe(false);
    expect(one!.moment.walk!.legs).not.toEqual(two!.moment.walk!.legs);
  });

  // Why: the slider goes from calm to wild in steps of 0.05. A figure that
  // bears no wild walk moved less there than in the middle, or one step of the
  // slider further.
  it.each([
    { name: "trousers", drawing: step, all: [0.2, 0.6, 1, 1.4, 1.8] },
    { name: "a skirt", drawing: skirted, all: [0.2, 0.6, 1, 1.4, 1.8] },
    { name: "a tight skirt", drawing: tight, all: [0.6, 0.65, 0.7, 0.75, 0.8] },
  ])("never steps shorter with more strength in $name", ({ drawing, all }) => {
    const steps = all.map((strength) => {
      const { walker, follow } = limitsOfStep(drawing, strength);
      return walkPose(drawing.skin, {
        ...{ ...walker, second: 1, heading: 1.2 },
        ...{ upper: follow.head, legs: follow.rest },
      }).step;
    });
    steps.slice(1).forEach((far, n) => {
      expect(far).toBeGreaterThanOrEqual(steps[n]! - 1e-6);
    });
  });
});

/** The part of the picture that lies the other way round. */
function foldedIn(
  { index, firm, x, y }: Omit<FigureSkin, "seams">,
  at: Float32Array,
): number {
  let [folded, all] = [0, 0];
  for (let t = 0; t < firm; t += 3) {
    const [a, b, c] = [index[t]!, index[t + 1]!, index[t + 2]!];
    const size = (of: (i: number, axis: 0 | 1) => number): number =>
      (of(b, 0) - of(a, 0)) * (of(c, 1) - of(a, 1)) -
      (of(c, 0) - of(a, 0)) * (of(b, 1) - of(a, 1));
    const was = size((i, axis) => (axis === 0 ? x : y)[i]!);
    const is = size((i, axis) => at[2 * i + axis]!);
    all += Math.abs(was);
    if (was * is <= 0) folded += Math.abs(is);
  }
  return folded / all;
}

describe("the arms", () => {
  // Why: a person may say it of an arm that the guess was not sure of. Then the
  // guess no longer counts, neither from the front nor from the side.
  it("stand still in both drawings when a person said so of an unsure one", () => {
    const { limbs } = front.skeleton;
    const armR = { ...limbs.armR, swings: false, isHeldStill: true as const };
    const asked = { ...limbs, armR };
    const walk = { seed: SEED, unsure: ["R", "L"] as const };
    expect(swingOf(asked, walk)).toBe(0);
    const { swings } = limitsOfStep(step, 1, walk, asked).walker;
    expect([swings.armR, swings.armL]).toEqual([0, 1]);
  });

  // Why: the same for one with something in its hand, which swings a little.
  // That a figure with a sword is measured as such is tested with the measuring.
  it("stand still with something in the hand when a person said so", () => {
    const { limbs } = front.skeleton;
    const armR = { ...limbs.armR, swings: false };
    const laden = ["R"] as const;
    const limits = { ...measured, arms: { ...measured.arms, laden } };
    const [none, asked] = [armR, { ...armR, isHeldStill: true as const }].map(
      (one) => {
        const own = { ...limbs, armR: one };
        const player = createFigurePlayer(front.skin, own, {
          ...{ strength: 1, limits, hasMouths: false },
        });
        return player("walking", 0.3, 0).moment.walk!.ask.swings.armR;
      },
    );
    expect(none).toBeGreaterThan(0);
    expect(asked).toBe(0);
  });

  const swingOf = (limbs: Skeleton["limbs"], walk: OwnWalk): number => {
    const limits = { ...measured, walk };
    const player = createFigurePlayer(front.skin, limbs, {
      ...{ strength: 1, limits, hasMouths: false },
    });
    const all = Array.from(
      { length: 24 },
      (_, n) => player("walking", n * 0.05, 0).moment.limbs.armR.upper,
    );
    return Math.max(...all) - Math.min(...all);
  };
  // Why: a person who holds an arm still means it. An arm that only the guess
  // was not sure of must not hang like a board.
  it("stand still where a person wants it, and swing little where nobody knows", () => {
    const { limbs } = front.skeleton;
    const still = { ...limbs, armR: { ...limbs.armR, swings: false } };
    const free = { ...limbs, armR: { ...limbs.armR, swings: true } };
    const all = swingOf(free, { seed: SEED });
    const some = swingOf(still, { seed: SEED, unsure: ["R"] });
    expect(all).toBeGreaterThan(0.1);
    expect(some).toBeGreaterThan(0.2 * all);
    expect(some).toBeLessThan(0.6 * all);
    expect(swingOf(still, { seed: SEED })).toBe(0);
  });
});

// Why: a leg can only be held still by a person, and it went on walking in the
// drawing of a step, which is the one that is seen first.
it("holds a leg still in the drawing of a step, and moves the other", () => {
  const { limbs } = front.skeleton;
  const legR = { ...limbs.legR, swings: false };
  const { walker, follow } = limitsOfStep(
    step,
    1,
    { seed: SEED },
    {
      ...limbs,
      legR,
    },
  );
  expect(follow.rest).toBeGreaterThan(0);
  const xs = Array.from({ length: 24 }, (_, n) =>
    walkPose(step.skin, {
      ...{ ...walker, second: n * 0.05, heading: 1.2 },
      ...{ upper: follow.head, legs: follow.rest },
    }).legs.map(({ ankle }) => ankle[0]),
  );
  const [right, left] = [0, 1].map((leg) => {
    const line = xs.map((one) => one[leg]!);
    return Math.max(...line) - Math.min(...line);
  });
  expect(right).toBeLessThan(1e-9);
  expect(left).toBeGreaterThan(0.05);
});

// Why: a point in the middle of a longer side has no place of its own. Left
// behind, the picture opens there.
it("leaves no gap in the mesh", () => {
  const whole = pixelsOfDrawn(DRAWN_FIGURES[0]!);
  const { box, layout, sure } = planSheet([whole])!;
  const pixels = cutTo(whole, box);
  const skin = createSkin(
    ...([groundOf(pixels), guessSkeleton(pixels, layout, sure)] as const),
  );
  expect(skin.ties.length).toBeGreaterThan(0);
  const at = new Float32Array(2 * skin.count);
  const walk = poseOf({ skin }, 1.3, 0.5, 1);
  bendFigure(skin, { ...AT_REST, walk }, at);
  for (let t = 0; t < skin.ties.length; t += 3) {
    const [m, a, b] = skin.ties.subarray(t, t + 3) as unknown as number[];
    for (const axis of [0, 1]) {
      const middle = (at[2 * a! + axis]! + at[2 * b! + axis]!) / 2;
      expect(at[2 * m! + axis]).toBeCloseTo(middle, 5);
    }
  }
});
