/**
 * Why these tests matter: a figure must never look torn, whatever a person
 * draws, wherever the points are put and however wild it moves. A triangle
 * that lies the other way round is a fold in its face, and one that is pulled
 * long is a smear.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DRAWN_FIGURES } from "../checks/theater-skeleton/drawn-figures";
import { BUILT_IN_OUTLINES } from "../test-support/built-in-outlines";
import { drawn, oval, rect } from "../test-support/figure-pixels";
import { guardSkeleton } from "../test-support/set-skeletons";
import { cutTo, pixelsOfDrawn } from "../test-support/shape-pixels";
import { bendFigure, isAwayAt, strainOf } from "./figure-bend";
import { groundOf } from "./figure-ground";
import {
  BEARABLE,
  createFigurePlayer,
  limitsOf,
  measureOwn,
  STRENGTH,
} from "./figure-player";
import { ACTS, POSES } from "./figure-poses";
import { createSkin, type FigureSkin } from "./figure-skin";
import { planSheet } from "./library-sheet";
import {
  stickOf,
  withHeld,
  withPoint,
  type Held,
  type Skeleton,
  type Spot,
} from "./skeleton";
import { guessSkeleton } from "./skeleton-guess";

const FIGURES = [
  ...BUILT_IN_OUTLINES.map((one) => ({ ...one, sure: "neck" as const })),
  ...DRAWN_FIGURES.map((figure) => {
    const whole = pixelsOfDrawn(figure);
    const { box, layout, sure } = planSheet([whole])!;
    return { id: figure.id, pixels: cutTo(whole, box), layout, sure };
  }),
];

/** The lowest of what stands, at a bent mesh. */
const lowestOf = ({ soles }: FigureSkin, at: Float32Array): number =>
  Math.min(
    ...soles.map(({ corners, parts }) =>
      corners.reduce((sum, i, k) => sum + at[2 * i + 1]! * parts[k]!, 0),
    ),
  );

/** Where a movement tears the figure or lifts it off the ground. */
function faultsOf(
  skeleton: Skeleton,
  pixels: Parameters<typeof groundOf>[0],
  strength: number,
  moments: readonly (readonly [part: number, heading: number])[],
): string[] {
  const faults: string[] = [];
  const skin = createSkin(groundOf(pixels), skeleton);
  const limits = limitsOf(skin, skeleton.limbs, strength);
  const player = createFigurePlayer(skin, skeleton.limbs, {
    ...{ strength, limits, hasMouths: false },
  });
  const at = new Float32Array(2 * skin.count);
  for (const { id, seconds } of POSES) {
    for (const [part, heading] of moments) {
      // No two steps of a walk are alike: it is looked at for longer.
      const long = id === "walking" ? 9.7 * seconds : seconds;
      const { moment } = player(id, part * long, heading);
      bendFigure(skin, moment, at);
      const strain = strainOf(skin, at, isAwayAt(moment));
      const where = `${id} at ${part}, turned by ${heading}`;
      if (strain.isFolded) faults.push(`${where}: folded`);
      if (strain.most > BEARABLE.never.most) {
        faults.push(`${where}: stretched ${strain.most} times`);
      }
      if (strain.least < BEARABLE.never.least) {
        faults.push(`${where}: pressed to ${strain.least}`);
      }
      // Right beside a held thing it bears more, but no fold either.
      const { most, least } = BEARABLE.never.beside;
      if (strain.beside.most > most || strain.beside.least < least) {
        faults.push(`${where}: ${strain.beside.least} beside what it holds`);
      }
      // The feet of a walk are nearer and farther on the ground:
      // `figure-walk.property.test.ts` looks at those.
      if (moment.walk !== undefined) continue;
      const high = lowestOf(skin, at) - moment.hop;
      if (!(Math.abs(high) < 1e-5)) faults.push(`${where}: ${high} too high`);
    }
  }
  return faults;
}

const MOMENTS = Array.from(
  { length: 48 },
  (_, n) => [n / 48, n % 3 === 0 ? 0 : (n * 2.4) % (2 * Math.PI)] as const,
);

/** Turned a little, where an arm goes from all of its way to a third of it. */
const A_LITTLE = MOMENTS.map(
  ([part], n) => [part, (((n * 7) % 13) - 6) * 0.13] as const,
);

describe.each(FIGURES)("$id", ({ pixels, layout, sure }) => {
  const guess = guessSkeleton(pixels, layout, sure);

  it.each([STRENGTH.start, STRENGTH.most])(
    "stays whole and on the ground in every movement at strength %d",
    (strength) =>
      expect(
        faultsOf(guess, pixels, strength, [...MOMENTS, ...A_LITTLE]),
      ).toEqual([]),
    30_000,
  );
});

