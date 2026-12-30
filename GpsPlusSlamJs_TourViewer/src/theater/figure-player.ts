/**
 * Plays the movements of `figure-poses.ts` on one figure: how far each of its
 * joints can go before the picture looks broken, and where all of it is at a
 * moment of a movement.
 *
 * Sidecar: `figure-player.ts.md`.
 */

import { MathUtils } from "three";
import {
  AT_REST,
  bendFigure,
  isAwayAt,
  strainOf,
  type LimbTurn,
  type Moment,
} from "./figure-bend";
import {
  POSES,
  type ArmKey,
  type LegKey,
  type Pose,
  type PoseId,
  type PoseKey,
} from "./figure-poses";
import { BONE, MOST_BONES, type FigureSkin } from "./figure-skin";
import {
  LIMBS,
  SIDES,
  type LimbName,
  type Side,
  type Skeleton,
  type Spot,
} from "./skeleton";

/** What a mesh bears: the longest and the shortest that a length in one of
 *  its triangles may become, times its own. */
interface Stretch {
  readonly most: number;
  readonly least: number;
}
interface Bearable extends Stretch {
  /** Around a held thing: what is pressed there looks covered by it, and an
   *  arm with something over the body would hardly move otherwise. */
  readonly beside: Stretch;
}
/** For one joint alone, and for a whole movement, where joints, a face that
 *  slides and a turned body add up. Between the moments that are looked at a
 *  movement may go a little further: `never` holds for each of them. */
export const BEARABLE = Object.freeze({
  joint: Object.freeze({
    ...{ most: 2.8, least: 0.22 },
    beside: { most: 4, least: 0.12 },
  }),
  whole: Object.freeze({
    ...{ most: 3.4, least: 0.13 },
    beside: { most: 4.5, least: 0.1 },
  }),
  never: Object.freeze({
    ...{ most: 3.8, least: 0.05 },
    beside: { most: 5.5, least: 0.005 },
  }),
});

/** How strongly all movements are followed. */
export const STRENGTH = Object.freeze({ least: 0.2, most: 1.8, start: 1 });

/** The ways that a joint is turned; radians, counter-clockwise. */
type Joint = `${LimbName}.${keyof LimbTurn}` | "tilt" | "lean";
interface Range {
  readonly least: number;
  readonly most: number;
}

const { clamp, degToRad } = MathUtils;
/** Nobody turns a limb further. */
const FARTHEST = degToRad(175);
/** Halvings of the way to a joint's limit. */
const HALVINGS = 7;
/** Moments of a movement that are looked at, and by how much less it is
 *  followed each time that one of them looks broken. */
const LOOKS = 16;
const LOOKS_ASIDE = 10;
const LESS = 0.8;
const TRIES = 12;
/** From where it is looked at then: a body that is turned to the side has the
 *  least room, and a walk to the side the longest steps. */
const ASIDE = Array.from({ length: 7 }, (_, n) => ((n + 1) * Math.PI) / 4);
/** The same with something stiff in its hand: right after it has turned its
 *  back it is as narrow as it gets that way round, and can fold there alone. */
const ASIDE_HELD = [45, 90, 101, 135, 180, 225, 259, 270, 315].map(degToRad);
/** Turned this far it counts as seen from one of them. Up to there it is
 *  looked at in steps: an arm that is borne at both ends can still fold
 *  between them. */
const ASIDE_FROM = Math.PI / 4;
const STEP = ASIDE_FROM / 3;
/** What a turned body tries, and how much a length in it may shrink by the turn
 *  alone: the arms still have to move then. With nothing in its hands it bears
 *  more (`bare`), since nothing stiff pulls at the arms on top of that. */
const NARROW = {
  tries: [1, 0.75, 0.5, 0.35, 0.2, 0.1],
  least: 0.3,
  bare: 0.2,
} as const;
/** Less than this nobody sees move. */
const SEEN = degToRad(2.5);
/** A hand holds something when so much of the height lies beyond it, and so
 *  many times as much as beyond the other one. Painted blades gave 0.30 and
 *  0.32, open hands up to 0.16. */
const BEYOND = { least: 0.22, times: 1.4 } as const;
/** Squares of the picture that are looked at for what lies on what, and how
 *  many of them more than at rest make a difference. */
const SQUARES = 32;
const SEEN_SQUARES = 3;

