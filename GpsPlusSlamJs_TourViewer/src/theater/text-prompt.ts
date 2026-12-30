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

/**
 * A prompt for a text in which `names` speak. The app asks what the play is
 * about and goes on until both are content, so nothing has to be added to it.
 */
export function promptFor(names: readonly string[]): string {
  const cast =
    names.length === 0
      ? "Nobody is on the stage yet: work out with me who takes part, two or three characters with short names."
      : `These characters are on the stage: ${names.join(", ")}. Use exactly these names. Ask me who each of them is.`;
  return `Help me write the dialogue for a small play that I will act and record myself. Work it out with me in a conversation, in the language I answer in.

${cast}

How we work:
1. Begin by asking me what the play is about. Do not write any dialogue yet.
2. Ask one or two short questions at a time, and offer a few ideas to choose from. Find out what happens, how it ends, what each character wants and how they speak, the mood, and how long it should be (about 12 lines if I do not mind).
3. When you know enough, show me a first version and ask what I want to change. Say so if you see something that would make it better.
4. Change it and ask again, until we are both happy with it and no question is open.
5. Only then give me the final text, alone in one code block, so that I can copy it in one go.

The final text has exactly this form, as plain text:
Name: words
Name (a short note): words

- One line for each time somebody speaks: the name, a colon, the words.
- A note in brackets is optional. It says how the line is spoken and is not read aloud.
- An empty line only where a new part begins.
- Nothing else in the code block: no title, no list signs, no bold text, no explanation.

Start now with your first question.`;
}
