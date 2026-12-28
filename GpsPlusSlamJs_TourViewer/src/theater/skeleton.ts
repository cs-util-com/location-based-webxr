/**
 * The rough skeleton of a flat figure: the points a person sees and moves,
 * what belongs to an arm or a leg, and the rules of a change.
 *
 * Sidecar: `skeleton.ts.md`.
 */

import {
  isFiniteNumber,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";
import { MathUtils } from "three";

/** In parts of the picture's height: x from its middle to the right, y from
 *  its top down. */
export type Spot = readonly [x: number, y: number];

const ARM = ["shoulder", "elbow", "hand"] as const;
const LEG = ["hip", "knee", "foot"] as const;
export type Side = "R" | "L";
export const SIDES = ["R", "L"] as const;

/** R and L are the figure's own: its right hand is on the picture's left. */
export const POINTS = [
  ...(["crown", "neck", "hips"] as const),
  ...SIDES.flatMap((side) =>
    [...ARM, ...LEG].map((part) => `${part}${side}` as const),
  ),
] as const;
export type PointName = (typeof POINTS)[number];

export const LIMBS = ["armR", "armL", "legR", "legL"] as const;
export type LimbName = (typeof LIMBS)[number];
/** From where it hangs to its end. */
export const LIMB_POINTS = Object.freeze({
  armR: ["shoulderR", "elbowR", "handR"],
  armL: ["shoulderL", "elbowL", "handL"],
  legR: ["hipR", "kneeR", "footR"],
  legL: ["hipL", "kneeL", "footL"],
} as const satisfies Record<LimbName, readonly PointName[]>);

export interface LimbSettings {
  /** It moves in a walk; else it is held still. */
  readonly swings: boolean;
  /** Where it lies over the rest of the figure it is before it. */
  readonly front: boolean;
}

export interface Skeleton {
  readonly points: Readonly<Record<PointName, Spot>>;
  readonly limbs: Readonly<Record<LimbName, LimbSettings>>;
  /** From 0, made up, to 1, put there by a person. */
  readonly sure: Readonly<Record<PointName, number>>;
}

/** Under this a point is shown as one to look at. */
const SURE = 0.5;
export const isUnsure = ({ sure }: Skeleton, name: PointName): boolean =>
  sure[name] < SURE;

export const limbOf = (name: PointName): LimbName | null =>
  LIMBS.find((limb) =>
    (LIMB_POINTS[limb] as readonly PointName[]).includes(name),
  ) ?? null;

const { clamp } = MathUtils;
const rounded = (v: number): number => Math.round(v * 1e6) / 1e6;

/** What goes along when a point is moved. */
const TAKES: Partial<Record<PointName, readonly PointName[]>> = {
  hips: ["hipR", "hipL"],
};

/**
 * The skeleton with `name` at `to`, or as near as a picture `aspect` times as
 * wide as high lets it. The hips take both hip joints along by the same way.
 */
export function withPoint(
  skeleton: Skeleton,
  name: PointName,
  to: Spot,
  aspect: number,
): Skeleton {
  const { points } = skeleton;
  const from = points[name];
  const moved = [name, ...(TAKES[name] ?? [])];
  /** The way that all of them can go. */
  const way = (axis: 0 | 1, least: number, most: number): number => {
    const all = moved.map((one) => points[one][axis]);
    return clamp(
      to[axis] - from[axis],
      Math.min(0, least - Math.min(...all)),
      Math.max(0, most - Math.max(...all)),
    );
  };
  const [dx, dy] = [way(0, -aspect / 2, aspect / 2), way(1, 0, 1)];
  const placed = moved.map((one) => {
    const [x, y] = points[one];
    return [one, [rounded(x + dx), rounded(y + dy)]] as const;
  });
  return {
    ...skeleton,
    points: { ...points, ...Object.fromEntries(placed) },
    sure: { ...skeleton.sure, [name]: 1 },
  };
}

/** Of two legs one is before the other. */
export function withLimb(
  skeleton: Skeleton,
  limb: LimbName,
  change: Partial<LimbSettings>,
): Skeleton {
  const limbs = {
    ...skeleton.limbs,
    [limb]: { ...skeleton.limbs[limb], ...change },
  };
  const other = limb === "legR" ? "legL" : limb === "legL" ? "legR" : null;
  if (other !== null && change.front !== undefined) {
    limbs[other] = { ...limbs[other], front: !change.front };
  }
  return { ...skeleton, limbs };
}

const FARTHEST = 4;
const isSpot = (value: unknown): value is Spot =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every((v) => isFiniteNumber(v) && Math.abs(v) <= FARTHEST);

/** The skeleton in `value`, or `null`: something of it is missing or wrong. */
export function skeletonIn(value: unknown): Skeleton | null {
  if (!isJsonObject(value)) return null;
  const { points, limbs, sure } = value;
  if (!isJsonObject(points) || !isJsonObject(limbs) || !isJsonObject(sure)) {
    return null;
  }
  const isWhole =
    POINTS.every((name) => {
      const one = sure[name];
      return (
        isSpot(points[name]) && isFiniteNumber(one) && one >= 0 && one <= 1
      );
    }) &&
    LIMBS.every((name) => {
      const one = limbs[name];
      return (
        isJsonObject(one) &&
        typeof one["swings"] === "boolean" &&
        typeof one["front"] === "boolean"
      );
    });
  if (!isWhole) return null;
  const only = <K extends string, V>(
    names: readonly K[],
    of: (name: K) => V,
  ): Record<K, V> =>
    Object.fromEntries(names.map((name) => [name, of(name)])) as Record<K, V>;
  return {
    points: only(POINTS, (name) => points[name] as Spot),
    limbs: only(LIMBS, (name) => {
      const { swings, front } = limbs[name] as LimbSettings;
      return { swings, front };
    }),
    sure: only(POINTS, (name) => sure[name] as number),
  };
}
