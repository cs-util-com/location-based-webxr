# cast-view.ts

## Purpose

What the page of who plays says and offers: the stage, one figure, the text (`text-view.ts`), and what comes up from below. Words and buttons are values.

## Public API

- `castView(state, nowMs?) -> CastView | null` - `null` while the page is not open. Never throws.
- `HEIGHTS` - which heights can be chosen, metres.

## Invariants & assumptions

- **One main button**: "Add somebody" while the stage is empty, "Act it" from then on.
- **Nothing on the stage speaks of a text** but its one entry: whoever wants none must not notice it.
- While a text is typed the undo is for that, and cannot be used until the text can.
- What was said stands where the person is: in the sheet, at the figure, or on the stage. A failure on the way into AR is said on the stage, from where it led there.
- What no longer fits cannot be tapped, and it says why where it stands: somebody more on the stage, a picture in the sheet, a cut figure at its notice.
- A figure that the page paints has neither head nor height to change. One with something behind it has no head: a rectangle has no neck.
- `figure.look` is all that the large figure is made of, the name of one with a picture of its own too: the outline that stands for a lost picture has it.
- `cutFrom` stands with the one that it is about: at the question for its name, then at the figure on each of its tabs. A figure that has another picture by now has no such line; an undo that brings the cut one back brings the line back.
- The height is compared with the king and the squirrel as the page paints them. Their ids are none that an actor can have: the king of the play may look otherwise by now.

## Example

```ts
const { stage, main } = castView(store.getState())!;
```

## Tests

- `cast-editor.test.ts`, `cast-page.test.ts`.
