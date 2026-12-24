/**
 * Where one actor's figure is at any second of the scene: in its takes as it
 * was acted, and after each as it goes on standing there. It depends on the
 * second alone, so a moment looks the same however one comes to it.
 *
 * Sidecar: `actor-path.ts.md`.
 */

import { smoothstep } from "../smoothstep";
import { mixPlaced, type PlacedFigure } from "./figure-place";
import type { ActorBase, NewTake } from "../theater-document";
import { createIdle, idleFrom } from "./idle-motion";
import { correctTake, goingOver, type FeetOf } from "./pins";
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
  /** The figure at a second of the scene; `null` before its first take.
   *  `feetOf` says where those are at whom it looks. */
  at(
    sceneS: number,
    feetOf?: FeetOf,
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
const NOBODY: FeetOf = () => null;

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

  /** The figure of one take, which stands about before and after it. */
  function recordedIn(
    { startS, lengthS, media }: PathTake,
    sceneS: number,
  ): PlacedFigure {
    const t = sceneS - startS;
    const actedS = Math.min(lengthS, Math.max(0, t));
    const acted = media.placedAt(actedS)!;
    if (t === actedS) return acted;
    const k = smoothstep(0, SETTLE_S, Math.abs(t - actedS));
    return mixPlaced(acted, idleFrom(acted, idle(sceneS)), k);
  }

  const seen = known.map((take) => {
    const { startS, takeId, pins = [] } = take;
    const recorded = (t: number) => recordedIn(take, startS + t);
    const corrected = correctTake(recorded, { takeId, pins, base });
    return { ...take, corrected };
  });
  type Seen = (typeof seen)[number];
  const placedIn = (take: Seen, sceneS: number, feetOf: FeetOf) =>
    take.corrected?.(sceneS - take.startS, feetOf) ?? recordedIn(take, sceneS);

  /** The figure at `sceneS`, after `take` and before `next`. */
  function between(
    take: Seen,
    next: Seen,
    sceneS: number,
    feetOf: FeetOf,
  ): PlacedFigure {
    const { startS } = next;
    const pauseS = startS - endOf(take);
    const here = placedIn(take, sceneS, feetOf);
    if (startS - sceneS > NEAR.leavesS) return here;
    const there = placedIn(next, startS, feetOf);
    const from = placedIn(take, startS, feetOf).feet;
    const isNear =
      Math.hypot(...there.feet.map((v, i) => v - from[i]!)) < NEAR.withinM;
    if (isNear) {
      const leavesS = Math.min(NEAR.leavesS, pauseS);
      return mixPlaced(
        here,
        there,
        smoothstep(startS - leavesS, startS, sceneS),
      );
    }
    const jump = goingOver(from, there.feet, false);
    const leavesS = Math.min(jump.leavesS, pauseS);
    const k = Math.max(0, 1 - (startS - sceneS) / leavesS);
    const feet = jump.at(here.feet, there.feet, k);
    return { ...mixPlaced(here, there, k), feet };
  }

  return {
    at(sceneS, feetOf = NOBODY) {
      const next = seen.findIndex(({ startS }) => startS > sceneS);
      const nextTake = seen[next];
      // Where one take ends and the next one begins both are on: the later
      // one counts.
      const take = seen[(next < 0 ? seen.length : next) - 1];
      if (take === undefined) {
        if (!nextTake?.isDraft) return null;
        return { placed: placedIn(nextTake, sceneS, feetOf), mouth: "idle" };
      }
      if (sceneS <= endOf(take)) {
        const mouth = take.media.mouthAt(sceneS - take.startS);
        return { placed: placedIn(take, sceneS, feetOf), mouth };
      }
      const placed =
        nextTake === undefined
          ? placedIn(take, sceneS, feetOf)
          : between(take, nextTake, sceneS, feetOf);
      return { placed, mouth: "idle" };
    },
  };
}
