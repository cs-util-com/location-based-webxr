/**
 * How a figure moves in a rest that lasts another time than it was recorded.
 * In a longer one it moves up to twice as slowly, and beyond that it stands
 * quietly in the middle, or, when it is led and flies just then, at the
 * nearest moment on the ground. Of a shorter one only the end is seen, as fast as it
 * was acted.
 *
 * Sidecar: `rest-motion.ts.md`.
 */

import { clipSecond, type ClipTime, type Pause } from "./clip-time";
import { mixPlaced, type PlacedFigure } from "./figure-place";
import { letDown } from "./led-figure";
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
 *  with `wasS`; `takeS` counts from its start. In a long one it stands at
 *  `standS`, in the middle unless given. */
export function stretched(
  s: number,
  nowS: number,
  wasS: number,
  standS = wasS / 2,
): RestSeen {
  if (nowS <= SLOWEST * wasS) return { takeS: (s * wasS) / nowS, still: 0 };
  /** So long it comes to rest before or after which `partS` were recorded. */
  const settleOf = (partS: number): number =>
    Math.min(nowS - SLOWEST * wasS, 2 * SLOWEST * partS, SETTLE_S);
  const settleS = settleOf(standS);
  const laterS = SLOWEST * (standS - wasS / 2);
  const lateS = (settleS - settleOf(wasS - standS)) / 4;
  if (s > nowS / 2 + laterS + lateS) {
    const back = stretched(nowS - s, nowS, wasS, wasS - standS);
    return { takeS: wasS - back.takeS, still: back.still };
  }
  const evenS = SLOWEST * standS - settleS / 2;
  if (s <= evenS) return { takeS: s / SLOWEST, still: 0 };
  // Slower and slower: the way that this takes away is that of half the time.
  const u = Math.min(1, (s - evenS) / settleS);
  const wayS = (settleS / 2) * (u + Math.sin(Math.PI * u) / Math.PI);
  return {
    takeS: (evenS + wayS) / SLOWEST,
    still: (1 - Math.cos(Math.PI * u)) / 2,
  };
}

/** The rest of `pauses` around the recorded second `t`, as far as it is one
 *  between two of `marks`; `null` where the recording just plays. */
function partAt(
  pauses: readonly Pause[] | undefined,
  t: number,
  marks: readonly number[],
): { readonly fromS: number; readonly toS: number; part: number } | null {
  const pause = pauses?.find(({ fromS, toS }) => t > fromS && t < toS);
  if (pause === undefined) return null;
  const part = partOf(pause);
  if (part <= SLOWEST && !isShorter(part)) return { fromS: t, toS: t, part };
  let { fromS, toS } = pause;
  for (const mark of marks) {
    if (mark <= t) fromS = Math.max(fromS, mark);
    else toS = Math.min(toS, mark);
  }
  return { fromS, toS, part };
}

/** What is seen at the recorded second `t` when that lies in a rest of
 *  `pauses` that lasts another time; `null` where the recording just plays.
 *  At each of `marks`, seconds of the recording in any order, exactly that
 *  second is seen: it stands between them, at `standOf` where that says a
 *  second between two of them. */
export function restAt(
  pauses: readonly Pause[] | undefined,
  t: number,
  marks: readonly number[] = [],
  standOf: (fromS: number, toS: number) => number | undefined = () => undefined,
): RestSeen | null {
  const rest = partAt(pauses, t, marks);
  if (rest === null) return null;
  const { fromS, toS, part } = rest;
  if (fromS === toS) return { takeS: t, still: 0 };
  if (isShorter(part)) {
    // At a mark itself nothing is left out yet.
    return { takeS: t === fromS ? t : toS - part * (toS - t), still: 0 };
  }
  const standS = standOf(fromS, toS);
  const seen = stretched(
    ...([(t - fromS) * part, (toS - fromS) * part, toS - fromS] as const),
    standS === undefined ? undefined : standS - fromS,
  );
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

/** Where a figure stands that flies in the middle of a longer rest. */
interface OnGround {
  /** The recorded second of the rest at which it stands. */
  readonly standS?: number;
  /** All of the rest is in the air, or nearly: it goes over to stand like
   *  this, and back. */
  readonly instead?: PlacedFigure;
}
/** How closely, and how far, the ground is looked for, seconds: more than any
 *  jump lasts. */
const LOOK = { stepS: 1 / 60, mostS: 3 } as const;
/** On the ground: as it lands it is up to a frame above it, metres. */
const TOUCH_M = 1e-3;
/** Nearer than this to an end of the rest there is no time to come to a stand,
 *  seconds. */
const NEAR_END_S = 0.1;

const isOnGround = ({ feet, led }: PlacedFigure): boolean =>
  (led?.doing === "standing" || led?.doing === "ducked") &&
  feet[1] - led.groundY <= TOUCH_M;

/** `null` for a figure that does not fly there: it stands in the middle. */
function groundIn(
  placedAt: (t: number) => PlacedFigure | null,
  fromS: number,
  toS: number,
): OnGround | null {
  const middleS = (fromS + toS) / 2;
  const middle = placedAt(middleS);
  if (middle?.led?.doing !== "flying") return null;
  for (let i = 1; i * LOOK.stepS <= LOOK.mostS; i++) {
    for (const way of [-1, 1]) {
      const t = middleS + way * i * LOOK.stepS;
      const then = placedAt(t);
      if (then === null || !isOnGround(then)) continue;
      const isWithin = t - fromS >= NEAR_END_S && toS - t >= NEAR_END_S;
      return isWithin ? { standS: t } : { instead: then };
    }
  }
  return { instead: letDown(middle, Infinity) };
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
  const grounds = new Map<string, OnGround | null>();
  const groundOf = (fromS: number, toS: number): OnGround | null => {
    const key = `${fromS} ${toS}`;
    const known = grounds.get(key);
    if (known !== undefined) return known;
    const ground = groundIn(placedAt, fromS, toS);
    grounds.set(key, ground);
    return ground;
  };
  return (t) => {
    const rest = restAt(pauses, t, marks, (...of) => groundOf(...of)?.standS);
    const { takeS, still } = rest ?? { takeS: t, still: 0 };
    const sceneS = cuts.length === 0 ? t : clipSecond({ pauses }, t);
    const placed = soft(takeS, sceneS);
    if (placed === null || still === 0) return { placed, still };
    const { fromS, toS } = partAt(pauses, t, marks)!;
    const instead = groundOf(fromS, toS)?.instead;
    return {
      placed: instead ? mixPlaced(placed, instead, still) : placed,
      still,
    };
  };
}