// Two stiff things side by side are pushed into each other when a body gets
// narrower in a turn; one over the body pulls at the robe and the legs.
describe("a figure with something in its hands", () => {
  const { pixels, layout, sure } = FIGURES.find(({ id }) => id === "guard")!;
  const one = guardSkeleton(guessSkeleton(pixels, layout, sure));
  const axe: Held = {
    ...{ end: [-0.1, 0.45], tip: [0.02, 0.6], side: [-0.09, 0.62] },
  };
  const two = withHeld(
    withHeld(one, "R", axe),
    "L",
    stickOf([0.08, 0.37], [0.09, 0.66]),
  );
  it.each([
    { name: "a spear", skeleton: one, strength: STRENGTH.start },
    { name: "a spear", skeleton: one, strength: STRENGTH.most },
    { name: "an axe and a knife", skeleton: two, strength: STRENGTH.start },
    { name: "an axe and a knife", skeleton: two, strength: STRENGTH.most },
  ])(
    "stays whole with $name at strength $strength",
    ({ skeleton, strength }) =>
      expect(
        faultsOf(skeleton, pixels, strength, [...MOMENTS, ...A_LITTLE]),
      ).toEqual([]),
    30_000,
  );
});

// A strike goes on with the drawing of its own, whose mesh differs: small lines
// at the hand, a sleeve that is wider. It is bent by what the first one does,
// and must not fold where that one does not.
// In the other row the first drawing has a blade in its right hand, and the
// second one more at its left. If each mesh chose the arm that strikes, the
// second one would be measured with the left arm and torn by the right one.
it.each([
  { name: "with nothing in its hands", blade: null, more: null },
  { name: "with a blade that only the first shows", blade: "R", more: "L" },
] as const)(
  "stays whole when another drawing takes over the movement, $name",
  ({ blade, more }) => {
    const { pixels, layout, sure } = FIGURES.find(
      ({ id }) => id === "arms-apart",
    )!;
    const { width, height } = pixels;
    const skeleton = guessSkeleton(pixels, layout, sure);
    const { points } = skeleton;
    const { armR, armL } = skeleton.limbs;
    const limbs = blade
      ? {
          ...skeleton.limbs,
          armR: { ...armR, swings: false },
          armL: { ...armL, swings: false },
        }
      : skeleton.limbs;
    const inHand = (side: "R" | "L") => {
      const [hx, hy] = points[`hand${side}`];
      return [width / 2 + hx * height, hy * height] as const;
    };
    const bladeIn = (side: "R" | "L") => {
      const [cx, cy] = inHand(side);
      return rect(cx - 0.03 * height, cy, 0.06 * height, 0.3 * height);
    };
    const [cx, cy] = inHand("R");
    const lines = [
      rect(cx - 0.03 * height, cy - 0.12 * height, 0.05 * height, 0.1 * height),
      rect(cx - 0.06 * height, cy + 0.05 * height, 0.05 * height, 6),
    ];
    // It hangs from the forearm to the body, so that this arm bears little.
    const cloth = rect(
      ...([cx + 0.02 * height, cy - 0.1 * height] as const),
      ...([0.12 * height, 0.05 * height] as const),
    );
    const withAll = (shapes: Parameters<typeof drawn>[2]) => {
      const other = drawn(width, height, shapes);
      const data = pixels.data.map((v, i) => Math.max(v, other.data[i]!));
      return { ...pixels, data };
    };
    const [skin, own] = [
      withAll(blade ? [bladeIn(blade)] : []),
      withAll([...lines, ...(more ? [bladeIn(more), cloth] : [])]),
    ].map((one) => createSkin(groundOf(one), skeleton)) as [
      FigureSkin,
      FigureSkin,
    ];
    const strength = STRENGTH.most;
    let limits = limitsOf(skin, limbs, strength);
    for (const id of ACTS) {
      const measuring = measureOwn(own, strength, limits, id);
      for (;;) {
        const { done, value } = measuring.next();
        if (!done) continue;
        limits = value;
        break;
      }
    }
    const player = createFigurePlayer(skin, limbs, {
      ...{ strength, limits, hasMouths: false },
    });
    for (const mesh of [skin, own]) {
      const at = new Float32Array(2 * mesh.count);
      for (const { id, seconds } of POSES) {
        if (!(ACTS as readonly string[]).includes(id)) continue;
        for (const [part, heading] of [...MOMENTS, ...A_LITTLE]) {
          const { moment } = player(id, part * seconds, heading);
          bendFigure(mesh, moment, at);
          const { isFolded, most } = strainOf(mesh, at, isAwayAt(moment));
          const where = `${id} at ${part}, turned by ${heading}`;
          expect([where, isFolded]).toEqual([where, false]);
          expect(most).toBeLessThan(BEARABLE.never.most);
        }
      }
    }
  },
  30_000,
);

