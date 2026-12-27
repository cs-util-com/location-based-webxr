# script-text.ts

## Purpose

A script as people write it, `Name: words` line by line, and the parts of a play that it stands for: there and back. People paste from chats and documents, so what those put around a line is taken off.

## Public API

- `scriptIn(text, cast) -> ScriptReading` - never throws.
  - `kind: "refused"` - `tooMany` (`lines` or `characters`), `has`, `most`. Nothing was read.
  - `kind: "read"` - `parts`; `unknown`, each name that nobody has with its number of lines; `before`, what stands before the first name.
- `textOf(parts, cast)` - the text of parts, read or stored. Whoever is not in the cast has the id for a name.
- `ReadPart`, `ReadLine` - parts without ids. A line of an unknown name has `actorId: null` and the `name`.
- `Speaker` - `actorId` and `name`, as an actor of the play has them.
- `MOST_LINES` 2000, `MOST_CHARACTERS` 200 000.
- `nameKey(name)`, `oneLine(text)` - how names and words are compared.

`script-ids.ts` gives the parts their ids.

## Rules

- **A line** is a name, perhaps a note in brackets, a colon, and the words. Brackets within the words stay in `text`.
- **An empty line,** or one of only dashes, stars or `=`, begins a new part with the next name.
- **A line without a name** goes on with the one before, also behind an empty line. Before the first name nobody says it: it is told in `before` and is in no part.
- **A name that somebody has** always counts, whatever its length. Case, accents' form (NFC) and spaces do not matter. Of two with the same name the first one gets the line.
- **A name that nobody has** is one only when it has at most 3 words and 40 characters, a letter, and none of `, ; ! ?` or a double quote, and when the colon is not within a time (`10:30`) or a link. Anything else before a colon is an ordinary sentence. So `Listen: it rings` is told as an unknown name, and the person decides; that is better than a figure whose lines silently end up with somebody else.
- **Taken off:** Windows line ends, tabs, `>`, bullets and numbers before a name, quotes around a whole line, and Markdown bold, italics or quotes around a name. What is within the words stays, bold and quotes too.

## Invariants & assumptions

- Text to parts to text to parts gives the same parts, for any text.
- No word is lost: each is in a line, a name, a note or in `before`.
- All spaces within words become one, line ends too.
- `to` and `pauseS` of a stored line are not in the text; `script-ids.ts` keeps them.
- A name with a colon in it is found, but when another name is its beginning, that one is taken.
- The limits are above any play that is acted with a phone; `play-script.ts` holds a file to the same ones. Texts at both limits, made of 34 patterns of brackets, colons, marks, bullets and words in 1 to 1999 rows, took at most about 40 ms to read on a desktop PC. The time grows with the length of the longest name of the cast: with one of 240 characters the worst took half a second.

## Example

```ts
scriptIn("**Ada** (a pause): Which part of it?\n> King: All.", cast);
```

## Tests

- `script-text.test.ts` - parts, notes, continued lines, names in every spelling, what chats put around them, unknown names and sentences with colons, limits; for any text the same again and no word lost.
