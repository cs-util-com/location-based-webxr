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

/** What a script may hold at most, words and notes counted: more than any play
 *  that is acted with a phone, and little enough to be read again with every
 *  change. */
export const MOST_LINES = 2000;
export const MOST_CHARACTERS = 200_000;
/** A longer text is not even read, nor kept beside a play: more than any
 *  script is with its names, so that what is too long can be made shorter. */
export const MOST_TYPED = 5 * MOST_CHARACTERS;

export interface TooMuch {
  readonly tooMany: "lines" | "characters";
  readonly has: number;
  readonly most: number;
}
type Words = Pick<ScriptLine, "text" | "note">;
const lettersOf = ({ text, note = "" }: Words): number =>
  text.length + note.length;

/** What `lines` have more of than a script may; `null` when they are one. */
export function tooMuchIn(lines: readonly Words[]): TooMuch | null {
  if (lines.length > MOST_LINES) {
    return { tooMany: "lines", has: lines.length, most: MOST_LINES };
  }
  const has = lines.reduce((sum, line) => sum + lettersOf(line), 0);
  return has > MOST_CHARACTERS
    ? { tooMany: "characters", has, most: MOST_CHARACTERS }
    : null;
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
 *  whom the play does not know stays, for its words. A script that is too long
 *  ends where it is full. */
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
  let characters = 0;
  const parts: ScriptPart[] = [];
  for (const [i, part] of (value as readonly unknown[]).entries()) {
    const lines = isJsonObject(part) ? part["lines"] : null;
    if (!Array.isArray(lines)) {
      leftOut(`part ${i + 1} of the script`, "words");
      continue;
    }
    const usable: ScriptLine[] = [];
    parts.push({ lines: usable });
    for (const [n, one] of (lines as readonly unknown[]).entries()) {
      const where = `line ${n + 1} of part ${i + 1} of the script`;
      const line = lineIn(one, isActor);
      if (line === null || known.has(line.id)) {
        leftOut(where, "words");
        continue;
      }
      characters += lettersOf(line);
      if (known.size === MOST_LINES || characters > MOST_CHARACTERS) {
        leftOut(`${where} and all behind it`, "words");
        return parts;
      }
      known.add(line.id);
      usable.push(line);
    }
  }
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
