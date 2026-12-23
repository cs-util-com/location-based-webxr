# `dom.ts`

**Purpose:** small helpers for the elements of the page.

## Public API

- `part(root, selector)`: the element; **throws** with the selector when it is
  missing.
- `context2d(canvas)`: **throws** where there is no 2D canvas.
- `isPlain(event)`: no Alt, Ctrl or Meta is held.
- `onTap(canvas, act)`: click, Enter and Space.
- `onDrag(canvas, start, move)`: a sideways drag; `move` gets the pixels since
  its start.
- `splitWords(heading)`: one `span` per word, for the balls that bounce on them.

## Invariants & assumptions

- Keys with a modifier stay with the browser.
- A drag belongs to one pointer, starts with the main button only and is
  captured, so its end always arrives.
- `splitWords` keeps the text of the heading, with single spaces.

## Example

```ts
onTap(part(root, "canvas"), () => throwAgain());
```

## Tests

`dom.test.ts` for the drag. The rest is a few lines on browser events, checked
on the page.
