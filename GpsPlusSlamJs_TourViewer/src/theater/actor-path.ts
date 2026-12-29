/**
 * Where one actor's figure is at any second of the scene: in its takes as it
 * was acted, and after each as it goes on standing there. A take that goes on
 * from another begins where that one was cut. It depends on the second alone,
 * so a moment looks the same however one comes to it.
 *
 * Sidecar: `actor-path.ts.md`.
 */

import { Quaternion } from "three";
import { smoothstep } from "../smoothstep";
import { mixPlaced, type PlacedFigure } from "./figure-place";
import {
  SAME_MOMENT_S,
  type ActorBase,
  type NewTake,
  type Pin,
} from "../theater-document";
import {
  clipSecond,
  endSecond,
  leftSecond,
  sceneSecond,
  takeSecond,
  takeSecondAfter,
} from "./clip-time";
import { createIdle, idleFrom } from "./idle-motion";
import { jointOf, NO_JOINT, recordedBy } from "./joint";
import { letDown } from "./led-figure";
import {
  correctTake,
  distance,
  type Corrected,
  ownPins,
  type Held,
  type OtherAt,
  type Standing,
  unpinned,
} from "./pins";
import { MOST_STRETCHES } from "./quiet-stretches";
import { inRests, restAt } from "./rest-motion";
import type { TakeMedia } from "./take-media";
import { talkAt, type Talk } from "./talk-motion";
import { endOf, type Span } from "./timeline";
import type { Mouth } from "./voice-loudness";

export interface PathTake
  extends
    Span,
    Pick<
      NewTake,
      "takeId" | "fromS" | "pauses" | "leftAtS" | "pins" | "joint" | "asActed"
    > {
  readonly media: Pick<
    TakeMedia,
    "placedAt" | "mouthAt" | "quiet" | "recordedS"
  > &
    Partial<Pick<TakeMedia, "loudnessAt">>;
  /** Nobody decided about it yet: it is also seen before it begins, so that
   *  there is something to look at. */
  readonly isDraft: boolean;
  /** The one it goes on from, whether that one is in the scene or not;
   *  nothing when its recording cannot be seen any more. */
  readonly older?: PathTake;
}

/** `take` as if nothing had been cut off it. */
const wholeOf = (take: PathTake): PathTake => ({
  ...take,
  lengthS: Math.max(take.lengthS, clipSecond(take, take.media.recordedS)),
});

/** What follows a take with these `pins` that was cut: somebody who stands
 *  there. The pins behind the cut are where they were in the scene. */
function standingAfter(take: PathTake, pins: readonly Pin[]): PathTake {
  const { startS, lengthS, media } = take;
  const endS = endSecond(take);
  const marks = pins.map(({ atS }) => atS);
  const { placed } = inRests(media.placedAt, take, marks)(endS);
  const placedAt = (): PlacedFigure | null => placed;
  return {
    ...{ takeId: "", isDraft: false, lengthS: 0 },
    startS: startS + lengthS,
    media: { ...media, placedAt, recordedS: 0 },
    pins: pins
      .filter(({ atS }) => atS > endS)
      .map((pin) => ({ ...pin, atS: clipSecond(take, pin.atS) - lengthS })),
    // It stands on what the take began on, also when it was carried off that.
    joint: jointOf(take) ?? NO_JOINT,
    older: take,
  };
}

export interface ActorPath {
  /** The second of the scene from which on it is there; `Infinity` when it
   *  never is. */
  readonly fromS: number;
  /** The figure at a second of the scene; `null` before its first take.
   *  `otherAt` says where those are at whom it looks. `isStill`: nothing
   *  plays, and a look that a pin begins is seen as it will be. */
  at(
    sceneS: number,
    otherAt?: OtherAt,
    isStill?: boolean,
  ): {
    readonly placed: PlacedFigure;
    readonly mouth: Mouth;
    /** What the voice does to a figure without mouths, while a take is on. */
    readonly talk?: Talk;
  } | null;
  /** What a change at a second of the scene would change; `null` before its
   *  first take. */
  editAt(sceneS: number, otherAt?: OtherAt): Edit | null;
}

/** Where a figure can be put elsewhere. */
export interface Edit {
  readonly takeId: string;
  /** The second of the recording: that of a pin when one is there. */
  readonly atS: number;
  /** The same in the scene. Not always where it was asked for: on its way to
   *  the next take a figure is where that begins. */
  readonly sceneS: number;
  readonly standing: Standing;
}

