# clipboard-picture.ts

**Purpose:** a picture that a person copied somewhere else, from a button or from Ctrl+V, with the words for each way it can fail.

## Public API

- `pictureInClipboard()`: the first picture of the clipboard. Rejects with words to show: the browser has no such function, the person did not allow it, there is no picture, or it could not be read.
- `pictureInPaste(event)`: the picture of a paste; `"for a field"` when it goes into a text field, which then keeps it; `null` when there is none.
- `PASTED_TEXT`: what is said to a paste without a picture.

## Tests

`clipboard-picture.test.ts`. No browser test can fill a real clipboard; the pages' specs send a paste event.
