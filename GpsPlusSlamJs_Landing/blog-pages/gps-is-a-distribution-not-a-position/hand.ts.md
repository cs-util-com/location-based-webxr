# `hand.ts`

**Purpose:** what the reader can drag on the map, by finger, mouse or arrow
keys.

## Public API

- `makeDraggable(thing)`: connects a button that lies over the picture.
- `placeUnder(view, canvas, event)`: the place of the plan under the pointer.
- `stepFrom(p, press)`: where an arrow key moves something to, or null, also
  when Alt, Ctrl or Meta is held.

## Invariants & assumptions

- **Only the grips take a drag** (`touch-action: none` in `style.css`); a swipe
  anywhere else on the map scrolls the page.
- What is dragged keeps its distance to the finger and stays in the free part of
  the stage.

## Example

```ts
makeDraggable({ grip, canvas, view, get, set, onTouch, onHold });
```

## Tests

`view.test.ts` checks the arrow keys; dragging is checked by hand in a browser.
