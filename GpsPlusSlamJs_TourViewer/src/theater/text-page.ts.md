# text-page.ts

## Purpose

Draws the text of a play into `#cast-page` of `theater.html`: its entry below the stage, the paper, and the choice who says the lines of a name.

## Public API

- `createTextPage(main, { editor, hear }) -> { render(view), renderSpeakers(view), focusEntry() }` - made and called by `cast-page.ts`. Throws when the page lacks an element.

## Invariants & assumptions

- The field is written only when the text is another than what stands in it, so the caret stays while somebody types.
- Nothing above or below the paper changes its height with a letter: the button to take the text out keeps its place while there is none, and the ways to get a text lie on the empty paper.
- A phone's keyboard takes its height from the page (`phone-keyboard.ts`), which ends above it. On a paper lower than 220 px the ways to get a text are gone.
- The lists of names are made anew only when a name or a choice comes or goes: one that is open would close.

## Example

```ts
textPage.render(castView(store.getState())!);
```

## Tests

- `text-page.test.ts` - in jsdom: the layer and its focus, typing, pasting once, both layers closed by the answer. `playwright-tests/theater-text.spec.js`.
