# cast-page.ts

## Purpose

Draws the page on which a person puts together who plays, into `#cast-page` of `theater.html`, and hands on what is tapped, dragged and written there.

## Public API

- `createCastPage(main, options) -> { render(view | null) }` - `null` puts everything away. Throws when the page lacks an element.

## Invariants & assumptions

- **A slider and the neck are shown while a finger moves them and handed over once, when it lifts.** When the browser takes the finger away nothing changes. A slider that is let go where it was tells of no change, so the page compares its value with the one that is stored.
- The name in its field is that of the view at every key, so nothing of it is only here.
- The neck follows a finger anywhere on the picture and keeps its distance to it, which would hide it.
- The large figure is drawn in 3D as in AR (`figure-show.ts`), and let go of when it closes. Where the browser cannot, its picture stands there.
- A picture or a face that did not come is asked for again when its layer opens the next time.
- While something is written no button that closes a layer can be tapped.
- **Each layer begins with a place for the focus**: the title of the page, the figure as a whole, the question of a sheet, and on the way back whoever was open. The buttons of undo and redo keep it, to be tapped again. `theater-page.ts` puts it on the button that leads here when the page closes.
- The tabs are one stop for the key that goes on; arrows, Home and End lead from one to the next.
- That a figure was cut from a sheet stands above its name in the sheet, where the keyboard of a phone does not cover it, and above its tabs.
- The text is a layer beside that of a figure, drawn by `text-page.ts`.
- A keyboard comes by itself only where a name is missing.

## Example

```ts
page.render(castView(store.getState()));
```

## Tests

- `cast-page.test.ts` - in jsdom: one after the other, the back gesture, slider, neck, no 3D, a failed start. `playwright-tests/theater-cast.spec.js`.