/** From the end of a take to standing about, seconds. */
const SETTLE_S = 1;
/** It goes over to a next take that begins this near, or else it jumps,
 *  metres and seconds. */
const NEAR = { withinM: 0.1, leavesS: 1 } as const;
/** What is left of the difference to the take that is gone on from is made up
 *  within this, seconds. */
const BLEND_S = 0.3;
const NOBODY: OtherAt = () => null;
/** From leaving the ground to landing where the next take begins, seconds. */
export const JUMP_S = 0.6;
/** What a jump rises above its higher end, metres. */
const HOP_M = 0.1;

/** From `a` (0) to `b` (1) through the air, as something thrown. */
function thrown(
  { feet: a }: PlacedFigure,
  { feet: b }: PlacedFigure,
  k: number,
): PlacedFigure["feet"] {
  const rise = Math.abs(b[1] - a[1]);
  // The arc whose top is `HOP_M` above the higher end.
  const arc = rise + 2 * HOP_M + 2 * Math.sqrt(HOP_M * (HOP_M + rise));
  const [x, y, z] = a.map((v, axis) => v + (b[axis]! - v) * k);
  return [x!, y! + arc * k * (1 - k), z!];
}

/** A take as it plays, at the second `t` of its recording. */
interface Played {
  readonly placedAt: (
    t: number,
    otherAt: OtherAt,
    isStill?: boolean,
  ) => PlacedFigure;
  /** What a take that goes on from it at `t` begins with. */
  readonly heldAt: (t: number) => Held | null;
  /** What a pin at `t` begins with. */
  readonly standAt: (t: number, otherAt: OtherAt) => Standing;
}

/** The head of `here` with the share `k` of the turn that leads from `from`,
 *  how it will be held as it gets there, to `there`. That one stays the same
 *  while `here` still turns: the short way from `here` itself may become the
 *  other one meanwhile, and the head would snap round. */
function turnedOn(
  here: PlacedFigure,
  from: PlacedFigure,
  there: PlacedFigure,
  k: number,
): PlacedFigure["head"]["rotation"] {
  const [now, last, next] = [here, from, there].map(
    ({ head }) => new Quaternion(...head.rotation),
  );
  const whole = last!.invert().multiply(next!);
  const q = now!.multiply(new Quaternion().slerp(whole, k));
  return [q.x, q.y, q.z, q.w];
}

/** The way of an actor whose head is `headM` above its feet through `takes`,
 *  as its `base` and their pins put it. A take in which the phone never knew
 *  its place is left out. */
