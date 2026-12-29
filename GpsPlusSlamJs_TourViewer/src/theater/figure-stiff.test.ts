/**
 * Why these tests matter: a face, a hat and a thing in a hand are what people
 * look at. One that bends like cloth is seen at once, long before anything
 * folds or tears.
 */
import { expect, it } from "vitest";
import { DRAWN_FIGURES } from "../checks/theater-skeleton/drawn-figures";
import { guardSkeleton, mageSkeleton } from "../test-support/set-skeletons";
import { cutTo, pixelsOfDrawn } from "../test-support/shape-pixels";
import { AT_REST, bendFigure, isAwayAt, strainOf } from "./figure-bend";
import { groundOf } from "./figure-ground";
import { createFigurePlayer, limitsOf, STRENGTH } from "./figure-player";
import { POSES } from "./figure-poses";
import { createSkin, type FigureSkin } from "./figure-skin";
import { planSheet } from "./library-sheet";
import { outOf, stickOf, withHeld, type Skeleton } from "./skeleton";
import { guessSkeleton } from "./skeleton-guess";

const HEADINGS = [0, 0.4, 0.8, 1.6, 2.4, 3.1, 4, 4.7, 5.5];
const LOOKS = 12;

/** Calls `see` with the bent mesh at many moments of every movement. */
function seeAll(
  skin: FigureSkin,
  { limbs }: Skeleton,
  strength: number,
  see: (at: Float32Array, isAway: boolean) => void,
): void {
  const limits = limitsOf(skin, limbs, strength);
  const player = createFigurePlayer(skin, limbs, {
    ...{ strength, limits, hasMouths: false },
  });
  const at = new Float32Array(2 * skin.count);
  for (const { id, seconds } of POSES) {
    for (const heading of HEADINGS) {
      for (let n = 0; n < LOOKS; n++) {
        const { moment } = player(id, (n / LOOKS) * seconds, heading);
        bendFigure(skin, moment, at);
        see(at, isAwayAt(moment));
      }
    }
  }
}

function drawn(id: string) {
  const whole = pixelsOfDrawn(DRAWN_FIGURES.find((one) => one.id === id)!);
  const { box, layout, sure } = planSheet([whole])!;
  return { pixels: cutTo(whole, box), layout, sure };
}

// A staff beside the figure, and a spear that lies over its body.
it.each(["mage", "guard"])(
  "moves what the hand of the %s holds as one stiff piece",
  (id) => {
    const { pixels, layout, sure } = drawn(id);
    const guess = guessSkeleton(pixels, layout, sure);
    const skeleton = id === "guard" ? guardSkeleton(guess) : guess;
    const skin = createSkin(groundOf(pixels), skeleton);
    const { count, x, y, below } = skin;
    const thing = skeleton.held!.L!;
    const own = Array.from({ length: count }, (_, i) => i).filter(
      (i) => outOf(thing, [x[i]!, 1 - y[i]! - below]) <= 0,
    );
    expect(own.length).toBeGreaterThan(20);
    let worst = 0;
    // The strongest movements bend the most.
    seeAll(skin, skeleton, STRENGTH.most, (at) => {
      // From three far points of it: then all of it is held.
      for (const a of [own[0]!, own[own.length >> 1]!, own.at(-1)!]) {
        for (const b of own) {
          const far = Math.hypot(
            at[2 * a]! - at[2 * b]!,
            at[2 * a + 1]! - at[2 * b + 1]!,
          );
          const drawnFar = Math.hypot(x[a]! - x[b]!, y[a]! - y[b]!);
          worst = Math.max(worst, Math.abs(far - drawnFar));
        }
      }
    });
    expect(worst).toBeLessThan(1e-4);
  },
  20_000,
);

