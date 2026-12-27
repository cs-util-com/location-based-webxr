/**
 * How long a line of a script takes to say, and when each of its words is due.
 * What stands in brackets, round or square, is a note: it is shown, not
 * spoken, and takes no time. Only a written pause does, `(pause)` or
 * `(pause 2.5)`.
 *
 * Sidecar: `script-pace.ts.md`.
 */

/** A line that nobody has recorded passes with so many groups of vowels a
 *  second. */
export const SYLLABLES_PER_S = 4;
/** A `(pause)` without a number, seconds. */
const PAUSE_S = 1;
/** Nobody waits longer for a written pause, whatever its number, seconds. */
const LONGEST_PAUSE_S = 60;

const PIECE = /[^\s([]+|[([]/gu;
const PAUSE = /^[([]pause(?:\s+(\d+(?:[.,]\d+)?))?[)\]]$/i;
const VOWELS = /[aeiouyäöüàáâèéêìíîòóôùúû]+/gi;

/** A word, or a whole note, of a line. */
export interface ScriptPiece {
  readonly text: string;
  readonly isNote: boolean;
  /** When it is due, seconds from the start of the line; both are the same for
   *  what takes no time. */
  readonly fromS: number;
  readonly toS: number;
}

function secondsOfPiece(text: string, isNote: boolean, rate: number): number {
  if (isNote) {
    const pause = PAUSE.exec(text);
    if (pause === null) return 0;
    const s = pause[1]?.replace(",", ".") ?? PAUSE_S;
    return Math.min(LONGEST_PAUSE_S, Number(s));
  }
  // A dash that stands alone is shown with no time of its own.
  if (!/[\p{L}\p{N}]/u.test(text)) return 0;
  const groups = text.normalize("NFC").match(VOWELS)?.length ?? 0;
  return Math.max(1, groups) / rate;
}

/** The words and notes of `text`. A bracket that never ends is a piece of its
 *  own. */
function textsOf(text: string): readonly string[] {
  const texts: string[] = [];
  const lastEnd = { "(": text.lastIndexOf(")"), "[": text.lastIndexOf("]") };
  PIECE.lastIndex = 0;
  for (let found = PIECE.exec(text); found; found = PIECE.exec(text)) {
    let [piece] = found;
    const isOpen = piece === "(" || piece === "[";
    // Looked for only where there is one: else each would be, to the very end.
    if (isOpen && found.index < lastEnd[piece as "(" | "["]) {
      const ending = piece === "(" ? ")" : "]";
      piece = text.slice(found.index, text.indexOf(ending, found.index) + 1);
      PIECE.lastIndex = found.index + piece.length;
    }
    texts.push(piece);
  }
  return texts;
}

/** All of `text` in its order, end to end in time. */
export function piecesOf(
  text: string,
  rate = SYLLABLES_PER_S,
): readonly ScriptPiece[] {
  let atS = 0;
  return textsOf(text).map((piece) => {
    const isNote = piece.length > 1 && /^[([]/.test(piece);
    const fromS = atS;
    atS += secondsOfPiece(piece, isNote, rate);
    return { text: piece, isNote, fromS, toS: atS };
  });
}

/** The whole line, seconds. */
export const secondsOf = (text: string, rate = SYLLABLES_PER_S): number =>
  piecesOf(text, rate).at(-1)?.toS ?? 0;
