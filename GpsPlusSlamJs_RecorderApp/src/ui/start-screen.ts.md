# `start-screen.ts`

## Purpose

Draws the start screen from the store: one list of rows, one main button, and the pages of the second level. It is the one renderer for the normal recorder and for a scan for a splat.

## Public API

- `mountStartScreen({ store, readOptions, actions, pages })`: draws, and follows the store.
  - `redraw()`: after something outside the store changed (the options).
  - `destroy()`: removes listeners and timers.
- `StartScreenActions`: what the taps do. The promises settle once the store says how it went; a failure is told there, not by a rejection.
- `StartPageView`: a page: `root`, `draw()`, and optionally `opened()` and `closed()`.
- `scenarioOf(state)`: the scenario the next recording is filed under, or the default one.
- Throws when `index.html` lacks one of its elements.

## Invariants & assumptions

- What to show is decided in `start-screen-model.ts`. This module keeps only what belongs to the drawing: the elements by row key, and the moment that a settled row stays before it folds into its sign.
- One delegated click reads `data-act`. The action runs within the tap, because the browser opens its dialogs only then.
- A page covers the list: the list is `inert`, the page's title takes the focus, and closing gives it back to what opened the page. Escape closes the page, unless a question lies over it.
- A row that is drawn again keeps the focus.
- Whether the whole screen shows (`#setup-modal`) is not decided here: `hud.ts` hides it for a recording and shows it again. While its class `hidden` is set nothing is drawn, also not by a timer. When it goes, the screen is drawn from the store before the browser paints.

## Example

```ts
const screen = mountStartScreen({ store, readOptions, actions, pages });
```

## Tests

- `start-screen-mount.test.ts`, on the page's own markup and a real store: the button, folding, focus, Escape, both modes, and that a hidden screen is not drawn.
- `playwright-tests/setup-modal.spec.js`: the button in view and the size of the tap targets on four screens.
