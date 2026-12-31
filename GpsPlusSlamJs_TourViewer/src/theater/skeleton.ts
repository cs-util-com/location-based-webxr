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
import { toLine } from "./figure-ground";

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
  /** A person said that it is held still, not a guess or a thing in its hand:
   *  then it does not move at all. Only without `swings`. */
  readonly isHeldStill?: true;
  /** Where it lies over the rest of the figure it is before it. */
  readonly front: boolean;
}

/** Something stiff in a hand: a staff, a sword, an axe. All that lies between
 *  its three points belongs to it. */
export interface Held {
  readonly end: Spot;
  readonly tip: Spot;
  /** Out at its side: the corner of a blade. On the line between the other two
   *  for a stick. */
  readonly side: Spot;
}
export type Holding = Readonly<Partial<Record<Side, Held>>>;

/** What a person moves of a held thing. */
const HELD_PARTS = ["end", "tip", "side"] as const;
export type HeldPoint = `${(typeof HELD_PARTS)[number]}${Side}`;
export const HELD_POINTS: readonly HeldPoint[] = SIDES.flatMap((side) =>
  HELD_PARTS.map((part) => `${part}${side}` as const),
);
/** All that can be moved. */
export type SpotName = PointName | HeldPoint;

export interface Skeleton {
  readonly points: Readonly<Record<PointName, Spot>>;
  readonly limbs: Readonly<Record<LimbName, LimbSettings>>;
  /** From 0, made up, to 1, put there by a person. */
  readonly sure: Readonly<Record<PointName, number>>;
  /** A hand that is left out holds nothing. Without any of it the skeleton is
   *  from before things could be held, and nobody was asked. */
  readonly held?: Holding;
}

/** Under this a point is shown as one to look at. */
const SURE = 0.5;
const isHeldPoint = (name: SpotName): name is HeldPoint =>
  (HELD_POINTS as readonly SpotName[]).includes(name);
export const isUnsure = ({ sure }: Skeleton, name: SpotName): boolean =>
  !isHeldPoint(name) && sure[name] < SURE;

const sideOf = (name: string): Side => (name.endsWith("R") ? "R" : "L");
/** The hand of an arm; `null` for a leg. */
export const handOf = (limb: LimbName): Side | null =>
  limb.startsWith("arm") ? sideOf(limb) : null;
/** The limb that a point belongs to, or that holds it. */
export const limbOf = (name: SpotName): LimbName | null =>
  isHeldPoint(name)
    ? `arm${sideOf(name)}`
    : (LIMBS.find((limb) =>
        (LIMB_POINTS[limb] as readonly PointName[]).includes(name),
      ) ?? null);

// Not those of three.js: the maker page reads skeletons and draws nothing in
// 3D, and would load 280 kB for these two lines.
const clamp = (v: number, least: number, most: number): number =>
  Math.max(least, Math.min(most, v));
const lerp = (a: number, b: number, t: number): number => (1 - t) * a + t * b;
const rounded = (v: number): number => Math.round(v * 1e6) / 1e6;

/** Half as thick as a held thing is at its edge and all along a stick, part of
 *  the height. */
export const HELD_THICK = 0.014;
/** Where the third point of a stick stands along it: away from both ends, and
 *  mostly from the hand. */
const SIDE_AT = 0.75;

/** How far a place is outside of a thing; 0 or less within. */
export function outOf({ end, tip, side }: Held, spot: Spot): number {
  /** On which side of the line from `a` to `b` it is. */
  const turn = (a: Spot, b: Spot): number =>
    (b[0] - a[0]) * (spot[1] - a[1]) - (b[1] - a[1]) * (spot[0] - a[0]);
  const turns = [turn(end, tip), turn(tip, side), turn(side, end)];
  const isIn = turns.every((t) => t > 0) || turns.every((t) => t < 0);
  const far = isIn
    ? 0
    : Math.min(
        toLine(spot, end, tip),
        toLine(spot, tip, side),
        toLine(spot, side, end),
      );
  return far - HELD_THICK;
}

/** A thing that is no wider than a stick. */
export const stickOf = (end: Spot, tip: Spot): Held => ({
  end,
  tip,
  side: [
    rounded(lerp(end[0], tip[0], SIDE_AT)),
    rounded(lerp(end[1], tip[1], SIDE_AT)),
  ],
});

/** All that can be moved, and where it is. */
export function spotsOf({
  points,
  held = {},
}: Pick<Skeleton, "points" | "held">): ReadonlyMap<SpotName, Spot> {
  const all = new Map<SpotName, Spot>(POINTS.map((p) => [p, points[p]]));
  for (const side of SIDES) {
    const own = held[side];
    if (own === undefined) continue;
    all.set(`end${side}`, own.end);
    all.set(`tip${side}`, own.tip);
    all.set(`side${side}`, own.side);
  }
  return all;
}

