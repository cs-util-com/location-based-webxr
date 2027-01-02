/**
 * Paints on a road: a strip along it or a flat shape, in metres along the road
 * and across it, laid on the surface the road is drawn with.
 *
 * ROUND A BEND a strip has the corners the road's own edge has (mitred on the
 * bisector), so a line stays as far from the edge all the way.
 *
 * AS FEW PIECES AS THE GROUND ALLOWS: a strip is cut where the road under it
 * bends away from a straight face, and nowhere else.
 *
 * @see road-brush.ts.md
 */

import type { EnuPoint } from "./enu.js";
import type { Rgb } from "./feature-colours.js";
import type { NearDetailBuilder, Point3 } from "./near-details.js";
import type { RoadGround } from "./road-surface.js";

/** From one distance to another, metres. */
export type Stretch = readonly [from: number, to: number];

/** A corner of a shape: metres along the road, and left of its middle. */
export type Spot = readonly [along: number, across: number];

export interface Paint {
  readonly rgb: Rgb;
  /** How far it is seen, metres. */
  readonly reachM: number;
  /** Over other paint, metres. */
  readonly overM?: number;
}

export interface RoadBrush {
  readonly lengthM: number;
  /** Paints `along` the road, between two distances `across` it. */
  strip(along: Stretch, across: Stretch, paint: Paint): boolean;
  /** Paints a convex shape, its corners in either order. */
  shape(corners: readonly Spot[], paint: Paint): boolean;
  /** Where a spot lies, seen from above. */
  at(spot: Spot): EnuPoint;
}

/** The ground is asked this often along a strip, metres. */
const PROBE_M = 4;
/** The road may stand this far over a strip's straight face, metres... */
const OVER_M = 0.004;
/** ...and this far under it. */
const UNDER_M = 0.03;
/** No face is longer: each is sorted to where it starts, metres. */
const LONGEST_M = 48;
/** Shorter than this nothing is painted, metres. */
const LEAST_M = 0.02;
/** A bend sharper than this has no mitre (the cosine of half its turn). */
const LEAST_COSINE = 0.35;

interface Leg {
  readonly from: number;
  readonly to: number;
  readonly a: EnuPoint;
  /** Along the leg, a unit vector. */
  readonly d: EnuPoint;
}

const leftOf = ({ x, y }: EnuPoint): EnuPoint => ({ x: -y, y: x });

function legsOf(points: readonly EnuPoint[]): Leg[] {
  const legs: Leg[] = [];
  let from = 0;
  points.slice(1).forEach((b, i) => {
    const a = points[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) return;
    const d = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    legs.push({ from, to: from + length, a, d });
    from += length;
  });
  return legs;
}

/** Whether a part of a face looks down: inside a bend tighter than it is broad. */
const isFolded = ([a, ...rest]: readonly Point3[]): boolean =>
  rest.slice(1).some((c, i) => {
    const b = rest[i]!;
    return (b.x - a!.x) * (c.y - a!.y) - (b.y - a!.y) * (c.x - a!.x) < 0;
  });

/** Across the road at the joint of two legs: on the bisector, scaled. */
function jointAcross(one: Leg, next: Leg): EnuPoint | undefined {
  const [m, n] = [leftOf(one.d), leftOf(next.d)];
  const sum = { x: m.x + n.x, y: m.y + n.y };
  const length = Math.hypot(sum.x, sum.y);
  const cosine = length / 2;
  if (cosine < LEAST_COSINE) return undefined;
  const scale = 1 / (length * cosine);
  return { x: sum.x * scale, y: sum.y * scale };
}

/**
 * A brush for the road through `points`. `surface` is the road's own, `liftM`
 * what the paint lies over it.
 */
