/**
 * How a recorded head moves a figure with a skeleton: what the figure bears of
 * it, standing and walking, which of its drawings is seen, and all of it at one
 * moment.
 *
 * Sidecar: `figure-acting.ts.md`.
 */

import { MathUtils } from "three";
import { AT_REST, bendFigure, strainOf, type Moment } from "./figure-bend";
import {
  besides,
  followAt,
  isBorne,
  mostOf,
  sidesOf,
  STEP_ASIDE,
  STEP_SEEN,
  swingsOf,
  type FigureLimits,
  type Follow,
  type StepLimits,
  type Walker,
} from "./figure-player";
import type { FigureSkin } from "./figure-skin";
import { walkPose } from "./figure-walk";
import type { Skeleton } from "./skeleton";
import type { Steps } from "./walked-way";

const { clamp, degToRad } = MathUtils;

/** What the head is held softly within; a figure is measured in the corners of
 *  it. `body`: what of a nod and a tilt the body has of it. `lag`: part of the
 *  height. */
const CORNERS = Object.freeze({
  nod: degToRad(26),
  tilt: degToRad(14),
  neck: degToRad(30),
  body: 1 / 3,
  lag: 0.012,
});
const BACK = Math.cos(degToRad(STEP_SEEN.to));
/** Up to this part of the way to a corner nothing is held back. */
const FREE = 0.6;
/** Degrees between where a side is seen and where it is no longer. */
const SIDE_GAP = 15;
/** The middle of where the back takes over: with that gap it is seen from 110
 *  degrees on and until 95, as `figure-warp.ts` has it. */
const BACK_FROM = 102.5;
/** Up to this share the legs only get calmer; below it the drawing of a step
 *  goes back to how it was painted, with its legs apart. */
const STEP_FROM = 0.2;
/** What is borne while it walks: the legs alone are at the limit already, and
 *  the head must not pay for them. It stays within `BEARABLE.never`. */
const WALKING = Object.freeze({
  ...{ most: 3.6, least: 0.07 },
  beside: { most: 5, least: 0.03 },
});
/** Between the moments that are looked at a lean presses the legs a little
 *  more. */
const SPARE = 0.5;
/** Strides that are looked at, each a little later in its step. */
const LOOKS = { count: 32, over: 11.3, tight: 6 } as const;

/** What moves it, radians and parts of the height. `turn` and `neck` go to the
 *  picture's right, `roll` is that of the head itself. */
export interface ActedHead {
  /** Where the body looks, 0 at the viewer; the head on top of it. */
  readonly turn: number;
  readonly neck: number;
  /** Up is more than 0. */
  readonly nod: number;
  readonly roll: number;
  readonly bodyNod: number;
  readonly bodyRoll: number;
  /** How much taller all of it is, and how far above the ground. */
  readonly rise: number;
  readonly hop: number;
  /** How far the head is above where the body carries it. */
  readonly lag: number;
}

/** Which of its drawings is seen. */
export type SeenSide = "front" | "step" | "back";

/** What is borne of a head: of its nod, which a short neck hardly bears, of all
 *  else that it does, and of how far the body leans. */
interface HeadFollow extends Follow {
  readonly nod: number;
}

/** What one figure bears of a head that somebody moves. */
export interface ActingLimits {
  /** The mesh of its first drawing. */
  readonly skin: FigureSkin;
  readonly walker: Walker;
  /** Of its walk, and of the head for each step from ahead to the side. */
  readonly walk: readonly Follow[];
  readonly still: readonly HeadFollow[];
  readonly walking: readonly HeadFollow[];
  readonly step?: StepLimits & { readonly head: HeadFollow };
  /** Half a step, part of the height: the same in all its drawings, as far as
   *  they bear it. 0 for one that cannot walk. */
  readonly halfStep: number;
}

type Held = Omit<ActedHead, "turn" | "rise" | "hop">;
/** Where all of them go to an end at once. */
const ALL_CORNERS: readonly Held[] = Array.from({ length: 16 }, (_, n) => {
  const way = (bit: number): number => ((n >> bit) & 1 ? 1 : -1);
  const [nod, roll] = [way(0) * CORNERS.nod, way(1) * CORNERS.tilt];
  return {
    ...{ nod, roll, neck: way(2) * CORNERS.neck, lag: way(3) * CORNERS.lag },
    ...{ bodyNod: nod * CORNERS.body, bodyRoll: roll * CORNERS.body },
  };
});

/** What such a head makes of a body that is turned by `turn`, as far as the
 *  figure bears it. */
