/**
 * The mesh for the drawing of a step. There the legs pass each other, and what
 * the figure wears hangs before them and is moved by both.
 *
 * Sidecar: `step-skin.ts.md`.
 */

import { MathUtils } from "three";
import type { Ground } from "./figure-ground";
import {
  BONE,
  BONES,
  createSkin,
  MOST_BONES,
  type FigureSkin,
} from "./figure-skin";
import { SIDES, type Skeleton, type Spot } from "./skeleton";
import type { Clothes } from "./step-guess";

/** From this share of a point on, a leg counts for it. */
const SOME = 0.02;
/** From this share of both on, a place hangs on two bones. */
const TOUCH = 0.08;
/** A leg that passes lies over what is no higher than this over its hip. */
const OVER_HIP = 0.03;
/** Lengths are parts of the picture's height. */
const CLOTH = {
  /** So much of a leg's movement the cloth over it takes, the rest is that of
   *  the hips: with all of it, the cloth of both legs would cross. */
  follows: 0.6,
  /** Over this way from where a leg comes out of the cloth on, it goes over
   *  into its own movement. */
  hem: 0.07,
  /** From one leg to the other the cloth goes over in so many times the way
   *  between them. */
  across: 1.7,
  /** The same for a tip of it that hangs between the legs, from the edge of
   *  the leg on. */
  tip: 0.01,
  /** Over this way about the hips it begins to follow. */
  hips: 0.06,
  /** And over this one about the knees it goes over to the lower leg. */
  knee: 0.08,
} as const;
/** How far behind the body the legs lie. The cloth lies before both, but that of
 *  the nearer leg before that of the other: so little of the leg's it is. */
const LAYER = { legR: -0.6, legL: -1.2, cloth: 0.1, edge: 0.02 } as const;

const { clamp, lerp, smoothstep } = MathUtils;
const LEGS = ["legR", "legL"] as const;

/** What of a place is cloth, softly for how it moves and sharply for what it
 *  lies over, and how it hangs there. */
function clothIn(
  { joints, below }: Pick<FigureSkin, "joints" | "below">,
  { out, between }: Clothes,
) {
  const [outR, outL] = SIDES.map((side): Spot => {
    const [x, y] = out[side];
    return [x, 1 - y - below];
  }) as [Spot, Spot];
  const hipY = joints.legR[0]![1];
  const outAt = (x: number): number =>
    lerp(outR[1], outL[1], clamp((x - outR[0]) / (outL[0] - outR[0]), 0, 1));
  return {
    shareAt(x: number, y: number): readonly [moves: number, lies: number] {
      const over = y - outAt(x);
      const tip = smoothstep(between([x, 1 - y - below]), 0, CLOTH.tip);
      // The edge of the cloth is all cloth: ragged, it would be torn apart.
      const above = (way: number): number =>
        Math.max(tip, smoothstep(over, -way, 0));
      return [above(CLOTH.hem), above(LAYER.edge)];
    },
    /** Of the hips and of the upper and lower part of each leg. */
    pullsAt(x: number, y: number): ReadonlyMap<number, number> {
      const follows =
        CLOTH.follows * smoothstep(hipY - y, -CLOTH.hips / 2, CLOTH.hips / 2);
      const down = clamp((hipY - y) / Math.max(0.02, hipY - outAt(x)), 0, 1);
      const [xR, xL] = [
        lerp(joints.legR[0]![0], outR[0], down),
        lerp(joints.legL[0]![0], outL[0], down),
      ];
      const half = Math.max(0.01, (CLOTH.across * (xL - xR)) / 2);
      const toL = smoothstep(x - (xR + xL) / 2, -half, half);
      const pulls = new Map<number, number>([[BONE.hips, 1 - follows]]);
      for (const [leg, own] of [
        ["legR", 1 - toL],
        ["legL", toL],
      ] as const) {
        const under = joints[leg][1]![1] - y;
        const low = smoothstep(under, -CLOTH.knee / 2, CLOTH.knee / 2);
        pulls.set(BONE[leg], follows * own * (1 - low));
        pulls.set(BONE[leg] + 1, follows * own * low);
      }
      return pulls;
    },
  };
}

export function createStepSkin(
  ground: Ground,
  skeleton: Skeleton,
  clothes: Clothes,
): FigureSkin {
  const skin = createSkin(ground, skeleton);
  const { count, index, firm, x, y } = skin;
  const bones = skin.bones.slice();
  const shares = skin.shares.slice();
  const cloth = clothIn(skin, clothes);
  const covered = skin.joints.legR[0]![1] + OVER_HIP;
  /** Both legs pull at it, where they pass. */
  const isBetween = new Uint8Array(count);
  const legLayers = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const own = new Float32Array(BONES);
    for (let k = i * MOST_BONES; k < (i + 1) * MOST_BONES; k++) {
      own[bones[k]!]! += shares[k]!;
    }
    const [moves, lies] = cloth.shareAt(x[i]!, y[i]!);
    const pulls = cloth.pullsAt(x[i]!, y[i]!);
    /** Of the arms, the chest and the head nothing changes. */
    const lower = [...pulls.keys()].reduce((sum, bone) => sum + own[bone]!, 0);
    const legsOf = (leg: (typeof LEGS)[number]): number =>
      own[BONE[leg]]! + own[BONE[leg] + 1]!;
    if (moves > 0 && lower > 0) {
      for (const [bone, pull] of pulls) {
        own[bone] = lerp(own[bone]!, lower * pull, moves);
      }
      const most = [...own.entries()]
        .sort(([, a], [, b]) => b - a)
        .slice(0, MOST_BONES);
      const sum = most.reduce((all, [, share]) => all + share, 0);
      most.forEach(([bone, share], k) => {
        bones[i * MOST_BONES + k] = bone;
        shares[i * MOST_BONES + k] = share / sum;
      });
    }
    const [ofR, ofL] = LEGS.map(legsOf) as [number, number];
    // What hangs on both legs alike lies before what hangs on one.
    const aside = Math.abs(ofR - ofL) / Math.max(SOME, ofR + ofL);
    const back = lerp(1, LAYER.cloth * aside, lies);
    legLayers[i] = (LAYER.legR * ofR + LAYER.legL * ofL) * back;
    const less = Math.min(ofR, ofL);
    if (less >= SOME && y[i]! < covered) isBetween[i] = 1;
  }
  const seams = Uint8Array.from({ length: firm / 3 }, (_, t) => {
    const corners = index.subarray(3 * t, 3 * t + 3);
    if (corners.some((i) => isBetween[i] === 1)) return 1;
    const pulls = new Float32Array(BONES);
    for (const i of corners) {
      for (let k = i * MOST_BONES; k < (i + 1) * MOST_BONES; k++) {
        pulls[bones[k]!]! += shares[k]!;
      }
    }
    const sum = (from: number, to: number): number =>
      pulls.subarray(from, to).reduce((all, one) => all + one, 0);
    // An arm that swings beside the hips only touches them in the picture.
    const arms = sum(BONE.armR, BONE.legR);
    const hips = pulls[BONE.hips]! + sum(BONE.legR, BONES);
    // A knee that is bent is pinched in its crease.
    const isKnee = [BONE.legR, BONE.legL].some(
      (leg) => Math.min(pulls[leg]!, pulls[leg + 1]!) > TOUCH,
    );
    return isKnee || Math.min(arms, hips) > TOUCH ? 1 : 0;
  });
  return { ...skin, bones, shares, seams, legLayers };
}
