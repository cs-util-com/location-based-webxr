/**
 * The moments of a take in which its figure stands and says nothing. After
 * the take it goes on with them.
 *
 * Sidecar: `quiet-stretches.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Euler, Quaternion } from "three";
import { wrapAngle } from "../angle-easing";
import { PAUSE_S, type PoseTrack } from "./pose-track";
import { mouthOf } from "./voice-loudness";

/** Where a head is about the middle of its quiet moment. Metres and radians;
 *  `x` is to its right and `z` behind it. */
export interface HeadOffset {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  /** Against level, as are the next: how the actor holds the head. */
  readonly pitch: number;
  readonly roll: number;
}

export interface QuietStretch {
  /** Seconds in the take. */
  readonly fromS: number;
  readonly lengthS: number;
  /** `t` counts from its own start and is held to its length. */
  at(t: number): HeadOffset;
}

/** What may happen in a quiet stretch. */
interface QuietLimits {
  /** A shorter one repeats itself too soon. */
  readonly shortestS: number;
  /** From its one end to the other, of each of the three turns. */
  readonly turnDeg: number;
  /** Over the ground, to each of the two sides. */
  readonly moveM: number;
  /** Up and down: a hop is higher, a step about as high. */
  readonly riseM: number;
}

export const QUIET: QuietLimits = Object.freeze({
  shortestS: 3,
  turnDeg: 25,
  moveM: 0.12,
  riseM: 0.04,
});

/** Longer ones only cost time to find. */
const LONGEST_S = 8;
/** So many of a take are enough. */
export const MOST_STRETCHES = 3;
/** The head is looked at this often, seconds. */
const STEP_S = 0.05;
/** The breath before a word and the end of its last sound, seconds. */
const NEAR_VOICE_S = 0.2;
/** A stretch begins at every so manyth look at the head, or right after a
 *  word: a look at each takes four times as long, and long takes are read
 *  while the page is used. */
const EVERY = 4;
/** How often the voice is asked for, seconds. */
const VOICE_STEP_S = 0.04;

const CHANNELS = ["x", "y", "z", "yaw", "pitch", "roll"] as const;

interface Sample extends HeadOffset {
  readonly t: number;
  /** Nothing quiet reaches from the sample before to this one. */
  readonly isCut: boolean;
}

/** The turns of a pose: about the vertical first, then the nod, then the
 *  tilt to the side. */
export const turnsOf = (
  rotation: Pose["rotation"],
): Pick<HeadOffset, "yaw" | "pitch" | "roll"> => {
  const e = new Euler().setFromQuaternion(new Quaternion(...rotation), "YXZ");
  return { yaw: e.y, pitch: e.x, roll: e.z };
};

function samplesOf(
  { times, poses }: PoseTrack,
  loudnessAt: (t: number) => number,
  lengthS: number,
): Sample[] {
  const isHeard = (from: number, to: number): boolean => {
    for (let t = from - NEAR_VOICE_S; t <= to + NEAR_VOICE_S; t += VOICE_STEP_S)
      if (mouthOf(loudnessAt(t)) !== "idle") return true;
    return false;
  };
  const samples: Sample[] = [];
  let isCut = true;
  for (const [i, t] of times.entries()) {
    const pose = poses[i];
    if (t < 0 || t > lengthS) continue;
    isCut ||= !pose || t - (times[i - 1] ?? t) > PAUSE_S;
    const last = samples.at(-1);
    if (!pose || (!isCut && last && t - last.t < STEP_S)) continue;
    const [x, y, z] = pose.position;
    const turns = turnsOf(pose.rotation);
    // Counted on past half a turn, or a head that looks back would jump.
    const yaw = last ? last.yaw + wrapAngle(turns.yaw - last.yaw) : turns.yaw;
    isCut ||= isHeard(last?.t ?? t, t);
    samples.push({ t, x, y, z, ...turns, yaw, isCut });
    isCut = false;
  }
  return samples;
}

