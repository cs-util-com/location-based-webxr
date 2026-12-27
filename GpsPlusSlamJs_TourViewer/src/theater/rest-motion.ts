/**
 * How a figure moves in a rest that lasts another time than it was recorded.
 * In a longer one it moves up to twice as slowly, and beyond that it stands
 * quietly in the middle. Of a shorter one only the end is seen, as fast as it
 * was acted.
 *
 * Sidecar: `rest-motion.ts.md`.
 */

import { clipSecond, type ClipTime, type Pause } from "./clip-time";
import type { PlacedFigure } from "./figure-place";
import { softCuts, type FadingCut } from "./soft-cut";

/** It never moves slower than this many times. */
const SLOWEST = 2;
/** From moving to standing at most, seconds. */
const SETTLE_S = 1;

/** Which part of what was recorded a rest lasts. */
const partOf = ({ fromS, toS, lengthS }: Pause): number =>
  lengthS / (toS - fromS);
/** As long as it was recorded, but for how numbers are rounded, is not
 *  shorter. */
const isShorter = (part: number): boolean => part < 1 - 1e-9;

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
  const part = partOf(pause);
  const isShort = isShorter(part);
  if (part <= SLOWEST && !isShort) return { takeS: t, still: 0 };
  let { fromS, toS } = pause;
  for (const mark of marks) {
    if (mark <= t) fromS = Math.max(fromS, mark);
    else toS = Math.min(toS, mark);
  }
  if (isShort) {
    // At a mark itself nothing is left out yet.
    return { takeS: t === fromS ? t : toS - part * (toS - t), still: 0 };
  }
  const seen = stretched((t - fromS) * part, (toS - fromS) * part, toS - fromS);
  return { ...seen, takeS: fromS + seen.takeS };
}

/** What `restAt` leaves out of `pauses`. At each of `marks` all is over. It
 *  fades by the seconds of the scene: a longer rest soon behind it would
 *  otherwise hold the figure between the two. */
function cutsIn(
  pauses: readonly Pause[],
  marks: readonly number[],
): FadingCut[] {
  const sorted = [...marks].sort((a, b) => a - b);
  return pauses.flatMap((pause) => {
    const part = partOf(pause);
    if (!isShorter(part)) return [];
    const { fromS, toS } = pause;
    const ends = sorted.filter((mark) => mark > fromS && mark < toS);
    return [...ends, toS].map((endS, i): FadingCut => {
      const beginS = ends[i - 1] ?? fromS;
      const quietS = part * (endS - beginS);
      const untilS = sorted.find((mark) => mark >= endS);
      return {
        ...{ fromS: beginS, toS: endS - quietS, quietS },
        atS: clipSecond({ pauses }, beginS),
        untilS: untilS === undefined ? untilS : clipSecond({ pauses }, untilS),
      };
    });
  });
}

type Rests = Pick<ClipTime, "pauses" | "fromS">;

/** The rests of a clip as they are seen. It comes from nothing that lies
 *  before its start: of a shorter rest around that only the end counts, and
 *  one before it does not. */
const seenOf = ({ pauses = [], fromS = 0 }: Rests): readonly Pause[] =>
  pauses.flatMap((pause) => {
    const part = partOf(pause);
    if (pause.fromS >= fromS || !isShorter(part)) return [pause];
    if (pause.toS <= fromS) return [];
    return [{ ...pause, fromS, lengthS: part * (pause.toS - fromS) }];
  });

/** `placedAt`, a recording, as it is seen in the rests of its clip and right
 *  behind them, at the recorded second that plays; `still` and `marks` are
 *  those of `restAt`. */
export function inRests(
  placedAt: (t: number) => PlacedFigure | null,
  clip: Rests,
  marks: readonly number[] = [],
): (t: number) => {
  readonly placed: PlacedFigure | null;
  readonly still: number;
} {
  const pauses = seenOf(clip);
  // The height of the head only matters for places that are moved for good.
  const cuts = cutsIn(pauses, marks);
  const soft = softCuts(placedAt, cuts, 1);
  return (t) => {
    const { takeS, still } = restAt(pauses, t, marks) ?? { takeS: t, still: 0 };
    const sceneS = cuts.length === 0 ? t : clipSecond({ pauses }, t);
    return { placed: soft(takeS, sceneS), still };
  };
}
