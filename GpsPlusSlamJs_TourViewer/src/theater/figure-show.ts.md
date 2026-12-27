# figure-show.ts

## Purpose

One figure, large, before AR: the same that plays there (`theater-figure.ts`), seen from the front, which nods and speaks when it is asked to.

## Public API

- `createFigureShow(canvas, { onFit, onSpeaking, isCalm }) -> FigureShow` - throws where the browser has no WebGL.
  - `show(look)`, `prove()` (`proof-motion.ts`), `dispose()`.
  - `yOf(heightM)` - where a height above its feet is, px from the top of the canvas.
  - `neckXAt(neck)` - where the neck is in that row, for `figureChanged`.

## Invariants & assumptions

- A canvas that was let go of cannot be used again: the page gives a new one.
- With `isCalm` nothing moves by itself; the proof still does, since it was asked for.
- The figure fits with air for a head that stretches and an arm that swings.

## Example

```ts
const show = createFigureShow(canvas, options);
show.show(look);
show.prove();
```

## Tests

- `playwright-tests/theater-cast.spec.js` - only a browser draws it.
