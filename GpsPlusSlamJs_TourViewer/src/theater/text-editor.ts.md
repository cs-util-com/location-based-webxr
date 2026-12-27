# text-editor.ts

## Purpose

The page on which the text of a play is typed, pasted or opened. What is typed becomes the text when the page is left; what cannot be used yet waits beside the play.

## Public API

- `createTextEditor(options) -> TextEditor`, made and called by `cast-editor.ts`:
  - `open()`, `type(text)`, `paste()`, `openFile(file)`, `copyPrompt()`, `takeOut()`.
  - `asks()` - whether somebody has to be asked about what is typed, all of it.
  - `ask()` opens the sheet with the names that nobody has, each of them new as long as there is room, and what stands alone further down left out, which is what a heading is; `answer(key, answer)`; `use()` puts text and people into the play and closes the page.
  - `settle()` - makes what is typed the text of the play, or keeps it beside the play and gives why, in words. `null` when nothing is left to do. With `stays` it could not even be stored, and the page must not close.
  - `store()` - as `settle`, for a page that may be gone in a moment: an empty paper takes nothing out of the play then.
  - `callOff()` - what is pasted or read from now on is for nobody.
- Nothing rejects. What went wrong is in `cast.said`.

## Invariants & assumptions

- **Each visit to the page is one step of the undo,** together with those who came for the text. A page that is hidden meanwhile makes a step as well: it may never come back.
- **Lines keep their ids over a visit** (`text-speakers.ts`): recordings belong to them, whatever was cut, stored and pasted on the way.
- **What is typed is stored beside the play before it is used** (`textTyped`), so a page that ends without a word loses less than a second of it. The next time the cast is opened it is used, if it can be.
- **A long text is read when nobody types for a moment** (700 ms), not with each key: at the most that a play can have, a reading takes longer than a frame, on a phone several. What is pasted is read at once, and so is all that is typed before anything is done with it.
- **The page does not close over a text that is stored nowhere:** while recordings are being deleted, or when it is longer than `MOST_TYPED`. That is said, and the text stays on the paper.
- **A text that waited comes back with the undo** when somebody leaves an empty paper. What was typed half on the way does not. A text that was taken out does not wait again, whatever is typed and deleted after that.
- Going back is no answer: a name that nobody has makes no figure then. Painted figures come without a question.
- **What was left out comes back with the undo**: then all that was typed waits again.
- Taking the text out asks nothing, and touches no take and no figure.
- Whatever line ends a text from outside has, it comes in with those of a text field. Otherwise the field would never show just what is typed and would be filled anew, from its top, with each step of the page.
- What the browser says when it refuses the clipboard is only in the log; the page says how to paste by hand.

## Example

```ts
editor.text.open();
editor.text.type("King: Who is there?");
editor.back(); // the text of the play
```

## Tests

- `text-editor.test.ts` - on the files of a scene: leaving, also when nothing can be stored, hiding and reloading the page, undo, names, no room, a long text, a stage that changes while a text waits, the ids of lines that were gone for a while, somebody with lines who is taken out, the clipboard and files.
