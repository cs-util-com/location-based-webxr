/**
 * What a person can give to an AI app of their own to get a text for this
 * play, and the form that a text has. The page itself asks no AI.
 *
 * Sidecar: `text-prompt.ts.md`.
 */

/** A short text in the form that the page reads. */
export const FORM = `King: Who took my crown?
Fox (a pause): Not me.

King: Then who?`;

/** A prompt for a text in which `names` speak. */
export function promptFor(names: readonly string[]): string {
  const cast =
    names.length === 0
      ? "Invent two or three characters with short names."
      : `The characters are: ${names.join(", ")}. Use exactly these names, and all of them.`;
  return `Write a short, funny dialogue for a small play, about 12 lines.
${cast}

Use exactly this form, as plain text:
Name: words
Name (a short note): words

- One line for each time somebody speaks: the name, a colon, the words.
- A note in brackets is optional. It says how the line is spoken and is not read aloud.
- An empty line only where a new part begins.
- Nothing else: no title, no list signs, no bold text, no explanation.

What the play is about: `;
}
