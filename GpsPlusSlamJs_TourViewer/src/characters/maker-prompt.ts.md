# maker-prompt.ts

**Purpose:** the prompt the author copies into an image AI: a fixed layout around their own description. The page sends it nowhere.

## Public API

- `promptText(desc)`: the whole prompt, with `PROMPT_EMPTY` for an empty description. `promptHtml(desc)`: the same words as HTML, those of the author marked.
- `IDEAS`: four example descriptions.
- `selectAllOf(element)`: selects the words shown in it, for a browser that does not copy; `PROMPT_SELECTED` says so, `PROMPT_COPIED` is for one that does.

## Invariants

- The layout part asks for what the cut expects: four rows of four poses in a square picture as large as the image AI can make it, the feet of a row on one line near the lower edge of its cells (so nobody is in the middle of the height), one scale for all, so that who lies stretched out is as long as they stood tall, space between the rows, no ground shadow, no text.
- Strike, cast and guard (9 to 11) are drawing 1 with another face, the strike with a few small lines at the held item: the skeleton of drawing 1 fits them, so it makes the movement. A lunge would need a skeleton of its own.
- It asks for a gap between each arm, with what it holds, and the rest of the figure. The picture is one piece that is bent: a bag that an arm touches is pulled along, and the arm can hardly be raised. It asks so for drawings 1 to 5 and 9 to 11 only, which includes the back view: in the step and the livelier poses an arm goes past the body.
- A held item stays in the right hand in the first 12 drawings, seen from behind too (beside those who sit or lie), and points steeply upwards in 1 to 5 and 9 to 11: the width of a figure limits how large it is cut.
- It asks for a gap between the legs, for a shield at the side and for hair that touches no arm. Legs in one piece with a robe cannot step, and a shield before an arm hides where the arm is.
- It asks for real transparency with soft hair and for no outline: the figure stands before a camera picture. It names no white background as a way out, since an image AI takes the easier one; the page still cuts a picture with a plain background.
- The style is that of an oil painting unless the description names another.

## Tests

`maker-prompt.test.ts`.