/** How many samples from the `i`-th on are one quiet stretch. */
function reach(
  samples: readonly Sample[],
  i: number,
  limits: QuietLimits,
): number {
  const { turnDeg, moveM, riseM } = limits;
  const turn = (turnDeg * Math.PI) / 180;
  const most = { x: moveM, y: riseM, z: moveM };
  const first = samples[i]!;
  const low = { ...first };
  const high = { ...first };
  let j = i + 1;
  for (; j < samples.length; j++) {
    const next = samples[j]!;
    if (next.isCut || next.t - first.t > LONGEST_S) break;
    const isStill = CHANNELS.every((c) => {
      low[c] = Math.min(low[c], next[c]);
      high[c] = Math.max(high[c], next[c]);
      return high[c] - low[c] <= (c in most ? most[c as "x"] : turn);
    });
    if (!isStill) break;
  }
  return j - i;
}

/** `samples` about their own middle, and as if they looked along -z. */
function stretchOf(samples: readonly Sample[]): QuietStretch {
  const mean = (c: (typeof CHANNELS)[number]): number =>
    samples.reduce((sum, s) => sum + s[c], 0) / samples.length;
  const yaw = mean("yaw");
  const [x, y, z] = [mean("x"), mean("y"), mean("z")];
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const moves = samples.map((s): HeadOffset => {
    const [dx, dz] = [s.x - x, s.z - z];
    return {
      x: cos * dx - sin * dz,
      y: s.y - y,
      z: sin * dx + cos * dz,
      yaw: s.yaw - yaw,
      pitch: s.pitch,
      roll: s.roll,
    };
  });
  const fromS = samples[0]!.t;
  const lengthS = samples.at(-1)!.t - fromS;
  return {
    fromS,
    lengthS,
    at(t) {
      const from = fromS + Math.min(lengthS, Math.max(0, t));
      const j = Math.max(
        1,
        samples.findIndex((s) => s.t >= from),
      );
      const [a, b] = [samples[j - 1]!.t, samples[j]!.t];
      return mixOffsets(moves[j - 1]!, moves[j]!, (from - a) / (b - a));
    },
  };
}

/** From `a` (0) to `b` (1). */
export function mixOffsets(
  a: HeadOffset,
  b: HeadOffset,
  k: number,
): HeadOffset {
  const mix = (c: (typeof CHANNELS)[number]): number =>
    a[c] + (b[c] - a[c]) * k;
  return {
    x: mix("x"),
    y: mix("y"),
    z: mix("z"),
    yaw: mix("yaw"),
    pitch: mix("pitch"),
    roll: mix("roll"),
  };
}

/**
 * The quiet stretches of a take of `lengthS`, the longest first, at most
 * `MOST_STRETCHES`. `loudnessAt` is the voice from 0 to 1; `null`: it cannot
 * be read, and nobody knows where the figure speaks.
 */
export function quietStretches(
  track: PoseTrack,
  loudnessAt: ((t: number) => number) | null,
  lengthS: number,
  limits: QuietLimits = QUIET,
): QuietStretch[] {
  if (loudnessAt === null) return [];
  const samples = samplesOf(track, loudnessAt, lengthS);
  const reaches = samples.map(({ isCut }, i) =>
    isCut || i % EVERY === 0 ? reach(samples, i, limits) : 1,
  );
  const found: { readonly i: number; readonly n: number }[] = [];
  const isFree = (i: number, n: number): boolean =>
    found.every((o) => i + n <= o.i || o.i + o.n <= i);
  const spanOf = (i: number, n: number): number =>
    samples[i + n - 1]!.t - samples[i]!.t;
  while (found.length < MOST_STRETCHES) {
    let best = -1;
    let bestS = limits.shortestS;
    for (const [i, n] of reaches.entries()) {
      const s = spanOf(i, n);
      if ((s > bestS || (s === bestS && best < 0)) && isFree(i, n)) {
        best = i;
        bestS = s;
      }
    }
    if (best < 0) break;
    found.push({ i: best, n: reaches[best]! });
  }
  return found.map(({ i, n }) => stretchOf(samples.slice(i, i + n)));
}