const isBorne = (
  skin: FigureSkin,
  m: Moment,
  bearable: Bearable,
  out: Float32Array,
): boolean => {
  bendFigure(skin, m, out);
  const strain = strainOf(skin, out, isAwayAt(m));
  const isWithin = (now: Stretch, { most, least }: Stretch): boolean =>
    now.most <= most && now.least >= least;
  return (
    !strain.isFolded &&
    isWithin(strain, bearable) &&
    isWithin(strain.beside, bearable.beside)
  );
};

function turned(joint: Joint, by: number): Moment {
  if (joint === "tilt" || joint === "lean") return { ...AT_REST, [joint]: by };
  const [limb, part] = joint.split(".") as [LimbName, keyof LimbTurn];
  return {
    ...AT_REST,
    limbs: {
      ...AT_REST.limbs,
      [limb]: { ...AT_REST.limbs[limb], [part]: by },
    },
  };
}

const JOINTS: readonly Joint[] = [
  ...LIMBS.flatMap((limb) => [`${limb}.upper`, `${limb}.lower`] as const),
  ...(["tilt", "lean"] as const),
];

function* rangesOf(
  skin: FigureSkin,
  out: Float32Array,
): Generator<undefined, FigureLimits["ranges"]> {
  const farthest = (joint: Joint, way: 1 | -1): number => {
    let [good, bad] = [0, FARTHEST];
    for (let n = 0; n < HALVINGS; n++) {
      const middle = (good + bad) / 2;
      const m = turned(joint, way * middle);
      if (isBorne(skin, m, BEARABLE.joint, out)) good = middle;
      else bad = middle;
    }
    return way * good;
  };
  const ranges: Partial<Record<Joint, Range>> = {};
  for (const joint of JOINTS) {
    ranges[joint] = { least: farthest(joint, -1), most: farthest(joint, 1) };
    yield;
  }
  return ranges as FigureLimits["ranges"];
}

/** How much narrower a turned body may get: less where two stiff things, or
 *  one and the outline, would be pushed into each other, and where the head and
 *  a shield or an ear beside it would. A turn that is not borne leaves nothing
 *  for the arms and legs. */
function narrowOf(skin: FigureSkin, out: Float32Array): number {
  const [aside, bearable] =
    skin.held.length > 0 ? [ASIDE_HELD, NARROW.least] : [ASIDE, NARROW.bare];
  return (
    NARROW.tries.find((narrow) =>
      aside.every((turn) => {
        const m = { ...AT_REST, turn, headTurn: turn, narrow };
        bendFigure(skin, m, out);
        const { isFolded, least, beside } = strainOf(skin, out, isAwayAt(m));
        return !isFolded && Math.min(least, beside.least) >= bearable;
      }),
    ) ?? 0
  );
}

/** Where a part of a limb points: 0 down, and on to its own side. */
function pointsTo([a, b]: readonly [Spot, Spot], side: number): number {
  const angle = Math.atan2(side * (b[0] - a[0]), a[1] - b[1]);
  // An arm that points up inwards has gone past the top.
  return angle < -degToRad(150) ? angle + 2 * Math.PI : angle;
}

/** What a movement is at one moment, before the figure's own limits. */
interface Wanted {
  readonly turn: number;
  readonly headTurn: number;
  readonly nod: number;
  readonly loud: number;
  readonly joints: Readonly<Record<Joint, number>>;
  readonly lift: Moment["lift"];
}

const soft = (k: number): number => k * k * (3 - 2 * k);

/** What a voice does to a figure without mouths, at full loudness. */
const LOUDEST = { stretch: 0.08, rise: 0.012 } as const;

/** How much of a movement a figure bears: of what the head does alone, and of
 *  all the rest. */
interface Follow {
  readonly head: number;
  readonly rest: number;
}

/** How much of a movement a figure follows that is turned by `heading`. */
function followAt(steps: readonly Follow[], heading: number): Follow {
  const angle = Math.acos(clamp(Math.cos(heading), -1, 1));
  const at = Math.min(angle / STEP, steps.length - 1);
  const [a, b] = [steps[Math.floor(at)]!, steps[Math.ceil(at)]!];
  const { lerp } = MathUtils;
  return {
    head: lerp(a.head, b.head, at % 1),
    rest: lerp(a.rest, b.rest, at % 1),
  };
}

/** Each step no more than the ones beside it: then all between two of them is
 *  within what both bear. */
const besides = (steps: readonly Follow[]): readonly Follow[] =>
  steps.map((_, n) => {
    const near = steps.slice(Math.max(0, n - 1), n + 2);
    return {
      head: Math.min(...near.map(({ head }) => head)),
      rest: Math.min(...near.map(({ rest }) => rest)),
    };
  });

