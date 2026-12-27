# text-speakers.ts

## Purpose

Who says the lines of a text that somebody typed: what has to be asked before it can be the text of a play, and what the play gets once that is answered. It joins `script-text.ts` and `script-ids.ts` with the cast.

## Public API

- `textOfScene(scene) -> string` - the text of the play, with the names of those who were taken out.
- `readTyped(scene, text, room?) -> TypedText` - `refused` as `scriptIn` says it, or
  - `parts`, `before`, `nobody` with `nobodyAt`, and `doubtful`, as `scriptIn` gives them; `lines`, how many there are;
  - `comes`, names of figures that the page paints and that are not on the stage;
  - `asked`, each other name that nobody on the stage has, once. `isNeeded`: the text cannot be used without an answer. `outId`: somebody of that name was taken out.
- `outOf(scene, name)` - whoever of that name was taken out, first of all one with a take or lines.
- `answerFor(answers, key) -> Answer` - the only way to look one up, empty where none is chosen: a name may be a word that every object knows, such as `constructor`.
- `textWith(scene, read, answers, newId, { old?, waiting? }) -> { parts, cast, isLess } | null` - for `textSet` of `theater-document.ts`. `null` while an answer is missing. `answers` is by the `key` of a name, by `BEFORE` for what stands before the first one, and by `NOBODY` for all that stands alone further down:
  - `new` - somebody of that name comes: whoever was taken out with it, first of all one with a take or lines, or a new one without a picture;
  - `actor:<id>` - one on the stage says the lines;
  - `out` - only for these two: it is no line, a title for example. `isLess` says then that the play has less than the text.

## Invariants & assumptions

- **A painted figure comes by its name alone,** as long as there is room (`room`, `actorsLeft` of the document) or they have a place already, as whoever was taken out and has a take or lines. Otherwise it is asked for like any other.
- **Whoever was taken out keeps their lines** until somebody else gets them. They are asked for, but not needed: another line can be changed meanwhile.
- When somebody on the stage has the name of one who was taken out, the lines go to them with the next change of the text: it is the name that the text shows.
- **No word is left out unless somebody said so.** What has no name waits for an answer like a new name does. Said by one of the cast it is a line at the place where it stood.
- A line that goes to another figure gets a new id. The voice that spoke it is another one's.
- **A line keeps its id over a whole visit to the page:** `old` is the script as it was when the page was opened, so that a line which was gone for a while on the way is still the same one. Without it that is the script of the play.
- **A line that a take has spoken gets its id back** whenever it is written again with the same words for the same actor, also after a reload: the take knows its words. With other words nothing says that it is the same one.
- `newId` as `script-ids.ts` wants it.

## Example

```ts
const read = readTyped(scene, "Ada: Here I am.");
if (read.kind === "read") textWith(scene, read, { ada: "new" }, newId); // Ada and her line
```

## Tests

- `text-speakers.test.ts` - names of the cast, of painted figures and of nobody, each answer, what stands before the first name or alone further down, the undo of what was left out, whoever was taken out, a line that a take has spoken; for any text no word lost.
