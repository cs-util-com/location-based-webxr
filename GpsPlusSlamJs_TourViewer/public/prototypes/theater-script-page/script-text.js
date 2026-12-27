// A line of the script as pieces: words that take time, and notes. Pure.

const isNote = (piece) => piece.startsWith("(");

/** @returns {{ text: string, isNote: boolean, isTimed: boolean }[]} the timed
 *  ones are those that `wordsOf` of the prompter gives for the spoken text */
export const piecesOf = (script) =>
  script
    .split(/(\([^)]*\))|\s+/)
    .filter(Boolean)
    .map((text) => ({
      text,
      isNote: isNote(text),
      isTimed: isNote(text) ? text.startsWith("(pause") : /[\p{L}\p{N}]/u.test(text),
    }));
