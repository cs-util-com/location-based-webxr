# text-view.ts

## Purpose

What the page of who plays says about the text. Words and buttons are values.

## Public API

- `textEntry(state)` - the one way to the text, below the stage: its first line and how many there are.
- `textView(state, button) -> TextView | null` - the page of the text; `null` while it is not open. `does` says what the main button is for: `paste` an empty page, `ask` who speaks, or `leave`.
- `speakersView(state, button) -> SpeakersView | null` - one row for each name that nobody has, one for what stands before the first name and one for all that stands alone further down. `doubt` names rows that were read as words although they may begin with a name. `mayBeUsed(state)` - whether all is answered and finds room. `placesIn(state, typed)` - how much room there is, and whether somebody who is asked for needs some of it.
- `typedOf(state)` - what the shown text says, as far as it was read (`textRead` of `cast-slice.ts`); read once for each change of that. `isTyping`, `isAllKnown`, `isLeftTo(scene)`, `waitsWords`, `tooLongWords` - for `text-editor.ts` and `cast-view.ts`.

## Invariants & assumptions

- The shown text is what is typed, else what waits beside the play, else the text of the play.
- **The main button has one place and says "Done" from the first letter on,** also while names are missing: a button that comes and goes would move the paper under the thumb.
- Lines of somebody who was taken out are offered, not asked for.
- Rows of which it is not sure whether they begin with a name keep nobody waiting: their words are in the text, with the line above. They are told as long as they are rows of their own.
- Whoever was taken out and still has a take, also one in the bin, or lines has kept their place: they come back onto a full stage. The document counts them so too.
- More than three new names are counted instead of named.

## Example

```ts
const { label, note } = textEntry(store.getState());
```

## Tests

- `text-editor.test.ts`, `text-page.test.ts`.
