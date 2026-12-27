/**
 * A made-up recording for `soft-cut.html`: a figure says four sentences, once
 * in one go, and once with three that failed and were said again from another
 * place. Nobody was recorded for it.
 *
 * Sidecar: `made-up-take.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Euler, MathUtils, Quaternion } from "three";
import { smoothstep } from "../../smoothstep";
import {
  isCarried,
  placeFigure,
  type PlacedFigure,
} from "../../theater/figure-place";
import type { FigureSize } from "../../theater/head-body-map";
import { chooseCut, silenceAround, type Cut } from "../../theater/soft-cut";

/** How different the figure stands after a cut. */
export const AMOUNTS = ["little", "clearly", "away"] as const;
export type Amount = (typeof AMOUNTS)[number];

export interface MadeUpTake {
  /** Seconds of the recording. */
  readonly placedAt: (t: number) => PlacedFigure;
  /** The voice, 0 to 1. */
  readonly loudnessAt: (t: number) => number;
  readonly lengthS: number;
  /** What is left out of it. */
  readonly cuts: readonly Cut[];
}

const SENTENCES = 4;
/** One sentence and the pause around it. */
const SENTENCE_S = 3;
/** Within that somebody speaks from the one to the other. */
const SPEAKS = { fromS: 0.25, toS: 2.75 } as const;
/** In the recording with repeats a sentence begins this often: the one before
 *  runs on into a try that fails, and the actor goes back. */
const BLOCK_S = 6;
const FAILS_S = 4.3;
const BACK = { fromS: 4.4, toS: 5.4 } as const;

interface Stance {
  /** Metres to the right and back, and of the head downwards. */
  readonly right: number;
  readonly back: number;
  readonly down: number;
  /** Degrees. */
  readonly turn: number;
  readonly nod: number;
}

const OFF: Readonly<Record<Amount, Stance>> = {
  little: { right: 0.05, back: 0.03, down: 0.01, turn: 10, nod: 3 },
  clearly: { right: 0.25, back: 0.15, down: 0.03, turn: 45, nod: 6 },
  away: { right: 0.4, back: 0.3, down: 0.05, turn: 150, nod: 8 },
};
/** How much of that each sentence is said with. */
const SHARES = [0, 1, -0.1, 0.9] as const;
/** A small figure is carried on shorter ways. */
const SMALL_PART = 0.35;

/** What the head does: a second, its turn, its nod and tilt in degrees, and
 *  where it is, in metres to the right and forwards. It goes over from one
 *  line to the next. */
const ACTING = [
  [-3, 0, 0, 0, 0, 0],
  [0.2, 0, 0, 0, 0, 0],
  [1, 22, -4, 3, 0.04, 0.02],
  [1.9, 18, 6, 2, 0.05, 0.05],
  [2.9, -6, 0, 0, 0, 0],
  [3.8, -28, 2, -4, -0.05, 0],
  [4.6, -24, -7, -6, -0.07, 0.04],
  [5.9, 4, 0, 0, 0.02, 0.04],
  [6.7, 10, 8, 0, 0.03, 0.12],
  [7.6, 6, -5, 2, 0.04, 0.1],
  [8.8, -10, 0, 0, 0, 0.02],
  [9.8, 26, 3, 5, 0.06, 0],
  [10.8, 0, -6, 0, 0, 0.05],
  [11.8, 0, 4, 0, 0, 0],
  [15, 0, 0, 0, 0, 0],
] as const;

type Doing = readonly number[];

/** What the head does `u` seconds into the play. */
function doingAt(u: number): Doing {
  const next = Math.max(
    1,
    ACTING.findIndex(([at]) => at >= u),
  );
  const [a, b] = [ACTING[next - 1]!, ACTING[next]!];
  const k = smoothstep(a[0], b[0], u);
  const [turn, nod, tilt, right, ahead] = a
    .slice(1)
    .map((v, i) => v + (b[i + 1]! - v) * k) as [
    number,
    number,
    number,
    number,
    number,
  ];
  return [turn, nod + 4 * talks(u) * Math.sin(9 * u), tilt, right, ahead];
}

/** Whether a sentence is being said, softly from 0 to 1. */
function talks(u: number): number {
  const s = MathUtils.euclideanModulo(u, SENTENCE_S);
  const { fromS, toS } = SPEAKS;
  return smoothstep(fromS, fromS + 0.3, s) * smoothstep(toS, toS - 0.3, s);
}

/** The syllables of a sentence. */
function voiceAt(u: number): number {
  const s = MathUtils.euclideanModulo(u, SENTENCE_S);
  if (s < SPEAKS.fromS || s > SPEAKS.toS) return 0;
  return 0.5 + 0.35 * Math.sin(21 * u) * Math.sin(5.3 * u + 1);
}

