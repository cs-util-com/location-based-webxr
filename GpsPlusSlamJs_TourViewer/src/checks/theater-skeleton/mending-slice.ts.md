# mending-slice.ts

## Purpose

What the page knows of the drawing whose sheet is open, and of the cut of the picture on the canvas while that is still at hand.

## Public API

- `mendingReducer`, `mendingActions`, `MendingState { drawing, isMarking, saving, picture, ground }`.
- `saving`: the character whose new cut is being saved, from the moment its sheet closes until it is there or failed.
- `ground`: what the drawings are seen on, half dark and half light at first. It is a way of looking and belongs to no character.
- `picture`: the settings as the controls show them (`cut`, `talk`), those of the character on the device and where its cut has the first drawing in the sheet (`saved`), the last ones that cut the picture (`good`), the line under the sliders, and a `version` that is one more for each new cut.
- `isOther(one, saved)`: whether there is anything to save.

## Invariants & assumptions

- Each picture has its own `id`. What a cut of an earlier picture says is not taken.
- The pictures themselves are beside the store (`new-cut.ts`).
- `cutLeft` puts the sliders back to the last good cut: they never show settings that the character does not have once their sheet is closed.

## Tests

`mending-desk.test.ts` runs it with the desk.