export function roadBrush(
  out: NearDetailBuilder,
  points: readonly EnuPoint[],
  surface: Pick<RoadGround, "highestAt">,
  liftM: number,
): RoadBrush {
  const legs = legsOf(points);
  const lengthM = legs.at(-1)?.to ?? 0;
  const legAt = (along: number): Leg =>
    legs.find(({ to }) => along <= to) ?? legs.at(-1)!;

  /** A point of a leg, mitred where it is an end the next leg shares. */
  const inLeg = (i: number, along: number, across: number): EnuPoint => {
    const leg = legs[i]!;
    const other =
      along === leg.from
        ? legs[i - 1]
        : along === leg.to
          ? legs[i + 1]
          : undefined;
    const side = (other && jointAcross(leg, other)) ?? leftOf(leg.d);
    const m = along - leg.from;
    return {
      x: leg.a.x + leg.d.x * m + side.x * across,
      y: leg.a.y + leg.d.y * m + side.y * across,
    };
  };

  const onRoad = (p: EnuPoint, middle: EnuPoint): number | undefined =>
    surface.highestAt(p) ?? surface.highestAt(middle);

  const stand = (i: number, along: number, across: number) => {
    const p = inLeg(i, along, across);
    const h = onRoad(p, inLeg(i, along, 0));
    return h === undefined ? undefined : { ...p, h };
  };

  /** Where a strip on one leg has to be cut, both ends included. */
  const cutsOf = (i: number, [s0, s1]: Stretch, across: Stretch): number[] => {
    const count = Math.ceil((s1 - s0) / PROBE_M);
    if (count === 1) return [s0, s1];
    const at = (k: number): number => s0 + ((s1 - s0) * k) / count;
    const edges = across.map((t) =>
      Array.from({ length: count + 1 }, (_, k) => stand(i, at(k), t)?.h ?? NaN),
    );
    const cuts = [s0];
    const split = (a: number, b: number): void => {
      let [worst, most] = [a, at(b) - at(a) > LONGEST_M ? 1e-9 : 1];
      if (most < 1) worst = (a + b) >> 1;
      for (const heights of edges) {
        for (let k = a + 1; k < b; k += 1) {
          const line =
            heights[a]! + ((heights[b]! - heights[a]!) * (k - a)) / (b - a);
          const off = heights[k]! - line;
          const bad = off > 0 ? off / OVER_M : -off / UNDER_M;
          if (bad > most) [worst, most] = [k, bad];
        }
      }
      if (worst === a) return;
      split(a, worst);
      cuts.push(at(worst));
      split(worst, b);
    };
    split(0, count);
    return [...cuts, s1];
  };

  const face = (corners: readonly (Point3 | undefined)[], paint: Paint) => {
    if (corners.includes(undefined)) return false;
    if (isFolded(corners as Point3[])) return false;
    const upM = liftM + (paint.overM ?? 0);
    const lifted = (corners as Point3[]).map((c) => ({ ...c, h: c.h + upM }));
    out.at(lifted[0]!, paint.reachM, true).face(lifted, paint.rgb);
    return true;
  };

  return {
    lengthM,
    at: ([along, across]) => inLeg(legs.indexOf(legAt(along)), along, across),
    strip(along, across, paint) {
      const [from, to] = [Math.max(0, along[0]), Math.min(lengthM, along[1])];
      const [right, left] = [Math.min(...across), Math.max(...across)];
      if (!(to - from > LEAST_M) || !(left > right)) return false;
      let painted = false;
      legs.forEach((leg, i) => {
        const piece = [Math.max(from, leg.from), Math.min(to, leg.to)] as const;
        if (!(piece[1] - piece[0] > LEAST_M)) return;
        const cuts = cutsOf(i, piece, [right, left]);
        cuts.slice(1).forEach((end, k) => {
          const start = cuts[k]!;
          painted =
            face(
              [
                stand(i, start, right),
                stand(i, end, right),
                stand(i, end, left),
                stand(i, start, left),
              ],
              paint,
            ) || painted;
        });
      });
      return painted;
    },
    shape(corners, paint) {
      if (corners.some(([along]) => along < 0 || along > lengthM)) return false;
      const turn = corners.reduce((sum, [s, t], k) => {
        const [s1, t1] = corners[(k + 1) % corners.length]!;
        return sum + s * t1 - s1 * t;
      }, 0);
      const order = turn < 0 ? [...corners].reverse() : corners;
      return face(
        order.map(([along, across]) =>
          stand(legs.indexOf(legAt(along)), along, across),
        ),
        paint,
      );
    },
  };
}