/** The skeleton with each spot where `moved` puts it. */
export function withSpots(
  skeleton: Skeleton,
  moved: (spot: Spot) => Spot,
): Skeleton {
  const { points, held } = skeleton;
  const all = <T extends object>(of: T): T =>
    Object.fromEntries(
      Object.entries(of).map(([name, spot]) => [name, moved(spot as Spot)]),
    ) as T;
  return {
    ...skeleton,
    points: all(points),
    ...(held && {
      held: Object.fromEntries(
        Object.entries(held).map(([side, thing]) => [side, all(thing)]),
      ),
    }),
  };
}

/** What goes along when a point is moved. */
const TAKES: Partial<Record<PointName, readonly PointName[]>> = {
  hips: ["hipR", "hipL"],
};

/** An arm that begins to hold something is held still in a walk. `null`: the
 *  hand holds nothing. */
export function withHeld(
  skeleton: Skeleton,
  side: Side,
  thing: Held | null,
): Skeleton {
  const { [side]: _, ...others } = skeleton.held ?? {};
  if (thing === null) return { ...skeleton, held: others };
  const arm = `arm${side}` as const;
  const own = { ...skeleton.limbs[arm], swings: false };
  const limbs = { ...skeleton.limbs, [arm]: own };
  return { ...skeleton, limbs, held: { ...others, [side]: thing } };
}

/** What a hand holds at first when the picture does not show it: a stick
 *  through it, straight up, that a person puts where it belongs. */
export function plainHeld({ points }: Skeleton, side: Side): Held {
  const [x, y] = points[`hand${side}`];
  return stickOf(
    [x, Math.min(1, rounded(y + 0.12))],
    [x, Math.max(0, rounded(y - 0.2))],
  );
}

/**
 * The skeleton with `name` at `to`, or as near as a picture `aspect` times as
 * wide as high lets it. The hips take both hip joints along by the same way.
 */
export function withPoint(
  skeleton: Skeleton,
  name: SpotName,
  to: Spot,
  aspect: number,
): Skeleton {
  if (isHeldPoint(name)) {
    const side = sideOf(name);
    const own = skeleton.held?.[side];
    if (own === undefined) return skeleton;
    const spot: Spot = [
      rounded(clamp(to[0], -aspect / 2, aspect / 2)),
      rounded(clamp(to[1], 0, 1)),
    ];
    const thing = { ...own, [name.slice(0, -1)]: spot };
    return { ...skeleton, held: { ...skeleton.held, [side]: thing } };
  }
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

/** What a person says of a limb. Of two legs one is before the other. */
export function withLimb(
  skeleton: Skeleton,
  limb: LimbName,
  change: Partial<Pick<LimbSettings, "swings" | "front">>,
): Skeleton {
  const { isHeldStill, ...own } = { ...skeleton.limbs[limb], ...change };
  const isStill =
    change.swings === undefined ? isHeldStill === true : !change.swings;
  const limbs = {
    ...skeleton.limbs,
    [limb]: { ...own, ...(isStill && { isHeldStill: true as const }) },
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

const isHeld = (value: unknown): value is Held =>
  isJsonObject(value) && HELD_PARTS.every((part) => isSpot(value[part]));

/** What the hands hold; `null` when any of it is wrong. */
function holdingIn(value: unknown): Holding | null {
  if (!isJsonObject(value)) return null;
  const all: Partial<Record<Side, Held>> = {};
  for (const side of SIDES) {
    const one = value[side];
    if (one === undefined) continue;
    if (!isHeld(one)) return null;
    all[side] = { end: one.end, tip: one.tip, side: one.side };
  }
  return all;
}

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
        typeof one["front"] === "boolean" &&
        [undefined, true].includes(one["isHeldStill"] as undefined | true)
      );
    });
  const held = value["held"] === undefined ? {} : holdingIn(value["held"]);
  if (!isWhole || held === null) return null;
  const only = <K extends string, V>(
    names: readonly K[],
    of: (name: K) => V,
  ): Record<K, V> =>
    Object.fromEntries(names.map((name) => [name, of(name)])) as Record<K, V>;
  return {
    points: only(POINTS, (name) => points[name] as Spot),
    limbs: only(LIMBS, (name) => {
      const { swings, front, isHeldStill } = limbs[name] as LimbSettings;
      return { swings, front, ...(isHeldStill && !swings && { isHeldStill }) };
    }),
    sure: only(POINTS, (name) => sure[name] as number),
    ...(value["held"] === undefined ? {} : { held }),
  };
}
