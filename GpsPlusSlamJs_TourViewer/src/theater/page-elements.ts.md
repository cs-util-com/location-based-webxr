# page-elements.ts

## Purpose

Puts what a view says into elements, and touches nothing that is right already.

## Public API

- `setText(element, text)`, `setLine(element, text)` - the second one hides an element without a text.
- `setButton(button, view)`, `setOffer(button, view | null)` - words, disabled, `aria-busy`; the second one hides a button there is none for now.
- `whenChanged(draw) -> (value) => void` - calls `draw` only for a value that is another one than the last, compared as JSON.
- `elementIn(root, selector)` - throws when there is none.

## Invariants & assumptions

- A button that is made anew under a finger loses the tap, and words that are written again are read out again. So nothing is written that stands there.

## Example

```ts
setLine(elementIn(document, "#hint"), view.hint);
```

## Tests

- `theater-page.test.ts` - through the page.
