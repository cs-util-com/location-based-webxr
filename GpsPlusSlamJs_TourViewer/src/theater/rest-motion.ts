/**
 * How a figure moves in a rest that lasts longer than it was recorded: up to
 * twice as slowly, and beyond that it stands quietly in the middle.
 *
 * Sidecar: `rest-motion.ts.md`.
 */

import type { Pause } from "./clip-time";

/** It never moves slower than this many times. */
const SLOWEST = 2;
/** From moving to standing at most, seconds. */
const SETTLE_S = 1;

/** What is seen at one moment of a rest. */
export interface RestSeen {
  /** The second of the recording whose movement is seen. */
  readonly takeS: number;
  /** How much the figure stands about instead, 0 to 1. */
  readonly still: number;
}

/** What is seen `s` seconds into a rest that lasts `nowS` and was recorded
 *  with `wasS`; `takeS` counts from its start. */
export function stretched(s: number, nowS: number, wasS: number): RestSeen {
  if (nowS <= SLOWEST * wasS) return { takeS: (s * wasS) / nowS, still: 0 };
  if (s > nowS / 2) {
    const { takeS, still } = stretched(nowS - s, nowS, wasS);
    return { takeS: wasS - takeS, still };
  }
  const slowS = SLOWEST * wasS;
  const settleS = Math.min(nowS - slowS, slowS, SETTLE_S);
  const evenS = (slowS - settleS) / 2;
  if (s <= evenS) return { takeS: s / SLOWEST, still: 0 };
  // Slower and slower: the way that this takes away is that of half the time.
  const u = Math.min(1, (s - evenS) / settleS);
  const wayS = (settleS / 2) * (u + Math.sin(Math.PI * u) / Math.PI);
  return {
    takeS: (evenS + wayS) / SLOWEST,
    still: (1 - Math.cos(Math.PI * u)) / 2,
  };
}

/** What is seen at the recorded second `t` when that lies in a rest of
 *  `pauses` that lasts another time; `null` where the recording just plays.
 *  At each of `marks`, seconds of the recording in any order, exactly that
 *  second is seen: it stands between them. */
export function restAt(
  pauses: readonly Pause[] | undefined,
  t: number,
  marks: readonly number[] = [],
): RestSeen | null {
  const pause = pauses?.find(({ fromS, toS }) => t > fromS && t < toS);
  if (pause === undefined) return null;
  const speed = pause.lengthS / (pause.toS - pause.fromS);
  if (speed <= SLOWEST) return { takeS: t, still: 0 };
  let { fromS, toS } = pause;
  for (const mark of marks) {
    if (mark <= t) fromS = Math.max(fromS, mark);
    else toS = Math.min(toS, mark);
  }
  const seen = stretched(
    (t - fromS) * speed,
    (toS - fromS) * speed,
    toS - fromS,
  );
  return { ...seen, takeS: fromS + seen.takeS };
}
