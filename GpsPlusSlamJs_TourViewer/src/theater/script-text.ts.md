# script-text.ts

## Purpose

A script as people write it, `Name: words` line by line, and the parts of a play that it stands for: there and back. People paste from chats and documents, so what those put around a line is taken off.

## Public API

- `scriptIn(text, cast) -> ScriptReading` - never throws.
  - `kind: "refused"` - `tooMany` (`lines` or `characters`), `has`, `most`.
  - `kind: "read"` - `parts`; `unknown`, each name that nobody has with its number of lines; and what a page has to show, since it is in no line or may be in a wrong one:
    - `before` - what stands before the first name.
    - `nobody` - what stands alone behind it, one text for each: a heading, a stage direction, a message of the chat itself.
    - `nobodyAt` - where each of these stands, as `part` and `line`: before that line. Either may be one behind the last.
    - `doubtful` - rows, as `name` and `text`, that were added to the line above although what is before their colon may be a name.
- `textOf(parts, cast)` - the text of parts, read or stored. Whoever is not in the cast, or has no name, has the id for one.
- `labelOf(speaker)` - what stands for a figure in the text: its name, or its id when the name is empty.
- `ReadPart`, `ReadLine` - parts without ids. A line of an unknown name has `actorId: null` and the `name`.
- `Speaker` - `actorId` and `name`, as an actor of the play has them.
- `MOST_LINES` 2000, `MOST_CHARACTERS` 200 000.
- `renamedIn(text, cast, actorId, name) -> string` - the text once this actor has another name: it stands wherever a line of theirs begins with the old one. Marks around it stay. A row that would be read otherwise then is written as `textOf` does it.
- `nameKey(name)`, `oneLine(text)` - how names and words are compared.

`script-ids.ts` gives the parts their ids.

## Rules

- **A line** is a name, perhaps a note in round or square brackets, a colon (also the wide one of Chinese and Japanese), and the words. Brackets within the words stay in `text`. `textOf` writes round ones.
- **An empty line,** one of only dashes, stars or `=`, or a mark of a code block (three backticks, perhaps with a word), begins a new part with the next name.
- **A row without a name** goes on with the line right above it. Behind an empty line nobody says it: it is in `before` or `nobody`, and so are the rows right below it.
- **A name that somebody has** always counts, whatever its length. Case, spaces and the way a letter is stored (NFKC) do not matter. Of two with the same name the first one gets the line. Of two of which one begins with the other the longer one gets it: `King (old): ` is a line of `King (old)`, not one of `King` with a note.
- **A name that nobody has** is one when it has at most 5 words and 40 characters, a letter, and none of `; ! ?` or a double quote, and when the colon is not within a time (`10:30`) or a link. With a comma one of its parts has to be a name that somebody has: `Ada, King: Yes`. So `Listen: it rings` is told as an unknown name, and the person decides; that is better than a figure whose lines silently end up with somebody else.
- **What only may be a name,** longer ones up to 80 characters or `Well, listen: no`, stays with the line above and is told in `doubtful`. The rest before a colon is an ordinary sentence.
- **The time of a message** before a name is taken off: `[12.03.24, 10:30:15] Ada: `, `12.03.24, 10:30 - Ada: `, `3/12/24, 10:30 PM - Ada: `, `10:32 Ada: `, with points, slashes or dashes in the date, also more than one in a row. A row with a date and no name is the chat's own and goes to `nobody`. A time within words stays, and so does one before `Uhr`.
- **Marks that nobody sees** (zero width, direction of writing, byte order) are taken out. The two that join signs stay within emoji and in the scripts that need them.
- **Taken off:** Windows line ends, tabs, `>`, bullets and numbers before a name, quotes and Markdown bold or italics around a whole line or a name, also within each other. An apostrophe, as in `O'Brien`, ends no quote. What is within the words stays, bold and quotes too.

## Invariants & assumptions

- Text to parts to text to parts gives the same parts, for any text.
- No word is lost: each is in a line, a name, a note, in `before` or in `nobody`. Only times of messages and signs around names are gone.
- All spaces within words become one, line ends too.
- `to` and `pauseS` of a stored line are not in the text; `script-ids.ts` keeps them.
- A name with a colon in it is found, but when another name is all that is before that colon, that one is taken.
- A note with unequal brackets is read back up to 300 characters; a longer one only when its brackets match. One with a colon outside of its own brackets, `a) b: (c`, is not read back: such a note comes only from a file made by hand.
- Where a stored note would make the name of somebody else, `textOf` writes spaces within its brackets, `King ( old ): `, or square ones when that is somebody's name too. When all four ways are names it writes the first of these, and the line goes to another figure.
- Not known: exports that write the name and the time on a row of their own, and marks such as `~` before a name.
- **What a play may hold can be read,** or nobody could change it any more: `tooMuchIn` of `play-script.ts` counts lines and their words here as it does in a file and in the play. Names, signs and empty rows count for nothing. What nobody says counts as a line, since somebody may get it. Only a text above `MOST_TYPED` is not read at all.
- The limits are above any play that is acted with a phone. The work grows with the length of a text and never with its square, whatever brackets, colons, marks and bullets are in it, also when a line has as many signs around it as letters. Ten made-up texts of such signs took 0.07 to 0.2 s for 200 000 characters on a desktop PC, and at most 0.35 s for 1 000 000, the longest that is read; the slowest had only quotes before a name.

## Example

```ts
scriptIn("**Ada** (a pause): Which part of it?\n> King: All.", cast);
```

## Tests

- `script-text.test.ts` - parts, notes, continued lines, names in every spelling, what chats put around them, times of messages, unseen marks, what nobody says, unknown and doubtful names and sentences with colons, limits, signs around a line within each other, how often a text at the limits is gone through; for any text the same again and no word lost.
- `text-speakers.test.ts` - another name in any text, said by the same people as before.
