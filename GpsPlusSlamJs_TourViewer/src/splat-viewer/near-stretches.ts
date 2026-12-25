/**
 * Which stretches of a walk a viewer holds, in the order they are loaded,
 * and how much of each is seen from a place on the walk. Pure.
 *
 * @see near-stretches.ts.md
 */

import {
  type PackageStretch,
  stretchAt,
} from "../splat-view/splat-package-format.js";

type Placed = Pick<PackageStretch, "number" | "fromM" | "toM">;

/** The most stretches held at once, by device, and for a walk another tab
 *  hands over, which may still be training beside this one. */
export const KEPT_STRETCHES = { phone: 2, computer: 5, handedOver: 2 } as const;

/** Metres before and after a seam in which both stretches are seen. */
export const SEAM_M = 2;

/** How far outside `s` the metre is; 0 inside. */
const outside = (s: Placed, atM: number): number =>
  Math.max(s.fromM - atM, atM - s.toM, 0);

/** The index of the stretch at `atM`, by the one rule there is for that
 *  (`stretchAt`), or of the nearest one. */
function indexAt(stretches: readonly Placed[], atM: number): number {
  const at = stretchAt(atM, stretches);
  if (at !== undefined) return stretches.indexOf(at);
  return stretches.reduce(
    (best, s, i) =>
      outside(s, atM) <= outside(stretches[best] ?? s, atM) ? i : best,
    0,
  );
}

/**
 * The numbers of the stretches to hold at `atM`, at most `keep`, first the
 * one to load first: the one stood in, one of `held` whose seam was just
 * crossed (it is still seen), then the nearest ones, ahead before behind. `stretches`
 * are those that can be shown, along the walk.
 */
export function stretchesToHold(
  stretches: readonly Placed[],
  atM: number,
  keep: number,
  held: readonly number[] = [],
): number[] {
  const here = indexAt(stretches, atM);
  const cost = (s: Placed, i: number): number => {
    if (i === here) return -2;
    const left = i < here && outside(s, atM) < SEAM_M;
    if (left && held.includes(s.number)) return -1;
    return i > here ? i - here : here - i + 0.5;
  };
  return stretches
    .map((s, i) => ({ number: s.number, cost: cost(s, i) }))
    .sort((a, b) => a.cost - b.cost)
    .slice(0, keep)
    .map((s) => s.number);
}

/**
 * How much of stretch `s` is seen from `atM`, 0 to 1. A trained stretch
 * reaches far past its own ends, so the one stood in fills the picture alone;
 * the next one comes in over {@link SEAM_M} before the seam and the last one
 * goes out over as much behind it, so nothing is ever half there.
 * `lift`, 0 to 1, is how far the view has risen over the walk, where all of
 * them are seen.
 */
export const opacityAt = (s: Placed, atM: number, lift: number): number =>
  Math.max(
    Math.max(0, 1 - outside(s, atM) / SEAM_M),
    Math.min(1, Math.max(0, lift * 2)),
  );
