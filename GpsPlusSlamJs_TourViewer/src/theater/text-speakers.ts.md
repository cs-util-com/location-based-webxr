# text-speakers.ts

## Purpose

Who says the lines of a text that somebody typed: what has to be asked before it can be the text of a play, and what the play gets once that is answered. It joins `script-text.ts` and `script-ids.ts` with the cast.

## Public API

- `textOfScene(scene) -> string` - the text of the play, with the names of those who were taken out.
- `readTyped(scene, text, room?) -> TypedText` - `refused` as `scriptIn` says it, or
  - `lines`, how many there are; `before`, what stands before the first name;
  - `comes`, names of figures that the page paints and that are not on the stage;
  - `asked`, each other name that nobody on the stage has, once. `isNeeded`: the text cannot be used without an answer. `outId`: somebody of that name was taken out.
- `textWith(scene, read, answers, newId) -> { parts, cast } | null` - for `textSet` of `theater-document.ts`. `null` while an answer is missing. `answers` is by the `key` of a name, and by `BEFORE` for what stands before the first one:
  - `new` - somebody of that name comes: whoever was taken out with it, or a new one without a picture;
  - `actor:<id>` - one on the stage says the lines;
  - `out` - only for `BEFORE`: it is no line, a title for example.

## Invariants & assumptions

- **A painted figure comes by its name alone,** as long as there is room (`room`, `actorsLeft` of the document). Otherwise it is asked for like any other.
- **Whoever was taken out keeps their lines** until somebody else gets them. They are asked for, but not needed: another line can be changed meanwhile.
- When somebody on the stage has the name of one who was taken out, the lines go to them with the next change of the text: it is the name that the text shows.
- A line that goes to another figure gets a new id. The voice that spoke it is another one's.
- `newId` as `script-ids.ts` wants it.

## Example

```ts
const read = readTyped(scene, "Ada: Here I am.");
if (read.kind === "read") textWith(scene, read, { ada: "new" }, newId); // Ada and her line
```

## Tests

- `text-speakers.test.ts` - names of the cast, of painted figures and of nobody, each answer, what stands before the first name, whoever was taken out; for any text no word lost.
