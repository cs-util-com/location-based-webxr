/**
 * Which take says which line of the script, and when. A line has one voice:
 * of several recordings the one that comes last in the play.
 *
 * Sidecar: `script-voices.ts.md`.
 */

import { endSecond, sceneSecond, type ClipTime } from "./clip-time";
import type { SpokenLine } from "./play-script";
import { ROUNDING_S } from "./speech-lanes";

/** Less than that of a line, seconds, is no voice of it. */
const LEAST_S = 0.1;

/** A take as far as its lines go. */
export interface TakeOfLines extends ClipTime {
  readonly takeId: string;
  readonly actorId: string;
  readonly lengthS: number;
  readonly pulledAtS?: readonly number[];
  readonly lines?: readonly SpokenLine[];
}

export interface LineVoice<T extends TakeOfLines = TakeOfLines> {
  readonly take: T;
  /** Seconds of the recording, as far as the take plays them. */
  readonly fromS: number;
  readonly toS: number;
  /** Seconds of the scene. */
  readonly atS: number;
  readonly lengthS: number;
}

/** The voice of each line that `takes` say, by the id of the line. */
export function voicesOf<T extends TakeOfLines>(
  takes: readonly T[],
): ReadonlyMap<string, LineVoice<T>> {
  const voices = new Map<string, LineVoice<T>>();
  for (const take of [...takes].sort((a, b) => a.startS - b.startS)) {
    const [firstS, lastS] = [take.fromS ?? 0, endSecond(take)];
    for (const line of take.lines ?? []) {
      // A rounded edge is no cut: the line keeps the seconds that were stored.
      const fromS =
        line.fromS < firstS - ROUNDING_S ? firstS : Math.max(0, line.fromS);
      const toS = line.toS > lastS + ROUNDING_S ? lastS : line.toS;
      const atS = sceneSecond(take, fromS);
      const lengthS = sceneSecond(take, toS) - atS;
      if (lengthS < LEAST_S) continue;
      voices.set(line.lineId, { take, fromS, toS, atS, lengthS });
    }
  }
  return voices;
}

/** How long the voice of each line is, as a run through the script asks. */
export const secondsByLine = (
  voices: ReadonlyMap<string, LineVoice>,
): Readonly<Record<string, number>> =>
  Object.fromEntries([...voices].map(([id, { lengthS }]) => [id, lengthS]));