function headOf(held: Held, turn: number, { head: k, nod, rest }: HeadFollow) {
  const headTurn = turn + held.neck * k;
  // A roll is seen as far as it goes across the line of sight, and so is the
  // nod of the body. `figure-bend.ts` sees to that of the head.
  const aside = held.bodyNod * Math.sin(turn) - held.bodyRoll * Math.cos(turn);
  const lean = aside * rest;
  return {
    ...{ turn, headTurn, isActed: true as const },
    ...{ nod: held.nod * nod, headUp: held.lag * k },
    tilt: -held.roll * Math.cos(headTurn) * k - lean,
    lean,
    // The body decides which side is seen, or a head that looks back would show
    // its back over the front of the body.
    isAway: Math.cos(turn) < BACK,
  };
}

/** The walk of `walker` after so many strides, `share` of it. */
function walkOf(
  skin: FigureSkin,
  walker: Walker,
  { head, rest }: Follow,
  heading: number,
  { strides, share }: Steps,
  given: { readonly halfStep?: number; readonly isAway?: boolean } = {},
) {
  const { halfStep, isAway } = given;
  const bare = { ...walker, second: 0, strides, heading };
  const own = walkPose(skin, { ...bare, upper: head, legs: rest }).step;
  return walkPose(skin, {
    ...{ ...bare, upper: head * share, legs: rest * share },
    ...(isAway !== undefined && { isAway }),
    ...(halfStep !== undefined && { step: Math.min(own, halfStep) * share }),
  });
}

/** The most that is borne at every one of `looks`: first without a nod, which
 *  comes on top of it. */
function* mostOfHead<Look>(
  skin: FigureSkin,
  looks: readonly Look[],
  momentOf: (look: Look, now: HeadFollow) => Moment,
  out: Float32Array,
  options?: { readonly bearable: typeof WALKING },
): Generator<undefined, HeadFollow> {
  const level = yield* mostOf(
    skin,
    looks,
    (look, now) => momentOf(look, { ...now, nod: 0 }),
    out,
    options,
  );
  const { head: nod } = yield* mostOf(
    skin,
    looks,
    (look, now) => momentOf(look, { ...level, nod: now.head }),
    out,
    options,
  );
  return { ...level, nod };
}

/** `steps` as `besides` has them. */
function besidesOf(steps: readonly HeadFollow[]): readonly HeadFollow[] {
  const nods = besides(steps.map(({ nod }) => ({ head: nod, rest: nod })));
  return besides(steps).map((one, n) => ({ ...one, nod: nods[n]!.head }));
}
/** As `followAt`. */
function headAt(steps: readonly HeadFollow[], turn: number): HeadFollow {
  const nods = steps.map(({ nod }) => ({ head: nod, rest: nod }));
  return { ...followAt(steps, turn), nod: followAt(nods, turn).head };
}

/** What is borne of a head on top of a walk from these sides. */
function* ofWalk(
  skin: FigureSkin,
  walker: Walker,
  followOf: (heading: number) => Follow,
  headings: readonly number[],
): Generator<undefined, HeadFollow> {
  const out = new Float32Array(2 * skin.count);
  const looks = headings.flatMap((heading, h) =>
    Array.from({ length: LOOKS.count }, (_, n) => ({
      heading,
      corner: ALL_CORNERS[(n * 7 + h) % ALL_CORNERS.length]!,
      walk: walkOf(skin, walker, followOf(heading), heading, {
        ...{ strides: (n * LOOKS.over) / LOOKS.count, share: 1 },
      }),
    })),
  );
  const momentOf = (
    { heading, corner, walk }: (typeof looks)[number],
    now: HeadFollow,
  ): Moment => ({ ...AT_REST, ...headOf(corner, heading, now), walk });
  yield;
  // Where the legs alone are at the limit, no calmer head would help.
  const nothing = { head: 0, nod: 0, rest: 0 };
  const own = looks.filter((look) =>
    isBorne(skin, momentOf(look, nothing), WALKING, out),
  );
  yield;
  // Where they are nearest to it, every head has to be looked at.
  const leastOf = new Map(
    own.map((look) => {
      bendFigure(skin, momentOf(look, nothing), out);
      return [look, strainOf(skin, out).least];
    }),
  );
  const tight = [...own]
    .sort((a, b) => leastOf.get(a)! - leastOf.get(b)!)
    .slice(0, LOOKS.tight)
    .flatMap((look) => ALL_CORNERS.map((corner) => ({ ...look, corner })));
  yield;
  const borne = yield* mostOfHead(skin, [...tight, ...own], momentOf, out, {
    bearable: WALKING,
  });
  return { ...borne, rest: SPARE * borne.rest };
}

/** Measures it, bit by bit as `measureLimits` does, whose `limits` have to know
 *  the walk. */
