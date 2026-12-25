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
import type { ActorBase, NewTake, Pin } from "../theater-document";
import { createIdle, idleFrom } from "./idle-motion";
import { jointOf, NO_JOINT, recordingOf } from "./joint";
import {
  correctTake,
  distance,
  goingOver,
  ownPins,
  type Held,
  type OtherAt,
} from "./pins";
import { MOST_STRETCHES } from "./quiet-stretches";
import type { TakeMedia } from "./take-media";
import { endOf, type Span } from "./timeline";
import type { Mouth } from "./voice-loudness";

export interface PathTake
  extends Span, Pick<NewTake, "takeId" | "pins" | "joint" | "asActed"> {
  readonly media: Pick<
    TakeMedia,
    "placedAt" | "mouthAt" | "quiet" | "recordedS"
  >;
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
  lengthS: Math.max(take.lengthS, take.media.recordedS),
});

/** What follows a take with these `pins` that was cut: somebody who stands
 *  there. The pins behind the cut are where they were in the scene. */
function standingAfter(take: PathTake, pins: readonly Pin[]): PathTake {
  const { startS, lengthS, media } = take;
  const placedAt = (): PlacedFigure | null => media.placedAt(lengthS);
  return {
    ...{ takeId: "", isDraft: false, lengthS: 0 },
    startS: startS + lengthS,
    media: { ...media, placedAt, recordedS: 0 },
    pins: pins
      .filter(({ atS }) => atS > lengthS)
      .map((pin) => ({ ...pin, atS: pin.atS - lengthS })),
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
   *  `otherAt` says where those are at whom it looks. */
  at(
    sceneS: number,
    otherAt?: OtherAt,
  ): {
    readonly placed: PlacedFigure;
    readonly mouth: Mouth;
  } | null;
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

/** A take as it plays, `t` seconds into it. */
interface Played {
  readonly placedAt: (t: number, otherAt: OtherAt) => PlacedFigure;
  /** What a take that goes on from it at `t` begins with. */
  readonly heldAt: (t: number) => Held | null;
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

  /** The figure of one take, `t` seconds into it; it stands about before and
   *  after it, which is most of a scene. */
  function recordedIn(take: PathTake): (t: number) => PlacedFigure {
    const { startS, lengthS } = take;
    const recording = recordingOf(take);
    const first = recording(0)!;
    const last = recording(lengthS)!;
    return (t) => {
      if (t >= 0 && t <= lengthS) return recording(t)!;
      const [acted, awayS] = t < 0 ? [first, -t] : [last, t - lengthS];
      const about = idleFrom(acted, idle(startS + t));
      return mixPlaced(acted, about, smoothstep(0, SETTLE_S, awayS));
    };
  }

  function playedOf(take: PathTake): Played {
    const { takeId, startS, lengthS, pins = [], older, asActed } = take;
    const own = ownPins(takeId, pins, base);
    const whole = wholeOf(take);
    if (whole.lengthS > lengthS && own.some(({ atS }) => atS > lengthS)) {
      // What is seen of it must not change with what is cut off, and the
      // rest of its pins find somebody who stands.
      const before = playedOf(whole);
      const after = playedOf(standingAfter(take, own));
      return {
        placedAt: (t, otherAt) =>
          t <= lengthS
            ? before.placedAt(t, otherAt)
            : after.placedAt(t - lengthS, otherAt),
        heldAt: (t) =>
          t <= lengthS ? before.heldAt(t) : after.heldAt(t - lengthS),
      };
    }
    const recorded = recordedIn(take);
    if (older === undefined) {
      const isMoved = asActed !== true || base?.takeId === takeId;
      const pinning = { takeId, pins, base: isMoved ? base : null };
      const corrected = correctTake(recorded, pinning);
      return {
        placedAt: corrected ?? recorded,
        heldAt: (t) => corrected?.heldAt(t) ?? null,
      };
    }
    // Its recording goes on behind the cut.
    const before = playedOf(wholeOf(older));
    const cutS = startS - older.startS;
    const start = before.heldAt(cutS);
    const corrected = correctTake(recorded, { takeId, pins, base, start });
    const placedAt = corrected ?? recorded;
    // At a pin it is already there.
    const withinS = Math.min(blendS, ...own.map((pin) => pin.atS));
    return {
      heldAt: (t) => corrected?.heldAt(t) ?? null,
      placedAt(t, otherAt) {
        const here = placedAt(t, otherAt);
        const awayS = Math.abs(t);
        if (awayS >= withinS) return here;
        const on = before.placedAt(cutS + Math.max(0, t), otherAt);
        return mixPlaced(on, here, smoothstep(0, withinS, awayS));
      },
    };
  }

  const seen = known.map((take) => ({ ...take, ...playedOf(take) }));
  type Seen = (typeof seen)[number];
  const placedIn = (take: Seen, sceneS: number, otherAt: OtherAt) =>
    take.placedAt(sceneS - take.startS, otherAt);
  const [entrance] = seen;

  /** The figure at `sceneS`, after `take` and before `next`. */
  function between(
    take: Seen,
    next: Seen,
    sceneS: number,
    otherAt: OtherAt,
  ): PlacedFigure {
    const { startS } = next;
    const pauseS = startS - endOf(take);
    const here = placedIn(take, sceneS, otherAt);
    if (startS - sceneS > NEAR.leavesS) return here;
    // As the others will be by then.
    const thenAt: OtherAt = (actorId, agoS) =>
      otherAt(actorId, agoS + sceneS - startS);
    const there = placedIn(next, startS, thenAt);
    const from = placedIn(take, startS, thenAt);
    const mixed = (k: number): PlacedFigure => {
      const { feet, head, size } = mixPlaced(here, there, k);
      const { position } = head;
      const rotation = turnedOn(here, from, there, k);
      return { feet, head: { position, rotation }, ...(size && { size }) };
    };
    const farM = distance(from.feet, there.feet);
    if (farM < NEAR.withinM) {
      const leavesS = Math.min(NEAR.leavesS, pauseS);
      return mixed(smoothstep(startS - leavesS, startS, sceneS));
    }
    const jump = goingOver(farM, false);
    const leavesS = Math.min(jump.leavesS, pauseS);
    const k = Math.max(0, 1 - (startS - sceneS) / leavesS);
    const feet = jump.at(here.feet, there.feet, k);
    return { ...mixed(k), feet };
  }

  return {
    fromS: entrance?.isDraft ? -Infinity : (entrance?.startS ?? Infinity),
    at(sceneS, otherAt = NOBODY) {
      const next = seen.findIndex(({ startS }) => startS > sceneS);
      const nextTake = seen[next];
      // Where one take ends and the next one begins both are on: the later
      // one counts.
      const take = seen[(next < 0 ? seen.length : next) - 1];
      if (take === undefined) {
        if (!nextTake?.isDraft) return null;
        return { placed: placedIn(nextTake, sceneS, otherAt), mouth: "idle" };
      }
      if (sceneS <= endOf(take)) {
        const mouth = take.media.mouthAt(sceneS - take.startS);
        return { placed: placedIn(take, sceneS, otherAt), mouth };
      }
      const placed =
        nextTake === undefined
          ? placedIn(take, sceneS, otherAt)
          : between(take, nextTake, sceneS, otherAt);
      return { placed, mouth: "idle" };
    },
  };
}
