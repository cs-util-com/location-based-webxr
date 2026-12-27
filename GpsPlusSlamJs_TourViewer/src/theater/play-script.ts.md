# play-script.ts

## Purpose

The text of a play as data: what each figure has to say, and which line was spoken when in a take. It only reads and checks. `text-page.ts` shows it and lets it be written.

## Public API

- `ScriptPart` - `lines`, a stretch without a choice. A `ScriptLine` has `id`, `actorId`, `text` and perhaps `to`, `note`, `pauseS`.
- `SpokenLine` - `lineId`, `fromS` and `toS` in seconds of the recording, `words`, `by` (`voice`, `tap` or `hand`).
- `partsIn(value, isActor, leftOut)` - the parts in a parsed file, `null` without any.
- `spokenLinesIn(value, takeId, leftOut)` - the lines of one take, empty without any.
- Neither throws. `leftOut` hears where something was left out.
- `MOST_LINES` 2000, `MOST_CHARACTERS` 200 000 - what a script may hold, its words and notes counted. `tooMuchIn(lines)` says which of them is passed, for everything that asks: a file, the play and a typed text.
- `MOST_TYPED` - how long a text can be that is read or kept beside the play.

## Invariants & assumptions

- A line's id is a text of whoever wrote the script. It is compared and never taken apart.
- A script is never worth a recording: what is broken in it is left out line by line, and the play opens. `leftOut` hears that it was `"words"`, so that a copy of the file is made before it is written without them (`scene-store.ts`).
- **A line of somebody whom the play does not know stays,** with the id it has: its words are somebody's work, and the page of the text asks who says them. Nobody can act it until then.
- A line id is there once in the whole script. The second one is left out, or nobody could say which of them a take has spoken.
- A script that is longer than that ends where it is full, and `leftOut` hears of that once: each line of it is read and paired again with every edit.
- A spoken line may name a line that the script does not have any more: the voice stays.

## Example

```ts
partsIn(
  [{ lines: [{ id: "a/1", actorId: "king", text: "Who is there?" }] }],
  (id) => id === "king",
  console.warn,
);
```

## Tests

- `play-script.test.ts` - a script comes back as it was, and each broken line costs only itself; the words of an unknown speaker stay; one that is too long.
- `play-script.property.test.ts` - any JSON at all is read without an error, and what was read is read again with nothing left out; of good and broken lines in any order exactly the good ones stay, and each broken one is told once.