export function createActorPath(
  takes: readonly PathTake[],
  headM: number,
  base: ActorBase | null = null,
  blendS: number = BLEND_S,
): ActorPath {
  const known = takes
    .filter(({ media }) => media.placedAt(0) !== null)
    .sort((a, b) => a.startS - b.startS);
  const quiet = known
    .flatMap(({ media }) => media.quiet)
    .sort((a, b) => b.lengthS - a.lengthS)
    .slice(0, MOST_STRETCHES);
  const idle = createIdle(quiet, headM);

  /** The figure of one take at the second `t` of its recording, as it is seen
   *  and as it was recorded. It stands about before and after the take, which
   *  is most of a scene, and in the middle of a long rest, but not at `own`,
   *  the pins of the take. */
  function figuresOf(take: PathTake, own: readonly Pin[]) {
    const { fromS = 0, pauses } = take;
    const endS = endSecond(take);
    const recording = recordedBy(take);
    const marks = own.map(({ atS }) => atS);
    const standing = (acted: PlacedFigure, t: number, k: number) =>
      mixPlaced(acted, idleFrom(acted, idle(sceneSecond(take, t))), k);
    const resting = inRests(recording, take, marks);
    const within = (t: number): PlacedFigure => {
      const { placed, still } = resting(t);
      return still > 0 ? standing(placed!, t, still) : placed!;
    };
    const first = within(fromS);
    const last = within(endS);
    const seen = (t: number): PlacedFigure => {
      if (t >= fromS && t <= endS) return within(t);
      const s = clipSecond(take, t);
      const [acted, awayS] = t < fromS ? [first, -s] : [last, s - take.lengthS];
      // Nobody holds it up any more once its take is over.
      const left = t < fromS ? acted : letDown(acted, awayS);
      return standing(left, t, smoothstep(0, SETTLE_S, awayS));
    };
    if (fromS === 0 && pauses === undefined) return { seen, recorded: seen };
    const recorded = (t: number): PlacedFigure => {
      if (t > endS) return seen(t);
      if (t >= 0) return recording(t)!;
      return standing(recording(0)!, t, smoothstep(0, SETTLE_S, -t));
    };
    return { seen, recorded };
  }

  function playedOf(take: PathTake): Played {
    const { takeId, lengthS, fromS = 0, pins = [], older, asActed } = take;
    const endS = endSecond(take);
    /** How long it is over by then in the scene. */
    const behind = (t: number): number => clipSecond(take, t) - lengthS;
    const own = ownPins(takeId, pins, base);
    const whole = wholeOf(take);
    if (whole.lengthS > lengthS && own.some(({ atS }) => atS > endS)) {
      // What is seen of it must not change with what is cut off, and the
      // rest of its pins find somebody who stands.
      const before = playedOf(whole);
      const after = playedOf(standingAfter(take, own));
      return {
        placedAt: (t, ...more) =>
          t <= endS
            ? before.placedAt(t, ...more)
            : after.placedAt(behind(t), ...more),
        standAt: (t, otherAt) =>
          t <= endS
            ? before.standAt(t, otherAt)
            : after.standAt(behind(t), otherAt),
        heldAt: (t) => (t <= endS ? before.heldAt(t) : after.heldAt(behind(t))),
      };
    }
    const { seen, recorded: origin } = figuresOf(take, own);
    const standing =
      (corrected: Corrected | null): Played["standAt"] =>
      (t, otherAt) => {
        const behindS = behind(t);
        // A pin behind the cut will find somebody who stands.
        if (behindS > 0 && whole.lengthS > lengthS)
          return playedOf(standingAfter(take, own)).standAt(behindS, otherAt);
        return corrected?.standAt(t, otherAt) ?? unpinned(origin(t));
      };
    if (older === undefined) {
      const isMoved = asActed !== true || base?.takeId === takeId;
      const pinning = {
        ...{ takeId, pins, fromS, origin },
        base: isMoved ? base : null,
      };
      const corrected = correctTake(seen, pinning);
      return {
        placedAt: corrected ?? seen,
        heldAt: (t) => corrected?.heldAt(t) ?? null,
        standAt: standing(corrected),
      };
    }
    // Its recording goes on behind the cut.
    const before = playedOf(wholeOf(older));
    const cutS = leftSecond(older, take);
    const start = before.heldAt(cutS);
    const pinning = { takeId, pins, base, start, fromS, origin };
    const corrected = correctTake(seen, pinning);
    const placedAt = corrected ?? seen;
    // At a pin it is already there.
    const withinS = Math.min(
      blendS,
      ...own.map((pin) => clipSecond(take, pin.atS)),
    );
    return {
      heldAt: (t) => corrected?.heldAt(t) ?? null,
      standAt: standing(corrected),
      placedAt(t, otherAt, isStill) {
        const here = placedAt(t, otherAt, isStill);
        const s = clipSecond(take, t);
        const awayS = Math.abs(s);
        if (awayS >= withinS) return here;
        const onS = clipSecond(older, cutS) + Math.max(0, s);
        const on = before.placedAt(takeSecondAfter(older, onS), otherAt);
        return mixPlaced(on, here, smoothstep(0, withinS, awayS));
      },
    };
  }

  const seen = known.map((take) => ({ ...take, ...playedOf(take) }));
  type Seen = (typeof seen)[number];
  const placedIn = (
    take: Seen,
    sceneS: number,
    otherAt: OtherAt,
    isStill?: boolean,
  ) => take.placedAt(takeSecond(take, sceneS), otherAt, isStill);
  const [entrance] = seen;

  /** How the figure gets from `take` to `next`: `leavesS` seconds before that
   *  one begins it sets off, `isNear` when it only moves over. */
  function wayTo(take: Seen, next: Seen, thenAt: OtherAt) {
    const { startS } = next;
    const pauseS = startS - endOf(take);
    const there = placedIn(next, startS, thenAt);
    const from = placedIn(take, startS, thenAt);
    const isNear = distance(from.feet, there.feet) < NEAR.withinM;
    const leavesS = Math.min(isNear ? NEAR.leavesS : JUMP_S, pauseS);
    return { from, there, isNear, leavesS };
  }

  /** `otherAt` as it will be at `startS`, asked at `sceneS`. */
  const othersThen =
    (startS: number, sceneS: number, otherAt: OtherAt): OtherAt =>
    (actorId, agoS) =>
      otherAt(actorId, agoS + sceneS - startS);

  /** The figure at `sceneS`, after `take` and before `next`. */
  function between(
    take: Seen,
    next: Seen,
    sceneS: number,
    otherAt: OtherAt,
    isStill?: boolean,
  ): PlacedFigure {
    const { startS } = next;
    const here = placedIn(take, sceneS, otherAt, isStill);
    if (startS - sceneS > NEAR.leavesS) return here;
    const thenAt = othersThen(startS, sceneS, otherAt);
    const { from, there, isNear, leavesS } = wayTo(take, next, thenAt);
    const mixed = (k: number): PlacedFigure => {
      const { feet, head, size, led } = mixPlaced(here, there, k);
      const { position } = head;
      const rotation = turnedOn(here, from, there, k);
      return {
        ...{ feet, head: { position, rotation } },
        ...(size && { size }),
        ...(led && { led }),
      };
    };
    if (isNear) return mixed(smoothstep(startS - leavesS, startS, sceneS));
    const k = Math.max(0, 1 - (startS - sceneS) / leavesS);
    return { ...mixed(k), feet: thrown(here, there, k) };
  }

  /** The take that is on at `sceneS`, or was last, and the one after it. */
  function takesAt(sceneS: number): readonly (Seen | undefined)[] {
    const next = seen.findIndex(({ startS }) => startS > sceneS);
    // Where one take ends and the next one begins both are on: the later one
    // counts.
    return [seen[(next < 0 ? seen.length : next) - 1], seen[next]];
  }

  function talkIn({ media, fromS = 0, pauses }: Seen, t: number) {
    const { loudnessAt } = media;
    if (!loudnessAt) return undefined;
    // Of what was cropped nothing is heard.
    const heardAt = (s: number): number =>
      s < fromS || restAt(pauses, s) !== null ? 0 : loudnessAt(s);
    return talkAt(heardAt, t);
  }

  return {
    fromS: entrance?.isDraft ? -Infinity : (entrance?.startS ?? Infinity),
    at(sceneS, otherAt = NOBODY, isStill = false) {
      const [take, nextTake] = takesAt(sceneS);
      if (take === undefined) {
        if (!nextTake?.isDraft) return null;
        return { placed: placedIn(nextTake, sceneS, otherAt), mouth: "idle" };
      }
      if (sceneS <= endOf(take)) {
        const t = takeSecond(take, sceneS);
        // What was said in a rest was cropped.
        const isRest = restAt(take.pauses, t) !== null;
        const mouth = isRest ? "idle" : take.media.mouthAt(t);
        const placed = placedIn(take, sceneS, otherAt, isStill);
        const talk = talkIn(take, t);
        return { placed, mouth, ...(talk && { talk }) };
      }
      const placed =
        nextTake === undefined
          ? placedIn(take, sceneS, otherAt, isStill)
          : between(take, nextTake, sceneS, otherAt, isStill);
      return { placed, mouth: "idle" };
    },
    editAt(sceneS, otherAt = NOBODY) {
      const [take, next] = takesAt(sceneS);
      if (take === undefined) return null;
      const editOf = (one: Seen, soughtS: number, others: OtherAt): Edit => {
        const { takeId, pins = [] } = one;
        const own = ownPins(takeId, pins, base);
        const near = own
          .map((pin) => ({ pin, farS: Math.abs(pin.atS - soughtS) }))
          .filter(({ farS }) => farS < SAME_MOMENT_S)
          .sort((a, b) => a.farS - b.farS)[0];
        const atS = near?.pin.atS ?? soughtS;
        const standing = one.standAt(atS, others);
        return { takeId, atS, sceneS: sceneSecond(one, atS), standing };
      };
      if (next !== undefined && next.startS - sceneS < NEAR.leavesS) {
        const thenAt = othersThen(next.startS, sceneS, otherAt);
        const { leavesS } = wayTo(take, next, thenAt);
        if (next.startS - sceneS < leavesS) {
          return editOf(next, next.fromS ?? 0, thenAt);
        }
      }
      return editOf(take, takeSecond(take, sceneS), otherAt);
    },
  };
}
