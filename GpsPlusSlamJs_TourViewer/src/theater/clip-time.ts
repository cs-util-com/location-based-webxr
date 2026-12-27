/**
 * When a recorded second of a take plays: the one place where a second of the
 * scene becomes a second of the recording and back. A clip says from which
 * second of the scene on a take plays, from which second of its recording,
 * and which rests in it last longer or shorter than they were recorded.
 *
 * Sidecar: `clip-time.ts.md`.
 */

import {
  isFiniteNumber,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";

/** A rest in a recording that lasts another time in the scene. */
export interface Pause {
  /** Seconds of the recording. */
  readonly fromS: number;
  readonly toS: number;
  /** How long it lasts in the scene, seconds; above 0. */
  readonly lengthS: number;
}

/** When a take plays. */
export interface ClipTime {
  /** The second of the scene at which it begins. */
  readonly startS: number;
  /** The second of its recording that plays then; 0 unless given. */
  readonly fromS?: number;
  /** In their order; none lies over another. */
  readonly pauses?: readonly Pause[];
}

/** The same without where it is in the scene. */
type Clip = Omit<ClipTime, "startS">;

const NONE: readonly Pause[] = [];

/** By how much longer than it was recorded the time is that has gone within
 *  `pause` up to the recorded second `t`. */
function addedBy({ fromS, toS, lengthS }: Pause, t: number): number {
  if (t <= fromS) return 0;
  const recordedS = toS - fromS;
  const moreS = lengthS - recordedS;
  return t >= toS ? moreS : (moreS * (t - fromS)) / recordedS;
}

/** How long after the start of `clip` the recorded second `takeS` plays;
 *  below 0 for one before it. */
export function clipSecond(
  { fromS = 0, pauses = NONE }: Clip,
  takeS: number,
): number {
  let s = takeS - fromS;
  for (const pause of pauses)
    s += addedBy(pause, takeS) - addedBy(pause, fromS);
  return s;
}

/** The recorded second that plays `s` seconds after the start of `clip`. */
export function takeSecondAfter(
  { fromS = 0, pauses = NONE }: Clip,
  s: number,
): number {
  // Counted as if the whole recording played, from its second 0 on.
  let sought = fromS + s;
  for (const pause of pauses) sought += addedBy(pause, fromS);
  let addedS = 0;
  for (const pause of pauses) {
    const beginsS = pause.fromS + addedS;
    if (sought <= beginsS) break;
    const recordedS = pause.toS - pause.fromS;
    if (sought < beginsS + pause.lengthS) {
      const share = (sought - beginsS) / pause.lengthS;
      return Math.min(pause.toS, pause.fromS + share * recordedS);
    }
    addedS += pause.lengthS - recordedS;
  }
  return sought - addedS;
}

/** The second of the recording that plays at the scene's second `sceneS`; the
 *  time goes on evenly before the clip and behind it. */
export const takeSecond = (clip: ClipTime, sceneS: number): number =>
  takeSecondAfter(clip, sceneS - clip.startS);

/** The second of the scene at which the recorded second `takeS` plays. */
export const sceneSecond = (clip: ClipTime, takeS: number): number =>
  clip.startS + clipSecond(clip, takeS);

/** The second of the recording with which a clip of `lengthS` seconds ends. */
export const endSecond = (clip: Clip & { readonly lengthS: number }): number =>
  takeSecondAfter(clip, clip.lengthS);

/** The second of the recording of `older` at which it was left by `take`,
 *  which goes on from it: as that says, or as the two lie in the scene. */
export const leftSecond = (
  older: ClipTime,
  take: Pick<ClipTime, "startS"> & { readonly leftAtS?: number | undefined },
): number => take.leftAtS ?? takeSecond(older, take.startS);

/** The rests in `value`, `null` when one is none, or they are not in their
 *  order: with any of them left out the rest of the clip would be shifted. */
export function pausesIn(value: unknown): readonly Pause[] | null {
  if (!Array.isArray(value)) return null;
  const pauses: Pause[] = [];
  for (const one of value as readonly unknown[]) {
    if (!isJsonObject(one)) return null;
    const { fromS, toS, lengthS } = one;
    const areNumbers =
      isFiniteNumber(fromS) && isFiniteNumber(toS) && isFiniteNumber(lengthS);
    if (!areNumbers || fromS < (pauses.at(-1)?.toS ?? 0)) return null;
    if (toS <= fromS || lengthS <= 0) return null;
    pauses.push({ fromS, toS, lengthS });
  }
  return pauses;
}

/** A stretch of a clip in which its recording plays as fast as it was
 *  recorded. */
interface Stretch {
  /** Seconds after the start of the clip. */
  readonly atS: number;
  readonly untilS: number;
  /** The second of the recording at `atS`. */
  readonly takeS: number;
}

/** What is heard of a clip that is `lengthS` long in the scene: all but the
 *  rests that last another time. */
export function stretchesOf(clip: Clip, lengthS: number): readonly Stretch[] {
  const { fromS = 0, pauses = NONE } = clip;
  const stretches: Stretch[] = [];
  let [atS, takeS] = [0, fromS];
  for (const pause of pauses) {
    if (pause.toS <= fromS) continue;
    const untilS = Math.min(lengthS, clipSecond(clip, pause.fromS));
    if (untilS > atS) stretches.push({ atS, untilS, takeS });
    [atS, takeS] = [clipSecond(clip, pause.toS), pause.toS];
  }
  if (lengthS > atS) stretches.push({ atS, untilS: lengthS, takeS });
  return stretches;
}
