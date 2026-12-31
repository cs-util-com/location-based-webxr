# mending-desk.ts

## Purpose

What becomes of a mended drawing: it is left out of the character or taken in, and another cut of the picture is saved once a person is done with it.

## Public API

- `createMendingDesk(...) -> { opened, good, cuts, finish, isSaving, mark }`.
  - `opened(found)`: another figure is on the canvas. With a `source` its picture can be cut anew.
  - `finish(room?)`: saves the cut, once `room` has settled, when it is another one than that of the character. Called whenever a sheet with these settings closes.
  - `mark(index, isOut)`: leaves a drawing out or takes it in. Never rejects; says what went wrong, and then nothing is changed.
  - `isSaving(libraryId)`: a new cut of it is on its way, which will take its place.
- `nameOf(figure)` is asked for what the character is called now, once when a save begins: it cannot be renamed until that is over.

## Invariants & assumptions

- One new cut is saved at a time, and `finish` does nothing meanwhile. Nothing is lost by that: from the moment a save is asked for until it is there or failed the page opens no sheet in which a cut is changed, whichever figure is on the canvas (`skeleton-page.ts`), and none is open when it begins (`drawing-panel.ts`).
- One save for all the moves of a sheet, and none when the settings are those of the character again or did not cut the picture.
- A new cut that cannot be saved leaves the character on the canvas as it was. The page says why and offers another try, and the cut is kept for it. That try waits for `room`, also when another figure is chosen meanwhile. Once the settings are those of the character again there is nothing to save, and that message goes.
- When another figure is asked for before it is over, it is saved all the same, and a note says so. `taken` gets it then: the character that it replaced can still be on the canvas, when nothing came of the other figure or not yet, and what is corrected from then on belongs to the new one. The worker of the picture is closed only then.
- Whatever the skeleton is at that moment goes along (`picture-figures.ts`).
- A new cut that could not be saved is dropped when another figure is shown. While its character is still on the canvas, because nothing came of the other one or not yet, the page offers another try as it does without that one.

## Tests

`mending-desk.test.ts`; `playwright-tests/theater-skeleton.spec.js` does both in a browser.
