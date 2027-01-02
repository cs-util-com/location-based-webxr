/**
 * What a place is when it lies between two kinds: the share of each.
 *
 * @see shares.ts.md
 */

import type { LatLng } from "../model/osm-feature.js";
import { mixedUnit } from "../mesh/stable-jitter.js";

/** One kind and its part of the whole; the parts of a place add up to 1. */
export interface Share<Kind extends string> {
  readonly kind: Kind;
  readonly share: number;
}

/** The kinds with a part above 0, in their given order, scaled to add up to 1. */
export function sharesOf<Kind extends string>(
  parts: readonly (readonly [Kind, number])[],
): readonly Share<Kind>[] {
  const sum = parts.reduce((total, [, part]) => total + part, 0);
  return parts
    .filter(([, part]) => part > 0)
    .map(([kind, part]) => ({ kind, share: part / sum }));
}

/** The kind a roll in [0, 1) falls on, each as often as its share. */
export function pickShare<Kind extends string>(
  shares: readonly Share<Kind>[],
  roll: number,
): Kind {
  let left = roll;
  for (const { kind, share } of shares) {
    left -= share;
    if (left < 0) return kind;
  }
  // The shares add up to 1 only up to rounding.
  return (shares.at(-1) as Share<Kind>).kind;
}

/** A roll for a place, the same at every visit: a place is known to 1 m. */
export function rollOfPlace(at: LatLng, salt: string): number {
  return mixedUnit(`${at.lat.toFixed(5)},${at.lng.toFixed(5)}`, salt);
}