const mixed = (a: Doing, b: Doing, k: number): Doing =>
  a.map((v, i) => v + (b[i]! - v) * k);

const stanceOf = (amount: Amount, share: number): Doing => {
  const { right, back, down, turn, nod } = OFF[amount];
  return [turn, nod, 0, right, -back, down].map((v) => v * share);
};

const HEIGHT_M = 1.5;

/** The phone while the head does `doing`, `t` seconds into the recording: the
 *  body sways a little all the time. */
function poseOf(doing: Doing, t: number, part: number): Pose {
  const [turn, nod, tilt, right, ahead, down = 0] = doing as [
    number,
    number,
    number,
    number,
    number,
    number?,
  ];
  const q = new Quaternion().setFromEuler(
    new Euler(
      MathUtils.degToRad(nod + 0.8 * Math.sin(1.7 * t)),
      MathUtils.degToRad(turn + 1.5 * Math.sin(1.1 * t + 1)),
      MathUtils.degToRad(tilt + 0.8 * Math.sin(0.9 * t + 2)),
      "YXZ",
    ),
  );
  return {
    position: [
      part * (right + 0.008 * Math.sin(1.3 * t)),
      HEIGHT_M + part * (0.005 * Math.sin(2.1 * t) - down),
      part * (-ahead + 0.006 * Math.sin(t + 1)),
    ],
    rotation: [q.x, q.y, q.z, q.w],
  };
}

function placedBy(
  poseAt: (t: number) => Pose,
  size: FigureSize,
): MadeUpTake["placedAt"] {
  const place = placeFigure(poseAt(0), size, {
    surfaceY: 0,
    startPoint: [0, 0],
  });
  return (t) => place(poseAt(t));
}

const partOf = ({ sizeM }: FigureSize): number =>
  isCarried(sizeM) ? SMALL_PART : 1;

/** The four sentences in one go. */
export function oneTake(size: FigureSize): MadeUpTake {
  return {
    placedAt: placedBy((t) => poseOf(doingAt(t), t, partOf(size)), size),
    loudnessAt: voiceAt,
    lengthS: SENTENCES * SENTENCE_S,
    cuts: [],
  };
}

/** The same with three sentences that were begun, failed and were said again
 *  from another place, and the cuts that leave those tries out. */
export function takeWithRepeats(size: FigureSize, amount: Amount): MadeUpTake {
  const blockOf = (t: number): number =>
    MathUtils.clamp(Math.floor(t / BLOCK_S), 0, SENTENCES - 1);
  const said = (block: number, t: number): Doing => {
    const doing = doingAt(t - block * (BLOCK_S - SENTENCE_S));
    const stance = stanceOf(amount, SHARES[block]!);
    return stance.map((v, i) => v + (doing[i] ?? 0));
  };
  const poseAt = (t: number): Pose => {
    const block = blockOf(t);
    const now = said(block, t);
    if (block === SENTENCES - 1) return poseOf(now, t, partOf(size));
    const back = smoothstep(BACK.fromS, BACK.toS, t - block * BLOCK_S);
    return poseOf(mixed(now, said(block + 1, t), back), t, partOf(size));
  };
  const placedAt = placedBy(poseAt, size);
  const loudnessAt = (t: number): number => {
    const block = blockOf(t);
    const s = t - block * BLOCK_S;
    if (block < SENTENCES - 1 && s > FAILS_S) return 0;
    return voiceAt(t - block * (BLOCK_S - SENTENCE_S));
  };
  const cuts = Array.from({ length: SENTENCES - 1 }, (_, i) => {
    const before = silenceAround(loudnessAt, i * BLOCK_S + SENTENCE_S)!;
    const after = silenceAround(loudnessAt, (i + 1) * BLOCK_S)!;
    return chooseCut(placedAt, before, after, size.headM)!;
  });
  return {
    placedAt,
    loudnessAt,
    lengthS: (SENTENCES - 1) * BLOCK_S + SENTENCE_S,
    cuts,
  };
}

/** What plays `sceneS` seconds after the start, and how many cuts lie before
 *  that. */
export function recordedSecond(
  cuts: readonly Cut[],
  sceneS: number,
): { readonly takeS: number; readonly cutsBefore: number } {
  let takeS = sceneS;
  let cutsBefore = 0;
  for (const { fromS, toS } of cuts) {
    if (takeS < fromS) break;
    takeS += toS - fromS;
    cutsBefore += 1;
  }
  return { takeS, cutsBefore };
}

/** How long `take` is without what is left out of it. */
export const playedS = ({ lengthS, cuts }: MadeUpTake): number =>
  cuts.reduce((sum, { fromS, toS }) => sum - (toS - fromS), lengthS);
