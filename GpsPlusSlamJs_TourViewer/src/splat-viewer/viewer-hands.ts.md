# viewer-hands.ts

## Purpose

Fingers, mouse, wheel and keys on the splat viewer, turned into steps of its
store.

## Public API

- `attachHands({ view, line, track, ring, win, store, calm, onChange }) ->
Hands`:
  - `tick(dt)` - what the held keys do in `dt` seconds, once per frame;
  - `busy()` - a finger is down or a key held; `dragged()` - the dot is;
  - `dispose()` - takes every listener off.

## What does what

- **On the picture:** up or down walks, sideways looks round, two fingers apart
  walk on, two fingers sideways step aside, held still and then drawn up rises.
- **Wheel:** walks, sideways looks round, a pinch on a trackpad walks.
- **On the line:** a tap goes there, the dot can be dragged, and drawn up off
  the line it rises.
- **Keys:** up and down or W and S walk, left and right look round, A and D
  step aside, U rises, space does the main action or stops, Escape comes back
  from everything. On the line, when it has the focus: arrows a metre, page up
  and down to the next stretch that can be shown, home and end.
- **Without a line** (`pieces: null`) a drag turns the stretch, the wheel, a
  pinch and up and down come nearer, and the line goes from stretch to stretch:
  its arrows and page keys to the middle of the next one that can be shown,
  whatever the lengths.

## Invariants & assumptions

- Off the walk (`free` in the store) it does nothing but keep the page from
  scrolling: `free-hands.ts` takes over.
- A movement is judged once, after 8 pixels, and then does one thing.
- Only the first button of a mouse takes the picture or the line.
- Any hand stops a walk that goes by itself and closes the card.
- The page never scrolls or zooms while a walk is in view, except in the card.
- What a step may do is the store's rule, not this module's.
- A third finger ends what two did: a step aside springs back at once.
- Losing the window's focus lets every key go.

## Example

```ts
const hands = attachHands({ view, line, track, ring, win: window, ...rest });
hands.tick(dt); // in every frame
```

## Tests

`viewer-hands.test.ts` (jsdom), `playwright-tests/splat-viewer.spec.js`.
