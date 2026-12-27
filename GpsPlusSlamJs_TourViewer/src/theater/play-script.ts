/**
 * The text of a play as it is stored: the lines of the script in their parts,
 * and which line was spoken when in a take. Nothing here says how a script is
 * shown or acted.
 *
 * Sidecar: `play-script.ts.md`.
 */

import {
  isFiniteNumber,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";

/** What one figure has to say. */
export interface ScriptLine {
  /** Whoever wrote the script knows what it means; it is never taken apart. */
  readonly id: string;
  readonly actorId: string;
  readonly text: string;
  /** The figure it is said to. */
  readonly to?: string;
  /** How it is meant; not spoken. */
  readonly note?: string;
  /** The rest before it, seconds; below 0 it falls into the one before. */
  readonly pauseS?: number;
}

/** Lines without a choice between them. */
export interface ScriptPart {
  readonly lines: readonly ScriptLine[];
}

const SPOKEN_BY = ["voice", "tap", "hand"] as const;

/** A line as it was spoken in a take. */
export interface SpokenLine {
  /** The `id` of the line in the script. */
  readonly lineId: string;
  /** Seconds of the recording. */
  readonly fromS: number;
  readonly toS: number;
  /** The words it was spoken with: the script may have others by now. */
  readonly words: string;
  /** What said when it was over: the voice, a tap while it was acted, or a
   *  hand afterwards. */
  readonly by: (typeof SPOKEN_BY)[number];
}

type LeftOut = (where: string, what: "words") => void;

const isText = (v: unknown): v is string => typeof v === "string" && v !== "";

function lineIn(
  value: unknown,
  isActor: (actorId: string) => boolean,
): ScriptLine | null {
  if (!isJsonObject(value)) return null;
  const { id, actorId, text, to, note, pauseS } = value;
  if (!isText(id) || typeof text !== "string") return null;
  if (!isText(actorId)) return null;
  return {
    ...{ id, actorId, text },
    ...(typeof to === "string" && isActor(to) && { to }),
    ...(isText(note) && { note }),
    ...(isFiniteNumber(pauseS) && { pauseS }),
  };
}

/** The parts in `value`, `null` without any. A line that is none, or whose id
 *  was there before, is left out, and `leftOut` hears of it. One of somebody
 *  whom the play does not know stays, for its words. */
export function partsIn(
  value: unknown,
  isActor: (actorId: string) => boolean,
  leftOut: LeftOut,
): readonly ScriptPart[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) {
    leftOut("script", "words");
    return null;
  }
  const known = new Set<string>();
  const parts = value.flatMap((part: unknown, i): ScriptPart[] => {
    const lines = isJsonObject(part) ? part["lines"] : null;
    if (!Array.isArray(lines)) {
      leftOut(`part ${i + 1} of the script`, "words");
      return [];
    }
    const usable = lines.flatMap((one: unknown, n): ScriptLine[] => {
      const line = lineIn(one, isActor);
      if (line === null || known.has(line.id)) {
        leftOut(`line ${n + 1} of part ${i + 1} of the script`, "words");
        return [];
      }
      known.add(line.id);
      return [line];
    });
    return [{ lines: usable }];
  });
  return parts.length === 0 ? null : parts;
}

function spokenLineIn(value: unknown): SpokenLine | null {
  if (!isJsonObject(value)) return null;
  const { lineId, fromS, toS, words } = value;
  const by = SPOKEN_BY.find((one) => one === value["by"]);
  if (!isText(lineId) || typeof words !== "string" || by === undefined) {
    return null;
  }
  const isSpan = isFiniteNumber(fromS) && isFiniteNumber(toS) && toS >= fromS;
  return isSpan ? { lineId, fromS, toS, words, by } : null;
}

/** The lines that were spoken in the take `takeId`. One that is none is left
 *  out: the take plays all the same. */
export function spokenLinesIn(
  value: unknown,
  takeId: string,
  leftOut: LeftOut,
): readonly SpokenLine[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    leftOut(`lines of take ${takeId}`, "words");
    return [];
  }
  return value.flatMap((one: unknown, i): SpokenLine[] => {
    const line = spokenLineIn(one);
    if (line === null) leftOut(`line ${i + 1} of take ${takeId}`, "words");
    return line === null ? [] : [line];
  });
}