/** What one figure bears. */
export interface FigureLimits {
  readonly ranges: Readonly<Record<Joint, Range>>;
  /** For every moment, as `Moment` has it. */
  readonly narrow: number;
  /** The one that goes farther, and the one that strikes. Chosen from the first
   *  drawing for all of them: another one would be measured with one arm and
   *  bent by the other. */
  readonly arms: { readonly free: Side; readonly holder: Side };
  /** Of each movement, for each step from ahead to the side. */
  readonly follow: Readonly<Record<PoseId, readonly Follow[]>>;
  /** Whether a limb ever comes to lie over the rest of the figure, so that
   *  before and behind differ. */
  readonly overlaps: Readonly<Record<LimbName, boolean>>;
}

interface PoseMoment {
  readonly moment: Moment;
  /** How loud it speaks, 0 to 1. */
  readonly loud: number;
  /** Its own drawing is seen now, where the figure has one. */
  readonly isOwn: boolean;
}

const byJoint = <T>(of: (joint: Joint) => T): Record<Joint, T> =>
  Object.fromEntries(JOINTS.map((joint) => [joint, of(joint)])) as Record<
    Joint,
    T
  >;
const byLimb = <T>(of: (limb: LimbName) => T): Record<LimbName, T> =>
  Object.fromEntries(LIMBS.map((limb) => [limb, of(limb)])) as Record<
    LimbName,
    T
  >;

/** The side whose hand has far more of the picture beyond it than the other
 *  one, or none. */
function beyond({ count, bones, shares, joints, x, y }: FigureSkin): Side[] {
  const [right, left] = SIDES.map((side) => {
    const [, , hand] = joints[`arm${side}`] as readonly [Spot, Spot, Spot];
    const lower = BONE[`arm${side}`] + 1;
    let most = 0;
    for (let k = 0; k < count * MOST_BONES; k++) {
      if (bones[k] !== lower || shares[k]! < 0.8) continue;
      const i = Math.floor(k / MOST_BONES);
      most = Math.max(most, Math.hypot(x[i]! - hand[0], y[i]! - hand[1]));
    }
    return most;
  }) as [number, number];
  const isMore = (a: number, b: number): boolean =>
    a >= BEYOND.least && a >= BEYOND.times * b;
  if (isMore(right, left)) return ["R"];
  return isMore(left, right) ? ["L"] : [];
}

/** Which arm does what. */
function armsOf(
  skin: FigureSkin,
  limbs: Skeleton["limbs"],
  ranges: FigureLimits["ranges"],
): FigureLimits["arms"] {
  /** The arm that is raised: one that holds nothing, and goes farther. */
  const reach = (side: Side): number => {
    const { least, most } = ranges[`arm${side}.upper`];
    const out = side === "R" ? -least : most;
    return out + (limbs[`arm${side}`].swings ? Math.PI : 0);
  };
  // A little farther is no reason to change arms while a point is moved.
  const free: Side = reach("L") > reach("R") + SEEN ? "L" : "R";
  /** The arm with something in its hand, or at least one that is held still as
   *  if it had, or one with much more beyond its hand: a blade is too wide to
   *  be taken for something held. Else the one that goes farther. */
  const laden = SIDES.filter((side) => skin.held.some((h) => h.side === side));
  const stiff = SIDES.filter((side) => !limbs[`arm${side}`].swings);
  const holder =
    [laden, stiff, beyond(skin)].find(({ length }) => length === 1)?.[0] ??
    free;
  return { free, holder };
}

