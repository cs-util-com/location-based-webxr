# viewer-hud.ts

## Purpose

Everything over the splat viewer's picture, and the pages before and instead of
it: opening a file, the cover, the one main button, the words, the card about a
stretch, the line of the walk, what is said when something is wrong, and the
button that copies the log.

## Public API

- `mountHud(root, events) -> Hud` - fills `root` and reports taps through
  `events`. Throws when its own markup lacks a part.
  - `view`, `line`, `track`, `ring`, `stick`, `glide` - the elements the hands
    and the stage use.
  - `render(state, moment)` - shows the store; `moment` is what only the page
    knows (touch, stillness, a hand on it, where the camera is).
  - `place(state, atM)` - where the camera is, for the dot and the metres.
  - `cover(closed)`, `edges(soft)` - 0 to 1.
  - `pick()` - the browser's file dialog, inside a click only.
  - `over(over)` - a file is held over the page. `offerLog(offered)`.
- `HudEvents`, `HudMoment`.

## Invariants & assumptions

- It holds no state of the walk, only what it drew last.
- **What comes from a file is set as text**, never as markup: its name, the
  reasons of a stretch.
- **What is said of the place follows the camera** (`moment.atM`), as the metres
  do: the stretch's name, its card and the line of words. After a long swipe the
  camera takes seconds to get there. The main button goes by where the person
  wants to be, which is what its action starts from.
- A walk of one piece is called "Your walk"; the word stretch and its number
  stand nowhere then.
- **The marks of the stretches, the dot and a tap go by one scale** (`scaleOf`):
  a mark starts where its stretch starts, however many there are.
- The page that opens a file links to the page that makes one (`../`).
- One main button at a time, and none while something moves. Off the walk it is
  the way back and stays.
- `#viewer-root[data-free]` is the way somebody moves freely, empty on the walk.
  "Move freely" gives way to the three ways then.
- A stretch's verdict never rests on colour alone: the line is whole, dashed or
  dotted, and the word stands beside it. A stretch that is not loaded is pale.
- The bar on the cover shows that something goes on, not how far: neither the
  reader nor the renderer says how far it is. It is moved by the compositor and
  goes on while the page is busy.
- Numbers in decibels are one tap further, in the card.

## Example

```ts
const hud = mountHud(root, events);
hud.render(store.getState(), { touch, quiet, busy: false, dragged: false });
```

## Tests

`viewer-page.test.ts` (jsdom), `playwright-tests/splat-viewer.spec.js`.
