/**
 * How far a bridge has to go over open water at a place on it.
 *
 * Measured on the straight line along the bridge, not on its mapped ways: a
 * bridge is cut into ways wherever a tag changes, in the middle of a river too.
 *
 * @see water-crossings.ts.md
 */

import type { OsmFeature } from "../model/osm-feature.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { enuPolygons } from "./ground-tint.js";
import { openWaterAmong } from "./level-water.js";
import { coastOf } from "./sea.js";

/** Where the water begins and ends, metres along the line from the place. */
export type Crossing = readonly [from: number, to: number];

/** Pieces of water closer than this along the line are one, metres. */
const SEAM_M = 1;

/** Where the edge from `a` to `b` cuts the line, metres from the place. */
function cutAt(
  p: EnuPoint,
  along: EnuPoint,
  a: EnuPoint,
  b: EnuPoint,
): number | undefined {
  const side = (q: EnuPoint) => (q.y - p.y) * along.x - (q.x - p.x) * along.y;
  const [s, t] = [side(a), side(b)];
  // HALF OPEN, so that a corner on the line counts once.
  if (s > 0 === t > 0) return undefined;
  const share = s / (s - t);
  const [x, y] = [a.x + (b.x - a.x) * share, a.y + (b.y - a.y) * share];
  return (x - p.x) * along.x + (y - p.y) * along.y;
}

type Edge = readonly [EnuPoint, EnuPoint];

const edgesOf = (ring: readonly EnuPoint[]): Edge[] =>
  ring.map((a, i) => [a, ring[(i + 1) % ring.length]!] as const);

/** The stretches of the line inside one area. */
function stretchesIn(
  edges: readonly Edge[],
  p: EnuPoint,
  along: EnuPoint,
): Crossing[] {
  const cuts = edges
    .flatMap(([a, b]) => cutAt(p, along, a, b) ?? [])
    .sort((a, b) => a - b);
  return cuts.flatMap((from, i) =>
    i % 2 === 0 && i + 1 < cuts.length ? [[from, cuts[i + 1]!] as const] : [],
  );
}

/**
 * The stretch of sea around the place, between the coasts next to it on the
 * line, with the sea on the right of both. A map cell can hold one bank of an
 * arm of the sea and not the other: ONE COAST ALONE says nothing of what lies
 * beyond the missing one.
 */
function seaAround(
  coast: readonly Edge[],
  p: EnuPoint,
  along: EnuPoint,
): Crossing | undefined {
  let [from, to] = [-Infinity, Infinity];
  let [isSeaBehind, isSeaAhead] = [false, false];
  for (const [a, b] of coast) {
    const cut = cutAt(p, along, a, b);
    if (cut === undefined || cut < from || cut > to) continue;
    const isSea = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) < 0;
    if (cut < 0) [from, isSeaBehind] = [cut, isSea];
    else [to, isSeaAhead] = [cut, isSea];
  }
  return isSeaBehind && isSeaAhead ? [from, to] : undefined;
}

/**
 * Finds the open water among `features` around a place: from where to where
 * it goes on the line through it. `undefined` for a place that is not in it.
 */
export function waterCrossings(
  features: Iterable<OsmFeature>,
  frame: EnuFrame,
): (p: EnuPoint, along: EnuPoint) => Crossing | undefined {
  const water = openWaterAmong(features);
  const coast = coastOf(water, frame);
  const areas = water
    .filter(({ tags }) => tags["natural"] !== "coastline")
    .flatMap((feature) => enuPolygons(feature, frame))
    .map((rings) => rings.flatMap(edgesOf));
  return (p, along) => {
    const sea = seaAround(coast, p, along);
    const stretches = areas.flatMap((edges) => stretchesIn(edges, p, along));
    if (sea !== undefined) stretches.push(sea);
    stretches.sort((a, b) => a[0] - b[0]);
    let [from, to] = [NaN, NaN];
    for (const [start, end] of stretches) {
      if (start <= to + SEAM_M) {
        to = Math.max(to, end);
        continue;
      }
      if (to >= 0) break;
      [from, to] = [start, end];
    }
    return from <= 0 && to >= 0 ? [from, to] : undefined;
  };
}