/** The movements for one figure, still without what it bears as a whole. */
function scriptOf(
  skin: FigureSkin,
  limbs: Skeleton["limbs"],
  strength: number,
  {
    ranges,
    narrow,
    arms: { free, holder },
  }: Pick<FigureLimits, "ranges" | "narrow" | "arms">,
) {
  const drawn = byLimb((limb) => {
    const [a, b, c] = skin.joints[limb] as readonly [Spot, Spot, Spot];
    const side = limb.endsWith("R") ? -1 : 1;
    return [pointsTo([a, b], side), pointsTo([b, c], side)] as const;
  });
  function anglesOf(
    limb: LimbName,
    key: ArmKey | LegKey | undefined,
    ahead: number,
  ): readonly [number, number] {
    if (key === undefined) return [0, 0];
    if ("swing" in key) {
      const [upper, lower] = key.swing;
      const by = strength * ahead;
      return [degToRad(upper) * by, degToRad(lower) * by];
    }
    const side = limb.endsWith("R") ? -1 : 1;
    const [own, below] = drawn[limb];
    const k = Math.min(1, strength);
    const upper = (degToRad(key.to[0]) - own) * k;
    const lower = (degToRad(key.to[1]) - below) * k;
    return [side * upper, side * (lower - upper)];
  }

  /** One key for this figure. All is written for a free right arm: with the
   *  left one it is the other way round. */
  function keyOf(pose: Pose, key: PoseKey, heading: number): Wanted {
    const isWalk = pose.isWalk === true;
    const lead = pose.isByHolder === true ? holder : free;
    const isTurned = lead === "L" && !isWalk;
    const way = isTurned ? -1 : 1;
    const turn = way * degToRad(key.turn ?? 0) + heading;
    // Towards the viewer a walk only lifts the feet.
    const ahead = isWalk ? Math.sin(turn) : way;
    const keys: Record<LimbName, ArmKey | LegKey | undefined> = {
      armR: lead === "R" ? key.free : key.other,
      armL: lead === "L" ? key.free : key.other,
      legR: isTurned ? key.legL : key.legR,
      legL: isTurned ? key.legR : key.legL,
    };
    const isStill = (limb: LimbName): boolean => isWalk && !limbs[limb].swings;
    const angles = byLimb((limb) =>
      isStill(limb) ? ([0, 0] as const) : anglesOf(limb, keys[limb], ahead),
    );
    const liftOf = (leg: "legR" | "legL"): number => {
      const of = keys[leg] as LegKey | undefined;
      return isStill(leg) ? 0 : (of?.lift ?? 0) * strength;
    };
    return {
      turn,
      headTurn:
        turn + way * degToRad(key.headTurn ?? 0) * Math.min(1.3, strength),
      nod: degToRad(key.nod ?? 0) * strength,
      loud: key.loud ?? 0,
      joints: byJoint((joint) => {
        if (joint === "tilt" || joint === "lean") {
          return -way * degToRad(key[joint] ?? 0) * strength;
        }
        const [limb, part] = joint.split(".") as [LimbName, keyof LimbTurn];
        return angles[limb][part === "upper" ? 0 : 1];
      }),
      lift: { legR: liftOf("legR"), legL: liftOf("legL") },
    };
  }

  /** The movement at a part of it, 0 to 1. */
  function wantedAt(pose: Pose, part: number, heading: number): Wanted {
    const { keys } = pose;
    const after = keys.findIndex(({ at }) => at > part);
    const b = keys[after < 0 ? 0 : after]!;
    const a = keys.at((after < 0 ? keys.length : after) - 1)!;
    const to = b.at > a.at ? b.at : b.at + 1;
    const now = part < a.at ? part + 1 : part;
    const k = soft(clamp((now - a.at) / (to - a.at || 1), 0, 1));
    const [p, q] = [keyOf(pose, a, heading), keyOf(pose, b, heading)];
    const { lerp } = MathUtils;
    return {
      turn: lerp(p.turn, q.turn, k),
      headTurn: lerp(p.headTurn, q.headTurn, k),
      nod: lerp(p.nod, q.nod, k),
      loud: lerp(p.loud, q.loud, k),
      joints: byJoint((joint) => lerp(p.joints[joint], q.joints[joint], k)),
      lift: {
        legR: lerp(p.lift.legR, q.lift.legR, k),
        legL: lerp(p.lift.legL, q.lift.legL, k),
      },
    };
  }

  /** What of each joint's way is left, so that its farthest key is within the
   *  limit. All of its ways shrink alike: one that stopped at its limit
   *  would stand still in the middle of a movement. */
  function sharesOf(pose: Pose): Record<Joint, number> {
    const all = [0, ...(pose.isWalk ? ASIDE : [])].flatMap((heading) =>
      pose.keys.map((key) => keyOf(pose, key, heading).joints),
    );
    return byJoint((joint) => {
      const { least, most } = ranges[joint];
      const low = Math.min(...all.map((joints) => joints[joint]));
      const high = Math.max(...all.map((joints) => joints[joint]));
      return Math.min(1, high > 0 ? most / high : 1, low < 0 ? least / low : 1);
    });
  }

  function momentOf(
    want: Wanted,
    shares: Readonly<Record<Joint, number>>,
    { head, rest }: Follow,
    hasMouths: boolean,
  ): Moment {
    const of = (joint: Joint): number =>
      want.joints[joint] * shares[joint] * rest;
    const talk = hasMouths ? 0 : want.loud;
    return {
      turn: want.turn,
      headTurn: want.turn + (want.headTurn - want.turn) * head,
      narrow,
      nod: want.nod * head,
      tilt: of("tilt"),
      lean: of("lean"),
      limbs: byLimb((limb) => ({
        upper: of(`${limb}.upper`),
        lower: of(`${limb}.lower`),
      })),
      lift: { legR: want.lift.legR * rest, legL: want.lift.legL * rest },
      hop: 0,
      stretch: LOUDEST.stretch * talk,
      rise: LOUDEST.rise * talk,
    };
  }
  return { wantedAt, sharesOf, momentOf };
}