// A staff that reaches the ground would lift the figure or let it sink. By hand
// its tip is seldom put on its very end.
it.each([1, 0.97, 0.94, 0.9, 0.8])(
  "stands on its feet and not on its staff, with its tip at %s",
  (tip) => {
    const skeleton = mageSkeleton();
    const { pixels } = drawn("mage");
    const staff = stickOf([0.227, 0.098], [0.227, tip]);
    const { soles, x } = createSkin(
      groundOf(pixels),
      withHeld(skeleton, "L", staff),
    );
    expect(soles.length).toBeGreaterThan(3);
    for (const { corners } of soles) expect(x[corners[0]]).toBeLessThan(0.2);
  },
);

// Paws marked as arms, or a figure that leans on its hand: without a sole there
// it would sink into the ground. The long stick stands for such an arm.
it("stands on an arm that reaches the ground and holds nothing", () => {
  const { held: _, ...skeleton } = mageSkeleton();
  const { soles, x } = createSkin(groundOf(drawn("mage").pixels), skeleton);
  expect(soles.some(({ corners }) => x[corners[0]]! > 0.2)).toBe(true);
});

// A sword in one hand says nothing about the other one, which it leans on.
it("stands on its free hand while the other one holds something", () => {
  const { held: _, ...skeleton } = mageSkeleton();
  const [hx, hy] = skeleton.points.handR;
  const sword = stickOf([hx, hy], [hx, hy - 0.2]);
  const { soles, x } = createSkin(
    groundOf(drawn("mage").pixels),
    withHeld(skeleton, "R", sword),
  );
  expect(soles.some(({ corners }) => x[corners[0]]! > 0.2)).toBe(true);
});

// The thing pulls softly at the shoe beside it, and that shoe still stands: if
// only the other one counted, the figure would sink when that one is lifted.
it("stands on a foot that the tip of a held thing is beside", () => {
  const { pixels, layout, sure } = drawn("arms-apart");
  const guess = guessSkeleton(pixels, layout, sure);
  const [fx, fy] = guess.points.footL;
  const blade = stickOf(guess.points.handL, [fx + 0.05, fy - 0.02]);
  const skin = createSkin(groundOf(pixels), withHeld(guess, "L", blade));
  const at = new Float32Array(2 * skin.count);
  const lift = { legR: 0.05, legL: 0 };
  bendFigure(skin, { ...AT_REST, lift }, at);
  let lowest = Infinity;
  for (let i = 0; i < skin.count; i++) {
    const isInPicture = skin.y[i]! >= 0;
    if (skin.x[i]! > 0 && isInPicture)
      lowest = Math.min(lowest, at[2 * i + 1]!);
  }
  expect(Math.abs(lowest)).toBeLessThan(0.015);
});

it("keeps a hat, a face and a long beard in shape in every movement", () => {
  const skeleton = mageSkeleton();
  const skin = createSkin(groundOf(drawn("mage").pixels), skeleton);
  const { index, x, y, neck } = skin;
  /** The beard narrows down to its tip, over the chest. */
  const isHead = (i: number): boolean => {
    const [aside, down] = [Math.abs(x[i]! - neck[0]), neck[1] - y[i]!];
    return down < 0.005
      ? aside < 0.2
      : down < 0.13 && aside < 0.055 * (1 - down / 0.14);
  };
  const own: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const corners = [...index.subarray(t, t + 3)];
    if (corners.every(isHead)) own.push(...corners);
  }
  expect(own.length).toBeGreaterThan(300);
  const head = { index: Uint32Array.from(own), x, y };
  let [most, least] = [0, Infinity];
  seeAll(skin, skeleton, STRENGTH.start, (at, isAway) => {
    const strain = strainOf(head, at, isAway);
    most = Math.max(most, strain.most);
    least = Math.min(least, strain.least);
  });
  // A face that slides as far as in the theater, under a seam that reaches up
  // into it, comes to 1.84 and 0.27.
  expect(most).toBeLessThan(1.4);
  expect(least).toBeGreaterThan(0.5);
});
