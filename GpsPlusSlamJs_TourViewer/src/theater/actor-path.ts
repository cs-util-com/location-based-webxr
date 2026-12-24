/**
 * Where one actor's figure is at any second of the scene: in its takes as it
 * was acted, and after each as it goes on standing there. It depends on the
 * second alone, so a moment looks the same however one comes to it.
 *
 * Sidecar: `actor-path.ts.md`.
 */

import { smoothstep } from "../smoothstep";
import { mixPlaced, type PlacedFigure } from "./figure-place";
import { createIdle, idleFrom } from "./idle-motion";
import { MOST_STRETCHES } from "./quiet-stretches";
import type { TakeMedia } from "./take-media";
import { endOf, type Span } from "./timeline";
import type { Mouth } from "./voice-loudness";

export interface PathTake extends Span {
  readonly media: Pick<TakeMedia, "placedAt" | "mouthAt" | "quiet">;
  /** Nobody decided about it yet: it is also seen before it begins, so that
   *  there is something to look at. */
  readonly isDraft: boolean;
}

export interface ActorPath {
  /** The figure at a second of the scene; `null` before its first take. */
  at(sceneS: number): {
    readonly placed: PlacedFigure;
    readonly mouth: Mouth;
  } | null;
}

/** From the end of a take to standing about, seconds. */
const SETTLE_S = 1;
/** So long before its next take a figure sets off for it, seconds. */
const LEAVE_S = 1;

/** The way of an actor whose head is `headM` above its feet through `takes`.
 *  A take in which the phone never knew its place is left out. */
export function createActorPath(
  takes: readonly PathTake[],
  headM: number,
): ActorPath {
  const seen = takes
    .filter(({ media }) => media.placedAt(0) !== null)
    .sort((a, b) => a.startS - b.startS);
  const quiet = seen
    .flatMap(({ media }) => media.quiet)
    .sort((a, b) => b.lengthS - a.lengthS)
    .slice(0, MOST_STRETCHES);
  const idle = createIdle(quiet, headM);

  /** The figure of one take, which stands about before and after it. */
  function placedIn({ startS, lengthS, media }: PathTake, sceneS: number) {
    const t = sceneS - startS;
    const actedS = Math.min(lengthS, Math.max(0, t));
    const acted = media.placedAt(actedS)!;
    if (t === actedS) return acted;
    const k = smoothstep(0, SETTLE_S, Math.abs(t - actedS));
    return mixPlaced(acted, idleFrom(acted, idle(sceneS)), k);
  }

  return {
    at(sceneS) {
      const next = seen.findIndex(({ startS }) => startS > sceneS);
      const nextTake = seen[next];
      // Where one take ends and the next one begins both are on: the later
      // one counts.
      const take = seen[(next < 0 ? seen.length : next) - 1];
      if (take === undefined) {
        if (!nextTake?.isDraft) return null;
        return { placed: placedIn(nextTake, sceneS), mouth: "idle" };
      }
      if (sceneS <= endOf(take)) {
        const mouth = take.media.mouthAt(sceneS - take.startS);
        return { placed: placedIn(take, sceneS), mouth };
      }
      const placed = placedIn(take, sceneS);
      if (nextTake === undefined) return { placed, mouth: "idle" };
      const { startS } = nextTake;
      const leavesS = Math.max(endOf(take), startS - LEAVE_S);
      const k = smoothstep(leavesS, startS, sceneS);
      const there = placedIn(nextTake, startS);
      return { placed: mixPlaced(placed, there, k), mouth: "idle" };
    },
  };
}