/** How much of one movement is borne, for each step from ahead to the side.
 *  `onLook` sees the mesh at each moment that was looked at. */
function* followOf(
  skin: FigureSkin,
  script: ReturnType<typeof scriptOf>,
  pose: Pose,
  out: Float32Array,
  onLook: () => void = () => {},
): Generator<undefined, readonly Follow[]> {
  const shares = script.sharesOf(pose);
  const aside = skin.held.length > 0 ? ASIDE_HELD : ASIDE;
  /** The most of it that is borne at every look from there. */
  function* followFrom(
    headings: readonly number[],
    count: number,
  ): Generator<undefined, Follow> {
    // Also at each key: there it goes farthest, for a moment only.
    const parts = new Set([
      ...Array.from({ length: count }, (_, n) => n / count),
      ...pose.keys.map(({ at }) => at % 1),
    ]);
    const looks = headings.flatMap((heading) =>
      [...parts].map((part) => script.wantedAt(pose, part, heading)),
    );
    const isFineAt = (now: Follow): boolean => {
      const bad = looks.findIndex((want) => {
        const m = script.momentOf(want, shares, now, false);
        return !isBorne(skin, m, BEARABLE.whole, out);
      });
      // What looked broken first is mostly broken with a little less too.
      if (bad > 0) looks.unshift(...looks.splice(bad, 1));
      return bad < 0;
    };
    function* most(of: (k: number) => Follow): Generator<undefined, Follow> {
      let k = 1;
      for (let n = 0; n < TRIES; n++) {
        const now = of(k);
        const isFine = isFineAt(now);
        yield;
        if (isFine) return now;
        k *= LESS;
      }
      return of(0);
    }
    // First what the head does alone, then the rest of the body on top;
    // mostly all of it is borne at once.
    const whole = { head: 1, rest: 1 };
    let found: Follow = whole;
    if (!isFineAt(whole)) {
      const { head } = yield* most((k) => ({ head: k, rest: 0 }));
      found = yield* most((k) => ({ head, rest: k }));
    }
    for (const want of looks) {
      bendFigure(skin, script.momentOf(want, shares, found, false), out);
      onLook();
    }
    yield;
    return found;
  }
  return besides([
    yield* followFrom([0], LOOKS),
    yield* followFrom([STEP, -STEP], LOOKS),
    yield* followFrom([2 * STEP, -2 * STEP], LOOKS),
    yield* followFrom(aside, LOOKS_ASIDE),
  ]);
}

/**
 * Measures what a figure bears, a little at a time: the caller goes on with it
 * between two frames until it is done.
 */
export function* measureLimits(
  skin: FigureSkin,
  limbs: Skeleton["limbs"],
  strength: number,
): Generator<undefined, FigureLimits> {
  const out = new Float32Array(2 * skin.count);
  const ranges = yield* rangesOf(skin, out);
  const narrow = narrowOf(skin, out);
  const arms = armsOf(skin, limbs, ranges);
  const script = scriptOf(skin, limbs, strength, { ranges, narrow, arms });
  const seesOverlap = overlapsIn(skin);
  const overlaps = byLimb(() => false);
  const follow: Partial<Record<PoseId, readonly Follow[]>> = {};
  for (const pose of POSES) {
    follow[pose.id] = yield* followOf(skin, script, pose, out, () => {
      for (const limb of LIMBS) {
        overlaps[limb] = overlaps[limb] || seesOverlap[limb](out);
      }
    });
  }
  return {
    ...{ ranges, narrow, arms, overlaps },
    follow: follow as FigureLimits["follow"],
  };
}