export function* measureActing(
  skin: FigureSkin,
  limbs: Skeleton["limbs"],
  limits: FigureLimits,
  step?: StepLimits,
): Generator<undefined, ActingLimits> {
  const walker: Walker = {
    ...{ seed: limits.walk.seed, strength: 1, narrow: limits.narrow },
    swings: swingsOf(limbs, limits),
  };
  const walk = limits.follow.walking;
  const out = new Float32Array(2 * skin.count);
  const still: HeadFollow[] = [];
  const walking: HeadFollow[] = [];
  for (const { headings } of sidesOf(skin)) {
    const looks = headings.flatMap((heading) =>
      ALL_CORNERS.map((corner) => ({ heading, corner })),
    );
    still.push(
      yield* mostOfHead(
        skin,
        looks,
        ({ heading, corner }, now) => ({
          ...{ ...AT_REST, narrow: limits.narrow },
          ...headOf(corner, heading, now),
        }),
        out,
      ),
    );
    walking.push(
      yield* ofWalk(skin, walker, (heading) => followAt(walk, heading), [
        ...headings,
      ]),
    );
  }
  const head =
    step &&
    (yield* ofWalk(step.skin, step.walker, () => step.follow, STEP_ASIDE));
  const legs = { strides: 0, share: 1 };
  const canStep = step !== undefined && step.follow.rest > 0;
  // The shorter of the two: only so neither slides.
  const ownSteps = [
    walkOf(skin, walker, walk[0]!, 0, legs).step,
    ...(canStep
      ? [walkOf(step.skin, step.walker, step.follow, STEP_ASIDE[0]!, legs).step]
      : []),
  ].filter((own) => own > 0);
  const halfStep = ownSteps.length > 0 ? Math.min(...ownSteps) : 0;
  return {
    ...{ skin, walker, walk, halfStep },
    ...{ still: besidesOf(still), walking: besidesOf(walking) },
    ...(canStep && { step: { ...step, head: head! } }),
  };
}

/** Which drawing shows a body that is turned by `turn`, after `was`. `isStep`:
 *  the one of a step is to be had. */
export function sideSeen(
  was: SeenSide | null,
  turn: number,
  isStep: boolean,
  gap = SIDE_GAP,
): SeenSide {
  const deg = MathUtils.radToDeg(Math.acos(clamp(Math.cos(turn), -1, 1)));
  const isBack = deg > BACK_FROM + (was === "back" ? -gap / 2 : gap / 2);
  if (isBack) return "back";
  if (!isStep) return "front";
  const from = STEP_SEEN.from + (was === "front" ? gap / 2 : -gap / 2);
  return deg > from ? "step" : "front";
}

/** Whether legs that walk so much can be shown by the drawing of a step. */
export const hasStep = ({ step }: ActingLimits, { share }: Steps): boolean =>
  step !== undefined && share >= STEP_FROM;

/** `value` as it is, and ever slower towards `most`, which it never passes. */
function within(value: number, most: number): number {
  const free = FREE * most;
  const over = Math.abs(value) - free;
  if (over <= 0) return value;
  const room = most - free;
  return Math.sign(value) * (free + room * Math.tanh(over / room));
}

/** All of a figure at one moment, seen from `side`. */
export function actedMoment(
  { skin: front, walker, walk, still, walking, step, halfStep }: ActingLimits,
  given: ActedHead,
  legs: Steps,
  side: SeenSide,
): {
  readonly moment: Moment;
  /** It is the mesh of the step that is bent. */
  readonly isStep: boolean;
  /** That drawing is seen the other way round. */
  readonly isMirrored: boolean;
} {
  const isStep = side === "step" && step !== undefined;
  const turn = Math.atan2(Math.sin(given.turn), Math.cos(given.turn));
  const isMirrored = isStep && turn < 0;
  // Turned round, all that goes aside goes to the other one.
  const way = isMirrored ? -1 : 1;
  const heading = isStep
    ? clamp(way * turn, degToRad(STEP_SEEN.painted), STEP_ASIDE.at(-1)! - 1e-6)
    : turn;
  const { nod, tilt, neck, body, lag } = CORNERS;
  const held: Held = {
    nod: within(given.nod, nod),
    roll: way * within(given.roll, tilt),
    neck: way * within(given.neck, neck),
    bodyNod: within(given.bodyNod, body * nod),
    bodyRoll: way * within(given.bodyRoll, body * tilt),
    lag: within(given.lag, lag),
  };
  const isAway = side === "back";
  const [skin, by, bears] = isStep
    ? [step.skin, step.walker, step.follow]
    : [front, walker, followAt(walk, turn)];
  const [stands, walks] = [headAt(still, turn), headAt(walking, turn)];
  const { lerp } = MathUtils;
  const follow = isStep
    ? step.head
    : {
        head: lerp(stands.head, walks.head, legs.share),
        nod: lerp(stands.nod, walks.nod, legs.share),
        rest: lerp(stands.rest, walks.rest, legs.share),
      };
  return {
    ...{ isStep, isMirrored },
    moment: {
      ...{ ...AT_REST, narrow: walker.narrow },
      ...headOf(held, isStep ? heading : turn, follow),
      isAway,
      ...{ rise: given.rise, hop: given.hop },
      ...(legs.share > 0 && {
        walk: walkOf(skin, by, bears, heading, legs, { halfStep, isAway }),
      }),
    },
  };
}