// A blade is wider than what counts as held, and a person who looks at the
// strike sees at once when the empty hand makes it.
it.each(["R", "L"] as const)("strikes with the blade in hand %s", (side) => {
  const { pixels, layout, sure } = FIGURES.find(
    ({ id }) => id === "arms-apart",
  )!;
  const { width, height } = pixels;
  const skeleton = guessSkeleton(pixels, layout, sure);
  const [hx, hy] = skeleton.points[`hand${side}`];
  const [cx, cy] = [width / 2 + hx * height, hy * height];
  const blade = drawn(width, height, [
    rect(cx - 0.03 * height, cy, 0.06 * height, 0.3 * height),
  ]);
  const data = pixels.data.map((v, i) => Math.max(v, blade.data[i]!));
  const { armR, armL } = skeleton.limbs;
  const limbs = {
    ...skeleton.limbs,
    armR: { ...armR, swings: false },
    armL: { ...armL, swings: false },
  };
  const skin = createSkin(groundOf({ ...pixels, data }), skeleton);
  const player = createFigurePlayer(skin, limbs, {
    ...{ strength: 1, limits: limitsOf(skin, limbs, 1), hasMouths: false },
  });
  const { seconds } = POSES.find(({ id }) => id === "strike")!;
  const raised = player("strike", 0.44 * seconds, 0).moment.limbs;
  // The one that strikes goes out and up, the other one only swings along.
  const out = side === "R" ? -raised.armR.upper : raised.armL.upper;
  const other = side === "R" ? raised.armL.upper : raised.armR.upper;
  expect(out).toBeGreaterThan(2 * Math.abs(other));
});

// A nod is at its deepest for a moment only. With the neck point near the
// chin the mesh between them can be pressed flat there, and only there.
it("stays whole at the deepest of a nod, looked at from the side", () => {
  const { pixels, layout, sure } = FIGURES.find(
    ({ id }) => id === "arms-apart",
  )!;
  const guess = guessSkeleton(pixels, layout, sure);
  const [x, y] = guess.points.neck;
  const skeleton = withPoint(
    guess,
    "neck",
    [x - 0.05, y - 0.05],
    pixels.width / pixels.height,
  );
  const turned = MOMENTS.map(([part]) => [part, Math.PI / 4] as const);
  expect(faultsOf(skeleton, pixels, STRENGTH.most, turned)).toEqual([]);
}, 30_000);

// A shield beside a head is pressed against it when the body turns. A turn that
// is too much must not take the movement of the arms and legs with it.
it("still walks with a shield beside its head", () => {
  const whole = drawn(480, 400, [
    oval(200, 42, 32, 38),
    rect(185, 70, 30, 30),
    rect(150, 90, 100, 130),
    rect(155, 215, 38, 180),
    rect(207, 215, 38, 180),
    // The shield, with a narrow gap to the head.
    rect(239, 40, 140, 180),
  ]);
  const { box, layout, sure } = planSheet([whole])!;
  const pixels = cutTo(whole, box);
  const skeleton = guessSkeleton(pixels, layout, sure);
  const skin = createSkin(groundOf(pixels), skeleton);
  const { follow } = limitsOf(skin, skeleton.limbs, STRENGTH.start);
  for (const { rest } of follow.walking) expect(rest).toBeGreaterThan(0.5);
}, 30_000);

it("does so wherever the points of a figure are put", () => {
  const by = fc.double({ min: -0.05, max: 0.05, noNaN: true });
  const names = ["handR", "elbowL", "hips", "kneeR", "neck"] as const;
  fc.assert(
    fc.property(
      fc.constantFrom(...FIGURES),
      fc.array(fc.tuple(by, by), { minLength: 5, maxLength: 5 }),
      fc.double({ min: STRENGTH.least, max: STRENGTH.most, noNaN: true }),
      ({ pixels, layout, sure }, ways, strength) => {
        const guess = guessSkeleton(pixels, layout, sure);
        const skeleton = names.reduce((all, name, i) => {
          const [x, y] = all.points[name];
          const to: Spot = [x + ways[i]![0], y + ways[i]![1]];
          return withPoint(all, name, to, pixels.width / pixels.height);
        }, guess);
        const some = [MOMENTS, A_LITTLE].flatMap((all) =>
          all.filter((_, n) => n % 4 === 1),
        );
        expect(faultsOf(skeleton, pixels, strength, some)).toEqual([]);
      },
    ),
    { numRuns: 4, endOnFailure: true },
  );
}, 60_000);
