/**
 * The mesh for the drawing of a step. There the legs pass each other, and what
 * hangs between them is pushed from both sides: it goes with the hips.
 *
 * Sidecar: `step-skin.ts.md`.
 */

import type { Ground } from "./figure-ground";
import { BONE, createSkin, MOST_BONES, type FigureSkin } from "./figure-skin";
import type { Skeleton } from "./skeleton";

/** From this share of a point on, a leg counts for it. */
const SOME = 0.02;

export function createStepSkin(ground: Ground, skeleton: Skeleton): FigureSkin {
  const skin = createSkin(ground, skeleton);
  const { count, index, firm } = skin;
  const bones = skin.bones.slice();
  const shares = skin.shares.slice();
  const isOf = (leg: "legR" | "legL", bone: number): boolean =>
    bone === BONE[leg] || bone === BONE[leg] + 1;
  /** Both legs pull at it. */
  const isBetween = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const own = Array.from({ length: MOST_BONES }, (_, k) => ({
      bone: bones[i * MOST_BONES + k]!,
      share: shares[i * MOST_BONES + k]!,
    }));
    const legs = (["legR", "legL"] as const).map((leg) =>
      own.reduce((sum, o) => sum + (isOf(leg, o.bone) ? o.share : 0), 0),
    ) as [number, number];
    const less = Math.min(...legs);
    if (less < SOME) continue;
    isBetween[i] = 1;
    // The more it hangs on both, the more of it goes over to the hips.
    const goes = Math.sqrt((2 * less) / (legs[0] + legs[1]));
    let taken = 0;
    for (const one of own) {
      if (!isOf("legR", one.bone) && !isOf("legL", one.bone)) continue;
      taken += one.share * goes;
      one.share *= 1 - goes;
    }
    let hips = own.find(({ bone, share }) => bone === BONE.hips && share > 0);
    if (hips === undefined) {
      hips = own.reduce((a, b) => (b.share < a.share ? b : a));
      taken += hips.share;
      Object.assign(hips, { bone: BONE.hips, share: 0 });
    }
    hips.share += taken;
    own.forEach(({ bone, share }, k) => {
      bones[i * MOST_BONES + k] = bone;
      shares[i * MOST_BONES + k] = share;
    });
  }
  const seams = Uint8Array.from({ length: firm / 3 }, (_, t) => {
    const corners = index.subarray(3 * t, 3 * t + 3);
    if (corners.some((i) => isBetween[i] === 1)) return 1;
    // An arm that swings beside the hips only touches them in the picture.
    let [arms, hips] = [0, 0];
    for (const i of corners) {
      for (let k = i * MOST_BONES; k < (i + 1) * MOST_BONES; k++) {
        const bone = bones[k]!;
        if (bone === BONE.hips || bone >= BONE.legR) hips += shares[k]!;
        else if (bone >= BONE.armR) arms += shares[k]!;
      }
    }
    return Math.min(arms, hips) > SOME ? 1 : 0;
  });
  return { ...skin, bones, shares, seams };
}
