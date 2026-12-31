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
import { walkPose, type StepFeet, type WalkAsk } from "./figure-walk";
import { WALK_SECONDS } from "./figure-gait";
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

/** How strongly all movements are followed. `step`: of the slider. */
export const STRENGTH = Object.freeze({
  least: 0.2,
  most: 1.8,
  start: 1,
  step: 0.05,
});

/** The ways that a joint is turned; radians, counter-clockwise. */
type Joint = `${LimbName}.${keyof LimbTurn}` | "tilt" | "lean";
interface Range {
  readonly least: number;
  readonly most: number;
}

const { clamp, degToRad } = MathUtils;
/** From and to where the drawing of a step is seen in place of the one from the
 *  front, degrees to either side. It is painted half from the side: its steps
 *  never come nearer to the viewer than from `painted`. */
export const STEP_SEEN = { from: 34, painted: 45, to: 100 } as const;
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
/** So many looks at the mesh are made without a rest. */
const AT_ONCE = 20;
/** From where it is looked at then: a body that is turned to the side has the
 *  least room, and a walk to the side the longest steps. */
const ASIDE = Array.from({ length: 7 }, (_, n) => ((n + 1) * Math.PI) / 4);
/** The same with something stiff in its hand: right after it has turned its
 *  back it is as narrow as it gets that way round, and can fold there alone. */
const ASIDE_HELD = [45, 90, 101, 135, 180, 225, 259, 270, 315].map(degToRad);
/** The drawing of a step is looked at between these, and at so many moments of
 *  so many strides, each a little later in its step than the last: chance makes
 *  some of them longer. */
export const STEP_ASIDE = [STEP_SEEN.painted, 60, 75, 90, STEP_SEEN.to].map(
  degToRad,
);
const STRIDES = { looks: 24, over: 11.3 } as const;
/** An arm with something in its hand swings so much of its way, also when it is
 *  held still for the thing's sake. */
const LADEN = 0.4;
/** The same for one that nobody holds still, but that is not seen to hang free
 *  in the picture from the front. */
const UNSURE = 0.4;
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

/** Where a limb lies over it so much of a figure may be folded, and a square of
 *  the mesh, a hundredth of the height, may get so many times longer. */
export const HIDDEN = Object.freeze({ folded: 0.01, most: 6 });

