/**
 * Where one actor's figure is at any second of the scene: in its takes as it
 * was acted, and after each as it goes on standing there. It depends on the
 * second alone, so a moment looks the same however one comes to it.
 *
 * Sidecar: `actor-path.ts.md`.
 */

import { Quaternion } from "three";
import { smoothstep } from "../smoothstep";
import { mixPlaced, type PlacedFigure } from "./figure-place";
import type { ActorBase, NewTake } from "../theater-document";
import { createIdle, idleFrom } from "./idle-motion";
import { correctTake, distance, goingOver, type OtherAt } from "./pins";
import { MOST_STRETCHES } from "./quiet-stretches";
import type { TakeMedia } from "./take-media";
import { endOf, type Span } from "./timeline";
import type { Mouth } from "./voice-loudness";

export interface PathTake extends Span, Pick<NewTake, "takeId" | "pins"> {
  readonly media: Pick<TakeMedia, "placedAt" | "mouthAt" | "quiet">;
  /** Nobody decided about it yet: it is also seen before it begins, so that
   *  there is something to look at. */
  readonly isDraft: boolean;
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
const NOBODY: OtherAt = () => null;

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
  function recordedIn({
    startS,
    lengthS,
    media,
  }: PathTake): (t: number) => PlacedFigure {
    const first = media.placedAt(0)!;
    const last = media.placedAt(lengthS)!;
    return (t) => {
      if (t >= 0 && t <= lengthS) return media.placedAt(t)!;
      const [acted, awayS] = t < 0 ? [first, -t] : [last, t - lengthS];
      const about = idleFrom(acted, idle(startS + t));
      return mixPlaced(acted, about, smoothstep(0, SETTLE_S, awayS));
    };
  }

  const seen = known.map((take) => {
    const { takeId, pins = [] } = take;
    const recorded = recordedIn(take);
    const corrected = correctTake(recorded, { takeId, pins, base });
    return { ...take, placed: corrected ?? recorded };
  });
  type Seen = (typeof seen)[number];
  const placedIn = (take: Seen, sceneS: number, otherAt: OtherAt) =>
    take.placed(sceneS - take.startS, otherAt);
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