/**
 * The same limits, with the movement `id` followed no more than another drawing
 * of the figure bears, too, on whose mesh `skin` it goes on: both are then at
 * the same place when one takes over from the other.
 */
export function* measureOwn(
  skin: FigureSkin,
  limbs: Skeleton["limbs"],
  strength: number,
  limits: FigureLimits,
  id: PoseId,
): Generator<undefined, FigureLimits> {
  const out = new Float32Array(2 * skin.count);
  const pose = POSES.find((one) => one.id === id)!;
  const script = scriptOf(skin, limbs, strength, limits);
  const own = yield* followOf(skin, script, pose, out);
  const least = limits.follow[id].map(({ head, rest }, n) => ({
    head: Math.min(head, own[n]!.head),
    rest: Math.min(rest, own[n]!.rest),
  }));
  return { ...limits, follow: { ...limits.follow, [id]: least } };
}

/** All of `measureLimits` at once. */
export function limitsOf(
  skin: FigureSkin,
  limbs: Skeleton["limbs"],
  strength: number,
): FigureLimits {
  const measuring = measureLimits(skin, limbs, strength);
  for (;;) {
    const { done, value } = measuring.next();
    if (done) return value;
  }
}

/** Whether a walk can move a limb so that anybody sees it. */
export const isMovable = ({ ranges }: FigureLimits, limb: LimbName): boolean =>
  (["upper", "lower"] as const).some((part) => {
    const { least, most } = ranges[`${limb}.${part}`];
    return Math.min(-least, most) > SEEN;
  });

/** The movement `id` at a second of it, for a figure that is turned by
 *  `heading` from the viewer to the picture's right. */
export type FigurePlayer = (
  id: PoseId,
  second: number,
  heading: number,
) => PoseMoment;

/** Made in no time: also with the `limits` of the skeleton as it was a moment
 *  ago, while a finger still moves a point. */
export function createFigurePlayer(
  skin: FigureSkin,
  limbs: Skeleton["limbs"],
  {
    strength,
    limits,
    hasMouths,
  }: {
    readonly strength: number;
    readonly limits: FigureLimits;
    readonly hasMouths: boolean;
  },
): FigurePlayer {
  const script = scriptOf(skin, limbs, strength, limits);
  const poses = new Map(
    POSES.map((pose) => [
      pose.id,
      {
        pose,
        shares: script.sharesOf(pose),
        follow: limits.follow[pose.id],
      },
    ]),
  );
  return (id, second, heading) => {
    const { pose, shares, follow } = poses.get(id)!;
    const part = (((second / pose.seconds) % 1) + 1) % 1;
    const want = script.wantedAt(pose, part, heading);
    const now = followAt(follow, heading);
    const { own }: Pose = pose;
    return {
      moment: script.momentOf(want, shares, now, hasMouths),
      loud: want.loud,
      isOwn: own !== undefined && part >= own.from && part < own.to,
    };
  };
}

/** For each limb whether it lies over more of the rest than as it was drawn. */
function overlapsIn(
  skin: FigureSkin,
): Record<LimbName, (at: Float32Array) => boolean> {
  const { count, bones, shares, held, x, y } = skin;
  const { lerp } = MathUtils;
  const of = (limb: LimbName) => {
    const [own, rest]: [number[], number[]] = [[], []];
    for (let i = 0; i < count; i++) {
      let share = 0;
      for (let k = i * MOST_BONES; k < (i + 1) * MOST_BONES; k++) {
        const bone = bones[k]! - BONE[limb];
        if (bone === 0 || bone === 1) share += shares[k]!;
      }
      for (const one of held) {
        share = lerp(share, limb === `arm${one.side}` ? 1 : 0, one.share[i]!);
      }
      if (share > 0.8) own.push(i);
      else if (share < 0.2) rest.push(i);
    }
    const lies = (at: (i: number) => Spot): number => {
      const squareOf = (i: number): number => {
        const [px, py] = at(i);
        return Math.round(py * SQUARES) * 1000 + Math.round(px * SQUARES);
      };
      const taken = new Set(rest.map(squareOf));
      return new Set(own.map(squareOf).filter((one) => taken.has(one))).size;
    };
    const drawn = lies((i) => [x[i]!, y[i]!]);
    return (at: Float32Array): boolean =>
      lies((i) => [at[2 * i]!, at[2 * i + 1]!]) > drawn + SEEN_SQUARES;
  };
  return {
    armR: of("armR"),
    armL: of("armL"),
    legR: of("legR"),
    legL: of("legL"),
  };
}
