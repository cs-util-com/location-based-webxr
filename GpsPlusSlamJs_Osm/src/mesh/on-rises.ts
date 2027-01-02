/**
 * More points for flat faces that are laid on the ground, where the ground
 * would come through them: streets and pavements share it.
 *
 * @see on-rises.ts.md
 */

import type { EnuFrame, EnuPoint } from "./enu.js";
import type { HeightAt } from "./ground-for.js";

/** A triangle; corners that belong together are one object. */
export type Triangle = readonly [EnuPoint, EnuPoint, EnuPoint];

/**
 * The most the ground may rise over a face, metres: half of the 8 cm that
 * streets are drawn over the ground, or the two mix in the depth buffer.
 */
export const MAX_RISE_M = 0.04;
/** How often an edge looks at the ground, metres: a crest can lie anywhere. */
export const PROBE_M = 1.5;

/** Where the ground rises most over the line between two corners. */
function highestRise(
  from: EnuPoint,
  to: EnuPoint,
  heightAt: (corner: EnuPoint) => number,
  maxRiseM: number,
): EnuPoint | undefined {
  const count = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / PROBE_M);
  let mostM = maxRiseM;
  let highest: EnuPoint | undefined;
  if (count < 2) return undefined;
  const [fromM, toM] = [heightAt(from), heightAt(to)];
  for (let k = 1; k < count; k += 1) {
    const t = k / count;
    const corner = {
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
    };
    const lineM = fromM * (1 - t) + toM * t;
    const riseM = heightAt(corner) - lineM;
    if (riseM > mostM) [highest, mostM] = [corner, riseM];
  }
  return highest;
}

/**
 * `triangles` with more points where the ground rises over an edge, as at a
 * crease that runs along the street: every edge is split at the highest rise
 * more than `maxRiseM` over it, until none is left. BOTH TRIANGLES at an edge get its point, so the
 * strip does not tear. Dips are bridged. A height that is not a number is 0.
 */
export function splitOnRises(
  triangles: readonly Triangle[],
  frame: EnuFrame,
  sample: HeightAt,
  maxRiseM = MAX_RISE_M,
): Triangle[] {
  const heights = new Map<EnuPoint, number>();
  const heightAt = (corner: EnuPoint): number => {
    let height = heights.get(corner);
    if (height === undefined) {
      const sampled = sample(frame.toLatLng(corner));
      height = Number.isFinite(sampled) ? sampled : 0;
      heights.set(corner, height);
    }
    return height;
  };
  /** The point of each edge looked at; its two triangles name it both ways. */
  const points = new Map<EnuPoint, Map<EnuPoint, EnuPoint | undefined>>();
  const pointOn = (a: EnuPoint, b: EnuPoint): EnuPoint | undefined => {
    const known = points.get(b);
    if (known?.has(a)) return known.get(a);
    const point = highestRise(a, b, heightAt, maxRiseM);
    const own = points.get(a);
    if (own === undefined) points.set(a, new Map([[b, point]]));
    else own.set(b, point);
    return point;
  };
  const done: Triangle[] = [];
  const open: Triangle[] = [...triangles];
  for (const triangle of open) {
    const [a, b, c] = triangle;
    const split = (
      [
        [a, b, c],
        [b, c, a],
        [c, a, b],
      ] as const
    ).find(([p, q]) => pointOn(p, q) !== undefined);
    if (split === undefined) {
      done.push(triangle);
      continue;
    }
    // ONE EDGE AT A TIME: the two halves come back with what is left.
    const [p, q, across] = split;
    const point = pointOn(p, q)!;
    open.push([p, point, across], [point, q, across]);
  }
  return done;
}