export const isBorne = (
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
    strain.seams.folded <= HIDDEN.folded &&
    strain.seams.most <= HIDDEN.most &&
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

/** Whether all `looks` at the mesh are `good`, with a rest between them; the
 *  number of the first one that is not, or -1. */
function* firstBad<Look>(
  looks: readonly Look[],
  isGood: (look: Look) => boolean,
): Generator<undefined, number> {
  for (const [n, look] of looks.entries()) {
    if (n > 0 && n % AT_ONCE === 0) yield;
    if (!isGood(look)) return n;
  }
  return -1;
}

/** How much narrower a turned body may get: less where two stiff things, or
 *  one and the outline, would be pushed into each other, and where the head and
 *  a shield or an ear beside it would. A turn that is not borne leaves nothing
 *  for the arms and legs. */
function* narrowOf(
  skin: FigureSkin,
  out: Float32Array,
): Generator<undefined, number> {
  const [aside, bearable] =
    skin.held.length > 0 ? [ASIDE_HELD, NARROW.least] : [ASIDE, NARROW.bare];
  for (const narrow of NARROW.tries) {
    const bad = yield* firstBad(aside, (turn) => {
      const m = { ...AT_REST, turn, headTurn: turn, narrow };
      bendFigure(skin, m, out);
      const { isFolded, least, beside } = strainOf(skin, out, isAwayAt(m));
      return !isFolded && Math.min(least, beside.least) >= bearable;
    });
    yield;
    if (bad < 0) return narrow;
  }
  return 0;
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

const isWalk = ({ isWalk: is }: Pose): boolean => is === true;

const soft = (k: number): number => k * k * (3 - 2 * k);

/** What a voice does to a figure without mouths, at full loudness. */
const LOUDEST = { stretch: 0.08, rise: 0.012 } as const;

/** How much of a movement a figure bears: of what the head does alone, and of
 *  all the rest. In a walk `head` is all above the hips, and `rest` the legs. */
export interface Follow {
  readonly head: number;
  readonly rest: number;
}

/** How much of a movement a figure follows that is turned by `heading`. */
export function followAt(steps: readonly Follow[], heading: number): Follow {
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
export const besides = (steps: readonly Follow[]): readonly Follow[] =>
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
  readonly arms: {
    readonly free: Side;
    readonly holder: Side;
    /** Those with something in their hand. */
    readonly laden: readonly Side[];
  };
  readonly walk: OwnWalk;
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
  /** That drawing is seen the other way round. */
  readonly isMirrored?: true;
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

/** The hands with something stiff in them, or that are held still as if they
 *  had: a blade is too wide to be taken for something held. */
function ladenIn(skin: FigureSkin): Side[] {
  const held = SIDES.filter((side) => skin.held.some((h) => h.side === side));
  return held.length > 0 ? held : beyond(skin);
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
  const held = SIDES.filter((side) => skin.held.some((h) => h.side === side));
  const far = beyond(skin);
  const stiff = SIDES.filter((side) => !limbs[`arm${side}`].swings);
  const holder =
    [held, stiff, far].find(({ length }) => length === 1)?.[0] ?? free;
  return { free, holder, laden: held.length > 0 ? held : far };
}

/** The movements for one figure, still without what it bears as a whole. */
function scriptOf(
  skin: FigureSkin,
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
    way: number,
  ): readonly [number, number] {
    if (key === undefined) return [0, 0];
    if ("swing" in key) {
      const [upper, lower] = key.swing;
      const by = strength * way;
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
    const lead = pose.isByHolder === true ? holder : free;
    const isTurned = lead === "L";
    const way = isTurned ? -1 : 1;
    const turn = way * degToRad(key.turn ?? 0) + heading;
    const keys: Record<LimbName, ArmKey | LegKey | undefined> = {
      armR: lead === "R" ? key.free : key.other,
      armL: lead === "L" ? key.free : key.other,
      legR: isTurned ? key.legL : key.legR,
      legL: isTurned ? key.legR : key.legL,
    };
    const angles = byLimb((limb) => anglesOf(limb, keys[limb], way));
    const liftOf = (leg: "legR" | "legL"): number => {
      const of = keys[leg] as LegKey | undefined;
      return (of?.lift ?? 0) * strength;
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
    const all = pose.keys.map((key) => keyOf(pose, key, 0).joints);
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
      headUp: 0,
    };
  }
  return { wantedAt, sharesOf, momentOf };
}

/** The most of a movement that is borne at every one of `looks`. `onLook` sees
 *  the mesh at each of them, then. `walks`: the strength of a walk. */
export function* mostOf<Look>(
  skin: FigureSkin,
  given: readonly Look[],
  momentOf: (look: Look, now: Follow) => Moment,
  out: Float32Array,
  {
    onLook = () => {},
    walks,
    bearable = BEARABLE.whole,
  }: {
    readonly onLook?: (() => void) | undefined;
    readonly walks?: number;
    readonly bearable?: Bearable;
  } = {},
): Generator<undefined, Follow> {
  const looks = [...given];
  function* isFineAt(now: Follow): Generator<undefined, boolean> {
    const bad = yield* firstBad(looks, (look) =>
      isBorne(skin, momentOf(look, now), bearable, out),
    );
    yield;
    // What looked broken first is mostly broken with a little less too.
    if (bad > 0) looks.unshift(...looks.splice(bad, 1));
    return bad < 0;
  }
  function* most(
    of: (k: number) => Follow,
    from = 1,
  ): Generator<undefined, number> {
    let k = from;
    for (let n = 0; n < TRIES; n++) {
      if (yield* isFineAt(of(k))) return k;
      k *= LESS;
    }
    return 0;
  }
  /** The wildest walk that is borne, on the steps of the slider: so one that is
   *  asked to be wilder never makes a shorter step. All of the body together, or else
   *  the legs first: at times one half only bears it with the other. */
  function* ofWalk(strength: number): Generator<undefined, Follow> {
    /** `least`: that one is known to be borne. */
    function* wildest(
      of: (k: number) => Follow,
      least = 0,
    ): Generator<undefined, number> {
      if (yield* isFineAt(of(1))) return 1;
      const top = Math.ceil(strength / STRENGTH.step - 1e-6) - 1;
      for (let n = top; n > 0; n--) {
        const k = (n * STRENGTH.step) / strength;
        if (k <= least) break;
        if (yield* isFineAt(of(k))) return k;
      }
      return least;
    }
    const all = yield* wildest((k) => ({ head: k, rest: k }));
    const rest = yield* wildest((k) => ({ head: 0, rest: k }), all);
    const least = rest > all ? 0 : all;
    const head = yield* wildest((k) => ({ head: k, rest }), least);
    return { head, rest };
  }
  // First what the head does alone, then the rest of the body on top;
  // mostly all of it is borne at once.
  const whole = { head: 1, rest: 1 };
  let found: Follow = whole;
  if (!(yield* isFineAt(whole))) {
    if (walks !== undefined) found = yield* ofWalk(walks);
    else {
      const head = yield* most((k) => ({ head: k, rest: 0 }));
      const rest = yield* most((k) => ({ head, rest: k }));
      found = { head, rest };
    }
  }
  for (const [n, look] of looks.entries()) {
    if (n % AT_ONCE === 0) yield;
    bendFigure(skin, momentOf(look, found), out);
    onLook();
  }
  yield;
  return found;
}

/** From where a figure is looked at for one of the steps from ahead to the
 *  side, and how often. */
export const sidesOf = ({ held }: FigureSkin) =>
  [
    { headings: [0], count: LOOKS },
    { headings: [STEP, -STEP], count: LOOKS },
    { headings: [2 * STEP, -2 * STEP], count: LOOKS },
    { headings: held.length > 0 ? ASIDE_HELD : ASIDE, count: LOOKS_ASIDE },
  ] as const;

/** How much of one movement is borne, for each step from ahead to the side. */
function* followOf(
  skin: FigureSkin,
  script: ReturnType<typeof scriptOf>,
  pose: Pose,
  out: Float32Array,
  onLook?: () => void,
): Generator<undefined, readonly Follow[]> {
  const shares = script.sharesOf(pose);
  const steps: Follow[] = [];
  for (const { headings, count } of sidesOf(skin)) {
    // Also at each key: there it goes farthest, for a moment only.
    const parts = new Set([
      ...Array.from({ length: count }, (_, n) => n / count),
      ...pose.keys.map(({ at }) => at % 1),
    ]);
    const looks = headings.flatMap((heading) =>
      [...parts].map((part) => script.wantedAt(pose, part, heading)),
    );
    const momentOf = (want: Wanted, now: Follow): Moment =>
      script.momentOf(want, shares, now, false);
    steps.push(yield* mostOf(skin, looks, momentOf, out, { onLook }));
  }
  return besides(steps);
}

/** What the walk of one figure has of its own. */
export interface OwnWalk {
  /** Of all chance in it: each character walks its own way, the same one always the
   *  same. */
  readonly seed: number;
  /** Arms that are held still only because the picture does not show for sure
   *  that they hang free. */
  readonly unsure?: readonly Side[];
}
const ANY_WALK: OwnWalk = Object.freeze({ seed: 1 });

/** What a walk needs to know of one drawing. */
export interface Walker {
  readonly seed: number;
  readonly strength: number;
  readonly narrow: number;
  readonly swings: WalkAsk["swings"];
  readonly feet?: StepFeet;
}
interface WalkLook {
  readonly second: number;
  readonly heading: number;
}
const walkAt =
  (skin: FigureSkin, walker: Walker) =>
  ({ second, heading }: WalkLook, { head, rest }: Follow): Moment => {
    const walk = walkPose(skin, {
      ...walker,
      ...{ second, heading, upper: head, legs: rest },
    });
    const { R, L } = walk.arms;
    return {
      ...AT_REST,
      ...{ turn: heading, headTurn: heading, walk },
      limbs: {
        ...AT_REST.limbs,
        armR: { upper: R, lower: 0 },
        armL: { upper: L, lower: 0 },
      },
    };
  };
const strides = (headings: readonly number[], looks: number): WalkLook[] =>
  headings.flatMap((heading) =>
    Array.from({ length: looks }, (_, n) => ({
      ...{ heading, second: (n * STRIDES.over * WALK_SECONDS) / looks },
    })),
  );

/** The same for a walk. */
function* followWalk(
  skin: FigureSkin,
  walker: Walker,
  out: Float32Array,
  onLook?: () => void,
): Generator<undefined, readonly Follow[]> {
  const momentOf = walkAt(skin, walker);
  const steps: Follow[] = [];
  for (const { headings } of sidesOf(skin)) {
    const looks = strides(headings, STRIDES.looks);
    steps.push(
      yield* mostOf(skin, looks, momentOf, out, {
        onLook,
        walks: walker.strength,
      }),
    );
  }
  return besides(steps);
}

const has = (sides: readonly Side[] | undefined, limb: LimbName): boolean =>
  sides?.some((side) => limb === `arm${side}`) === true;

/** Whether a limb swings a little in a walk although it counts as held still,
 *  as long as no person said that it is. */
export const movesUnasked = (
  { arms, walk }: Pick<FigureLimits, "arms" | "walk">,
  limb: LimbName,
): boolean => has(arms.laden, limb) || has(walk.unsure, limb);

/** How much each limb takes part in a walk. */
export const swingsOf = (
  limbs: Skeleton["limbs"],
  { arms, walk }: Pick<FigureLimits, "arms" | "walk">,
): WalkAsk["swings"] =>
  byLimb((limb) => {
    const { swings, isHeldStill } = limbs[limb];
    if (isHeldStill) return 0;
    if (has(arms.laden, limb)) return LADEN;
    if (swings) return 1;
    return has(walk.unsure, limb) ? UNSURE : 0;
  });

/** The drawing of a step, and how much of the walk it bears. */
export interface StepLimits {
  readonly skin: FigureSkin;
  readonly walker: Walker;
  readonly follow: Follow;
}

/** Measures the drawing of a step on the mesh `skin`. `limbs` are those of the
 *  figure, whose hands `limits` knows: the thing it holds can be in the other
 *  hand there. */
export function* measureStep(
  skin: FigureSkin,
  feet: StepFeet,
  limbs: Skeleton["limbs"],
  strength: number,
  { arms, walk }: Pick<FigureLimits, "arms" | "walk">,
): Generator<undefined, StepLimits> {
  const laden = ladenIn(skin);
  const was = arms.laden;
  const isSwapped =
    laden.length === 1 && was.length === 1 && laden[0] !== was[0];
  const armOf = (side: Side): number => {
    const own = isSwapped ? (side === "R" ? "L" : "R") : side;
    if (limbs[`arm${own}`].isHeldStill) return 0;
    if (laden.includes(side)) return LADEN;
    // From the side the arms are seen to hang free.
    const isFree =
      limbs[`arm${own}`].swings ||
      was.includes(own) ||
      walk.unsure?.includes(own) === true;
    return isFree ? 1 : 0;
  };
  const walker: Walker = {
    ...{ seed: walk.seed, strength, narrow: 0, feet },
    swings: {
      ...{ armR: armOf("R"), armL: armOf("L") },
      // No guess ever holds a leg still.
      legR: limbs.legR.swings ? 1 : 0,
      legL: limbs.legL.swings ? 1 : 0,
    },
  };
  const follow = yield* mostOf(
    skin,
    strides(STEP_ASIDE, STRIDES.looks),
    walkAt(skin, walker),
    new Float32Array(2 * skin.count),
    { walks: walker.strength },
  );
  return { skin, walker, follow };
}

/**
 * Measures what a figure bears, a little at a time: the caller goes on with it
 * between two frames until it is done. Only the movements `poses` can be played
 * with what comes out.
 */
export function* measureLimits(
  skin: FigureSkin,
  limbs: Skeleton["limbs"],
  strength: number,
  walk = ANY_WALK,
  poses: readonly (Pose & { readonly id: PoseId })[] = POSES,
): Generator<undefined, FigureLimits> {
  const out = new Float32Array(2 * skin.count);
  const ranges = yield* rangesOf(skin, out);
  const narrow = yield* narrowOf(skin, out);
  const arms = armsOf(skin, limbs, ranges);
  const script = scriptOf(skin, strength, { ranges, narrow, arms });
  const seesOverlap = overlapsIn(skin);
  const overlaps = byLimb(() => false);
  const onLook = (): void => {
    for (const limb of LIMBS) {
      overlaps[limb] = overlaps[limb] || seesOverlap[limb](out);
    }
  };
  const swings = swingsOf(limbs, { arms, walk });
  const walker: Walker = { seed: walk.seed, strength, narrow, swings };
  const follow: Partial<Record<PoseId, readonly Follow[]>> = {};
  for (const pose of poses) {
    follow[pose.id] = isWalk(pose)
      ? yield* followWalk(skin, walker, out, onLook)
      : yield* followOf(skin, script, pose, out, onLook);
  }
  return {
    ...{ ranges, narrow, arms, walk, overlaps },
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
  strength: number,
  limits: FigureLimits,
  id: PoseId,
): Generator<undefined, FigureLimits> {
  const out = new Float32Array(2 * skin.count);
  const pose = POSES.find((one) => one.id === id)!;
  const script = scriptOf(skin, strength, limits);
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
  walk?: OwnWalk,
): FigureLimits {
  const measuring = measureLimits(skin, limbs, strength, walk);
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
    step,
  }: {
    readonly strength: number;
    readonly limits: FigureLimits;
    readonly hasMouths: boolean;
    /** The drawing of a step, for a walk that is seen from the side. */
    readonly step?: StepLimits;
  },
): FigurePlayer {
  const script = scriptOf(skin, strength, limits);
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
  const walker: Walker = {
    ...{ seed: limits.walk.seed, strength, narrow: limits.narrow },
    swings: swingsOf(limbs, limits),
  };
  const [walk, stepped] = [
    walkAt(skin, walker),
    step && walkAt(step.skin, step.walker),
  ];
  return (id, second, heading) => {
    const { pose, shares, follow } = poses.get(id)!;
    if (isWalk(pose)) {
      const round = Math.atan2(Math.sin(heading), Math.cos(heading));
      const aside = Math.abs(MathUtils.radToDeg(round));
      const isOwn =
        stepped &&
        // One that bears nothing of a walk would stand there stiff.
        step!.follow.rest > 0 &&
        aside >= STEP_SEEN.from &&
        aside <= STEP_SEEN.to - 1e-6;
      if (isOwn) {
        const look = {
          second,
          heading: degToRad(Math.max(STEP_SEEN.painted, aside)),
        };
        const moment = stepped(look, step!.follow);
        return {
          ...{ moment, loud: 0, isOwn },
          ...(round < 0 && { isMirrored: true }),
        };
      }
      const moment = walk({ second, heading }, followAt(follow, heading));
      return { moment, loud: 0, isOwn: false };
    }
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
